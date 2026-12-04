/**
 * Kripto Röntgeni ve Kaldıraç Kalabalığı için veri.
 *
 *   • Emir defteri ve listelenme tarihi: Binance spot (anahtarsız).
 *   • Fonlama, açık pozisyon, uzun/kısa oranı: Binance vadeli (anahtarsız).
 *     Bazı bölgelerden erişilemez; o zaman bu kısım boş kalır, uydurulmaz.
 *   • Arz ve piyasa değeri: CoinGecko (anahtarsız çalışır; `COINGECKO_API_KEY`
 *     tanımlıysa ücretsiz "demo" anahtarıyla daha yüksek hız sınırı).
 *
 * Hesap `lib/kripto-rontgen.ts` ve `lib/alternatif.ts`'te.
 */

import { kaldiracOlc, korkuOlc, stablecoinOlc, type AltSinyal } from "../alternatif";
import { binanceGet, splitSymbol, STABIL_COINLER } from "../binance";
import {
  binanceUyarisi,
  derinlikOlc,
  pompaGecmisi,
  rontgenNotu,
  type Arz,
  type BinanceUyari,
  type Kaldirac,
  type KriptoRontgen,
} from "../kripto-rontgen";
import { paylasilanOku, paylasilanYaz } from "./cache-store";
import { getCandles } from "./provider";
import type { Instrument } from "./types";

const FAPI = process.env.BINANCE_FAPI_BASE ?? "https://fapi.binance.com";
/**
 * Yedek vadeli kaynağı: Hyperliquid (merkeziyetsiz, anahtarsız). Binance'in
 * vadeli ucu bazı bölgelerden (ör. ABD'deki sunucular) erişilemiyor; o zaman
 * fonlama ve açık pozisyon buradan alınır.
 */
const HYPERLIQUID = process.env.HYPERLIQUID_API_BASE ?? "https://api.hyperliquid.xyz/info";
const COINGECKO = process.env.COINGECKO_API_BASE ?? "https://api.coingecko.com/api/v3";
const LLAMA = process.env.DEFILLAMA_STABLE_BASE ?? "https://stablecoins.llama.fi";
const DERIBIT = process.env.DERIBIT_API_BASE ?? "https://www.deribit.com/api/v2";
const BINANCE_DUYURU = process.env.BINANCE_CMS_BASE ?? "https://www.binance.com/bapi/composite/v1/public/cms";

/** Testlerde ve kapalı ağda dışarı çıkılmaz (diğer kaynaklarla aynı kural). */
const disariKapali = () => Boolean(process.env.MARKET_API_BASE);

async function jsonGetir<T>(adres: string, basliklar: Record<string, string> = {}): Promise<T | null> {
  if (disariKapali()) return null;
  try {
    const yanit = await fetch(adres, {
      headers: { accept: "application/json", ...basliklar },
      signal: AbortSignal.timeout(6_000),
      cache: "no-store",
    });
    return yanit.ok ? ((await yanit.json()) as T) : null;
  } catch {
    return null;
  }
}

/* ────────────────────────── Spot ────────────────────────── */

async function derinlik(symbol: string) {
  if (disariKapali()) return null;
  try {
    const d = await binanceGet<{ bids: [string, string][]; asks: [string, string][] }>(
      `/api/v3/depth?symbol=${encodeURIComponent(symbol)}&limit=1000`,
    );
    const sayi = (l: [string, string][]) => l.map(([f, m]) => [Number(f), Number(m)] as [number, number]);
    return derinlikOlc(sayi(d.bids), sayi(d.asks));
  } catch {
    return null;
  }
}

async function listelenmeGunu(symbol: string): Promise<number | null> {
  if (disariKapali()) return null;
  try {
    const k = await binanceGet<[number][]>(
      `/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=1d&startTime=0&limit=1`,
    );
    const ilk = k[0]?.[0];
    return typeof ilk === "number" ? Math.floor((Date.now() - ilk) / 86_400_000) : null;
  } catch {
    return null;
  }
}

/* ────────────────────────── Vadeli ────────────────────────── */

async function hlPost<T>(govde: unknown): Promise<T | null> {
  if (disariKapali()) return null;
  try {
    const yanit = await fetch(HYPERLIQUID, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(govde),
      signal: AbortSignal.timeout(6_000),
      cache: "no-store",
    });
    return yanit.ok ? ((await yanit.json()) as T) : null;
  } catch {
    return null;
  }
}

/**
 * Hyperliquid'de aynı coinin olası adları. Fiyatı çok küçük coinler orada
 * 1000'li birimle işlem görür ("PEPE" → "kPEPE").
 */
function hlAdlari(base: string): string[] {
  return base.startsWith("1000") ? [`k${base.slice(4)}`] : [base, `k${base}`];
}

/** Binance vadelide aynı coinin olası sembolleri ("PEPEUSDT" → "1000PEPEUSDT"). */
function vadeliSembolleri(symbol: string): string[] {
  const { base, quote } = splitSymbol(symbol);
  return base.startsWith("1000") ? [symbol] : [symbol, `1000${base}${quote}`];
}

/** Hyperliquid fonlama geçmişi (saatlik); 8 saatlik eşdeğere çevrilir. ~100 gün. */
async function hlFonlamaGecmisi(base: string): Promise<{ zaman: number; oran: number }[] | null> {
  for (const coin of hlAdlari(base)) {
    const out: { zaman: number; oran: number }[] = [];
    let bas = Date.now() - 100 * 86_400_000;
    // Her istek en çok 500 kayıt (≈21 gün) döner; sırayla ilerlenir.
    for (let i = 0; i < 6 && bas < Date.now(); i++) {
      const parca = await hlPost<{ time: number; fundingRate: string }[]>({ type: "fundingHistory", coin, startTime: bas });
      if (!Array.isArray(parca) || parca.length === 0) break;
      for (const p of parca) out.push({ zaman: p.time, oran: Number(p.fundingRate) * 8 });
      bas = parca[parca.length - 1].time + 1;
      if (parca.length < 500) break;
    }
    if (out.length >= 60 * 8) return out;
  }
  return null;
}

let hlBaglam: { biter: number; soz: Promise<Map<string, { fonlama: number; acik: number }> | null> } | null = null;

/** Hyperliquid'deki bütün coinlerin anlık fonlaması ve açık pozisyonu (tek istek, 5 dk). */
function hlAnlik(): Promise<Map<string, { fonlama: number; acik: number }> | null> {
  if (hlBaglam && hlBaglam.biter > Date.now()) return hlBaglam.soz;
  type Yanit = [{ universe: { name: string }[] }, { funding: string; openInterest: string; markPx: string }[]];
  const soz = hlPost<Yanit>({ type: "metaAndAssetCtxs" })
    .then((y) => {
      if (!Array.isArray(y) || y.length < 2) return null;
      const harita = new Map<string, { fonlama: number; acik: number }>();
      y[0].universe.forEach((u, i) => {
        const c = y[1][i];
        if (c) harita.set(u.name, { fonlama: Number(c.funding) * 8 * 100, acik: Number(c.openInterest) * Number(c.markPx) });
      });
      return harita;
    })
    .catch(() => null);
  hlBaglam = { biter: Date.now() + 5 * 60_000, soz };
  return soz;
}

export async function fonlamaGecmisi(symbol: string): Promise<{ zaman: number; oran: number }[] | null> {
  for (const s of vadeliSembolleri(symbol)) {
    const binance = await binanceFonlama(s);
    if (binance) return binance;
  }
  const { base, quote } = splitSymbol(symbol);
  return quote === "USDT" ? hlFonlamaGecmisi(base) : null;
}

async function binanceFonlama(symbol: string): Promise<{ zaman: number; oran: number }[] | null> {
  const satirlar = await jsonGetir<{ fundingTime: number; fundingRate: string }[]>(
    `${FAPI}/fapi/v1/fundingRate?symbol=${encodeURIComponent(symbol)}&limit=1000`,
  );
  if (!Array.isArray(satirlar) || satirlar.length < 60) return null;
  return satirlar.map((s) => ({ zaman: s.fundingTime, oran: Number(s.fundingRate) }));
}

async function kaldirac(symbol: string): Promise<Kaldirac | null> {
  for (const s of vadeliSembolleri(symbol)) {
    const sonuc = await binanceKaldirac(s);
    if (sonuc) return sonuc;
  }
  // Binance vadeliye erişilemedi ya da coin orada yok: Hyperliquid'in anlık değeri.
  const harita = await hlAnlik();
  for (const ad of hlAdlari(splitSymbol(symbol).base)) {
    const hl = harita?.get(ad);
    if (hl) return { fonlama: hl.fonlama, acikPozisyonDegisim: null, uzunKisa: null };
  }
  return null;
}

async function binanceKaldirac(symbol: string): Promise<Kaldirac | null> {
  const [endeks, acik, oran] = await Promise.all([
    jsonGetir<{ lastFundingRate?: string }>(`${FAPI}/fapi/v1/premiumIndex?symbol=${encodeURIComponent(symbol)}`),
    jsonGetir<{ sumOpenInterestValue: string }[]>(
      `${FAPI}/futures/data/openInterestHist?symbol=${encodeURIComponent(symbol)}&period=1h&limit=25`,
    ),
    jsonGetir<{ longShortRatio: string }[]>(
      `${FAPI}/futures/data/globalLongShortAccountRatio?symbol=${encodeURIComponent(symbol)}&period=1h&limit=1`,
    ),
  ]);
  if (!endeks?.lastFundingRate) return null;
  let acikPozisyonDegisim: number | null = null;
  if (Array.isArray(acik) && acik.length >= 2) {
    const ilk = Number(acik[0].sumOpenInterestValue);
    const son = Number(acik[acik.length - 1].sumOpenInterestValue);
    if (ilk > 0) acikPozisyonDegisim = (son / ilk - 1) * 100;
  }
  return {
    fonlama: Number(endeks.lastFundingRate) * 100,
    acikPozisyonDegisim,
    uzunKisa: Array.isArray(oran) && oran[0] ? Number(oran[0].longShortRatio) : null,
  };
}

/* ────────────────────────── CoinGecko ────────────────────────── */

type GeckoSatir = {
  market_cap: number | null;
  fully_diluted_valuation: number | null;
  circulating_supply: number | null;
  total_supply: number | null;
  max_supply: number | null;
  market_cap_rank: number | null;
};

async function arz(base: string): Promise<Arz | null> {
  const anahtar = process.env.COINGECKO_API_KEY;
  const satirlar = await jsonGetir<GeckoSatir[]>(
    `${COINGECKO}/coins/markets?vs_currency=usd&symbols=${encodeURIComponent(base.toLowerCase())}`,
    anahtar ? { "x-cg-demo-api-key": anahtar } : {},
  );
  if (!Array.isArray(satirlar) || satirlar.length === 0) return null;
  // Aynı sembolü taşıyan birden çok token olabilir: piyasa değeri en büyük olan.
  const s = [...satirlar].sort((a, b) => (b.market_cap ?? 0) - (a.market_cap ?? 0))[0];
  const toplam = s.max_supply ?? s.total_supply;
  return {
    dolasimOrani: s.circulating_supply && toplam ? Math.min(1, s.circulating_supply / toplam) : null,
    fdvOrani: s.market_cap && s.fully_diluted_valuation ? s.fully_diluted_valuation / s.market_cap : null,
    piyasaDegeri: s.market_cap,
    sira: s.market_cap_rank,
  };
}

/* ────────────────────────── Piyasa geneli seriler ────────────────────────── */

type Seri = { gun: number; deger: number }[];
const seriBellegi = new Map<string, { biter: number; soz: Promise<Seri | null> }>();

/** Aynı seriyi isteyen bütün coinler tek isteği paylaşır (6 saat). */
function seriGetir(anahtar: string, getir: () => Promise<Seri | null>): Promise<Seri | null> {
  const kayit = seriBellegi.get(anahtar);
  if (kayit && kayit.biter > Date.now()) return kayit.soz;
  const soz = getir().catch(() => null);
  seriBellegi.set(anahtar, { biter: Date.now() + 6 * 3_600_000, soz });
  return soz;
}

/** Dolara bağlı coinlerin toplam arzı (DefiLlama), günlük. */
export function stablecoinSerisi(): Promise<Seri | null> {
  return seriGetir("stablecoin", async () => {
    const satirlar = await jsonGetir<{ date: string | number; totalCirculatingUSD?: { peggedUSD?: number } }[]>(
      `${LLAMA}/stablecoincharts/all`,
    );
    if (!Array.isArray(satirlar)) return null;
    const seri = satirlar
      .map((r) => ({ gun: Math.floor(Number(r.date) / 86_400), deger: r.totalCirculatingUSD?.peggedUSD ?? 0 }))
      .filter((r) => Number.isFinite(r.gun) && r.deger > 0);
    return seri.length > 200 ? seri.slice(-450) : null;
  });
}

/** Opsiyon piyasasının beklediği oynaklık (Deribit DVOL), günlük. */
export function dvolSerisi(para: "BTC" | "ETH"): Promise<Seri | null> {
  return seriGetir(`dvol:${para}`, async () => {
    const bitis = Date.now();
    const bas = bitis - 450 * 86_400_000;
    const yanit = await jsonGetir<{ result?: { data?: number[][] } }>(
      `${DERIBIT}/public/get_volatility_index_data?currency=${para}&start_timestamp=${bas}&end_timestamp=${bitis}&resolution=1D`,
    );
    const veri = yanit?.result?.data;
    if (!Array.isArray(veri)) return null;
    const seri = veri
      .map((r) => ({ gun: Math.floor(r[0] / 86_400_000), deger: r[4] }))
      .filter((r) => Number.isFinite(r.gun) && r.deger > 0)
      .sort((a, b) => a.gun - b.gun);
    return seri.length > 100 ? seri : null;
  });
}

export type Duyuru = { baslik: string; zaman: number };
let duyuruBellegi: { biter: number; soz: Promise<Duyuru[] | null> } | null = null;

/**
 * Binance'in çıkarma (delist) ve "izleme etiketi" duyuruları; son başlıklar.
 * Resmî belgelenmemiş ama herkese açık duyuru ucu; düşerse uyarı kısmı boş
 * kalır. 6 saat saklanır, bütün coinler aynı listeyi kullanır.
 */
export function binanceDuyurulari(): Promise<Duyuru[] | null> {
  if (duyuruBellegi && duyuruBellegi.biter > Date.now()) return duyuruBellegi.soz;
  type Makale = { title?: string; releaseDate?: number };
  type Yanit = { data?: { articles?: Makale[]; catalogs?: { articles?: Makale[] }[] } };
  const soz = Promise.all(
    // 161: çıkarma duyuruları; 49: Binance haberleri (izleme etiketi orada).
    [161, 49].map((id) =>
      jsonGetir<Yanit>(`${BINANCE_DUYURU}/article/list/query?type=1&catalogId=${id}&pageNo=1&pageSize=50`),
    ),
  )
    .then((yanitlar) => {
      const liste: Duyuru[] = [];
      for (const y of yanitlar) {
        const makaleler = [...(y?.data?.articles ?? []), ...(y?.data?.catalogs ?? []).flatMap((c) => c.articles ?? [])];
        for (const m of makaleler) {
          if (typeof m.title === "string" && typeof m.releaseDate === "number") {
            liste.push({ baslik: m.title, zaman: m.releaseDate });
          }
        }
      }
      return liste.length > 0 ? liste : null;
    })
    .catch(() => null);
  duyuruBellegi = { biter: Date.now() + 6 * 3_600_000, soz };
  return soz;
}

/* ────────────────────────── Birleşik ────────────────────────── */

const TTL = 15 * 60_000;
const bellek = new Map<string, { biter: number; soz: Promise<KriptoRontgen | null> }>();

/** Kripto Röntgeni (kripto dışı ve stablecoin'de null). 15 dakika saklanır. */
export function kriptoRontgeni(instrument: Instrument): Promise<KriptoRontgen | null> {
  if (instrument.market !== "kripto") return Promise.resolve(null);
  const { base } = splitSymbol(instrument.symbol);
  if (STABIL_COINLER.has(base)) return Promise.resolve(null);
  const anahtar = `rontgen:v4:${instrument.symbol}`;
  const kayit = bellek.get(anahtar);
  if (kayit && kayit.biter > Date.now()) return kayit.soz;

  const soz = (async () => {
    const paylasilan = (await paylasilanOku<KriptoRontgen | null>([anahtar])).get(anahtar);
    if (paylasilan) return paylasilan.deger;
    const [d, gunluk, yas, k, a, duyurular] = await Promise.all([
      derinlik(instrument.symbol),
      getCandles("kripto", instrument.symbol, "1d", 300)
        .then((r) => (r.source === "canli" ? r.candles : null))
        .catch(() => null),
      listelenmeGunu(instrument.symbol),
      kaldirac(instrument.symbol),
      arz(base),
      binanceDuyurulari(),
    ]);
    if (!d && !gunluk) return null;
    const sonuc = rontgenNotu({
      derinlik: d,
      pompa: gunluk ? pompaGecmisi(gunluk) : null,
      arz: a,
      yasGun: yas,
      kaldirac: k,
      binance: duyurular ? binanceUyarisi(base, duyurular) : null,
    });
    await paylasilanYaz(anahtar, sonuc, TTL);
    return sonuc;
  })().catch(() => null);
  bellek.set(anahtar, { biter: Date.now() + TTL, soz });
  if (bellek.size > 1000) for (const [k, v] of bellek) if (v.biter < Date.now()) bellek.delete(k);
  return soz;
}

/** Zaman sınırlı: analiz röntgeni beklerken yavaşlamasın. */
export function kriptoRontgeniSinirli(instrument: Instrument, sureMs = 5_000): Promise<KriptoRontgen | null> {
  return Promise.race([
    kriptoRontgeni(instrument),
    new Promise<null>((resolve) => {
      const z = setTimeout(() => resolve(null), sureMs);
      (z as { unref?: () => void }).unref?.();
    }),
  ]);
}

/** Kaldıraç Kalabalığı sinyali: fonlama geçmişi + günlük mumlar. */
export async function kaldiracSinyali(instrument: Instrument): Promise<AltSinyal | null> {
  if (instrument.market !== "kripto") return null;
  const { base } = splitSymbol(instrument.symbol);
  if (STABIL_COINLER.has(base)) return null;
  const [fonlama, gunluk] = await Promise.all([
    fonlamaGecmisi(instrument.symbol),
    getCandles("kripto", instrument.symbol, "1d", 300)
      .then((r) => (r.source === "canli" ? r.candles : null))
      .catch(() => null),
  ]);
  if (!fonlama || !gunluk) return null;
  return kaldiracOlc({ fonlama, gunluk });
}

async function kriptoGunluk(instrument: Instrument) {
  return getCandles("kripto", instrument.symbol, "1d", 300)
    .then((r) => (r.source === "canli" ? r.candles : null))
    .catch(() => null);
}

/** Kriptoya para girişi (stablecoin arzı) sinyali. */
export async function stablecoinSinyali(instrument: Instrument): Promise<AltSinyal | null> {
  if (instrument.market !== "kripto" || STABIL_COINLER.has(splitSymbol(instrument.symbol).base)) return null;
  const [seri, mumlar] = await Promise.all([stablecoinSerisi(), kriptoGunluk(instrument)]);
  return seri && mumlar ? stablecoinOlc({ seri, mumlar }) : null;
}

/** Opsiyon korkusu (DVOL) sinyali: Ethereum kendi endeksiyle, diğerleri Bitcoin'inkiyle. */
export async function korkuSinyali(instrument: Instrument): Promise<AltSinyal | null> {
  if (instrument.market !== "kripto" || STABIL_COINLER.has(splitSymbol(instrument.symbol).base)) return null;
  const para = instrument.symbol === "ETHUSDT" ? "ETH" : "BTC";
  const [seri, mumlar] = await Promise.all([dvolSerisi(para), kriptoGunluk(instrument)]);
  return seri && mumlar ? korkuOlc({ seri, mumlar, kaynak: `Deribit DVOL ${para}` }) : null;
}
