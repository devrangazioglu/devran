/**
 * Analize verilen dış bağlam: karşılaştırma endeksi ve Gölge Piyasa ölçümü.
 *
 * Tarayıcı ve detay sayfası bağlamı **buradan** alır. İkisi ayrı ayrı
 * kurduğunda (biri endeksle, diğeri endekssiz) aynı varlık iki ekranda farklı
 * skor gösteriyordu; tek kaynak bunu yapısal olarak engeller.
 *
 * Üst zaman dilimi burada yok: motor onu eldeki mumlardan kendisi türetiyor
 * (bkz. `lib/analysis.ts`, HIGHER_TIMEFRAME).
 */

import type { AnalysisContext } from "../analysis";
import { borsa } from "./borsalar";
import { golgeOlcumuSinirli, golgeOnbellekten } from "./golge-kaynak";
import { alternatifOnbellekten, alternatifSinirli } from "./alternatif-kaynak";
import { getCandles } from "./provider";
import type { Candle, Instrument, Interval, MarketId } from "./types";

type Kiyas = { market: MarketId; symbol: string; ticker: string };

/**
 * Bir varlığın kıyaslanacağı endeks.
 *
 * Hisse kendi borsasının endeksiyle, alt coin Bitcoin'le kıyaslanır. Endeksin
 * kendisi, emtia ve döviz için anlamlı bir kıyas yoktur: altını S&P 500 ile
 * kıyaslamak "göreli güç" değil, iki ayrı piyasanın farkıdır.
 */
export function kiyasEndeksi(instrument: Instrument): Kiyas | null {
  if (instrument.kind === "hisse") {
    const tanim = borsa(instrument.market);
    return tanim
      ? { market: instrument.market, symbol: tanim.endeks.symbol, ticker: tanim.endeks.ticker }
      : null;
  }
  if (instrument.kind === "kripto" && instrument.symbol !== "BTCUSDT") {
    return { market: "kripto", symbol: "BTCUSDT", ticker: "BTC" };
  }
  return null;
}

/**
 * Kısa ömürlü bellek: bir taramada onlarca hisse aynı endeksi ister.
 * Söz saklanır, böylece eşzamanlı istekler tek bir çağrıyı paylaşır.
 */
const TTL_MS = 60_000;
const bellek = new Map<string, { expires: number; mumlar: Promise<Candle[] | null> }>();

function endeksMumlari(kiyas: Kiyas, interval: Interval): Promise<Candle[] | null> {
  const anahtar = `${kiyas.market}:${kiyas.symbol}:${interval}`;
  const kayit = bellek.get(anahtar);
  if (kayit && kayit.expires > Date.now()) return kayit.mumlar;

  const mumlar = getCandles(kiyas.market, kiyas.symbol, interval, 300)
    .then((sonuc) => sonuc.candles)
    // Endeks alınamazsa analiz endekssiz yapılır: göreli güç bir ek bilgidir,
    // eksikliği analizin tamamını düşürmemeli.
    .catch(() => null);
  bellek.set(anahtar, { expires: Date.now() + TTL_MS, mumlar });
  return mumlar;
}

/** Testler için. */
export function baglamBellegiTemizle(): void {
  bellek.clear();
}

/**
 * `golge` (Gölge Piyasa ve alternatif veri): "tam" ölçümü gerekirse ağdan yapar (detay sayfası, sinyal
 * günlüğü); "onbellek" yalnızca hazır ölçümü kullanır (toplu tarama).
 */
export async function analizBaglami(
  instrument: Instrument,
  interval: Interval,
  secenek: { golge?: "tam" | "onbellek" } = {},
): Promise<AnalysisContext> {
  const kiyas = kiyasEndeksi(instrument);
  // Endeks ve gölge birbirinden bağımsız; aynı anda istenir.
  const onbellek = secenek.golge === "onbellek";
  const [mumlar, golge, alternatif] = await Promise.all([
    kiyas ? endeksMumlari(kiyas, interval) : Promise.resolve(null),
    onbellek ? golgeOnbellekten(instrument) : golgeOlcumuSinirli(instrument),
    onbellek ? alternatifOnbellekten(instrument) : alternatifSinirli(instrument),
  ]);
  const baglam: AnalysisContext = {};
  if (kiyas && mumlar) baglam.benchmark = { ticker: kiyas.ticker, candles: mumlar };
  if (golge) baglam.golge = golge;
  if (alternatif.length > 0) baglam.alternatif = alternatif;
  return baglam;
}
