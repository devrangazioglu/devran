/**
 * Kripto Röntgeni — grafiğin göstermediği riskler.
 *
 * Küçük coinlerde (fiyatı 0,01 ya da 0,1 dolar olan, piyasa değeri düşük
 * coinler) teknik analiz büyük coinlerdeki kadar tutmaz. Sebep fiyatın düşük
 * olması değil — fiyat, arzın kaç parçaya bölündüğünden ibarettir — şunlardır:
 *
 *   • Sığ emir defteri: fiyatı %2 oynatmak için birkaç bin dolar yetiyorsa
 *     tek bir alıcı grafiği istediği gibi çizer. Göstergeler bu çizimi okur.
 *   • Pompa geçmişi: aynı coin daha önce defalarca bir günde %40+ yükselip
 *     ardından kazancın çoğunu geri verdiyse, bu bir davranış kalıbıdır.
 *   • Arz baskısı: tamamen seyreltilmiş değer (FDV) piyasa değerinin
 *     katlarıysa, piyasaya henüz çıkmamış token'lar ileride satış baskısıdır.
 *   • Yaş: yeni listelenen coinin geçmişi, göstergelerin ısınmasına yetmez.
 *   • Kaldıraç kalabalığı: vadeli işlemlerde fonlama oranı aşırıysa herkes
 *     aynı taraftadır; zorla kapanan pozisyonlar (likidasyon) sert ters
 *     hareket yaratır.
 *
 * Bu modül bunları ölçer, A–F arası bir not verir ve not kötüyse motorun
 * güven yüzdesine tavan koyar: sığ ve pompalanmış bir coinde "%80 güven"
 * yazmak dürüst olmaz. Saf fonksiyonlar; veri `lib/markets/kripto-kaynak.ts`.
 */

import type { Candle } from "./markets/types";

export type Derinlik = {
  /** Orta fiyatın %2 altına kadar bekleyen alış emirleri (USD). */
  alis2: number;
  /** Orta fiyatın %2 üstüne kadar bekleyen satış emirleri (USD). */
  satis2: number;
  /** Alış–satış makası, %. */
  makas: number;
};

export type PompaGecmisi = {
  /** Son ~300 günde bir günde %40+ yükseliş sayısı. */
  adet: number;
  /** Bu yükselişlerin ardından 7 günde geri verilen kazancın ortalaması (0–1). */
  ortGeriVerme: number | null;
  /** Son pompanın tarihi (ms). */
  son: number | null;
};

export type Arz = {
  /** Dolaşımdaki arzın toplam arza oranı (0–1). */
  dolasimOrani: number | null;
  /** Tamamen seyreltilmiş değerin piyasa değerine oranı. */
  fdvOrani: number | null;
  /** Piyasa değeri (USD). */
  piyasaDegeri: number | null;
  /** Piyasa değeri sırası. */
  sira: number | null;
};

export type Kaldirac = {
  /** Son fonlama oranı (8 saatlik, %). */
  fonlama: number;
  /** Açık pozisyonların son 24 saatlik değişimi, %. */
  acikPozisyonDegisim: number | null;
  /** Hesap bazında uzun/kısa oranı. */
  uzunKisa: number | null;
};

export type BinanceUyari = { tur: "delist" | "izleme"; zaman: number; baslik: string };

/**
 * Binance duyuru başlıklarında bu coin geçiyor mu? Son 120 gün. Başlıklar
 * "Binance Will Delist ABC, XYZ on …" ya da "… Monitoring Tag … ABC" biçiminde.
 * Kısa semboller (2 harf) yanlış eşleşmeye açık olduğu için tam kelime aranır.
 */
export function binanceUyarisi(
  base: string,
  duyurular: { baslik: string; zaman: number }[],
  simdi = Date.now(),
): BinanceUyari | null {
  if (base.length < 2) return null;
  const kelime = new RegExp(`(^|[^A-Z0-9])${base.replace(/[^A-Z0-9]/g, "")}([^A-Z0-9]|$)`);
  let bulunan: BinanceUyari | null = null;
  for (const d of duyurular) {
    if (simdi - d.zaman > 120 * 86_400_000) continue;
    const delist = /delist/i.test(d.baslik);
    const izleme = /monitoring tag/i.test(d.baslik);
    if (!delist && !izleme) continue;
    if (!kelime.test(d.baslik)) continue;
    // İzleme etiketinin "kaldırılması" iyi haberdir; uyarı sayılmaz.
    if (izleme && !delist && /remov/i.test(d.baslik)) continue;
    const tur = delist ? "delist" : "izleme";
    if (!bulunan || (tur === "delist" && bulunan.tur === "izleme") || d.zaman > bulunan.zaman) {
      bulunan = { tur, zaman: d.zaman, baslik: d.baslik };
    }
  }
  return bulunan;
}

export type RiskMaddesi = { anahtar: string; puan: number; params?: Record<string, string | number> };

export type KriptoRontgen = {
  not: "A" | "B" | "C" | "D" | "F";
  puan: number;
  /** Motorun güven yüzdesine konacak tavan; null = tavan yok. */
  guvenTavani: number | null;
  derinlik: Derinlik | null;
  pompa: PompaGecmisi | null;
  arz: Arz | null;
  /** Binance'te listelendiği günden bu yana gün. */
  yasGun: number | null;
  kaldirac: Kaldirac | null;
  /** Binance'in son 120 günde bu coin için çıkarma ya da izleme duyurusu. */
  binance: BinanceUyari | null;
  maddeler: RiskMaddesi[];
};

/* ────────────────────────── Ölçümler ────────────────────────── */

/** Emir defterinden ±%2 derinlik ve makas. Defter [fiyat, miktar] dizileri. */
export function derinlikOlc(alislar: [number, number][], satislar: [number, number][]): Derinlik | null {
  if (alislar.length === 0 || satislar.length === 0) return null;
  const enIyiAlis = alislar[0][0];
  const enIyiSatis = satislar[0][0];
  if (!(enIyiAlis > 0) || !(enIyiSatis > 0)) return null;
  const orta = (enIyiAlis + enIyiSatis) / 2;
  let alis2 = 0;
  for (const [f, m] of alislar) if (f >= orta * 0.98) alis2 += f * m;
  let satis2 = 0;
  for (const [f, m] of satislar) if (f <= orta * 1.02) satis2 += f * m;
  return { alis2, satis2, makas: ((enIyiSatis - enIyiAlis) / orta) * 100 };
}

/** Bir günde %40+ yükselişler ve ardından 7 günde ne kadarının geri verildiği. */
export function pompaGecmisi(gunluk: Candle[], esik = 0.4): PompaGecmisi {
  const geriVermeler: number[] = [];
  let son: number | null = null;
  let adet = 0;
  for (let i = 1; i < gunluk.length; i++) {
    const once = gunluk[i - 1].close;
    const gun = gunluk[i];
    if (!(once > 0)) continue;
    const zirve = Math.max(gun.close, gun.high);
    if (zirve / once - 1 < esik) continue;
    // Art arda günler tek olay sayılır.
    if (son !== null && gun.openTime - son < 3 * 86_400_000) continue;
    adet++;
    son = gun.openTime;
    const sonraki = gunluk.slice(i + 1, i + 8);
    if (sonraki.length >= 3) {
      const dip = Math.min(...sonraki.map((m) => m.low));
      const kazanc = zirve - once;
      geriVermeler.push(Math.max(0, Math.min(1, (zirve - dip) / kazanc)));
    }
  }
  return {
    adet,
    ortGeriVerme: geriVermeler.length ? geriVermeler.reduce((a, b) => a + b, 0) / geriVermeler.length : null,
    son,
  };
}

/* ────────────────────────── Not ────────────────────────── */

const formatUsd = (v: number) =>
  v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`;

export function rontgenNotu(girdi: {
  derinlik: Derinlik | null;
  pompa: PompaGecmisi | null;
  arz: Arz | null;
  yasGun: number | null;
  kaldirac: Kaldirac | null;
  binance?: BinanceUyari | null;
}): KriptoRontgen {
  const maddeler: RiskMaddesi[] = [];
  const { derinlik, pompa, arz, yasGun, kaldirac } = girdi;
  const binance = girdi.binance ?? null;

  if (binance) {
    // Borsanın kendisinin "riskli" dediği coin: en ağır madde.
    maddeler.push({
      anahtar: binance.tur === "delist" ? "xray.binance.delist" : "xray.binance.monitor",
      puan: binance.tur === "delist" ? 5 : 3,
      params: { date: new Date(binance.zaman).toISOString().slice(0, 10) },
    });
  }

  if (derinlik) {
    const sig = Math.min(derinlik.alis2, derinlik.satis2);
    const puan = sig < 25_000 ? 3 : sig < 100_000 ? 2 : sig < 500_000 ? 1 : 0;
    maddeler.push({ anahtar: puan >= 2 ? "xray.depth.thin" : puan === 1 ? "xray.depth.mid" : "xray.depth.deep", puan, params: { usd: formatUsd(sig) } });
    if (derinlik.makas > 0.5) {
      maddeler.push({ anahtar: "xray.spread.wide", puan: 1, params: { spread: derinlik.makas.toFixed(2) } });
    }
  }
  if (pompa) {
    const puan = (pompa.adet >= 3 ? 2 : pompa.adet >= 1 ? 1 : 0) + (pompa.ortGeriVerme !== null && pompa.ortGeriVerme >= 0.6 ? 1 : 0);
    maddeler.push({
      anahtar: pompa.adet === 0 ? "xray.pump.none" : "xray.pump.some",
      puan,
      params: { count: pompa.adet, giveback: pompa.ortGeriVerme === null ? "—" : Math.round(pompa.ortGeriVerme * 100) },
    });
  }
  if (arz && arz.fdvOrani !== null) {
    const puan = arz.fdvOrani > 3 ? 2 : arz.fdvOrani > 1.5 ? 1 : 0;
    maddeler.push({
      anahtar: puan > 0 ? "xray.supply.dilution" : "xray.supply.ok",
      puan,
      params: {
        ratio: arz.fdvOrani.toFixed(1),
        circ: arz.dolasimOrani === null ? "—" : Math.round(arz.dolasimOrani * 100),
      },
    });
  }
  if (yasGun !== null) {
    const puan = yasGun < 60 ? 2 : yasGun < 180 ? 1 : 0;
    maddeler.push({ anahtar: puan > 0 ? "xray.age.young" : "xray.age.old", puan, params: { days: yasGun } });
  }
  if (kaldirac) {
    const asiri = Math.abs(kaldirac.fonlama) > 0.05;
    maddeler.push({
      anahtar: asiri ? (kaldirac.fonlama > 0 ? "xray.lev.longs" : "xray.lev.shorts") : "xray.lev.calm",
      puan: asiri ? 1 : 0,
      params: { funding: kaldirac.fonlama.toFixed(3) },
    });
  }

  const puan = maddeler.reduce((s, m) => s + m.puan, 0);
  const not: KriptoRontgen["not"] = puan <= 1 ? "A" : puan <= 3 ? "B" : puan <= 5 ? "C" : puan <= 7 ? "D" : "F";
  return {
    not,
    puan,
    guvenTavani: not === "F" ? 40 : not === "D" ? 55 : null,
    derinlik,
    pompa,
    arz,
    yasGun,
    kaldirac,
    binance,
    maddeler: maddeler.sort((a, b) => b.puan - a.puan),
  };
}
