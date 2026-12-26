/**
 * Para birimi lensi: aynı varlığa farklı "ölçü birimleriyle" bakmak.
 *
 * Bir hisse kendi para biriminde yükselirken o para birimi değer kaybediyorsa
 * yatırımcı aslında kazanmıyor olabilir. Japon hissesi yen bazında rekor
 * kırarken dolar bazında yerinde sayabilir; bir alt coin dolar bazında
 * yükselirken Bitcoin'in gerisinde kalabilir. Fiyat grafiği tek bir birimde
 * çizildiği için bu, göz ardı edilen en yaygın yanılgıdır.
 *
 * Lens, mumları bir "bölen" serisine (kur, altın, Bitcoin) bölerek yeni bir
 * mum dizisi üretir ve aynı motoru onun üzerinde çalıştırır. Hesap yeni bir
 * yöntem değildir; aynı skor, başka bir cetvelle.
 */

import type { Candle } from "./markets/types";

export type LensBirimi = "yerel" | "USD" | "XAU" | "BTC";

export type LensSatiri = {
  birim: LensBirimi;
  /** Gösterilecek etiket ("JPY", "USD", "Altın", "BTC"). */
  etiket: string;
  skor: number;
  sinyal: string;
  /** Yaklaşık son 3 ay (63 işlem günü) getirisi, %. */
  getiri3a: number | null;
  /** Yaklaşık son 1 yıl getirisi, %; veri yetmiyorsa null. */
  getiri1y: number | null;
};

/** Bölen serisi bu kadar eskiyse o mum için kullanılmaz. */
const EN_ESKI_MS = 6 * 86_400_000;

/**
 * Her mumu, kapanış anında bilinen son bölen değerine böler. Bölen
 * bulunamayan mumlar atlanır. Mumlar açılış zamanına göre sıralı olmalı.
 */
export function birimeCevir(mumlar: Candle[], bolen: Candle[]): Candle[] {
  const out: Candle[] = [];
  let j = 0;
  for (const m of mumlar) {
    while (j + 1 < bolen.length && bolen[j + 1].closeTime <= m.closeTime) j++;
    const b = bolen[j];
    if (!b || b.closeTime > m.closeTime || m.closeTime - b.closeTime > EN_ESKI_MS || !(b.close > 0)) continue;
    // Kur "1 USD kaç yerel birim"; altın ve BTC dolar fiyatı. Üçünde de
    // yeni birimdeki fiyat, eski fiyatın bölene oranıdır.
    const k = b.close;
    out.push({
      ...m,
      open: m.open / k,
      high: m.high / k,
      low: m.low / k,
      close: m.close / k,
    });
  }
  return out;
}

/** Son `n` mumdaki getiri (%). */
export function getiri(mumlar: Candle[], n: number): number | null {
  if (mumlar.length <= n) return null;
  const son = mumlar[mumlar.length - 1].close;
  const ilk = mumlar[mumlar.length - 1 - n].close;
  return ilk > 0 ? (son / ilk - 1) * 100 : null;
}
