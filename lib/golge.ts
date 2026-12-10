/**
 * Gölge Piyasa — kapalı borsanın açık piyasadaki izi.
 *
 * Fikir, petrol tanklarının gölgesinden stok ölçen uydu analizine benziyor:
 * bir şeyi doğrudan göremediğinde, onun başka yerde bıraktığı izi ölçersin.
 *
 * Tokyo borsası 15:30'da kapanır; o andan ertesi sabah 09:00'a kadar Toyota
 * hissesi işlem görmez. Ama Toyota'nın New York'taki ADR'si (TM) bütün gece
 * işlem görür, Japonya ETF'si (EWJ) de öyle. Gece gelen haber önce orada
 * fiyatlanır. Tokyo açıldığında hisse büyük ölçüde o "gölge" fiyata atlar.
 * Aynı şey Londra, Frankfurt, Mumbai, Seul, Taipei, İstanbul için de geçerli;
 * ABD hisseleri için gölge, gece de işlem gören S&P 500 / Nasdaq vadelileri.
 *
 * Bu modül üç şey yapar:
 *   1. **Geçmişte ölç.** Son ~300 seansın her biri için "borsa kapanırken
 *      gölge ne fiyattaydı, borsa açılmadan hemen önce ne fiyattaydı" bulunur
 *      ve bu hareket gerçekleşen açılış boşluğuyla eşleştirilir.
 *   2. **Dürüstçe sına.** İlişki ileriye dönük (walk-forward) ölçülür: her
 *      gün için katsayı yalnızca o güne kadarki verilerle kurulur, sonra o
 *      günün boşluğu tahmin edilir. Ayarı aynı veriye bakarak yapıp isabeti
 *      aynı veride ölçmek iyimser sonuç verirdi.
 *   3. **Şimdiyi oku.** Borsa kapalıysa, kapanıştan bu yana gölgenin
 *      hareketinden beklenen açılış boşluğu hesaplanır.
 *
 * Skora yalnızca **doğrulanmışsa** girer (yeterli örnek, taban oranın belirgin
 * üstünde isabet, tahmin hatasını gerçekten azaltıyor). Doğrulanmamış gölge
 * kartta gösterilir ama skoru etkilemez — bir sinyalin varlığı, işe
 * yaradığının kanıtı değildir.
 *
 * Saf fonksiyonlar: ağa çıkmaz. Veri `lib/markets/golge-kaynak.ts`'ten gelir.
 */

import type { Candle } from "./markets/types";

/* ────────────────────────── Seans saatleri ────────────────────────── */

export type Seans = {
  /** IANA saat dilimi. */
  tz: string;
  /** Yerel açılış [saat, dakika]. */
  acilis: [number, number];
  /** Yerel kapanış [saat, dakika]. */
  kapanis: [number, number];
  /** Hafta sonu günleri (0 = pazar). Varsayılan cumartesi + pazar. */
  haftaSonu?: number[];
};

const dtfBellek = new Map<string, Intl.DateTimeFormat>();

function dtf(tz: string): Intl.DateTimeFormat {
  let bicim = dtfBellek.get(tz);
  if (!bicim) {
    bicim = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    dtfBellek.set(tz, bicim);
  }
  return bicim;
}

type Parcalar = { y: number; m: number; d: number; h: number; dk: number; sn: number };

function parcala(ms: number, tz: string): Parcalar {
  const p: Record<string, string> = {};
  for (const parca of dtf(tz).formatToParts(new Date(ms))) p[parca.type] = parca.value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, dk: +p.minute, sn: +p.second };
}

/** Saat diliminin o andaki UTC farkı (ms). Yaz saati dahil. */
function fark(tz: string, ms: number): number {
  const p = parcala(ms, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.dk, p.sn) - Math.floor(ms / 1000) * 1000;
}

/** Yerel tarih + saatin UTC karşılığı (ms). */
export function yerelSaatUtc(y: number, m: number, d: number, h: number, dk: number, tz: string): number {
  const tahmin = Date.UTC(y, m - 1, d, h, dk);
  const f1 = fark(tz, tahmin);
  const t1 = tahmin - f1;
  const f2 = fark(tz, t1);
  return f2 === f1 ? t1 : tahmin - f2;
}

/** Bir anın yerel takvim günü. */
export function yerelGun(ms: number, tz: string): { y: number; m: number; d: number } {
  const p = parcala(ms, tz);
  return { y: p.y, m: p.m, d: p.d };
}

/**
 * Günlük mumun hangi seans gününe ait olduğu.
 *
 * Kaynaklar günlük mumun zamanını farklı yazar (UTC gece yarısı, yerel gece
 * yarısı ya da seans açılışı). Mumun açılışına 12 saat eklemek üçünde de aynı
 * yerel güne düşer; doğrudan açılış zamanını çevirmek ABD'de bir önceki güne
 * düşüyordu.
 */
export function mumGunu(mum: Candle, tz: string): { y: number; m: number; d: number } {
  return yerelGun(mum.openTime + 12 * 3_600_000, tz);
}

export function seansKapanisi(mum: Candle, seans: Seans): number {
  const g = mumGunu(mum, seans.tz);
  return yerelSaatUtc(g.y, g.m, g.d, seans.kapanis[0], seans.kapanis[1], seans.tz);
}

export function seansAcilisi(mum: Candle, seans: Seans): number {
  const g = mumGunu(mum, seans.tz);
  return yerelSaatUtc(g.y, g.m, g.d, seans.acilis[0], seans.acilis[1], seans.tz);
}

/** Borsa şu an seans içinde mi? (Resmî tatiller bilinmez; hafta sonu bilinir.) */
export function seansAcikMi(seans: Seans, simdi: number): boolean {
  const g = yerelGun(simdi, seans.tz);
  const gun = new Date(Date.UTC(g.y, g.m - 1, g.d)).getUTCDay();
  if ((seans.haftaSonu ?? [0, 6]).includes(gun)) return false;
  const acilis = yerelSaatUtc(g.y, g.m, g.d, seans.acilis[0], seans.acilis[1], seans.tz);
  const kapanis = yerelSaatUtc(g.y, g.m, g.d, seans.kapanis[0], seans.kapanis[1], seans.tz);
  return simdi >= acilis && simdi < kapanis;
}

/* ────────────────────────── Fiyat okuma ────────────────────────── */

/** Gölge fiyatı bu kadar eskiyse o an için yok sayılır (hafta sonu + tatil). */
const EN_ESKI_MS = 4 * 86_400_000;

/**
 * `t` anında bilinen son fiyat: kapanış zamanı `t`'den önce olan son mumun
 * kapanışı. Mumlar açılış zamanına göre sıralı olmalı.
 */
export function anlikFiyat(mumlar: Candle[], t: number): { fiyat: number; zaman: number } | null {
  let lo = 0;
  let hi = mumlar.length - 1;
  let bulunan = -1;
  while (lo <= hi) {
    const orta = (lo + hi) >> 1;
    if (mumlar[orta].closeTime <= t) {
      bulunan = orta;
      lo = orta + 1;
    } else {
      hi = orta - 1;
    }
  }
  if (bulunan < 0) return null;
  const mum = mumlar[bulunan];
  if (t - mum.closeTime > EN_ESKI_MS || !(mum.close > 0)) return null;
  return { fiyat: mum.close, zaman: mum.closeTime };
}

/* ────────────────────────── Ölçüm ────────────────────────── */

export type GolgeTuru = "adr" | "vadeli" | "etf" | "prim";

export type GolgeOrnegi = {
  /** Seans gününün tarihi (YYYY-AA-GG). */
  tarih: string;
  /** Kapanıştan ertesi açılışa gölgenin (kur dahil) hareketi, %. */
  hareket: number;
  /** Gerçekleşen açılış boşluğu, %. */
  bosluk: number;
};

export type GolgeOlcum = {
  tur: GolgeTuru;
  /** Gölgenin kısa adı ("TM", "EWJ", "ES"). */
  golgeTicker: string;
  /**
   * kapali  → ana borsa kapalı, açılış boşluğu tahmini geçerli
   * acik    → ana borsa açık; gölge eşzamanlı, tahmin yok
   */
  durum: "kapali" | "acik";
  /** Kapanıştan bu yana gölgenin hareketi, %; durum "acik" ise null. */
  hareket: number | null;
  /** Hareketten beklenen açılış boşluğu, %; durum "acik" ise null. */
  beklenenBosluk: number | null;
  /** Gölge hareketinin boşluğa ne kadarının geçtiği (eğim). */
  beta: number;
  korelasyon: number;
  /**
   * İleriye dönük sınamada yön isabeti (0–1): gölge belirgin hareket ettiği
   * günlerde boşluk aynı yönde açıldı mı?
   */
  isabet: number;
  /** İsabetin ölçüldüğü gün sayısı. */
  isabetOrnegi: number;
  /** Toplam eşleşen gün. */
  ornek: number;
  /**
   * Tahmin hatasındaki azalma (0–1): "boşluk sıfır olur" varsayımına göre
   * ortalama mutlak hata ne kadar küçüldü.
   */
  hataAzalmasi: number;
  /** Skora girecek kadar kanıtlandı mı? */
  dogrulandi: boolean;
  /** Kur değişimi hesaba katıldı mı (gölge başka para biriminde). */
  kurDahil: boolean;
  /** Son eşleşmeler (kartta gösterilir). */
  sonOrnekler: GolgeOrnegi[];
  /** Gölgenin son fiyatının zamanı. */
  golgeZamani: number | null;
};

/** Bu kadar küçük gölge hareketi "yön" sayılmaz (gürültü). */
export const ANLAMLI_HAREKET = 0.25;
/** İleriye dönük sınamada katsayı kurmak için gereken ilk örnek sayısı. */
const ISINMA = 15;
/** Doğrulama eşikleri. */
export const DOGRULAMA = { isabet: 0.6, ornek: 20, hataAzalmasi: 0.05 } as const;

/** Orijinden geçen doğrunun eğimi: boşluk ≈ beta × hareket. */
function egim(x: number[], y: number[]): number {
  let xy = 0;
  let xx = 0;
  for (let k = 0; k < x.length; k++) {
    xy += x[k] * y[k];
    xx += x[k] * x[k];
  }
  return xx > 0 ? xy / xx : 0;
}

function korelasyonu(x: number[], y: number[]): number {
  const n = x.length;
  if (n < 3) return 0;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let k = 0; k < n; k++) {
    sxy += (x[k] - mx) * (y[k] - my);
    sxx += (x[k] - mx) ** 2;
    syy += (y[k] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

function tarihYaz(g: { y: number; m: number; d: number }): string {
  return `${g.y}-${String(g.m).padStart(2, "0")}-${String(g.d).padStart(2, "0")}`;
}

export type Sinama = {
  beta: number;
  korelasyon: number;
  isabet: number;
  isabetOrnegi: number;
  hataAzalmasi: number;
};

/**
 * İleriye dönük sınama. Her `k` için katsayı yalnızca `< k` örneklerden
 * kurulur; tahmin `k`. örnekte denenir. Son satırdaki beta (bütün örnekler)
 * canlı tahminde kullanılır.
 */
export function ileriyeDonukSina(
  hareketler: number[],
  hedefler: number[],
  esik = ANLAMLI_HAREKET,
  /** Ters yönlü ilişkiye de izin ver (ör. aşırı ilgi → düşüş). */
  tersSerbest = false,
): Sinama {
  let isabetli = 0;
  let sayilan = 0;
  let hataModel = 0;
  let hataSifir = 0;
  for (let k = ISINMA; k < hareketler.length; k++) {
    const b = egim(hareketler.slice(0, k), hedefler.slice(0, k));
    const tahmin = b * hareketler[k];
    hataModel += Math.abs(hedefler[k] - tahmin);
    hataSifir += Math.abs(hedefler[k]);
    if (Math.abs(hareketler[k]) >= esik && hedefler[k] !== 0 && (tersSerbest ? b !== 0 : b > 0)) {
      sayilan++;
      if (Math.sign(hedefler[k]) === Math.sign(tahmin)) isabetli++;
    }
  }
  return {
    beta: egim(hareketler, hedefler),
    korelasyon: korelasyonu(hareketler, hedefler),
    isabet: sayilan > 0 ? isabetli / sayilan : 0,
    isabetOrnegi: sayilan,
    hataAzalmasi: hataSifir > 0 ? Math.max(0, 1 - hataModel / hataSifir) : 0,
  };
}

export function dogrulanmisMi(
  s: Sinama,
  esikler: { isabet: number; ornek: number; hataAzalmasi: number } = DOGRULAMA,
  tersSerbest = false,
): boolean {
  return (
    (tersSerbest ? s.beta !== 0 : s.beta > 0) &&
    s.isabetOrnegi >= esikler.ornek &&
    s.isabet >= esikler.isabet &&
    s.hataAzalmasi >= esikler.hataAzalmasi
  );
}

export type GolgeGirdisi = {
  tur: Exclude<GolgeTuru, "prim">;
  golgeTicker: string;
  seans: Seans;
  /** Ana varlığın günlük mumları (en az ~40). */
  gunluk: Candle[];
  /** Gölgenin gün içi (saatlik) mumları. */
  golge: Candle[];
  /**
   * Ana para biriminin gölge para birimi karşısındaki kuru (1 gölge birimi
   * kaç ana birim; ör. USDJPY). Aynı para birimindeyse verilmez.
   */
  kur?: Candle[] | null;
  simdi?: number;
};

/** Kur çarpanı: kapanıştan açılışa kurun değişimi (yoksa 1). */
function kurOrani(kur: Candle[] | null | undefined, t0: number, t1: number): number | null {
  if (!kur || kur.length === 0) return 1;
  const k0 = anlikFiyat(kur, t0);
  const k1 = anlikFiyat(kur, t1);
  if (!k0 || !k1) return null;
  return k1.fiyat / k0.fiyat;
}

export function golgeOlc(girdi: GolgeGirdisi): GolgeOlcum | null {
  const { gunluk, golge, seans } = girdi;
  const simdi = girdi.simdi ?? Date.now();
  if (gunluk.length < 30 || golge.length < 30) return null;

  const hareketler: number[] = [];
  const bosluklar: number[] = [];
  const ornekler: GolgeOrnegi[] = [];
  const kurDahil = Boolean(girdi.kur && girdi.kur.length > 0);

  for (let k = 0; k + 1 < gunluk.length; k++) {
    const bugun = gunluk[k];
    const yarin = gunluk[k + 1];
    if (!(bugun.close > 0) || !(yarin.open > 0)) continue;
    const t0 = seansKapanisi(bugun, seans);
    // Açılıştan hemen önce: açılış dakikasında oluşan gölge mumu sayılmaz.
    const t1 = seansAcilisi(yarin, seans) - 60_000;
    if (t1 <= t0) continue;
    const g0 = anlikFiyat(golge, t0);
    const g1 = anlikFiyat(golge, t1);
    if (!g0 || !g1) continue;
    const kurCarpani = kurOrani(girdi.kur, t0, t1);
    if (kurCarpani === null) continue;
    const hareket = ((g1.fiyat / g0.fiyat) * kurCarpani - 1) * 100;
    const bosluk = (yarin.open / bugun.close - 1) * 100;
    // Bölünme, hatalı veri: tek günde %25'ten büyük boşluk ölçümü bozar.
    if (!Number.isFinite(hareket) || !Number.isFinite(bosluk) || Math.abs(bosluk) > 25 || Math.abs(hareket) > 25) {
      continue;
    }
    hareketler.push(hareket);
    bosluklar.push(bosluk);
    ornekler.push({ tarih: tarihYaz(mumGunu(bugun, seans.tz)), hareket, bosluk });
  }

  if (hareketler.length < ISINMA + 5) return null;
  const sinama = ileriyeDonukSina(hareketler, bosluklar);

  // ── Şimdi ──────────────────────────────────────────────────
  const son = gunluk[gunluk.length - 1];
  const sonKapanis = seansKapanisi(son, seans);
  const sonGolge = anlikFiyat(golge, simdi);
  let durum: GolgeOlcum["durum"] = "kapali";
  let hareket: number | null = null;
  if (seansAcikMi(seans, simdi) || simdi < sonKapanis) {
    // Borsa şu an işlemde: gölge eşzamanlı hareket ediyor, boşluk tahmini yok.
    durum = "acik";
  } else if (sonGolge && sonGolge.zaman > sonKapanis) {
    const g0 = anlikFiyat(golge, sonKapanis);
    const kurCarpani = kurOrani(girdi.kur, sonKapanis, simdi);
    if (g0 && kurCarpani !== null) hareket = ((sonGolge.fiyat / g0.fiyat) * kurCarpani - 1) * 100;
  } else {
    // Kapanıştan sonra gölge henüz işlem görmedi: henüz iz yok.
    hareket = 0;
  }

  return {
    tur: girdi.tur,
    golgeTicker: girdi.golgeTicker,
    durum,
    hareket: durum === "acik" ? null : hareket,
    beklenenBosluk: durum === "acik" || hareket === null ? null : sinama.beta * hareket,
    beta: sinama.beta,
    korelasyon: sinama.korelasyon,
    isabet: sinama.isabet,
    isabetOrnegi: sinama.isabetOrnegi,
    ornek: hareketler.length,
    hataAzalmasi: sinama.hataAzalmasi,
    dogrulandi: dogrulanmisMi(sinama),
    kurDahil,
    sonOrnekler: ornekler.slice(-8).reverse(),
    golgeZamani: sonGolge?.zaman ?? null,
  };
}

/* ────────────────────────── Kripto: bölgesel talep primi ────────────────────────── */

/**
 * Kriptonun kapandığı bir borsa yok; gölgenin karşılığı **bölgesel talep**.
 *
 * Aynı coin Coinbase'de (ağırlıkla ABD'li ve kurumsal alıcılar, USD) ve
 * Binance'te (küresel, perakende ağırlıklı, USDT) işlem görür. İki fiyat
 * arasındaki fark (Coinbase primi) olağan seviyesinin belirgin üstüne
 * çıktığında, ABD tarafında alış baskısı var demektir; altına indiğinde satış.
 *
 * Primin ham seviyesi değil, son 72 saatlik ortalamasından sapması (z-skor)
 * kullanılır: USDT'nin dolardan küçük sapmaları ve borsalar arası kalıcı fark
 * böylece elenir. Etkisi `UFUK` saat sonraki getiriyle ileriye dönük sınanır.
 */
export const PRIM_UFUK = 4;
const PRIM_PENCERE = 72;
export const PRIM_DOGRULAMA = { isabet: 0.56, ornek: 40, hataAzalmasi: 0.01 } as const;

export function primOlc(input: {
  binance: Candle[];
  coinbase: Candle[];
  golgeTicker: string;
  simdi?: number;
}): GolgeOlcum | null {
  const cb = new Map(input.coinbase.map((m) => [m.openTime, m.close]));
  const zaman: number[] = [];
  const prim: number[] = [];
  const fiyat: number[] = [];
  for (const m of input.binance) {
    const c = cb.get(m.openTime);
    if (!c || !(m.close > 0)) continue;
    zaman.push(m.closeTime);
    prim.push((c / m.close - 1) * 100);
    fiyat.push(m.close);
  }
  if (prim.length < PRIM_PENCERE + 60) return null;

  const z: number[] = [];
  for (let k = 0; k < prim.length; k++) {
    if (k < PRIM_PENCERE) {
      z.push(Number.NaN);
      continue;
    }
    const pencere = prim.slice(k - PRIM_PENCERE, k);
    const ort = pencere.reduce((a, b) => a + b, 0) / pencere.length;
    const sd = Math.sqrt(pencere.reduce((a, b) => a + (b - ort) ** 2, 0) / pencere.length);
    z.push(sd > 0 ? (prim[k] - ort) / sd : 0);
  }

  const hareketler: number[] = [];
  const hedefler: number[] = [];
  for (let k = PRIM_PENCERE; k + PRIM_UFUK < prim.length; k++) {
    if (!Number.isFinite(z[k])) continue;
    hareketler.push(z[k]);
    hedefler.push((fiyat[k + PRIM_UFUK] / fiyat[k] - 1) * 100);
  }
  if (hareketler.length < 40) return null;

  // Eşik: |z| ≥ 1 olan saatler "belirgin" sayılır.
  const sinama = ileriyeDonukSina(hareketler, hedefler, 1);
  const sonZ = z[z.length - 1];
  const simdi = input.simdi ?? Date.now();
  // Son ortak mum iki saatten eskiyse veri bayat: canlı değer verilmez.
  const taze = simdi - zaman[zaman.length - 1] < 2 * 3_600_000;

  return {
    tur: "prim",
    golgeTicker: input.golgeTicker,
    durum: "kapali",
    hareket: taze && Number.isFinite(sonZ) ? sonZ : null,
    beklenenBosluk: taze && Number.isFinite(sonZ) ? sinama.beta * sonZ : null,
    beta: sinama.beta,
    korelasyon: sinama.korelasyon,
    isabet: sinama.isabet,
    isabetOrnegi: sinama.isabetOrnegi,
    ornek: hareketler.length,
    hataAzalmasi: sinama.hataAzalmasi,
    dogrulandi: dogrulanmisMi(sinama, PRIM_DOGRULAMA),
    kurDahil: false,
    sonOrnekler: [],
    golgeZamani: zaman[zaman.length - 1] ?? null,
  };
}

/**
 * Gölgenin skora katkısı: yön (−1…+1) ve ağırlık. Doğrulanmamış ya da
 * belirgin olmayan gölge katkı vermez (null).
 *
 * Yön, beklenen hareketin oynaklığa oranıdır: yarım ATR'lik bir açılış
 * boşluğu tam güçte bir işarettir. Ağırlık isabetle büyür ve sınırlıdır;
 * gölge tek başına skoru ele geçirmemeli.
 */
export function golgeKatkisi(
  olcum: GolgeOlcum | null | undefined,
  atrYuzde: number,
): { direction: number; weight: number } | null {
  if (!olcum || !olcum.dogrulandi || olcum.durum !== "kapali" || olcum.beklenenBosluk === null) return null;
  const beklenen = olcum.beklenenBosluk;
  const esik = olcum.tur === "prim" ? 0.15 : ANLAMLI_HAREKET * Math.max(olcum.beta, 0.3);
  if (Math.abs(beklenen) < esik) return null;
  const olcek = Math.max(0.2, atrYuzde * 0.5);
  const direction = Math.max(-1, Math.min(1, beklenen / olcek));
  const taban = olcum.tur === "prim" ? PRIM_DOGRULAMA.isabet : DOGRULAMA.isabet;
  const weight = Math.min(2, 1 + (olcum.isabet - taban) * 10);
  return { direction, weight };
}
