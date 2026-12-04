/**
 * Alternatif veri sinyalleri — fiyat grafiğinin dışından gelen, ama her biri
 * kendi geçmişinde sınanan işaretler. Gölge Piyasa'nın (lib/golge.ts)
 * kardeşleri; aynı dürüstlük kuralıyla çalışırlar: ilişki ileriye dönük
 * ölçülür, yalnızca doğrulanırsa skora girer, doğrulanmazsa yalnızca gösterilir.
 *
 *   1. Öncü Radar (kripto) — alt coinler Bitcoin'i çoğu zaman birkaç saat
 *      geriden izler. Bitcoin'in son 3 saatlik hareketinin coinin sonraki 3
 *      saatine ne kadar taşındığı ölçülür.
 *   2. Öncü Radar (tedarik zinciri) — Asya ve Avrupa'daki tedarikçiler,
 *      ABD'deki büyük müşterilerinin haberini ertesi gün fiyatlar: Nvidia'nın
 *      New York seansı, TSMC'nin ve SK hynix'in ertesi gününe sızar.
 *   3. Dikkat Endeksi — bir varlığın Wikipedia sayfasının okunma sayısı.
 *      Perakende ilgisinin (FOMO ya da panik) ölçülebilir, ücretsiz ve
 *      geriye dönük izi. İlginin ani sıçraması bazı varlıklarda tepeye,
 *      bazılarında trendin başına denk gelir; yönü her varlıkta ayrı ölçülür.
 *
 * Saf fonksiyonlar; veri `lib/markets/alternatif-kaynak.ts`'ten gelir.
 */

import { dogrulanmisMi, ileriyeDonukSina, mumGunu, seansAcikMi, type Seans, type Sinama } from "./golge";
import type { Candle, Interval } from "./markets/types";

export type AltTur = "oncu-kripto" | "oncu-hisse" | "dikkat" | "kaldirac";

export type AltSinyal = {
  tur: AltTur;
  /** Öncü varlığın kısa adı ya da Wikipedia sayfası. */
  kaynak: string;
  /**
   * Şu anki okuma: öncünün son hareketi / öncünün seans getirisi (%),
   * dikkatte ilginin olağan seviyeye oranı (kat).
   */
  okuma: number | null;
  /** Ufuk boyunca beklenen getiri (%); okuma yoksa ya da seans açıksa null. */
  beklenen: number | null;
  /** Ufkun çeviri anahtarı. */
  ufukKey: "alt.horizon.3h" | "alt.horizon.1d" | "alt.horizon.3d" | "alt.horizon.10d";
  beta: number;
  korelasyon: number;
  isabet: number;
  isabetOrnegi: number;
  ornek: number;
  hataAzalmasi: number;
  dogrulandi: boolean;
};

type Esikler = { isabet: number; ornek: number; hataAzalmasi: number };

const KRIPTO_ESIK: Esikler = { isabet: 0.56, ornek: 40, hataAzalmasi: 0.01 };
const HISSE_ESIK: Esikler = { isabet: 0.58, ornek: 30, hataAzalmasi: 0.02 };
const DIKKAT_ESIK: Esikler = { isabet: 0.6, ornek: 20, hataAzalmasi: 0.02 };
const KALDIRAC_ESIK: Esikler = { isabet: 0.57, ornek: 30, hataAzalmasi: 0.01 };

function sonuc(
  tur: AltTur,
  kaynak: string,
  ufukKey: AltSinyal["ufukKey"],
  s: Sinama,
  ornek: number,
  okuma: number | null,
  beklenen: number | null,
  esik: Esikler,
  tersSerbest = false,
): AltSinyal {
  return {
    tur,
    kaynak,
    okuma,
    beklenen,
    ufukKey,
    beta: s.beta,
    korelasyon: s.korelasyon,
    isabet: s.isabet,
    isabetOrnegi: s.isabetOrnegi,
    ornek,
    hataAzalmasi: s.hataAzalmasi,
    dogrulandi: dogrulanmisMi(s, esik, tersSerbest),
  };
}

/* ────────────────────────── 1. Öncü Radar: kripto ────────────────────────── */

/** Yetişme boşluğunun ölçüldüğü ve tahmin edildiği süre (saat). */
const KRIPTO_PENCERE = 3;
const KRIPTO_UFUK = 3;
/** Sınamanın başladığı mum (ısınma). */
const KRIPTO_BETA = 72;

export function oncuKripto(input: {
  lider: Candle[];
  takipci: Candle[];
  liderTicker: string;
  simdi?: number;
}): AltSinyal | null {
  const liderMap = new Map(input.lider.map((m) => [m.openTime, m.close]));
  const L: number[] = [];
  const F: number[] = [];
  const zaman: number[] = [];
  for (const m of input.takipci) {
    const l = liderMap.get(m.openTime);
    if (!l || !(m.close > 0)) continue;
    L.push(l);
    F.push(m.close);
    zaman.push(m.closeTime);
  }
  const n = L.length;
  if (n < KRIPTO_BETA + 80) return null;

  // Okuma: Bitcoin'in son 3 saatteki hareketi. Coin onu geriden izliyorsa
  // bu hareket coinin sonraki saatlerine taşınır; izlemiyorsa sınamada
  // ilişki çıkmaz ve sinyal doğrulanmaz.
  const bosluk = (t: number) => (L[t] / L[t - KRIPTO_PENCERE] - 1) * 100;

  const x: number[] = [];
  const y: number[] = [];
  for (let t = KRIPTO_BETA; t + KRIPTO_UFUK < n; t++) {
    x.push(bosluk(t));
    y.push((F[t + KRIPTO_UFUK] / F[t] - 1) * 100);
  }
  const s = ileriyeDonukSina(x, y, 0.3);
  const simdi = input.simdi ?? Date.now();
  const taze = simdi - zaman[n - 1] < 2 * 3_600_000;
  const okuma = taze ? bosluk(n - 1) : null;
  return sonuc(
    "oncu-kripto",
    input.liderTicker,
    "alt.horizon.3h",
    s,
    x.length,
    okuma,
    okuma === null ? null : s.beta * okuma,
    KRIPTO_ESIK,
  );
}

/* ────────────────────────── 2. Öncü Radar: tedarik zinciri ────────────────────────── */

function gunAnahtari(m: Candle, tz: string): string {
  const g = mumGunu(m, tz);
  return `${g.y}-${g.m}-${g.d}`;
}

/**
 * Takipçinin (Asya/Avrupa hissesi) ertesi seans getirisi, öncünün (ABD
 * hissesi) aynı takvim günündeki seans içi getirisiyle (açılış → kapanış)
 * sınanır. ABD seansı Asya kapandıktan sonra açılır; Avrupa'yla birkaç saat
 * çakışır, çakışan kısmın zaten fiyatlanmış olması sınamada beta'yı küçültür.
 */
export function oncuHisse(input: {
  takipci: Candle[];
  takipciSeans: Seans;
  lider: Candle[];
  liderSeans: Seans;
  liderTicker: string;
  simdi?: number;
}): AltSinyal | null {
  const { takipci, takipciSeans, lider, liderSeans } = input;
  const liderGun = new Map<string, Candle>();
  for (const m of lider) liderGun.set(gunAnahtari(m, liderSeans.tz), m);

  const x: number[] = [];
  const y: number[] = [];
  for (let k = 0; k + 1 < takipci.length; k++) {
    const l = liderGun.get(gunAnahtari(takipci[k], takipciSeans.tz));
    if (!l || !(l.open > 0) || !(takipci[k].close > 0)) continue;
    const hareket = (l.close / l.open - 1) * 100;
    const getiri = (takipci[k + 1].close / takipci[k].close - 1) * 100;
    if (Math.abs(hareket) > 25 || Math.abs(getiri) > 25) continue;
    x.push(hareket);
    y.push(getiri);
  }
  if (x.length < 40) return null;
  const s = ileriyeDonukSina(x, y, 0.5);

  const simdi = input.simdi ?? Date.now();
  const son = takipci[takipci.length - 1];
  const l = liderGun.get(gunAnahtari(son, takipciSeans.tz));
  const acik = seansAcikMi(takipciSeans, simdi);
  const okuma = !acik && l && l.open > 0 ? (l.close / l.open - 1) * 100 : null;
  return sonuc(
    "oncu-hisse",
    input.liderTicker,
    "alt.horizon.1d",
    s,
    x.length,
    okuma,
    okuma === null ? null : s.beta * okuma,
    HISSE_ESIK,
  );
}

/* ────────────────────────── 3. Dikkat Endeksi ────────────────────────── */

export const DIKKAT_UFUK = 10;
/** Örtüşen ufuklar örnekleri birbirine bağımlı kılar; her 3 mumda bir örnek alınır. */
const DIKKAT_ADIM = 3;

/** YYYY-AA-GG → gün sayısı (UTC). */
function gunNo(tarih: string): number {
  return Math.floor(Date.parse(`${tarih}T00:00:00Z`) / 86_400_000);
}

function medyan(dizi: number[]): number {
  const s = [...dizi].sort((a, b) => a - b);
  const o = s.length >> 1;
  return s.length % 2 ? s[o] : (s[o - 1] + s[o]) / 2;
}

/**
 * Bir gündeki ilgi: önceki 7 günün ortalama okunmasının, ondan önceki 90
 * günün medyanına oranı (logaritmik). O günün kendi sayısı kullanılmaz:
 * günlük sayılar ancak ertesi gün yayımlanır, kullanmak geleceğe bakmak olurdu.
 */
export function ilgiOrani(gunluk: Map<number, number>, gun: number): number | null {
  const yakin: number[] = [];
  for (let d = gun - 7; d < gun; d++) {
    const v = gunluk.get(d);
    if (v !== undefined) yakin.push(v);
  }
  const taban: number[] = [];
  for (let d = gun - 97; d < gun - 7; d++) {
    const v = gunluk.get(d);
    if (v !== undefined) taban.push(v);
  }
  if (yakin.length < 5 || taban.length < 60) return null;
  const ort = yakin.reduce((a, b) => a + b, 0) / yakin.length;
  const med = medyan(taban);
  return ort > 0 && med > 0 ? Math.log(ort / med) : null;
}

export function dikkatOlc(input: {
  goruntulenme: { tarih: string; sayi: number }[];
  mumlar: Candle[];
  /** Mumun takvim gününü bulmak için borsanın saat dilimi. */
  tz: string;
  sayfa: string;
}): AltSinyal | null {
  const gunluk = new Map(input.goruntulenme.map((g) => [gunNo(g.tarih), g.sayi]));
  const { mumlar } = input;
  const gunler = mumlar.map((m) => {
    const g = mumGunu(m, input.tz);
    return Math.floor(Date.UTC(g.y, g.m - 1, g.d) / 86_400_000);
  });

  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i + DIKKAT_UFUK < mumlar.length; i += DIKKAT_ADIM) {
    const a = ilgiOrani(gunluk, gunler[i]);
    if (a === null || !(mumlar[i].close > 0)) continue;
    x.push(a);
    y.push((mumlar[i + DIKKAT_UFUK].close / mumlar[i].close - 1) * 100);
  }
  if (x.length < 30) return null;
  // İlginin etkisi iki yönlü olabilir (aşırı ilgi → tepe ya da → trend başı).
  const s = ileriyeDonukSina(x, y, 0.25, true);
  const son = ilgiOrani(gunluk, gunler[gunler.length - 1] + 1);
  return sonuc(
    "dikkat",
    input.sayfa,
    "alt.horizon.10d",
    s,
    x.length,
    son === null ? null : Math.exp(son),
    son === null ? null : s.beta * son,
    DIKKAT_ESIK,
    true,
  );
}

/* ────────────────────────── 4. Kaldıraç Kalabalığı (kripto vadeli) ────────────────────────── */

export const KALDIRAC_UFUK = 3;
const KALDIRAC_PENCERE = 30;

/**
 * Vadeli işlemlerde fonlama oranı, kaldıraçlı alıcıların (pozitif) ya da
 * satıcıların (negatif) açığa satıştan ne kadar fazla ödemeye razı olduğunu
 * gösterir. Fonlama olağanın çok üstündeyse herkes aynı taraftadır; zorla
 * kapanan pozisyonlar ters yönde sert hareket yaratabilir. Küçük coinlerde bu
 * etki çoğu zaman grafikteki her göstergeden güçlüdür.
 *
 * Günlük ortalama fonlamanın son 30 güne göre z-skoru, sonraki 3 günün
 * getirisiyle ileriye dönük sınanır. Yön her coinde ayrı ölçülür (bazı
 * coinlerde yüksek fonlama tepeye, bazılarında süren yükselişe işaret eder).
 */
export function kaldiracOlc(input: {
  fonlama: { zaman: number; oran: number }[];
  gunluk: Candle[];
}): AltSinyal | null {
  const { gunluk } = input;
  const fon = [...input.fonlama].sort((a, b) => a.zaman - b.zaman);
  const gunlukFon: (number | null)[] = [];
  let j = 0;
  for (const m of gunluk) {
    while (j < fon.length && fon[j].zaman < m.openTime) j++;
    let toplam = 0;
    let adet = 0;
    let k = j;
    while (k < fon.length && fon[k].zaman <= m.closeTime) {
      toplam += fon[k].oran;
      adet++;
      k++;
    }
    gunlukFon.push(adet > 0 ? toplam / adet : null);
  }
  const z = (i: number): number | null => {
    const f = gunlukFon[i];
    if (f === null || i < KALDIRAC_PENCERE) return null;
    const gecmis = gunlukFon.slice(i - KALDIRAC_PENCERE, i).filter((v): v is number => v !== null);
    if (gecmis.length < 20) return null;
    const ort = gecmis.reduce((a, b) => a + b, 0) / gecmis.length;
    const sd = Math.sqrt(gecmis.reduce((a, b) => a + (b - ort) ** 2, 0) / gecmis.length);
    // Uç değerler kırpılır: tek bir olağanüstü gün eğimi bütünüyle belirlemesin.
    return sd > 0 ? Math.max(-4, Math.min(4, (f - ort) / sd)) : 0;
  };

  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i + KALDIRAC_UFUK < gunluk.length; i++) {
    const zi = z(i);
    if (zi === null || !(gunluk[i].close > 0)) continue;
    x.push(zi);
    y.push((gunluk[i + KALDIRAC_UFUK].close / gunluk[i].close - 1) * 100);
  }
  if (x.length < 40) return null;
  const s = ileriyeDonukSina(x, y, 1, true);
  const son = z(gunluk.length - 1);
  return sonuc(
    "kaldirac",
    "Binance Futures",
    "alt.horizon.3d",
    s,
    x.length,
    son,
    son === null ? null : s.beta * son,
    KALDIRAC_ESIK,
    true,
  );
}

/* ────────────────────────── Skora katkı ────────────────────────── */

const ARALIK: Record<AltTur, Interval[]> = {
  "oncu-kripto": ["1m", "5m", "15m", "30m", "1h", "4h"],
  "oncu-hisse": ["15m", "1h", "4h", "1d"],
  dikkat: ["4h", "1d", "1w"],
  kaldirac: ["1h", "4h", "1d"],
};

/**
 * Sinyalin skora katkısı; doğrulanmamış, bu periyoda uymayan ya da
 * belirgin olmayan sinyal katkı vermez (null).
 */
export function altKatkisi(
  s: AltSinyal,
  interval: Interval,
  atrYuzde: number,
): { direction: number; weight: number } | null {
  if (!s.dogrulandi || s.beklenen === null || !ARALIK[s.tur].includes(interval)) return null;
  const uzun = s.tur === "dikkat" || s.tur === "kaldirac";
  if (Math.abs(s.beklenen) < (uzun ? 0.5 : 0.15)) return null;
  const olcek = uzun ? Math.max(1, atrYuzde * 1.5) : Math.max(0.3, atrYuzde * 0.5);
  const direction = Math.max(-1, Math.min(1, s.beklenen / olcek));
  const taban =
    s.tur === "oncu-kripto"
      ? KRIPTO_ESIK.isabet
      : s.tur === "oncu-hisse"
        ? HISSE_ESIK.isabet
        : s.tur === "kaldirac"
          ? KALDIRAC_ESIK.isabet
          : DIKKAT_ESIK.isabet;
  const weight = Math.min(1.5, 0.8 + (s.isabet - taban) * 10);
  return { direction, weight };
}
