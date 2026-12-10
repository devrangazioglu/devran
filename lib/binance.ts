/**
 * Kripto piyasası veri istemcisi (Binance genel/public REST uç noktaları).
 *
 * API anahtarı gerektirmez; yalnızca herkese açık piyasa verisi okunur.
 * Ortak tipler `lib/markets/types.ts` içinde tanımlıdır — bu dosya yalnızca
 * kripto piyasasının sağlayıcı ayrıntılarını bilir.
 */

import { paylasilanBayatOku, paylasilanOku, paylasilanYaz } from "./markets/cache-store";
import {
  demoEnabled,
  intervalMinutes,
  MarketDataError,
  type Candle,
  type DataSource,
  type Interval,
} from "./markets/types";

export { INTERVALS, isInterval, MarketDataError as BinanceError } from "./markets/types";
export type { Candle, DataSource, Interval } from "./markets/types";

export type Ticker = {
  symbol: string;
  base: string;
  quote: string;
  lastPrice: number;
  priceChange: number;
  priceChangePercent: number;
  highPrice: number;
  lowPrice: number;
  volume: number;
  quoteVolume: number;
  trades: number;
  /**
   * Fiyatı bir paraya sabitlenmiş coin (stablecoin). Piyasa listesinde ve
   * taramada gösterilmez ama listeden silinmez: demo hesapta elde tutulan
   * bir stablecoin satılabilmeli, aramada bulunabilmeli.
   */
  stabil?: boolean;
};

/** Sembolün geçerli bir Binance sembolü olup olmadığını kabaca doğrular. */
export function normalizeSymbol(input: string): string | null {
  const symbol = input.trim().toUpperCase();
  return /^[A-Z0-9]{4,20}$/.test(symbol) ? symbol : null;
}

const HOSTS = [
  "https://api.binance.com",
  "https://api-gcp.binance.com",
  "https://api1.binance.com",
  "https://api2.binance.com",
  "https://data-api.binance.vision",
];

const QUOTES = ["USDT", "FDUSD", "USDC", "TUSD", "BTC", "ETH", "BNB", "TRY", "EUR"];

/** Sembolü baz ve kotasyon varlığına ayırır: BTCUSDT → BTC / USDT. */
export function splitSymbol(symbol: string): { base: string; quote: string } {
  for (const quote of QUOTES) {
    if (symbol.endsWith(quote) && symbol.length > quote.length) {
      return { base: symbol.slice(0, -quote.length), quote };
    }
  }
  return { base: symbol, quote: "" };
}

/* ────────────────────────────── Önbellek ────────────────────────────── */

type CacheEntry = { expires: number; value: unknown };
const cache = new Map<string, CacheEntry>();

function readCache<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expires < Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value as T;
}

function writeCache(key: string, value: unknown, ttlMs: number) {
  // Önbellek sınırsız büyümesin.
  if (cache.size > 500) {
    for (const [k, v] of cache) if (v.expires < Date.now()) cache.delete(k);
  }
  cache.set(key, { expires: Date.now() + ttlMs, value });
}

/* ────────────────────────────── İstek ────────────────────────────── */

/*
 * Hız sınırı.
 *
 * Binance istekleri IP başına "ağırlık" ile sayar (dakikada 6000). Site
 * sunucusuz çalıştığı için çıkış IP'leri başka sitelerle paylaşılır; sınır
 * bizim trafiğimiz az olsa da dolabiliyor. Eskiden ilk 429'da hata verilip
 * duruluyordu, sayfada "Veri sağlayıcı istek limitine takıldı" görünüyordu.
 *
 * Şimdi:
 *   • 429/418 alan adres, Binance'in söylediği süre (Retry-After) kadar
 *     dinlendirilir ve sıradaki adres denenir (data-api.binance.vision ayrı
 *     sayılır). Dinlenen adrese bu sürede hiç istek atılmaz; sınırı aşmaya
 *     devam etmek 418 (geçici IP yasağı) getirir.
 *   • Hiçbir adres yanıt vermezse son başarılı veri (bellekte ya da
 *     paylaşımlı önbellekte) gösterilir; bkz. `sonIyiyiKullan`.
 */
const dinlenme = new Map<string, number>();

function dinlendir(host: string, response: Response) {
  const saniye = Number(response.headers.get("retry-after"));
  const varsayilan = response.status === 418 ? 120 : 30;
  const sure = Number.isFinite(saniye) && saniye > 0 ? Math.min(saniye, 600) : varsayilan;
  dinlenme.set(host, Date.now() + sure * 1000);
}

let lastGoodHost: string | null = null;

async function request<T>(path: string, timeoutMs = 10_000): Promise<T> {
  const simdi = Date.now();
  const sirali = lastGoodHost ? [lastGoodHost, ...HOSTS.filter((h) => h !== lastGoodHost)] : HOSTS;
  const hosts = sirali.filter((h) => (dinlenme.get(h) ?? 0) <= simdi);
  if (hosts.length === 0) {
    throw new MarketDataError("Veri sağlayıcı istek limitine takıldı, birazdan tekrar deneyin.", 429);
  }
  let lastError: unknown = null;
  let limitli = false;

  for (const host of hosts) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(host + path, {
        signal: controller.signal,
        headers: { accept: "application/json" },
        cache: "no-store",
      });

      if (response.status === 429 || response.status === 418) {
        dinlendir(host, response);
        limitli = true;
        if (lastGoodHost === host) lastGoodHost = null;
        continue;
      }
      if (response.status === 400) {
        // Geçersiz sembol/parametre — başka host denemek anlamsız.
        const body = (await response.json().catch(() => null)) as { msg?: string } | null;
        throw new MarketDataError(body?.msg ?? "Geçersiz istek (sembol bulunamadı?)", 400);
      }
      if (!response.ok) throw new MarketDataError(`Veri sağlayıcı yanıtı: ${response.status}`, 502);

      lastGoodHost = host;
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof MarketDataError && error.status === 400) throw error;
      lastError = error;
    } finally {
      clearTimeout(timer);
    }
  }

  if (limitli) {
    throw new MarketDataError("Veri sağlayıcı istek limitine takıldı, birazdan tekrar deneyin.", 429);
  }
  throw new MarketDataError(
    `Piyasa verisine ulaşılamadı (${lastError instanceof Error ? lastError.message : "bilinmeyen hata"}).`,
    503,
  );
}

/** Testler için: yalnızca kısa süreli önbelleği boşaltır (süre dolmuş gibi). */
export function _binanceOnbellegiBosalt() {
  cache.clear();
}

/** Testler için: dinlenme durumunu sıfırlar. */
export function _binanceSifirla() {
  dinlenme.clear();
  lastGoodHost = null;
  cache.clear();
  sonIyi.clear();
}

/*
 * Son başarılı veri. Önbellek süresi dolunca da silinmez; Binance hız
 * sınırında ya da erişilemezken sayfa boş kalmasın diye bu gösterilir.
 * Birkaç dakika eski fiyat, hata mesajından iyidir.
 */
const sonIyi = new Map<string, { zaman: number; deger: unknown }>();
const SON_IYI_EN_FAZLA = 400;
/** Bundan eski veri gösterilmez; hata verilir. */
const SON_IYI_OMUR_MS = 6 * 60 * 60_000;

function sonIyiyiYaz(key: string, deger: unknown) {
  if (sonIyi.size >= SON_IYI_EN_FAZLA && !sonIyi.has(key)) {
    const ilk = sonIyi.keys().next().value;
    if (ilk !== undefined) sonIyi.delete(ilk);
  }
  sonIyi.set(key, { zaman: Date.now(), deger });
}

/** Hız sınırı ya da erişim hatasında son başarılı veri (yoksa null). */
function sonIyiyiKullan<T>(key: string, error: unknown): T | null {
  if (!(error instanceof MarketDataError) || (error.status !== 429 && error.status !== 503)) return null;
  const kayit = sonIyi.get(key);
  if (!kayit || Date.now() - kayit.zaman > SON_IYI_OMUR_MS) return null;
  return kayit.deger as T;
}

/** Herkese açık Binance spot ucuna ham istek (yedek adreslerle). */
export function binanceGet<T>(path: string, timeoutMs = 8_000): Promise<T> {
  return request<T>(path, timeoutMs);
}

/* ────────────────────────────── Mum verisi ────────────────────────────── */

type RawKline = [
  number, string, string, string, string, string, number, string, number,
  string, string, string,
];

export type CandleResponse = { candles: Candle[]; source: DataSource };

export async function fetchCandles(
  symbol: string,
  interval: Interval,
  limit = 300,
): Promise<CandleResponse> {
  const key = `klines:${symbol}:${interval}:${limit}`;
  const cached = readCache<CandleResponse>(key);
  if (cached) return cached;

  try {
    const raw = await request<RawKline[]>(
      `/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`,
    );
    const candles: Candle[] = raw.map((k) => ({
      openTime: k[0],
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
      closeTime: k[6],
      quoteVolume: Number(k[7]),
      trades: k[8],
      takerBuy: Number(k[9]),
    }));
    const result: CandleResponse = { candles, source: "canli" };
    writeCache(key, result, ttlForInterval(interval));
    sonIyiyiYaz(key, result);
    return result;
  } catch (error) {
    const eski = sonIyiyiKullan<CandleResponse>(key, error);
    if (eski) {
      writeCache(key, eski, 15_000);
      return eski;
    }
    if (error instanceof MarketDataError && error.status === 503 && demoEnabled()) {
      const result: CandleResponse = {
        candles: demoCandles(symbol, interval, limit),
        source: "demo",
      };
      writeCache(key, result, 30_000);
      return result;
    }
    throw error;
  }
}

function ttlForInterval(interval: Interval): number {
  const minutes = intervalMinutes(interval);
  // Mum periyodunun ~1/20'si kadar, 10 sn ile 5 dk arasında.
  return Math.min(Math.max((minutes * 60_000) / 20, 10_000), 300_000);
}

/* ────────────────────────────── Piyasa özeti ────────────────────────────── */

type RawTicker = {
  symbol: string;
  lastPrice: string;
  priceChange: string;
  priceChangePercent: string;
  highPrice: string;
  lowPrice: string;
  volume: string;
  quoteVolume: string;
  count: number;
};

export type TickerResponse = { tickers: Ticker[]; source: DataSource };

function toTicker(raw: RawTicker): Ticker {
  const { base, quote } = splitSymbol(raw.symbol);
  return {
    symbol: raw.symbol,
    base,
    quote,
    lastPrice: Number(raw.lastPrice),
    priceChange: Number(raw.priceChange),
    priceChangePercent: Number(raw.priceChangePercent),
    highPrice: Number(raw.highPrice),
    lowPrice: Number(raw.lowPrice),
    volume: Number(raw.volume),
    quoteVolume: Number(raw.quoteVolume),
    trades: raw.count,
  };
}

/**
 * Dolara (ya da başka bir paraya) sabitlenmiş coinler. Teknik analizi
 * anlamsız: fiyatı tasarım gereği yerinde durur, "AL/SAT" üretmek kullanıcıyı
 * yanıltır. Altına bağlı olanlar (PAXG, XAUT) bilerek listede yok: onlar
 * altının fiyatını izler ve analiz edilebilir.
 */
export const STABIL_COINLER = new Set([
  "USDC", "FDUSD", "TUSD", "BUSD", "DAI", "USDP", "USDE", "USD1", "RLUSD", "PYUSD", "USDS",
  "XUSD", "BFUSD", "USDD", "GUSD", "FRAX", "LUSD", "EURI", "AEUR", "EUR", "TRY", "BRL",
]);

/**
 * Listede adı olmayan yeni bir stablecoin için yedek kural: fiyatı 1 dolar
 * civarında ve gün içi aralığı yüzde birden dar. Gerçek bir coinin 24 saat
 * boyunca bu kadar dar aralıkta 1 dolarda durması pratikte olmaz.
 */
export function stabilGibi(t: Pick<Ticker, "lastPrice" | "highPrice" | "lowPrice">): boolean {
  const { lastPrice, highPrice, lowPrice } = t;
  if (!(lastPrice > 0.97 && lastPrice < 1.03) || !(lowPrice > 0)) return false;
  return (highPrice - lowPrice) / lowPrice < 0.01;
}

/** Tüm USDT paritelerinin 24 saatlik özeti, hacme göre sıralı. */
export async function fetchMarkets(quote = "USDT"): Promise<TickerResponse> {
  const key = `markets:${quote}`;
  const cached = readCache<TickerResponse>(key);
  if (cached) return cached;

  // Tüm piyasa özeti Binance'te en ağır isteklerden biri (ağırlık 80) ve her
  // sunucu örneği ayrı ayrı çekiyordu. Örnekler arasında paylaşılır.
  const paylasimAnahtari = `binance:${key}`;
  const paylasilan = (await paylasilanOku<TickerResponse>([paylasimAnahtari])).get(paylasimAnahtari);
  if (paylasilan?.deger?.tickers?.length) {
    writeCache(key, paylasilan.deger, Math.max(5_000, paylasilan.biter - Date.now()));
    sonIyiyiYaz(key, paylasilan.deger);
    return paylasilan.deger;
  }

  try {
    const raw = await request<RawTicker[]>("/api/v3/ticker/24hr", 15_000);
    const tickers = raw
      .map(toTicker)
      .filter(
        (t) =>
          t.quote === quote &&
          // Kaldıraçlı token'ları ele; stablecoin'ler işaretlenir (bkz. Ticker.stabil)
          !/(UP|DOWN|BULL|BEAR)$/.test(t.base) &&
          t.quoteVolume > 0,
      )
      .map((t) => ({ ...t, stabil: STABIL_COINLER.has(t.base) || stabilGibi(t) }))
      .sort((a, b) => b.quoteVolume - a.quoteVolume);

    const result: TickerResponse = { tickers, source: "canli" };
    writeCache(key, result, 20_000);
    sonIyiyiYaz(key, result);
    await paylasilanYaz(paylasimAnahtari, result, 30_000);
    return result;
  } catch (error) {
    let eski = sonIyiyiKullan<TickerResponse>(key, error);
    if (!eski && error instanceof MarketDataError && (error.status === 429 || error.status === 503)) {
      // Bu örnekte hiç veri yoksa başka bir örneğin son kaydı (en çok 6 saat).
      const bayat = (await paylasilanBayatOku<TickerResponse>([paylasimAnahtari])).get(paylasimAnahtari);
      if (bayat?.deger?.tickers?.length && Date.now() - bayat.biter < SON_IYI_OMUR_MS) eski = bayat.deger;
    }
    if (eski) {
      writeCache(key, eski, 15_000);
      return eski;
    }
    if (error instanceof MarketDataError && error.status === 503 && demoEnabled()) {
      const result: TickerResponse = { tickers: demoMarkets(quote), source: "demo" };
      writeCache(key, result, 20_000);
      return result;
    }
    throw error;
  }
}

/** Tek bir sembolün 24 saatlik özeti. */
export async function fetchTicker(symbol: string): Promise<{ ticker: Ticker; source: DataSource }> {
  const key = `ticker:${symbol}`;
  const cached = readCache<{ ticker: Ticker; source: DataSource }>(key);
  if (cached) return cached;

  try {
    const raw = await request<RawTicker>(
      `/api/v3/ticker/24hr?symbol=${encodeURIComponent(symbol)}`,
    );
    const result = { ticker: toTicker(raw), source: "canli" as const };
    writeCache(key, result, 15_000);
    sonIyiyiYaz(key, result);
    return result;
  } catch (error) {
    const eski = sonIyiyiKullan<{ ticker: Ticker; source: DataSource }>(key, error);
    if (eski) {
      writeCache(key, eski, 10_000);
      return eski;
    }
    if (error instanceof MarketDataError && error.status === 503 && demoEnabled()) {
      const markets = demoMarkets(splitSymbol(symbol).quote || "USDT");
      const found =
        markets.find((t) => t.symbol === symbol) ?? demoTicker(symbol);
      const result = { ticker: found, source: "demo" as const };
      writeCache(key, result, 15_000);
      return result;
    }
    throw error;
  }
}

/* ────────────────────────────── Demo veri ────────────────────────────── */
/*
 * Ağ erişimi olmayan ortamlarda (kapalı geliştirme ortamı, CI) arayüzün ve
 * analiz motorunun çalışabilmesi için deterministik sentetik veri üretir.
 * Bu veri gerçek piyasayı YANSITMAZ; arayüzde "demo veri" rozetiyle gösterilir.
 */

const DEMO_COINS: { base: string; price: number; vol: number }[] = [
  { base: "BTC", price: 83411, vol: 2_400_000_000 },
  { base: "ETH", price: 1799.47, vol: 1_100_000_000 },
  { base: "SOL", price: 116.45, vol: 720_000_000 },
  { base: "BNB", price: 592.3, vol: 410_000_000 },
  { base: "XRP", price: 2.13, vol: 390_000_000 },
  { base: "DOGE", price: 0.1642, vol: 280_000_000 },
  { base: "ADA", price: 0.6421, vol: 190_000_000 },
  { base: "AVAX", price: 21.87, vol: 150_000_000 },
  { base: "LINK", price: 14.31, vol: 140_000_000 },
  { base: "DOT", price: 3.97, vol: 95_000_000 },
  { base: "LTC", price: 82.77, vol: 88_000_000 },
  { base: "TRX", price: 0.2431, vol: 76_000_000 },
  { base: "MATIC", price: 0.2187, vol: 62_000_000 },
  { base: "NEAR", price: 2.41, vol: 54_000_000 },
  { base: "ATOM", price: 4.12, vol: 41_000_000 },
  { base: "UNI", price: 5.83, vol: 38_000_000 },
  { base: "APT", price: 5.11, vol: 33_000_000 },
  { base: "ARB", price: 0.3312, vol: 29_000_000 },
  { base: "OP", price: 0.7241, vol: 24_000_000 },
  { base: "INJ", price: 8.94, vol: 21_000_000 },
];

/** Tohumlanabilir (deterministik) sözde rastgele üreteç — mulberry32. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function basePrice(symbol: string): number {
  const { base } = splitSymbol(symbol);
  const known = DEMO_COINS.find((c) => c.base === base);
  if (known) return known.price;
  return 1 + (hash(base) % 40000) / 100;
}

function demoCandles(symbol: string, interval: Interval, limit: number): Candle[] {
  const minutes = intervalMinutes(interval);
  const step = minutes * 60_000;
  const now = Math.floor(Date.now() / step) * step;
  const random = seeded(hash(symbol + interval));

  const start = basePrice(symbol);
  // Rastgele yürüyüş + yavaş trend dalgası, gerçekçi bir görüntü için.
  const drift = (random() - 0.5) * 0.0006;
  const volatility = 0.004 + random() * 0.01;

  const candles: Candle[] = [];
  let price = start * (0.8 + random() * 0.3);

  for (let i = limit - 1; i >= 0; i--) {
    const openTime = now - i * step;
    const wave = Math.sin((limit - i) / 18) * volatility * 0.8;
    const shock = (random() - 0.5) * volatility * 2;
    const open = price;
    price = Math.max(price * (1 + drift + wave * 0.25 + shock), 0.00001);
    const close = price;
    const spread = Math.abs(close - open) + open * volatility * random();
    const high = Math.max(open, close) + spread * random() * 0.6;
    const low = Math.min(open, close) - spread * random() * 0.6;
    const volume = (1000 + random() * 4000) * (1 + Math.abs(shock) * 40);

    candles.push({
      openTime,
      open,
      high,
      low: Math.max(low, 0.000001),
      close,
      volume,
      closeTime: openTime + step - 1,
      quoteVolume: volume * close,
      trades: Math.round(volume / 3),
    });
  }
  return candles;
}

function demoTicker(symbol: string): Ticker {
  const candles = demoCandles(symbol, "1h", 25);
  const { base, quote } = splitSymbol(symbol);
  const first = candles[0].open;
  const lastCandle = candles[candles.length - 1];
  const known = DEMO_COINS.find((c) => c.base === base);
  const volume = known?.vol ?? 5_000_000 + (hash(symbol) % 20_000_000);
  return {
    symbol,
    base,
    quote: quote || "USDT",
    lastPrice: lastCandle.close,
    priceChange: lastCandle.close - first,
    priceChangePercent: ((lastCandle.close - first) / first) * 100,
    highPrice: Math.max(...candles.map((c) => c.high)),
    lowPrice: Math.min(...candles.map((c) => c.low)),
    volume: volume / lastCandle.close,
    quoteVolume: volume,
    trades: Math.round(volume / 1000),
  };
}

function demoMarkets(quote: string): Ticker[] {
  return DEMO_COINS.map((coin) => demoTicker(`${coin.base}${quote}`)).sort(
    (a, b) => b.quoteVolume - a.quoteVolume,
  );
}

/* ────────────────────────── Büyük işlemler ────────────────────────── */

export type BuyukIslem = {
  zaman: number;
  fiyat: number;
  /** İşlem tutarı (kotasyon cinsinden, USDT). */
  tutar: number;
  /** Piyasa emriyle alan taraf mı (true) satan taraf mı? */
  alim: boolean;
};

export type BuyukIslemler = {
  islemler: BuyukIslem[];
  /** Büyük sayılma eşiği (USDT). */
  esik: number;
  alimTutari: number;
  satimTutari: number;
  /** İncelenen son işlemlerin kapsadığı süre. */
  bas: number;
  bit: number;
  incelenen: number;
};

type RawAggTrade = { p: string; q: string; T: number; m: boolean };

/**
 * Son ~1000 işlemdeki büyük (balina) işlemler.
 *
 * Eşik paritenin hacmine göre değişir: işlemlerin en büyük %1'i, ama en az
 * 10.000 USDT. Bitcoin'de birkaç dakikalık, küçük paritelerde saatlerin
 * işlemi incelenir; süre arayüzde yazılır.
 */
export async function fetchBuyukIslemler(symbol: string): Promise<BuyukIslemler> {
  const key = `agg:${symbol}`;
  const cached = readCache<BuyukIslemler>(key);
  if (cached) return cached;

  const raw = await request<RawAggTrade[]>(`/api/v3/aggTrades?symbol=${encodeURIComponent(symbol)}&limit=1000`);
  const islemler = raw.map((r) => ({
    zaman: r.T,
    fiyat: Number(r.p),
    tutar: Number(r.p) * Number(r.q),
    // m: alıcı piyasa yapıcı → işlemi başlatan taraf satıcı.
    alim: !r.m,
  }));
  const sirali = islemler.map((x) => x.tutar).sort((a, b) => a - b);
  const yuzde99 = sirali.length ? sirali[Math.floor(sirali.length * 0.99)] : 0;
  const esik = Math.max(10_000, yuzde99);
  const buyukler = islemler.filter((x) => x.tutar >= esik);
  const sonuc: BuyukIslemler = {
    islemler: [...buyukler].sort((a, b) => b.zaman - a.zaman).slice(0, 15),
    esik,
    alimTutari: buyukler.filter((x) => x.alim).reduce((t, x) => t + x.tutar, 0),
    satimTutari: buyukler.filter((x) => !x.alim).reduce((t, x) => t + x.tutar, 0),
    bas: islemler[0]?.zaman ?? Date.now(),
    bit: islemler[islemler.length - 1]?.zaman ?? Date.now(),
    incelenen: islemler.length,
  };
  writeCache(key, sonuc, 20_000);
  return sonuc;
}
