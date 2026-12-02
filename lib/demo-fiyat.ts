/**
 * Demo işlem için güncel fiyat ve dolar kuru.
 *
 * Fiyat yeni bir veri isteği açmak yerine sitenin zaten paylaştığı
 * önbelleklerden okunur (piyasa listeleri, mum serileri). Böylece portföy
 * değerlemesi ücretsiz veri kotasını tüketmez; karşılığında kripto dışı
 * fiyatlar birkaç dakika gecikmeli olabilir.
 */

import { fetchMarkets as fetchCryptoMarkets } from "./binance";
import { varlikPeriyotlari, enYakinPeriyot } from "./markets/anlik";
import { fetchFxQuotes } from "./markets/frankfurter";
import { getCandles, getInstrument, getQuotes, normalizeSymbol } from "./markets/provider";
import { demoEnabled, marketAktif, parseInstrumentId } from "./markets/types";
import type { FiyatBilgisi } from "./demo-islem";
import { DemoHatasi } from "./demo-islem";

/** Sabit kurlu para birimleri (1 USD = x). */
const SABIT_KUR: Record<string, number> = {
  USD: 1,
  // Kripto pariteleri USDT ile fiyatlanır; demoda 1 USDT = 1 $ alınır.
  USDT: 1,
  USDC: 1,
  SAR: 3.75,
};

const kurOnbellegi = new Map<string, { kur: number; biter: number }>();
const KUR_TTL = 60 * 60_000;

/** 1 birim `para`nın dolar karşılığı; bulunamazsa null. */
export async function dolarKuru(para: string): Promise<number | null> {
  const ust = para.toUpperCase();
  // Londra borsası peni (GBX) ile fiyatlanır: 100 GBX = 1 GBP.
  if (ust === "GBX" || para === "GBp") {
    const gbp = await dolarKuru("GBP");
    return gbp === null ? null : gbp / 100;
  }
  if (SABIT_KUR[ust]) return 1 / SABIT_KUR[ust];

  const kayit = kurOnbellegi.get(ust);
  if (kayit && kayit.biter > Date.now()) return kayit.kur;

  const [kotasyon] = await fetchFxQuotes([`USD${ust}=X`]).catch(() => []);
  if (!kotasyon || !(kotasyon.price > 0)) return kayit?.kur ?? null;
  const kur = 1 / kotasyon.price;
  kurOnbellegi.set(ust, { kur, biter: Date.now() + KUR_TTL });
  return kur;
}

/** Yerel fiyat: kripto toplu listeden, diğerleri piyasa listesinden ya da mumdan. */
async function yerelFiyat(market: string, symbol: string): Promise<{ fiyat: number; para?: string } | null> {
  if (market === "kripto") {
    const { tickers, source } = await fetchCryptoMarkets("USDT");
    // Sentetik veriyle işlem yapılmaz (yalnızca yerel geliştirmede, DEMO_DATA=1).
    if (source !== "canli" && !demoEnabled()) return null;
    const t = tickers.find((x) => x.symbol === symbol);
    return t && t.lastPrice > 0 ? { fiyat: t.lastPrice } : null;
  }

  const m = market as Parameters<typeof getQuotes>[0];
  try {
    const liste = await getQuotes(m, 60);
    if (liste.source === "canli" || demoEnabled()) {
      const q = liste.quotes.find((x) => x.symbol === symbol);
      if (q && q.price > 0) return { fiyat: q.price, para: q.currency };
    }
  } catch {
    // Liste alınamazsa mumdan denenir.
  }

  const periyot = enYakinPeriyot(varlikPeriyotlari(m, symbol), "15m");
  const set = await getCandles(m, symbol, periyot, 2);
  if (set.source !== "canli" && !demoEnabled()) return null;
  const son = set.candles[set.candles.length - 1];
  return son && son.close > 0 ? { fiyat: son.close, para: set.instrument.currency } : null;
}

const fiyatOnbellegi = new Map<string, { bilgi: FiyatBilgisi; biter: number }>();
const FIYAT_TTL = 20_000;

/**
 * Varlığın güncel fiyatı ve kuru. İşlem yapılamayacak durumda
 * (geçersiz kimlik, kapalı piyasa, fiyat ya da kur yok) `DemoHatasi` atar.
 */
export async function demoFiyati(id: string): Promise<FiyatBilgisi> {
  const cozum = parseInstrumentId(id);
  const symbol = cozum ? normalizeSymbol(cozum.market, cozum.symbol) : null;
  if (!cozum || !symbol) throw new DemoHatasi("Geçersiz varlık.", "varlik");
  if (!marketAktif(cozum.market)) throw new DemoHatasi("Bu piyasa şu anda kapalı.", "varlik");
  const kimlik = `${cozum.market}:${symbol}`;

  const kayit = fiyatOnbellegi.get(kimlik);
  if (kayit && kayit.biter > Date.now()) return kayit.bilgi;

  const [enstruman, yerel] = await Promise.all([
    getInstrument(cozum.market, symbol),
    yerelFiyat(cozum.market, symbol).catch(() => null),
  ]);
  if (!yerel) {
    throw new DemoHatasi("Bu varlığın güncel fiyatı şu anda alınamadı; birazdan yeniden deneyin.", "fiyat");
  }
  const para = yerel.para || enstruman.currency;
  const kur = await dolarKuru(para);
  if (kur === null) {
    throw new DemoHatasi(`${para} için dolar kuru bulunamadı; bu varlıkla demo işlem yapılamıyor.`, "kur");
  }

  const bilgi: FiyatBilgisi = {
    id: kimlik,
    ticker: enstruman.ticker,
    ad: enstruman.name,
    para,
    fiyat: yerel.fiyat,
    kur,
    zaman: Date.now(),
  };
  fiyatOnbellegi.set(kimlik, { bilgi, biter: Date.now() + FIYAT_TTL });
  if (fiyatOnbellegi.size > 500) {
    for (const [k, v] of fiyatOnbellegi) if (v.biter < Date.now()) fiyatOnbellegi.delete(k);
  }
  return bilgi;
}

/** Birden çok varlığın fiyatı; alınamayanlar eşlemde yer almaz. */
export async function demoFiyatlari(ids: string[]): Promise<Map<string, FiyatBilgisi>> {
  const sonuc = new Map<string, FiyatBilgisi>();
  const kuyruk = [...new Set(ids)];
  await Promise.all(
    Array.from({ length: Math.min(4, kuyruk.length) }, async () => {
      for (let id = kuyruk.shift(); id; id = kuyruk.shift()) {
        try {
          const f = await demoFiyati(id);
          sonuc.set(id, f);
        } catch {
          // Değerlemede maliyet kullanılır.
        }
      }
    }),
  );
  return sonuc;
}
