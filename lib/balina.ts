/**
 * Balina hareketleri ve büyük olaylar.
 *
 * "Balina" burada büyük oyuncunun piyasaya iz bıraktığı mumdur: hacmi son
 * 20 mumun ortalamasının birkaç katı olan mum. Hangi tarafın baskın olduğu:
 *
 *   • Kriptoda Binance her mum için piyasa emriyle **alan** tarafın hacmini
 *     verir (taker alım hacmi). Alım payı %50'nin belirgin üstündeyse büyük
 *     hacmi alıcılar sürüklemiştir.
 *   • Hisse, emtia ve dövizde bu ayrım yayımlanmaz; mumun gövdesi (kapanışın
 *     aralık içindeki yeri) yön olarak kullanılır.
 *
 * Son mumlardaki balina mumlarının yönü, hacim büyüklüğü ve yakınlığıyla
 * tartılıp tek bir "balina akışı" sayısına (-1 satış … +1 alış) indirgenir;
 * analiz motoru bunu bir gösterge olarak skora katar (bkz. analysis.ts).
 *
 * Büyük olaylar ise listedir: olağandışı hacim, sert hareket (son dönemin
 * oynaklığına göre) ve fiyat boşluğu. Skoru doğrudan değiştirmez; yorumda
 * ve arayüzde bağlam olarak gösterilir.
 */

import type { Candle } from "./markets/types";

/** Hacim ortalamanın bu katına ulaşırsa mum "balina mumu" sayılır. */
export const BALINA_ESIGI = 2.2;
/** Hacim ortalamasının penceresi. */
const ORTALAMA = 20;
/** Akışın hesaplandığı son mum sayısı. */
export const AKIS_PENCERESI = 30;

const sinirla = (x: number, alt = -1, ust = 1) => Math.max(alt, Math.min(ust, x));

/** Mumun yönü (-1 satış … +1 alış). */
export function mumYonu(c: Candle): number {
  const aralik = c.high - c.low;
  const govde = aralik > 0 ? (c.close - c.open) / aralik : 0;
  if (typeof c.takerBuy === "number" && c.volume > 0) {
    // Taker alım payı çoğunlukla %45–55 arasında gezer; %60 güçlü alım
    // demektir. Pay ±%17'lik sapmayla tam ölçeğe çekilir, gövdeyle harmanlanır.
    const pay = sinirla(((c.takerBuy / c.volume) - 0.5) * 6);
    return sinirla(0.65 * pay + 0.35 * govde);
  }
  return sinirla(govde);
}

export type BalinaMumu = {
  /** Mumun dizideki sırası. */
  index: number;
  zaman: number;
  /** Hacmin ortalamaya oranı. */
  oran: number;
  /** -1 satış … +1 alış. */
  yon: number;
  /** Mumun fiyat değişimi (%). */
  degisim: number;
  /** Yön taker verisinden mi geldi (kripto)? */
  takerli: boolean;
};

export type BalinaAkisi = {
  /** -1 (balinalar satıyor) … +1 (alıyor). */
  akis: number;
  /** Penceredeki balina mumu sayısı. */
  adet: number;
  alici: number;
  satici: number;
  /** En yeni başta. */
  mumlar: BalinaMumu[];
  pencere: number;
};

/** `bitis` mumunda (dahil) biten penceredeki balina mumları. */
export function balinaMumlari(candles: Candle[], bitis = candles.length - 1, pencere = AKIS_PENCERESI): BalinaMumu[] {
  const out: BalinaMumu[] = [];
  const bas = Math.max(ORTALAMA, bitis - pencere + 1);
  for (let k = bas; k <= bitis; k++) {
    let toplam = 0;
    for (let j = k - ORTALAMA; j < k; j++) toplam += candles[j].volume;
    const ortalama = toplam / ORTALAMA;
    if (!(ortalama > 0)) continue;
    const oran = candles[k].volume / ortalama;
    if (oran < BALINA_ESIGI) continue;
    const c = candles[k];
    const onceki = candles[k - 1]?.close ?? c.open;
    out.push({
      index: k,
      zaman: c.openTime,
      oran,
      yon: mumYonu(c),
      degisim: onceki > 0 ? ((c.close - onceki) / onceki) * 100 : 0,
      takerli: typeof c.takerBuy === "number",
    });
  }
  return out.reverse();
}

/**
 * Balina akışı: yön × (fazla hacim) × yakınlık ağırlıklı ortalama.
 * Hacim verisi yoksa ya da yetersizse null.
 */
export function balinaAkisi(candles: Candle[], i = candles.length - 1, pencere = AKIS_PENCERESI): BalinaAkisi | null {
  if (i < ORTALAMA + 5) return null;
  if (!candles.slice(Math.max(0, i - 40), i + 1).some((c) => c.volume > 0)) return null;
  const mumlar = balinaMumlari(candles, i, pencere);
  let pay = 0;
  let payda = 0;
  let alici = 0;
  let satici = 0;
  for (const m of mumlar) {
    // Yakın mum daha ağır basar: pencerenin başı 0,4, son mum 1.
    const yakinlik = 0.4 + 0.6 * (1 - (i - m.index) / pencere);
    // Fazla hacim azalan getiriyle: 10× hacim 3× hacmin üç katı değil.
    const buyukluk = Math.log2(m.oran);
    pay += m.yon * buyukluk * yakinlik;
    payda += buyukluk * yakinlik;
    if (m.yon > 0.1) alici++;
    else if (m.yon < -0.1) satici++;
  }
  return {
    akis: payda > 0 ? sinirla(pay / payda) : 0,
    adet: mumlar.length,
    alici,
    satici,
    mumlar,
    pencere,
  };
}

/* ────────────────────────── Büyük olaylar ────────────────────────── */

export type OlayTuru = "hacim" | "sert-yukselis" | "sert-dusus" | "bosluk-yukari" | "bosluk-asagi";

export type BuyukOlay = {
  tur: OlayTuru;
  zaman: number;
  /** Mumun değişimi (%) — boşlukta açılış boşluğu. */
  degisim: number;
  /** Hacmin ortalamaya oranı. */
  hacimOrani: number | null;
  /** Hareketin son dönem oynaklığına oranı (σ). */
  sigma: number | null;
};

/**
 * Son `son` mumdaki büyük olaylar, en yenisi başta. Aynı mumda birden çok
 * olay varsa en anlamlısı (sert hareket > boşluk > hacim) yazılır.
 */
export function buyukOlaylar(candles: Candle[], son = 120, enFazla = 8): BuyukOlay[] {
  const out: BuyukOlay[] = [];
  const getiriler = candles.map((c, k) => (k > 0 && candles[k - 1].close > 0 ? c.close / candles[k - 1].close - 1 : 0));
  const bas = Math.max(61, candles.length - son);
  for (let k = bas; k < candles.length; k++) {
    const c = candles[k];
    const onceki = candles[k - 1];
    // Son 60 mumun oynaklığı (bu mum hariç).
    const dilim = getiriler.slice(k - 60, k);
    const ort = dilim.reduce((a, b) => a + b, 0) / dilim.length;
    const sapma = Math.sqrt(dilim.reduce((a, b) => a + (b - ort) ** 2, 0) / dilim.length);
    let hacimOrani: number | null = null;
    if (k >= ORTALAMA) {
      let t = 0;
      for (let j = k - ORTALAMA; j < k; j++) t += candles[j].volume;
      hacimOrani = t > 0 ? c.volume / (t / ORTALAMA) : null;
    }
    const getiri = getiriler[k];
    const sigma = sapma > 0 ? getiri / sapma : null;
    const bosluk = onceki.close > 0 ? c.open / onceki.close - 1 : 0;
    const boslukSigma = sapma > 0 ? bosluk / sapma : 0;

    let tur: OlayTuru | null = null;
    if (sigma !== null && Math.abs(sigma) >= 3 && Math.abs(getiri) >= 0.015) {
      tur = getiri > 0 ? "sert-yukselis" : "sert-dusus";
    } else if (Math.abs(boslukSigma) >= 2 && Math.abs(bosluk) >= 0.01) {
      tur = bosluk > 0 ? "bosluk-yukari" : "bosluk-asagi";
    } else if (hacimOrani !== null && hacimOrani >= 3) {
      tur = "hacim";
    }
    if (!tur) continue;
    out.push({
      tur,
      zaman: c.openTime,
      degisim: (tur.startsWith("bosluk") ? bosluk : getiri) * 100,
      hacimOrani,
      sigma,
    });
  }
  return out.reverse().slice(0, enFazla);
}
