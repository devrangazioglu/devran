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

import { kaldiracOlc, type AltSinyal } from "../alternatif";
import { binanceGet, splitSymbol, STABIL_COINLER } from "../binance";
import {
  derinlikOlc,
  pompaGecmisi,
  rontgenNotu,
  type Arz,
  type Kaldirac,
  type KriptoRontgen,
} from "../kripto-rontgen";
import { paylasilanOku, paylasilanYaz } from "./cache-store";
import { getCandles } from "./provider";
import type { Instrument } from "./types";

const FAPI = process.env.BINANCE_FAPI_BASE ?? "https://fapi.binance.com";
const COINGECKO = process.env.COINGECKO_API_BASE ?? "https://api.coingecko.com/api/v3";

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

export async function fonlamaGecmisi(symbol: string): Promise<{ zaman: number; oran: number }[] | null> {
  const satirlar = await jsonGetir<{ fundingTime: number; fundingRate: string }[]>(
    `${FAPI}/fapi/v1/fundingRate?symbol=${encodeURIComponent(symbol)}&limit=1000`,
  );
  if (!Array.isArray(satirlar) || satirlar.length < 60) return null;
  return satirlar.map((s) => ({ zaman: s.fundingTime, oran: Number(s.fundingRate) }));
}

async function kaldirac(symbol: string): Promise<Kaldirac | null> {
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

/* ────────────────────────── Birleşik ────────────────────────── */

const TTL = 15 * 60_000;
const bellek = new Map<string, { biter: number; soz: Promise<KriptoRontgen | null> }>();

/** Kripto Röntgeni (kripto dışı ve stablecoin'de null). 15 dakika saklanır. */
export function kriptoRontgeni(instrument: Instrument): Promise<KriptoRontgen | null> {
  if (instrument.market !== "kripto") return Promise.resolve(null);
  const { base } = splitSymbol(instrument.symbol);
  if (STABIL_COINLER.has(base)) return Promise.resolve(null);
  const anahtar = `rontgen:v1:${instrument.symbol}`;
  const kayit = bellek.get(anahtar);
  if (kayit && kayit.biter > Date.now()) return kayit.soz;

  const soz = (async () => {
    const paylasilan = (await paylasilanOku<KriptoRontgen | null>([anahtar])).get(anahtar);
    if (paylasilan) return paylasilan.deger;
    const [d, gunluk, yas, k, a] = await Promise.all([
      derinlik(instrument.symbol),
      getCandles("kripto", instrument.symbol, "1d", 300)
        .then((r) => (r.source === "canli" ? r.candles : null))
        .catch(() => null),
      listelenmeGunu(instrument.symbol),
      kaldirac(instrument.symbol),
      arz(base),
    ]);
    if (!d && !gunluk) return null;
    const sonuc = rontgenNotu({
      derinlik: d,
      pompa: gunluk ? pompaGecmisi(gunluk) : null,
      arz: a,
      yasGun: yas,
      kaldirac: k,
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
