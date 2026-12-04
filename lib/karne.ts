/**
 * Sinyal karnesi — yeni sinyallerin canlı, ileriye dönük doğruluk kaydı.
 *
 * Gölge Piyasa, Öncü Radar, Dikkat Endeksi ve diğerleri geçmiş veride
 * sınanıyor; ama geçmiş sınaması ne kadar dikkatli kurulursa kurulsun
 * iyimser kalır. Asıl kanıt geleceğe bakmaktır: her gün sinyal günlüğündeki
 * sabit listede her sinyalin o anki tahmini yazılır, ufku dolunca
 * gerçekleşen fiyat eklenir. Yazılan tahmin bir daha değiştirilmez.
 *
 * Aynı gün iki skor da yazılır: bütün sinyallerle hesaplanan ("yeni") ve
 * yalnızca grafikten hesaplanan ("eski"). Hangisinin daha isabetli olduğu
 * birkaç hafta içinde sayıyla görünür; yeni sinyaller işe yaramıyorsa bu
 * sayfa onu da gösterir.
 */

import { promises as fs } from "node:fs";
import path from "node:path";

import type { AltTur } from "./alternatif";
import type { Analysis } from "./analysis";
import { ensureSchema, postgresEnabled, query } from "./db";
import type { Candle, MarketId } from "./markets/types";

export type KarneTuru = "golge" | "golge-prim" | AltTur | "skor-yeni" | "skor-eski";

export type KarneKaydi = {
  id: string;
  tarih: string;
  market: MarketId;
  symbol: string;
  tur: KarneTuru;
  /** Tahmin: beklenen getiri (%) ya da skorlarda skorun kendisi. */
  beklenen: number;
  /** Kaydedildiği an sinyal doğrulanmış mıydı (skora giriyor muydu)? */
  dogrulandi: boolean;
  /** Ufuk (saat). */
  ufukSaat: number;
  fiyat: number;
  /** Tahminin başladığı an. */
  zaman: number;
  sonucFiyat: number | null;
  getiri: number | null;
};

/** Her türün ufku (saat). */
export const KARNE_UFUK: Record<KarneTuru, number> = {
  golge: 24,
  "golge-prim": 4,
  "oncu-kripto": 3,
  "oncu-hisse": 24,
  dikkat: 240,
  kaldirac: 72,
  stablecoin: 168,
  korku: 168,
  "skor-yeni": 240,
  "skor-eski": 240,
};

/** Bu türün başlangıç fiyatı gün içi mi (şimdiki fiyat), yoksa günlük kapanış mı? */
export function gunIciMi(tur: KarneTuru): boolean {
  return KARNE_UFUK[tur] < 24;
}

/**
 * Bir varlığın o günkü analizinden karne kayıtları. Tahmini olmayan
 * (beklenen yok ya da seans açık) sinyal yazılmaz.
 */
export function karneKayitlari(input: {
  analysis: Analysis;
  eskiSkor: number;
  tarih: string;
  /** Günlük kapanış ve zamanı (günlük ufuklar için). */
  gunluk: { fiyat: number; zaman: number };
  /** Şimdiki fiyat ve an (gün içi ufuklar için, yalnızca kriptoda). */
  anlik: { fiyat: number; zaman: number } | null;
}): KarneKaydi[] {
  const { analysis, tarih } = input;
  const temel = (tur: KarneTuru, beklenen: number, dogrulandi: boolean): KarneKaydi | null => {
    const baslangic = gunIciMi(tur) ? input.anlik : input.gunluk;
    if (!baslangic || !Number.isFinite(beklenen) || !(baslangic.fiyat > 0)) return null;
    return {
      id: `${tarih}:${analysis.instrument.market}:${analysis.instrument.symbol}:${tur}`,
      tarih,
      market: analysis.instrument.market,
      symbol: analysis.instrument.symbol,
      tur,
      beklenen: Number(beklenen.toFixed(3)),
      dogrulandi,
      ufukSaat: KARNE_UFUK[tur],
      fiyat: baslangic.fiyat,
      zaman: baslangic.zaman,
      sonucFiyat: null,
      getiri: null,
    };
  };

  const out: (KarneKaydi | null)[] = [
    temel("skor-yeni", analysis.score, true),
    temel("skor-eski", input.eskiSkor, true),
  ];
  const g = analysis.golge;
  if (g && g.durum === "kapali" && g.beklenenBosluk !== null && g.beklenenBosluk !== 0) {
    out.push(temel(g.tur === "prim" ? "golge-prim" : "golge", g.beklenenBosluk, g.dogrulandi));
  }
  for (const a of analysis.alternatif ?? []) {
    if (a.beklenen !== null && a.beklenen !== 0) out.push(temel(a.tur, a.beklenen, a.dogrulandi));
  }
  return out.filter((k): k is KarneKaydi => k !== null);
}

/**
 * Bekleyen kaydın sonucu: başlangıçtan ufuk kadar sonraki ilk kapanış.
 * Gün içi ufuklar saatlik mumla, diğerleri günlük mumla (işlem günü sayarak)
 * ölçülür. Ufuk henüz dolmadıysa null.
 */
export function karneSonucu(
  k: KarneKaydi,
  gunluk: Candle[],
  saatlik: Candle[] | null,
): { fiyat: number; getiri: number } | null {
  if (gunIciMi(k.tur)) {
    if (!saatlik) return null;
    const hedef = k.zaman + k.ufukSaat * 3_600_000;
    const mum = saatlik.find((m) => m.closeTime >= hedef);
    if (!mum) return null;
    return { fiyat: mum.close, getiri: (mum.close / k.fiyat - 1) * 100 };
  }
  // Başlangıç mumu: kaydın zamanını içeren günlük mum.
  const i = gunluk.findIndex((m) => m.openTime <= k.zaman && k.zaman <= m.closeTime);
  const adim = Math.max(1, Math.round(k.ufukSaat / 24));
  if (i < 0 || i + adim >= gunluk.length) return null;
  const son = gunluk[i + adim];
  return { fiyat: son.close, getiri: (son.close / k.fiyat - 1) * 100 };
}

/** Kayıt "isabetli" mi? Skorlarda yalnızca belirgin (|skor| ≥ 18) olanlar sayılır. */
export function sayilirMi(k: KarneKaydi): boolean {
  if (k.getiri === null || k.getiri === 0) return false;
  if (k.tur === "skor-yeni" || k.tur === "skor-eski") return Math.abs(k.beklenen) >= 18;
  return Math.abs(k.beklenen) >= 0.1;
}

export type KarneOzeti = {
  tur: KarneTuru;
  n: number;
  isabet: number | null;
  /** Yalnızca o an doğrulanmış (skora giren) tahminler. */
  dogrulanmisN: number;
  dogrulanmisIsabet: number | null;
  bekleyen: number;
};

export function karneOzeti(kayitlar: KarneKaydi[]): KarneOzeti[] {
  const turler = [...new Set(kayitlar.map((k) => k.tur))];
  const sira: KarneTuru[] = [
    "skor-yeni",
    "skor-eski",
    "golge",
    "golge-prim",
    "oncu-kripto",
    "oncu-hisse",
    "kaldirac",
    "stablecoin",
    "korku",
    "dikkat",
  ];
  return sira
    .filter((t) => turler.includes(t))
    .map((tur) => {
      const hepsi = kayitlar.filter((k) => k.tur === tur);
      const sayilan = hepsi.filter(sayilirMi);
      const tutan = sayilan.filter((k) => Math.sign(k.getiri!) === Math.sign(k.beklenen)).length;
      const dog = sayilan.filter((k) => k.dogrulandi);
      const dogTutan = dog.filter((k) => Math.sign(k.getiri!) === Math.sign(k.beklenen)).length;
      return {
        tur,
        n: sayilan.length,
        isabet: sayilan.length ? tutan / sayilan.length : null,
        dogrulanmisN: dog.length,
        dogrulanmisIsabet: dog.length ? dogTutan / dog.length : null,
        bekleyen: hepsi.filter((k) => k.getiri === null).length,
      };
    });
}

/* ────────────────────────── Depo ────────────────────────── */

type Satir = {
  id: string;
  tarih: string;
  market: string;
  symbol: string;
  tur: string;
  beklenen: number;
  dogrulandi: boolean;
  ufuk_saat: number;
  fiyat: number;
  zaman: string;
  sonuc_fiyat: number | null;
  getiri: number | null;
};

function satirdan(s: Satir): KarneKaydi {
  return {
    id: s.id,
    tarih: s.tarih,
    market: s.market as MarketId,
    symbol: s.symbol,
    tur: s.tur as KarneTuru,
    beklenen: Number(s.beklenen),
    dogrulandi: Boolean(s.dogrulandi),
    ufukSaat: Number(s.ufuk_saat),
    fiyat: Number(s.fiyat),
    zaman: Number(s.zaman),
    sonucFiyat: s.sonuc_fiyat === null ? null : Number(s.sonuc_fiyat),
    getiri: s.getiri === null ? null : Number(s.getiri),
  };
}

function dosyaYolu(): string {
  return process.env.SINYAL_KARNESI_FILE ?? path.join(process.cwd(), "data", "sinyal-karnesi.json");
}

async function dosyaOku(): Promise<KarneKaydi[]> {
  try {
    return JSON.parse(await fs.readFile(dosyaYolu(), "utf8")) as KarneKaydi[];
  } catch {
    return [];
  }
}

async function dosyaYaz(kayitlar: KarneKaydi[]): Promise<void> {
  await fs.mkdir(path.dirname(dosyaYolu()), { recursive: true });
  await fs.writeFile(dosyaYolu(), JSON.stringify(kayitlar, null, 1));
}

export async function karneOku(): Promise<KarneKaydi[]> {
  if (!postgresEnabled()) return dosyaOku();
  await ensureSchema();
  const satirlar = await query<Satir>("select * from sinyal_karnesi order by zaman asc, id asc");
  return satirlar.map(satirdan);
}

/** Yeni kayıtlar; aynı id varsa dokunulmaz. Eklenen sayısı. */
export async function karneEkle(yeni: KarneKaydi[]): Promise<number> {
  if (yeni.length === 0) return 0;
  if (!postgresEnabled()) {
    const kayitlar = await dosyaOku();
    const var_ = new Set(kayitlar.map((k) => k.id));
    const eklenecek = yeni.filter((k) => !var_.has(k.id));
    if (eklenecek.length) await dosyaYaz([...kayitlar, ...eklenecek]);
    return eklenecek.length;
  }
  await ensureSchema();
  let adet = 0;
  for (const k of yeni) {
    const r = await query<{ id: string }>(
      `insert into sinyal_karnesi
         (id, tarih, market, symbol, tur, beklenen, dogrulandi, ufuk_saat, fiyat, zaman)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       on conflict (id) do nothing
       returning id`,
      [k.id, k.tarih, k.market, k.symbol, k.tur, k.beklenen, k.dogrulandi, k.ufukSaat, k.fiyat, k.zaman],
    );
    adet += r.length;
  }
  return adet;
}

/** Yalnızca sonuç alanları yazılır; tahmin asla değişmez. */
export async function karneSonucYaz(id: string, fiyat: number, getiri: number): Promise<void> {
  if (!postgresEnabled()) {
    const kayitlar = await dosyaOku();
    const k = kayitlar.find((x) => x.id === id);
    if (k && k.getiri === null) {
      k.sonucFiyat = fiyat;
      k.getiri = getiri;
      await dosyaYaz(kayitlar);
    }
    return;
  }
  await query(`update sinyal_karnesi set sonuc_fiyat = $2, getiri = $3 where id = $1 and getiri is null`, [
    id,
    fiyat,
    getiri,
  ]);
}
