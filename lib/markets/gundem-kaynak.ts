/**
 * Gündem verisini toplar (bkz. `lib/gundem.ts`).
 *
 * Beş liste beş ayrı istek demek; her ziyaretçi için yeniden çekilmez. Sonuç
 * 5 dakika bellekte ve sunucu örnekleri arasında paylaşılan önbellekte tutulur.
 * Bir kaynak yanıt vermezse o liste boş kalır, diğerleri gösterilir; hiçbiri
 * yanıt vermezse 6 saate kadar eski sonuç kullanılır.
 */

import { fetchMarkets, STABIL_COINLER } from "../binance";
import {
  binanceHisseleri,
  cmcAramaCoz,
  coingeckoCoz,
  gundemBirlestir,
  hacimliler,
  OKX_EN_DUSUK_HACIM,
  okxKriptoOlmayanlar,
  okxSatirlari,
  yukselenler,
  type Gundem,
  type GundemListesi,
} from "../gundem";
import { paylasilanBayatOku, paylasilanOku, paylasilanYaz } from "./cache-store";

const COINGECKO = process.env.COINGECKO_API_BASE ?? "https://api.coingecko.com/api/v3";
const CMC = process.env.CMC_DATA_API_BASE ?? "https://api.coinmarketcap.com/data-api/v3";
const OKX = process.env.OKX_API_BASE ?? "https://www.okx.com";

const TAZE_MS = 5 * 60_000;
const BAYAT_MS = 6 * 3_600_000;
const ANAHTAR = "gundem:v2";
const HISSE_ANAHTARI = "gundem:hisseler:v1";
const HISSE_OMRU_MS = 6 * 3_600_000;
const BINANCE_WEB = process.env.BINANCE_WEB_BASE ?? "https://www.binance.com";

/** Testlerde ve kapalı ağda dışarı çıkılmaz (diğer kaynaklarla aynı kural). */
const disariKapali = () => Boolean(process.env.MARKET_API_BASE);

async function jsonGetir(adres: string): Promise<unknown> {
  if (disariKapali()) return null;
  try {
    const yanit = await fetch(adres, {
      headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; Fibonex360/1.0)" },
      signal: AbortSignal.timeout(6_000),
      cache: "no-store",
    });
    return yanit.ok ? await yanit.json() : null;
  } catch {
    return null;
  }
}

type Hisseler = { binance: string[]; okx: string[] };
let hisseBellegi: { biter: number; soz: Promise<Hisseler> } | null = null;

/**
 * Borsaların coin olmayan (hisse/fon) tokenları. Liste nadiren değişir ve
 * yanıtlar büyük (yüzlerce KB); 6 saatte bir çekilir, örnekler arasında paylaşılır.
 */
function hisseler(): Promise<Hisseler> {
  if (hisseBellegi && hisseBellegi.biter > Date.now()) return hisseBellegi.soz;
  const soz = (async (): Promise<Hisseler> => {
    const kayit = (await paylasilanOku<Hisseler>([HISSE_ANAHTARI])).get(HISSE_ANAHTARI)?.deger;
    if (kayit?.binance?.length || kayit?.okx?.length) return kayit;
    const [b, o] = await Promise.all([
      jsonGetir(`${BINANCE_WEB}/bapi/asset/v2/public/asset-service/product/get-products?includeEtf=true`),
      jsonGetir(`${OKX}/api/v5/public/instruments?instType=SPOT`),
    ]);
    const yeni = { binance: binanceHisseleri(b), okx: okxKriptoOlmayanlar(o) };
    if (yeni.binance.length || yeni.okx.length) await paylasilanYaz(HISSE_ANAHTARI, yeni, HISSE_OMRU_MS);
    return yeni;
  })().catch(() => ({ binance: [], okx: [] }));
  hisseBellegi = { biter: Date.now() + HISSE_OMRU_MS, soz };
  // Alınamadıysa 6 saat beklemesin: 10 dakika sonra yeniden denensin.
  void soz.then((h) => {
    if (!h.binance.length && !h.okx.length && hisseBellegi?.soz === soz) {
      hisseBellegi.biter = Date.now() + 10 * 60_000;
    }
  });
  return soz;
}

async function binanceListeleri(
  disla: Set<string>,
): Promise<{ listeler: GundemListesi[]; analiz?: Set<string> }> {
  try {
    const { tickers, source } = await fetchMarkets("USDT");
    if (source !== "canli") throw new Error("demo");
    const satirlar = tickers.filter((t) => !disla.has(t.base.toUpperCase())).map((t) => ({
      base: t.base,
      degisim: t.priceChangePercent,
      hacim: t.quoteVolume,
      stabil: t.stabil,
    }));
    return {
      listeler: [
        { kaynak: "binance-yukselen", semboller: yukselenler(satirlar) },
        { kaynak: "binance-hacim", semboller: hacimliler(satirlar) },
      ],
      analiz: new Set(tickers.filter((t) => !t.stabil).map((t) => t.base.toUpperCase())),
    };
  } catch {
    return {
      listeler: [
        { kaynak: "binance-yukselen", semboller: [] },
        { kaynak: "binance-hacim", semboller: [] },
      ],
    };
  }
}

async function topla(): Promise<Gundem> {
  const { binance: bHisse, okx: oHisse } = await hisseler();
  const [gecko, cmc, okx, binance] = await Promise.all([
    jsonGetir(`${COINGECKO}/search/trending`),
    jsonGetir(`${CMC}/topsearch/rank?timeframe=24h`),
    jsonGetir(`${OKX}/api/v5/market/tickers?instType=SPOT`),
    binanceListeleri(new Set(bHisse)),
  ]);
  const okxDisla = new Set(oHisse);
  const okxSatir = okxSatirlari(okx, STABIL_COINLER).filter((r) => !okxDisla.has(r.base.toUpperCase()));
  return gundemBirlestir(
    [
      { kaynak: "coingecko-aranan", semboller: coingeckoCoz(gecko) },
      { kaynak: "cmc-aranan", semboller: cmcAramaCoz(cmc) },
      ...binance.listeler,
      { kaynak: "okx-yukselen", semboller: yukselenler(okxSatir, OKX_EN_DUSUK_HACIM) },
    ],
    binance.analiz,
  );
}

const dolu = (g: Gundem | null | undefined): g is Gundem =>
  Boolean(g && g.listeler.some((l) => l.semboller.length > 0));

let bellek: { biter: number; soz: Promise<Gundem> } | null = null;
let sonIyi: Gundem | null = null;

async function getirVeSakla(): Promise<Gundem> {
  const paylasilan = (await paylasilanOku<Gundem>([ANAHTAR])).get(ANAHTAR)?.deger;
  if (dolu(paylasilan)) {
    sonIyi = paylasilan;
    return paylasilan;
  }

  const yeni = await topla();
  if (dolu(yeni)) {
    sonIyi = yeni;
    await paylasilanYaz(ANAHTAR, yeni, TAZE_MS);
    return yeni;
  }

  // Hiçbir kaynak yanıt vermedi: eski sonuç, yaşı belli olarak (zaman alanı).
  if (sonIyi && Date.now() - sonIyi.zaman < BAYAT_MS) return sonIyi;
  const bayat = (await paylasilanBayatOku<Gundem>([ANAHTAR])).get(ANAHTAR)?.deger;
  if (dolu(bayat) && Date.now() - bayat.zaman < BAYAT_MS) return bayat;
  return yeni;
}

/** Güncel gündem (en çok 5 dakikalık). Hiçbir zaman hata fırlatmaz. */
export function gundemGetir(): Promise<Gundem> {
  if (bellek && bellek.biter > Date.now()) return bellek.soz;
  const soz = getirVeSakla().catch(() => gundemBirlestir([]));
  bellek = { biter: Date.now() + TAZE_MS, soz };
  // Boş sonuç 5 dakika boyunca tutulmasın: bir dakika sonra yeniden denensin.
  void soz.then((g) => {
    if (!dolu(g) && bellek?.soz === soz) bellek.biter = Date.now() + 60_000;
  });
  return soz;
}

/** Testler için. */
export function _gundemSifirla() {
  bellek = null;
  hisseBellegi = null;
  sonIyi = null;
}
