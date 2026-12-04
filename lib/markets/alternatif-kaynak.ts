/**
 * Alternatif veri sinyallerinin kaynağı: eşlemeler ve veri (bkz. lib/alternatif.ts).
 *
 * Eşlemeler bilerek elle yazıldı ve kısa tutuldu. Yanlış bir eşleme zarar
 * vermez — sınamada doğrulanmaz ve skora girmez — ama kartta anlamsız bir
 * satır gösterir. Bu yüzden yalnızca bilinen, güçlü ilişkiler var.
 */

import { dikkatOlc, oncuHisse, oncuKripto, type AltSinyal } from "../alternatif";
import { paylasilanOku, paylasilanYaz } from "./cache-store";
import { SEANSLAR } from "./golge-kaynak";
import { kaldiracSinyali, korkuSinyali, stablecoinSinyali } from "./kripto-kaynak";
import { getCandles } from "./provider";
import type { Candle, Instrument } from "./types";

/* ────────────────────────── Tedarik zinciri ────────────────────────── */

/**
 * Takipçi hisse → ABD'deki öncüsü (müşterisi ya da sektörünün lideri).
 * Öncüler ABD listesinde olan hisseler; veri tek kaynaktan gelsin.
 */
export const TEDARIK_ZINCIRI: Record<string, { symbol: string; neden: string }> = {
  // Yapay zekâ çipleri: Nvidia'nın tedarikçileri
  "2330.TW": { symbol: "NVDA", neden: "chip" },
  "2317.TW": { symbol: "AAPL", neden: "assembly" },
  "2308.TW": { symbol: "NVDA", neden: "server" },
  "2382.TW": { symbol: "NVDA", neden: "server" },
  "6669.TW": { symbol: "NVDA", neden: "server" },
  "3017.TW": { symbol: "NVDA", neden: "server" },
  "2345.TW": { symbol: "NVDA", neden: "network" },
  "3711.TW": { symbol: "NVDA", neden: "chip" },
  "2454.TW": { symbol: "QCOM", neden: "chip" },
  "2303.TW": { symbol: "INTC", neden: "chip" },
  "000660.KS": { symbol: "NVDA", neden: "memory" },
  "005930.KS": { symbol: "NVDA", neden: "memory" },
  "8035.T": { symbol: "NVDA", neden: "equipment" },
  "6857.T": { symbol: "NVDA", neden: "equipment" },
  "9984.T": { symbol: "NVDA", neden: "investor" },
  "IFX.DE": { symbol: "TSLA", neden: "auto" },
  "688981.SS": { symbol: "AMD", neden: "chip" },
  // Yazılım
  "SAP.DE": { symbol: "ORCL", neden: "software" },
  // Otomotiv
  "MBG.DE": { symbol: "GM", neden: "auto" },
  "BMW.DE": { symbol: "GM", neden: "auto" },
  "VOW3.DE": { symbol: "GM", neden: "auto" },
  "P911.DE": { symbol: "GM", neden: "auto" },
  "STLAP.PA": { symbol: "F", neden: "auto" },
  "7203.T": { symbol: "GM", neden: "auto" },
  "7267.T": { symbol: "F", neden: "auto" },
  "005380.KS": { symbol: "GM", neden: "auto" },
  "000270.KS": { symbol: "GM", neden: "auto" },
  "1211.HK": { symbol: "TSLA", neden: "auto" },
  "002594.SZ": { symbol: "TSLA", neden: "auto" },
  // Enerji
  "SHEL.L": { symbol: "XOM", neden: "energy" },
  "BP.L": { symbol: "XOM", neden: "energy" },
  "TTE.PA": { symbol: "XOM", neden: "energy" },
  "2222.SR": { symbol: "XOM", neden: "energy" },
  "RELIANCE.NS": { symbol: "XOM", neden: "energy" },
  "TUPRS.IS": { symbol: "XOM", neden: "energy" },
  "601857.SS": { symbol: "XOM", neden: "energy" },
  "0883.HK": { symbol: "XOM", neden: "energy" },
  // Bankalar
  "HSBA.L": { symbol: "JPM", neden: "bank" },
  "BARC.L": { symbol: "JPM", neden: "bank" },
  "LLOY.L": { symbol: "BAC", neden: "bank" },
  "NWG.L": { symbol: "BAC", neden: "bank" },
  "STAN.L": { symbol: "JPM", neden: "bank" },
  "DBK.DE": { symbol: "JPM", neden: "bank" },
  "CBK.DE": { symbol: "JPM", neden: "bank" },
  "BNP.PA": { symbol: "JPM", neden: "bank" },
  "GLE.PA": { symbol: "JPM", neden: "bank" },
  "ACA.PA": { symbol: "BAC", neden: "bank" },
  "8306.T": { symbol: "JPM", neden: "bank" },
  "8316.T": { symbol: "JPM", neden: "bank" },
  "0005.HK": { symbol: "JPM", neden: "bank" },
  // Lüks ve tüketim
  "MC.PA": { symbol: "NKE", neden: "consumer" },
  "RMS.PA": { symbol: "NKE", neden: "consumer" },
  "KER.PA": { symbol: "NKE", neden: "consumer" },
  "ADS.DE": { symbol: "NKE", neden: "consumer" },
  // Havacılık ve savunma
  "AIR.PA": { symbol: "BA", neden: "aero" },
  "AIR.DE": { symbol: "BA", neden: "aero" },
  "SAF.PA": { symbol: "BA", neden: "aero" },
  "RR.L": { symbol: "BA", neden: "aero" },
  "MTX.DE": { symbol: "BA", neden: "aero" },
  "THYAO.IS": { symbol: "BA", neden: "aero" },
  "PGSUS.IS": { symbol: "BA", neden: "aero" },
  // Madencilik
  "RIO.L": { symbol: "CAT", neden: "mining" },
  "AAL.L": { symbol: "CAT", neden: "mining" },
  "GLEN.L": { symbol: "CAT", neden: "mining" },
  // İnternet
  "0700.HK": { symbol: "META", neden: "internet" },
  "9988.HK": { symbol: "AMZN", neden: "internet" },
  "3690.HK": { symbol: "AMZN", neden: "internet" },
  "INFY.NS": { symbol: "IBM", neden: "it" },
  "TCS.NS": { symbol: "IBM", neden: "it" },
  "HCLTECH.NS": { symbol: "IBM", neden: "it" },
};

/* ────────────────────────── Wikipedia sayfaları ────────────────────────── */

/** Varlık → İngilizce Wikipedia sayfası (yönlendirme değil, asıl başlık). */
export const WIKI_SAYFA: Record<string, string> = {
  BTCUSDT: "Bitcoin",
  ETHUSDT: "Ethereum",
  DOGEUSDT: "Dogecoin",
  SOLUSDT: "Solana_(blockchain_platform)",
  ADAUSDT: "Cardano_(blockchain_platform)",
  LTCUSDT: "Litecoin",
  XRPUSDT: "XRP_Ledger",
  SHIBUSDT: "Shiba_Inu_(cryptocurrency)",
  XMRUSDT: "Monero",
  ZECUSDT: "Zcash",
  AAPL: "Apple_Inc.",
  MSFT: "Microsoft",
  NVDA: "Nvidia",
  GOOGL: "Google",
  AMZN: "Amazon_(company)",
  META: "Meta_Platforms",
  TSLA: "Tesla,_Inc.",
  AVGO: "Broadcom",
  NFLX: "Netflix",
  AMD: "AMD",
  INTC: "Intel",
  PLTR: "Palantir_Technologies",
  COIN: "Coinbase",
  BA: "Boeing",
  NKE: "Nike,_Inc.",
  DIS: "The_Walt_Disney_Company",
  UBER: "Uber",
  F: "Ford_Motor_Company",
  GM: "General_Motors",
  ORCL: "Oracle_Corporation",
  WMT: "Walmart",
  "7203.T": "Toyota",
  "6758.T": "Sony",
  "7974.T": "Nintendo",
  "9984.T": "SoftBank_Group",
  "2330.TW": "TSMC",
  "005930.KS": "Samsung_Electronics",
  "000660.KS": "SK_Hynix",
  "0700.HK": "Tencent",
  "9988.HK": "Alibaba_Group",
  "1810.HK": "Xiaomi",
  "002594.SZ": "BYD_Company",
  "RELIANCE.NS": "Reliance_Industries",
  "SAP.DE": "SAP",
  "RHM.DE": "Rheinmetall",
  "VOW3.DE": "Volkswagen",
  "MC.PA": "LVMH",
  "AIR.PA": "Airbus",
  "RR.L": "Rolls-Royce_Holdings",
  "2222.SR": "Saudi_Aramco",
  "THYAO.IS": "Turkish_Airlines",
  "ASELS.IS": "Aselsan",
};

const WIKI = process.env.WIKIMEDIA_API_BASE ?? "https://wikimedia.org/api/rest_v1";

function yyyymmdd(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** Son ~500 günün günlük okunma sayısı (yalnızca insan ziyaretçiler). */
export async function wikiGoruntulenme(sayfa: string): Promise<{ tarih: string; sayi: number }[] | null> {
  if (process.env.MARKET_API_BASE && !process.env.WIKIMEDIA_API_BASE) return null;
  const bitis = Date.now() - 86_400_000;
  const bas = bitis - 500 * 86_400_000;
  const adres = `${WIKI}/metrics/pageviews/per-article/en.wikipedia.org/all-access/user/${encodeURIComponent(
    sayfa,
  )}/daily/${yyyymmdd(bas)}00/${yyyymmdd(bitis)}00`;
  try {
    const yanit = await fetch(adres, {
      // Wikimedia kuralı: kimliği belli bir User-Agent.
      headers: { "user-agent": "Fibonex360/1.0 (https://www.fibonex360.com; support@fibonex360.com)" },
      signal: AbortSignal.timeout(6_000),
      cache: "no-store",
    });
    if (!yanit.ok) return null;
    const govde = (await yanit.json()) as { items?: { timestamp?: string; views?: number }[] };
    const out = (govde.items ?? [])
      .filter((i) => typeof i.timestamp === "string" && typeof i.views === "number")
      .map((i) => ({
        tarih: `${i.timestamp!.slice(0, 4)}-${i.timestamp!.slice(4, 6)}-${i.timestamp!.slice(6, 8)}`,
        sayi: i.views!,
      }));
    return out.length >= 200 ? out : null;
  } catch {
    return null;
  }
}

/* ────────────────────────── Ölçüm ────────────────────────── */

const canli = (r: { source: string; candles: Candle[] }) => (r.source === "canli" ? r.candles : null);

async function oncuKriptoOlcumu(instrument: Instrument): Promise<AltSinyal | null> {
  if (instrument.symbol === "BTCUSDT" || !instrument.symbol.endsWith("USDT")) return null;
  const [lider, takipci] = await Promise.all([
    getCandles("kripto", "BTCUSDT", "1h", 300).then(canli).catch(() => null),
    getCandles("kripto", instrument.symbol, "1h", 300).then(canli).catch(() => null),
  ]);
  if (!lider || !takipci) return null;
  return oncuKripto({ lider, takipci, liderTicker: "BTC" });
}

async function oncuHisseOlcumu(instrument: Instrument): Promise<AltSinyal | null> {
  const esleme = TEDARIK_ZINCIRI[instrument.symbol];
  const seans = SEANSLAR[instrument.market];
  if (!esleme || !seans || instrument.market === "abd") return null;
  const [takipci, lider] = await Promise.all([
    getCandles(instrument.market, instrument.symbol, "1d", 300).then(canli).catch(() => null),
    getCandles("abd", esleme.symbol, "1d", 300).then(canli).catch(() => null),
  ]);
  if (!takipci || !lider) return null;
  return oncuHisse({
    takipci,
    takipciSeans: seans,
    lider,
    liderSeans: SEANSLAR.abd!,
    liderTicker: esleme.symbol,
  });
}

async function dikkatOlcumu(instrument: Instrument): Promise<AltSinyal | null> {
  const sayfa = WIKI_SAYFA[instrument.symbol];
  if (!sayfa) return null;
  const [goruntulenme, mumlar] = await Promise.all([
    wikiGoruntulenme(sayfa),
    getCandles(instrument.market, instrument.symbol, "1d", 300).then(canli).catch(() => null),
  ]);
  if (!goruntulenme || !mumlar) return null;
  const tz = SEANSLAR[instrument.market]?.tz ?? "UTC";
  return dikkatOlc({ goruntulenme, mumlar, tz, sayfa: sayfa.replace(/_/g, " ") });
}

const TTL = 15 * 60_000;
const bellek = new Map<string, { biter: number; soz: Promise<AltSinyal[]> }>();
const anahtarOf = (i: Instrument) => `alt:v5:${i.market}:${i.symbol}`;

/** Bir varlığın bütün alternatif sinyalleri (olmayanlar listede yok). */
export function alternatifOlcumu(instrument: Instrument): Promise<AltSinyal[]> {
  const anahtar = anahtarOf(instrument);
  const kayit = bellek.get(anahtar);
  if (kayit && kayit.biter > Date.now()) return kayit.soz;
  const soz = (async () => {
    const paylasilan = (await paylasilanOku<AltSinyal[]>([anahtar])).get(anahtar);
    if (paylasilan) return paylasilan.deger;
    const sonuclar = await Promise.all([
      oncuKriptoOlcumu(instrument).catch(() => null),
      oncuHisseOlcumu(instrument).catch(() => null),
      dikkatOlcumu(instrument).catch(() => null),
      kaldiracSinyali(instrument).catch(() => null),
      stablecoinSinyali(instrument).catch(() => null),
      korkuSinyali(instrument).catch(() => null),
    ]);
    const liste = sonuclar.filter((s): s is AltSinyal => s !== null);
    await paylasilanYaz(anahtar, liste, TTL);
    return liste;
  })();
  bellek.set(anahtar, { biter: Date.now() + TTL, soz });
  if (bellek.size > 2000) for (const [k, v] of bellek) if (v.biter < Date.now()) bellek.delete(k);
  return soz;
}

/** Zaman sınırlı: süre dolarsa boş liste; ölçüm arka planda önbelleğe girer. */
export function alternatifSinirli(instrument: Instrument, sureMs = 6_000): Promise<AltSinyal[]> {
  return Promise.race([
    alternatifOlcumu(instrument),
    new Promise<AltSinyal[]>((resolve) => {
      const z = setTimeout(() => resolve([]), sureMs);
      (z as { unref?: () => void }).unref?.();
    }),
  ]);
}

/** Yalnızca önbellekten (toplu tarama için); ağa çıkmaz. */
export async function alternatifOnbellekten(instrument: Instrument): Promise<AltSinyal[]> {
  const anahtar = anahtarOf(instrument);
  const kayit = bellek.get(anahtar);
  if (kayit && kayit.biter > Date.now()) {
    return Promise.race([
      kayit.soz,
      new Promise<AltSinyal[]>((resolve) => {
        const z = setTimeout(() => resolve([]), 50);
        (z as { unref?: () => void }).unref?.();
      }),
    ]);
  }
  return (await paylasilanOku<AltSinyal[]>([anahtar])).get(anahtar)?.deger ?? [];
}
