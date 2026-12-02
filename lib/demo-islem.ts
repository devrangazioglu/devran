/**
 * Demo işlem: her hesaba 100.000 $ sanal bakiyeyle alım satım denemesi.
 *
 * Gerçek para, gerçek emir ya da aracı kurum yoktur; işlemler yalnızca bu
 * kayıtta tutulur. Fiyat her zaman sunucuda alınır (bkz. demo-fiyat.ts),
 * istemcinin gönderdiği fiyata güvenilmez.
 *
 * Hesap dolar cinsindendir. Dolar dışında fiyatlanan varlıklar (BIST, Avrupa,
 * Asya borsaları) işlem anındaki kurla dolara çevrilir; pozisyonun maliyeti
 * dolar olarak saklanır, değeri her okumada güncel fiyat ve kurla hesaplanır.
 *
 * Yalnızca uzun (long) pozisyon vardır: elde olmayan varlık satılamaz,
 * kaldıraç ve açığa satış yoktur.
 *
 * Saklama: Postgres'te `demo_hesap` tablosu (kullanıcı silinince kayıt da
 * silinir), yerel geliştirmede `data/demo.json`.
 */

import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { ensureSchema, postgresEnabled, query, transaction } from "./db";

/** Her hesabın başlangıç bakiyesi (dolar). */
export const BASLANGIC_BAKIYESI = 100_000;
/** Tek işlemin en küçük tutarı (dolar). */
export const EN_KUCUK_TUTAR = 1;
/** Saklanan işlem geçmişi uzunluğu. */
export const GECMIS_UZUNLUGU = 200;
/** Aynı anda tutulabilecek en fazla farklı varlık. */
export const EN_FAZLA_POZISYON = 50;

export type DemoPozisyon = {
  /** Varlık kimliği: "kripto:BTCUSDT", "bist:THYAO". */
  id: string;
  ticker: string;
  ad: string;
  /** Varlığın fiyatlandığı para birimi. */
  para: string;
  adet: number;
  /** Toplam maliyet (dolar). Ortalama maliyet = maliyet / adet. */
  maliyet: number;
  /** İlk alım anı (ms). */
  acilis: number;
};

export type DemoIslem = {
  no: string;
  zaman: number;
  id: string;
  ticker: string;
  yon: "al" | "sat";
  adet: number;
  /** Varlığın kendi para birimindeki fiyatı. */
  fiyat: number;
  para: string;
  /** 1 birim yerel paranın dolar karşılığı. */
  kur: number;
  /** İşlem tutarı (dolar). */
  tutar: number;
  /** Satışta gerçekleşen kâr/zarar (dolar). */
  kz?: number;
};

export type DemoHesap = {
  nakit: number;
  pozisyonlar: DemoPozisyon[];
  /** En yeni başta. */
  islemler: DemoIslem[];
  /** Hesabın açıldığı ya da en son sıfırlandığı an (ms). */
  baslangic: number;
  /** Bu dönemde satışlarla gerçekleşen toplam kâr/zarar (dolar). */
  gerceklesen: number;
  /** Kaç kez sıfırlandığı. */
  sifirlama: number;
};

/** İşlem anında sunucunun bulduğu fiyat. */
export type FiyatBilgisi = {
  id: string;
  ticker: string;
  ad: string;
  para: string;
  fiyat: number;
  /** 1 birim yerel paranın dolar karşılığı. */
  kur: number;
  zaman: number;
};

export type Emir =
  | { yon: "al"; id: string; tutar: number }
  | { yon: "sat"; id: string; tutar?: number; adet?: number; tumu?: boolean };

/** Kullanıcıya gösterilecek, beklenen hata (yetersiz bakiye vb.). */
export class DemoHatasi extends Error {
  constructor(
    message: string,
    readonly kod: string,
  ) {
    super(message);
    this.name = "DemoHatasi";
  }
}

export function yeniDemoHesap(now = Date.now()): DemoHesap {
  return {
    nakit: BASLANGIC_BAKIYESI,
    pozisyonlar: [],
    islemler: [],
    baslangic: now,
    gerceklesen: 0,
    sifirlama: 0,
  };
}

const kurus = (x: number) => Math.round(x * 100) / 100;
const sayi = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
/** Kayan nokta artığı: bunun altındaki adet "sıfır" sayılır. */
const ADET_ESIGI = 1e-9;

/** Depodan gelen ham kaydı güvenli bir hesaba tamamlar. */
export function demoHesabiOku(raw: unknown, now = Date.now()): DemoHesap {
  const v = (raw ?? null) as Partial<DemoHesap> | null;
  if (!v || typeof v !== "object" || !sayi(v.nakit)) return yeniDemoHesap(now);
  const pozisyonlar = Array.isArray(v.pozisyonlar)
    ? v.pozisyonlar.filter(
        (p): p is DemoPozisyon =>
          !!p && typeof p.id === "string" && sayi(p.adet) && p.adet > 0 && sayi(p.maliyet),
      )
    : [];
  const islemler = Array.isArray(v.islemler)
    ? v.islemler.filter((i): i is DemoIslem => !!i && typeof i.id === "string" && sayi(i.tutar))
    : [];
  return {
    nakit: v.nakit,
    pozisyonlar,
    islemler: islemler.slice(0, GECMIS_UZUNLUGU),
    baslangic: sayi(v.baslangic) ? v.baslangic : now,
    gerceklesen: sayi(v.gerceklesen) ? v.gerceklesen : 0,
    sifirlama: sayi(v.sifirlama) ? v.sifirlama : 0,
  };
}

/**
 * Emri hesaba uygular ve yeni hesabı döndürür (girdiyi değiştirmez).
 * Geçersiz emirde `DemoHatasi` atar.
 */
export function emriUygula(
  hesap: DemoHesap,
  emir: Emir,
  fiyat: FiyatBilgisi,
  now = Date.now(),
): { hesap: DemoHesap; islem: DemoIslem } {
  const birim = fiyat.fiyat * fiyat.kur; // 1 adedin dolar karşılığı
  if (!(birim > 0) || !Number.isFinite(birim)) {
    throw new DemoHatasi("Bu varlık için geçerli bir fiyat alınamadı.", "fiyat");
  }
  if (emir.id !== fiyat.id) throw new DemoHatasi("Fiyat başka bir varlığa ait.", "fiyat");

  const pozisyonlar = hesap.pozisyonlar.map((p) => ({ ...p }));
  const mevcut = pozisyonlar.find((p) => p.id === emir.id);
  let nakit = hesap.nakit;
  let gerceklesen = hesap.gerceklesen;
  let islem: DemoIslem;

  if (emir.yon === "al") {
    if (!sayi(emir.tutar) || emir.tutar < EN_KUCUK_TUTAR) {
      throw new DemoHatasi(`Tutar en az ${EN_KUCUK_TUTAR} $ olmalı.`, "tutar");
    }
    // Bakiyenin tamamı istendiğinde kuruş artıkları emri düşürmesin.
    const tutar = emir.tutar > nakit && emir.tutar - nakit < 0.01 ? nakit : emir.tutar;
    if (tutar > nakit + 1e-9) {
      throw new DemoHatasi("Sanal bakiye bu işlem için yetmiyor.", "bakiye");
    }
    if (!mevcut && pozisyonlar.length >= EN_FAZLA_POZISYON) {
      throw new DemoHatasi(`Aynı anda en fazla ${EN_FAZLA_POZISYON} farklı varlık tutulabilir.`, "sinir");
    }
    const adet = tutar / birim;
    nakit = kurus(nakit - tutar);
    if (mevcut) {
      mevcut.adet += adet;
      mevcut.maliyet += tutar;
    } else {
      pozisyonlar.push({
        id: fiyat.id,
        ticker: fiyat.ticker,
        ad: fiyat.ad,
        para: fiyat.para,
        adet,
        maliyet: tutar,
        acilis: now,
      });
    }
    islem = {
      no: randomUUID(),
      zaman: now,
      id: fiyat.id,
      ticker: fiyat.ticker,
      yon: "al",
      adet,
      fiyat: fiyat.fiyat,
      para: fiyat.para,
      kur: fiyat.kur,
      tutar: kurus(tutar),
    };
  } else {
    if (!mevcut) throw new DemoHatasi("Bu varlık demo portföyünüzde yok.", "pozisyon");
    let adet: number;
    if (emir.tumu) adet = mevcut.adet;
    else if (sayi(emir.adet) && emir.adet > 0) adet = emir.adet;
    else if (sayi(emir.tutar) && emir.tutar >= EN_KUCUK_TUTAR) adet = emir.tutar / birim;
    else throw new DemoHatasi(`Tutar en az ${EN_KUCUK_TUTAR} $ olmalı.`, "tutar");

    // Elde olandan çok az fazlası (yuvarlama) tümü sayılır; açıkça fazlası reddedilir.
    if (adet > mevcut.adet * (1 + 1e-6)) {
      throw new DemoHatasi("Elinizdekinden fazlası satılamaz.", "adet");
    }
    const tumu = adet >= mevcut.adet * (1 - 1e-9);
    if (tumu) adet = mevcut.adet;

    const gelir = adet * birim;
    const maliyetPayi = tumu ? mevcut.maliyet : mevcut.maliyet * (adet / mevcut.adet);
    const kz = gelir - maliyetPayi;
    nakit = kurus(nakit + gelir);
    gerceklesen = kurus(gerceklesen + kz);

    mevcut.adet -= adet;
    mevcut.maliyet -= maliyetPayi;
    if (tumu || mevcut.adet <= ADET_ESIGI) {
      pozisyonlar.splice(pozisyonlar.indexOf(mevcut), 1);
    }
    islem = {
      no: randomUUID(),
      zaman: now,
      id: fiyat.id,
      ticker: fiyat.ticker,
      yon: "sat",
      adet,
      fiyat: fiyat.fiyat,
      para: fiyat.para,
      kur: fiyat.kur,
      tutar: kurus(gelir),
      kz: kurus(kz),
    };
  }

  return {
    hesap: {
      ...hesap,
      nakit,
      gerceklesen,
      pozisyonlar,
      islemler: [islem, ...hesap.islemler].slice(0, GECMIS_UZUNLUGU),
    },
    islem,
  };
}

/** Hesabı başlangıç bakiyesine döndürür (geçmiş silinir). */
export function hesabiSifirla(hesap: DemoHesap, now = Date.now()): DemoHesap {
  return { ...yeniDemoHesap(now), sifirlama: hesap.sifirlama + 1 };
}

/* ────────────────────────── Değerleme ────────────────────────── */

export type PozisyonDegeri = DemoPozisyon & {
  /** Güncel yerel fiyat; alınamadıysa null. */
  fiyat: number | null;
  kur: number | null;
  /** Güncel değer (dolar); fiyat yoksa maliyet kullanılır. */
  deger: number;
  kz: number | null;
  kzYuzde: number | null;
};

export type HesapOzeti = {
  nakit: number;
  pozisyonDegeri: number;
  toplam: number;
  /** Başlangıca göre toplam kâr/zarar. */
  kz: number;
  kzYuzde: number;
  gerceklesen: number;
  /** Fiyatı alınamayan pozisyon sayısı (değer maliyetten hesaplandı). */
  eksikFiyat: number;
};

export function hesabiDegerle(
  hesap: DemoHesap,
  fiyatlar: Map<string, FiyatBilgisi>,
): { pozisyonlar: PozisyonDegeri[]; ozet: HesapOzeti } {
  let eksikFiyat = 0;
  const pozisyonlar = hesap.pozisyonlar.map((p): PozisyonDegeri => {
    const f = fiyatlar.get(p.id);
    if (!f) {
      eksikFiyat++;
      return { ...p, fiyat: null, kur: null, deger: p.maliyet, kz: null, kzYuzde: null };
    }
    const deger = p.adet * f.fiyat * f.kur;
    const kz = deger - p.maliyet;
    return {
      ...p,
      fiyat: f.fiyat,
      kur: f.kur,
      deger,
      kz,
      kzYuzde: p.maliyet > 0 ? (kz / p.maliyet) * 100 : null,
    };
  });
  pozisyonlar.sort((a, b) => b.deger - a.deger);
  const pozisyonDegeri = pozisyonlar.reduce((t, p) => t + p.deger, 0);
  const toplam = hesap.nakit + pozisyonDegeri;
  const kz = toplam - BASLANGIC_BAKIYESI;
  return {
    pozisyonlar,
    ozet: {
      nakit: hesap.nakit,
      pozisyonDegeri,
      toplam,
      kz,
      kzYuzde: (kz / BASLANGIC_BAKIYESI) * 100,
      gerceklesen: hesap.gerceklesen,
      eksikFiyat,
    },
  };
}

/* ────────────────────────── Saklama ────────────────────────── */

function dosyaYolu(): string {
  return resolve(process.env.DEMO_FILE ?? "data/demo.json");
}

let kuyruk: Promise<unknown> = Promise.resolve();
function sirayla<T>(is: () => Promise<T>): Promise<T> {
  const sonuc = kuyruk.then(is, is);
  kuyruk = sonuc.catch(() => undefined);
  return sonuc;
}

async function dosyaOku(): Promise<Record<string, unknown>> {
  try {
    const veri = JSON.parse(await readFile(dosyaYolu(), "utf8"));
    return veri && typeof veri === "object" ? (veri as Record<string, unknown>) : {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

async function dosyaYaz(veri: Record<string, unknown>): Promise<void> {
  const yol = dosyaYolu();
  await mkdir(dirname(yol), { recursive: true });
  await writeFile(yol, JSON.stringify(veri), "utf8");
}

const KIMLIK = /^[0-9a-f-]{36}$/i;

/** Kullanıcının demo hesabı; hiç işlem yapmadıysa yeni bir hesap (kaydedilmez). */
export async function demoHesabiGetir(kullaniciId: string): Promise<DemoHesap> {
  if (!postgresEnabled()) return demoHesabiOku((await dosyaOku())[kullaniciId]);
  await ensureSchema();
  if (!KIMLIK.test(kullaniciId)) return yeniDemoHesap();
  const satirlar = await query<{ veri: unknown }>(
    "select veri from demo_hesap where kullanici_id = $1",
    [kullaniciId],
  );
  return demoHesabiOku(satirlar[0]?.veri);
}

/**
 * Hesabı kilitleyip değiştirir. `degistir` yeni hesabı döndürür ya da
 * `DemoHatasi` atar (o durumda hiçbir şey yazılmaz).
 */
export async function demoHesabiGuncelle<T>(
  kullaniciId: string,
  degistir: (hesap: DemoHesap) => { hesap: DemoHesap; sonuc: T },
): Promise<{ hesap: DemoHesap; sonuc: T }> {
  if (!postgresEnabled()) {
    return sirayla(async () => {
      const hepsi = await dosyaOku();
      const cikti = degistir(demoHesabiOku(hepsi[kullaniciId]));
      hepsi[kullaniciId] = cikti.hesap;
      await dosyaYaz(hepsi);
      return cikti;
    });
  }

  await ensureSchema();
  if (!KIMLIK.test(kullaniciId)) throw new DemoHatasi("Geçersiz hesap.", "hesap");
  return transaction(async (client) => {
    // Satır yoksa oluşturulur; ardından kilitlenir ki eşzamanlı iki emir
    // aynı bakiyeyi iki kez harcamasın.
    await client.query(
      `insert into demo_hesap (kullanici_id, veri, guncellendi)
       values ($1, $2::jsonb, $3) on conflict (kullanici_id) do nothing`,
      [kullaniciId, JSON.stringify(yeniDemoHesap()), Date.now()],
    );
    const sonuc = await client.query<{ veri: unknown }>(
      "select veri from demo_hesap where kullanici_id = $1 for update",
      [kullaniciId],
    );
    const cikti = degistir(demoHesabiOku(sonuc.rows[0]?.veri));
    await client.query(
      "update demo_hesap set veri = $2::jsonb, guncellendi = $3 where kullanici_id = $1",
      [kullaniciId, JSON.stringify(cikti.hesap), Date.now()],
    );
    return cikti;
  });
}

/** Hesap silinirken demo kaydını da siler. */
export async function demoHesabiSil(kullaniciId: string): Promise<void> {
  if (!postgresEnabled()) {
    await sirayla(async () => {
      const hepsi = await dosyaOku();
      if (!(kullaniciId in hepsi)) return;
      delete hepsi[kullaniciId];
      await dosyaYaz(hepsi);
    });
    return;
  }
  await ensureSchema();
  if (!KIMLIK.test(kullaniciId)) return;
  await query("delete from demo_hesap where kullanici_id = $1", [kullaniciId]);
}
