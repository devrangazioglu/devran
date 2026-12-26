/**
 * Gölge Piyasa verisi: hangi varlığın gölgesi nedir, veri nereden gelir.
 *
 * Hesap `lib/golge.ts`'te (saf). Bu dosya yalnızca eşlemeyi ve veriyi bilir.
 *
 * Gölge seçimi, bilgi değerine göre sırayla:
 *   1. ADR — şirketin kendisi ABD'de işlem görüyorsa (Toyota → TM).
 *      Şirkete özel haberi de taşır.
 *   2. Ülke ETF'si — ABD'de işlem gören ülke fonu (Japonya → EWJ). Şirkete
 *      özel değil ama piyasanın gece hareketini taşır; hissenin ona ne kadar
 *      duyarlı olduğunu sınama (beta) zaten ölçer.
 *   3. ABD hisseleri ve endeksleri için gece de işlem gören vadeliler
 *      (S&P 500 → ES, Nasdaq → NQ, Dow → YM).
 *   4. Kripto için Coinbase (USD) fiyatı: bölgesel talep primi.
 *
 * Kanada bilerek yok: Toronto New York'la aynı saatlerde açık, gölgesi
 * kendisiyle eşzamanlı ve bilgi taşımıyor.
 *
 * Bir gölge sembolü çözülemezse (kaynakta yoksa) sıradaki denenir; hiçbiri
 * yoksa ölçüm `null` döner ve kart gösterilmez. Uydurulmaz.
 */

import { golgeOlc, primOlc, type GolgeOlcum, type GolgeTuru, type Seans } from "../golge";
import { splitSymbol, STABIL_COINLER } from "../binance";
import { paylasilanOku, paylasilanYaz } from "./cache-store";
import { getCandles } from "./provider";
import { fetchTvCandles } from "./tv-mum";
import type { Candle, Instrument, MarketId } from "./types";

/* ────────────────────────── Seanslar ────────────────────────── */

export const SEANSLAR: Partial<Record<MarketId, Seans>> = {
  abd: { tz: "America/New_York", acilis: [9, 30], kapanis: [16, 0] },
  bist: { tz: "Europe/Istanbul", acilis: [10, 0], kapanis: [18, 0] },
  cin: { tz: "Asia/Shanghai", acilis: [9, 30], kapanis: [15, 0] },
  japonya: { tz: "Asia/Tokyo", acilis: [9, 0], kapanis: [15, 30] },
  hongkong: { tz: "Asia/Hong_Kong", acilis: [9, 30], kapanis: [16, 0] },
  hindistan: { tz: "Asia/Kolkata", acilis: [9, 15], kapanis: [15, 30] },
  ingiltere: { tz: "Europe/London", acilis: [8, 0], kapanis: [16, 30] },
  almanya: { tz: "Europe/Berlin", acilis: [9, 0], kapanis: [17, 30] },
  fransa: { tz: "Europe/Paris", acilis: [9, 0], kapanis: [17, 30] },
  kore: { tz: "Asia/Seoul", acilis: [9, 0], kapanis: [15, 30] },
  tayvan: { tz: "Asia/Taipei", acilis: [9, 0], kapanis: [13, 30] },
  // Tadawul pazar–perşembe açık.
  suudi: { tz: "Asia/Riyadh", acilis: [10, 0], kapanis: [15, 0], haftaSonu: [5, 6] },
};

/* ────────────────────────── Eşlemeler ────────────────────────── */

type GolgeTanimi = {
  tur: Exclude<GolgeTuru, "prim">;
  /** TradingView tam adı. */
  tv: string;
  ticker: string;
  /** Gece seansı gerekir mi (vadeliler). */
  genis?: boolean;
};

const adr = (tv: string): GolgeTanimi => ({ tur: "adr", tv, ticker: tv.split(":")[1] });
const etf = (tv: string): GolgeTanimi => ({ tur: "etf", tv, ticker: tv.split(":")[1] });

/**
 * ABD'de borsada (OTC değil) işlem gören depo sertifikaları. OTC'dekiler
 * bilerek yok: hacimleri çoğu gün fiyat oluşturmaya yetmiyor.
 */
export const ADR: Record<string, GolgeTanimi> = {
  // Japonya
  "7203.T": adr("NYSE:TM"),
  "6758.T": adr("NYSE:SONY"),
  "8306.T": adr("NYSE:MUFG"),
  "8316.T": adr("NYSE:SMFG"),
  "8411.T": adr("NYSE:MFG"),
  "7267.T": adr("NYSE:HMC"),
  // Hong Kong
  "9988.HK": adr("NYSE:BABA"),
  "0005.HK": adr("NYSE:HSBC"),
  "9618.HK": adr("NASDAQ:JD"),
  "9888.HK": adr("NASDAQ:BIDU"),
  "9999.HK": adr("NASDAQ:NTES"),
  "1024.HK": etf("AMEX:KWEB"),
  // Hindistan
  "INFY.NS": adr("NYSE:INFY"),
  "HDFCBANK.NS": adr("NYSE:HDB"),
  "ICICIBANK.NS": adr("NYSE:IBN"),
  // İngiltere
  "SHEL.L": adr("NYSE:SHEL"),
  "HSBA.L": adr("NYSE:HSBC"),
  "ULVR.L": adr("NYSE:UL"),
  "BP.L": adr("NYSE:BP"),
  "GSK.L": adr("NYSE:GSK"),
  "RIO.L": adr("NYSE:RIO"),
  "BATS.L": adr("NYSE:BTI"),
  "DGE.L": adr("NYSE:DEO"),
  "BARC.L": adr("NYSE:BCS"),
  "LLOY.L": adr("NYSE:LYG"),
  "NWG.L": adr("NYSE:NWG"),
  "VOD.L": adr("NASDAQ:VOD"),
  "REL.L": adr("NYSE:RELX"),
  // Almanya
  "SAP.DE": adr("NYSE:SAP"),
  "DBK.DE": adr("NYSE:DB"),
  // Fransa
  "TTE.PA": adr("NYSE:TTE"),
  "SAN.PA": adr("NASDAQ:SNY"),
  // Kore
  "105560.KS": adr("NYSE:KB"),
  "055550.KS": adr("NYSE:SHG"),
  "005490.KS": adr("NYSE:PKX"),
  // Tayvan
  "2330.TW": adr("NYSE:TSM"),
  "2303.TW": adr("NYSE:UMC"),
  "3711.TW": adr("NYSE:ASX"),
  "2412.TW": adr("NYSE:CHT"),
  // Türkiye
  "TCELL.IS": adr("NYSE:TKC"),
};

/** ABD'de işlem gören ülke fonları. */
export const ULKE_ETF: Partial<Record<MarketId, GolgeTanimi>> = {
  cin: etf("AMEX:ASHR"),
  japonya: etf("AMEX:EWJ"),
  hongkong: etf("AMEX:EWH"),
  hindistan: etf("AMEX:EPI"),
  ingiltere: etf("AMEX:EWU"),
  almanya: etf("AMEX:EWG"),
  fransa: etf("AMEX:EWQ"),
  kore: etf("AMEX:EWY"),
  tayvan: etf("AMEX:EWT"),
  suudi: etf("AMEX:KSA"),
  bist: etf("NASDAQ:TUR"),
};

const ES: GolgeTanimi = { tur: "vadeli", tv: "CME_MINI:ES1!", ticker: "ES", genis: true };
const NQ: GolgeTanimi = { tur: "vadeli", tv: "CME_MINI:NQ1!", ticker: "NQ", genis: true };
const YM: GolgeTanimi = { tur: "vadeli", tv: "CBOT_MINI:YM1!", ticker: "YM", genis: true };

/** Nasdaq 100'ün ağır teknoloji hisseleri: gölgeleri NQ. */
const NQ_HISSELERI = new Set([
  "AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA", "AVGO", "NFLX", "AMD", "ADBE",
  "INTC", "CSCO", "QCOM", "PLTR", "COIN", "ORCL", "CRM", "UBER",
]);

/**
 * Ana para biriminin dolar karşısındaki kuru: 1 USD kaç ana birim.
 * `ters`: kaynakta tersi yayımlanıyor (EURUSD), çevrilmesi gerekir.
 * Sabit kurlu para birimleri (HKD, SAR) yok: kur hareketi sıfır sayılır.
 */
const KUR: Record<string, { tv: string; ters: boolean }> = {
  JPY: { tv: "FX:USDJPY", ters: false },
  EUR: { tv: "FX:EURUSD", ters: true },
  GBP: { tv: "FX:GBPUSD", ters: true },
  GBX: { tv: "FX:GBPUSD", ters: true },
  TRY: { tv: "FX:USDTRY", ters: false },
  CNY: { tv: "FX_IDC:USDCNY", ters: false },
  INR: { tv: "FX_IDC:USDINR", ters: false },
  KRW: { tv: "FX_IDC:USDKRW", ters: false },
  TWD: { tv: "FX_IDC:USDTWD", ters: false },
};

/** Bir varlık için denenecek gölgeler (en bilgilisi önce). */
export function golgeAdaylari(instrument: Instrument): GolgeTanimi[] {
  const { market, symbol, kind } = instrument;
  if (market === "abd") {
    if (symbol === "^IXIC" || symbol === "^NDX") return [NQ];
    if (symbol === "^DJI") return [YM];
    if (kind === "endeks") return [ES];
    return NQ_HISSELERI.has(symbol) ? [NQ, ES] : [ES];
  }
  if (!SEANSLAR[market]) return [];
  const adaylar: GolgeTanimi[] = [];
  if (ADR[symbol]) adaylar.push(ADR[symbol]);
  const ulke = ULKE_ETF[market];
  if (ulke && !adaylar.some((a) => a.tv === ulke.tv)) adaylar.push(ulke);
  return adaylar;
}

/* ────────────────────────── Veri ────────────────────────── */

/** Saatlik gölge mumu: ~300 seans geçmişi için 2000 mum. */
const GOLGE_MUM = 2000;
const BELLEK_TTL = 10 * 60_000;
const SONUC_TTL = 10 * 60_000;

const mumBellegi = new Map<string, { biter: number; soz: Promise<Candle[] | null> }>();

/** Aynı gölgeyi isteyen eşzamanlı analizler tek isteği paylaşır. */
function saatlikMumlar(tv: string, genis: boolean): Promise<Candle[] | null> {
  const anahtar = `${tv}:${genis ? "g" : "r"}`;
  const kayit = mumBellegi.get(anahtar);
  if (kayit && kayit.biter > Date.now()) return kayit.soz;
  const soz = fetchTvCandles(tv, "1h", GOLGE_MUM, 12_000, genis ? "extended" : "regular")
    .then(({ candles }) => (candles.length >= 30 ? candles : null))
    .catch(() => null);
  mumBellegi.set(anahtar, { biter: Date.now() + BELLEK_TTL, soz });
  if (mumBellegi.size > 200) {
    for (const [k, v] of mumBellegi) if (v.biter < Date.now()) mumBellegi.delete(k);
  }
  return soz;
}

/**
 * 1 USD kaç `paraBirimi`: kur mumları (saatlik ya da günlük). Tanımsız ya da
 * sabit kurlu para biriminde null.
 */
export async function kurMumlari(paraBirimi: string, periyot: "1h" | "1d" = "1h"): Promise<Candle[] | null> {
  const tanim = KUR[paraBirimi];
  if (!tanim) return null;
  const mumlar =
    periyot === "1h"
      ? await saatlikMumlar(tanim.tv, true)
      : await gunlukMumlar(tanim.tv);
  if (!mumlar || !tanim.ters) return mumlar;
  return mumlar.map((m) => ({
    ...m,
    open: 1 / m.open,
    close: 1 / m.close,
    high: 1 / m.low,
    low: 1 / m.high,
  }));
}

function gunlukMumlar(tv: string): Promise<Candle[] | null> {
  const anahtar = `${tv}:1d`;
  const kayit = mumBellegi.get(anahtar);
  if (kayit && kayit.biter > Date.now()) return kayit.soz;
  const soz = fetchTvCandles(tv, "1d", 300)
    .then(({ candles }) => (candles.length >= 30 ? candles : null))
    .catch(() => null);
  mumBellegi.set(anahtar, { biter: Date.now() + 60 * 60_000, soz });
  return soz;
}

/** Dolara sabitlenmiş para birimleri: kur hareketi yok sayılır. */
export const SABIT_KUR = new Set(["USD", "USDT", "HKD", "SAR"]);

/* ────────────────────────── Coinbase ────────────────────────── */

const COINBASE = process.env.COINBASE_API_BASE ?? "https://api.exchange.coinbase.com";

/** Coinbase'in saatlik mumları (son 300). Yoksa (coin listelenmemiş) null. */
export async function coinbaseMumlari(base: string): Promise<Candle[] | null> {
  // Testlerde ve kapalı ağda (sahte sunucu tanımlıyken) dışarı çıkılmaz;
  // grafik akışı ve aktarıcı için de kural aynı.
  if (process.env.MARKET_API_BASE && !process.env.COINBASE_API_BASE) return null;
  const anahtar = `coinbase:${base}`;
  const kayit = mumBellegi.get(anahtar);
  if (kayit && kayit.biter > Date.now()) return kayit.soz;
  const soz = (async () => {
    try {
      const yanit = await fetch(`${COINBASE}/products/${encodeURIComponent(base)}-USD/candles?granularity=3600`, {
        headers: { "user-agent": "fibonex360/1.0", accept: "application/json" },
        signal: AbortSignal.timeout(6_000),
        cache: "no-store",
      });
      if (!yanit.ok) return null;
      const satirlar = (await yanit.json()) as unknown;
      if (!Array.isArray(satirlar)) return null;
      const mumlar: Candle[] = [];
      for (const s of satirlar) {
        if (!Array.isArray(s) || s.length < 6) continue;
        const [zaman, dusuk, yuksek, acilis, kapanis, hacim] = s.map(Number);
        if (!Number.isFinite(zaman) || !(kapanis > 0)) continue;
        const openTime = zaman * 1000;
        mumlar.push({
          openTime,
          open: acilis,
          high: yuksek,
          low: dusuk,
          close: kapanis,
          volume: hacim,
          closeTime: openTime + 3_600_000 - 1,
          quoteVolume: hacim * kapanis,
          trades: 0,
        });
      }
      return mumlar.length >= 30 ? mumlar.sort((a, b) => a.openTime - b.openTime) : null;
    } catch {
      return null;
    }
  })();
  mumBellegi.set(anahtar, { biter: Date.now() + BELLEK_TTL, soz });
  return soz;
}

/** Fiyatı dolara bağlı coinlerde prim anlamsız. */
const SABIT_DEGERLI = STABIL_COINLER;

async function primOlcumu(instrument: Instrument): Promise<GolgeOlcum | null> {
  const { base, quote } = splitSymbol(instrument.symbol);
  if (quote !== "USDT" || SABIT_DEGERLI.has(base)) return null;
  const [binance, coinbase] = await Promise.all([
    getCandles("kripto", instrument.symbol, "1h", 300)
      .then((r) => (r.source === "canli" ? r.candles : null))
      .catch(() => null),
    coinbaseMumlari(base),
  ]);
  if (!binance || !coinbase) return null;
  return primOlc({ binance, coinbase, golgeTicker: `Coinbase ${base}-USD` });
}

async function seansOlcumu(instrument: Instrument): Promise<GolgeOlcum | null> {
  const seans = SEANSLAR[instrument.market];
  const adaylar = golgeAdaylari(instrument);
  if (!seans || adaylar.length === 0) return null;

  const gunlukSoz = getCandles(instrument.market, instrument.symbol, "1d", 300)
    .then((r) => (r.source === "canli" ? r.candles : null))
    .catch(() => null);
  // Gölge dolar cinsinden; ana varlık dolar değilse kur hareketi de katılır.
  const kurSoz = instrument.market === "abd" ? Promise.resolve(null) : kurMumlari(instrument.currency);

  for (const aday of adaylar) {
    const [gunluk, golge, kur] = await Promise.all([gunlukSoz, saatlikMumlar(aday.tv, Boolean(aday.genis)), kurSoz]);
    if (!gunluk) return null;
    if (!golge) continue;
    const olcum = golgeOlc({ tur: aday.tur, golgeTicker: aday.ticker, seans, gunluk, golge, kur });
    if (olcum) return olcum;
  }
  return null;
}

const sonucBellegi = new Map<string, { biter: number; soz: Promise<GolgeOlcum | null> }>();

/**
 * Bir varlığın gölge ölçümü (yoksa null). Sonuç 10 dakika saklanır; tarama
 * aynı varlığı tekrar istediğinde ağa çıkılmaz.
 */
export function golgeOlcumu(instrument: Instrument): Promise<GolgeOlcum | null> {
  const anahtar = `golge:v1:${instrument.market}:${instrument.symbol}`;
  const kayit = sonucBellegi.get(anahtar);
  if (kayit && kayit.biter > Date.now()) return kayit.soz;

  const soz = (async () => {
    const paylasilan = (await paylasilanOku<GolgeOlcum | null>([anahtar])).get(anahtar);
    if (paylasilan) return paylasilan.deger;
    const olcum = await (instrument.market === "kripto" ? primOlcumu(instrument) : seansOlcumu(instrument)).catch(
      () => null,
    );
    await paylasilanYaz(anahtar, olcum, SONUC_TTL);
    return olcum;
  })();
  sonucBellegi.set(anahtar, { biter: Date.now() + SONUC_TTL, soz });
  if (sonucBellegi.size > 2000) {
    for (const [k, v] of sonucBellegi) if (v.biter < Date.now()) sonucBellegi.delete(k);
  }
  return soz;
}

/**
 * Yalnızca önbellekte hazır olan ölçüm; ağa çıkmaz. Tarayıcı onlarca varlığı
 * aynı anda tararken her biri için gölge verisi çekmek (kriptoda 60 ayrı
 * Coinbase isteği) taramayı yavaşlatır ve kaynakların hız sınırına takılır.
 * Detay sayfası ölçümü önbelleğe yazar; tarama oradan okur.
 */
export async function golgeOnbellekten(instrument: Instrument): Promise<GolgeOlcum | null> {
  const anahtar = `golge:v1:${instrument.market}:${instrument.symbol}`;
  const kayit = sonucBellegi.get(anahtar);
  if (kayit && kayit.biter > Date.now()) {
    return Promise.race([
      kayit.soz,
      new Promise<null>((resolve) => {
        const z = setTimeout(() => resolve(null), 50);
        (z as { unref?: () => void }).unref?.();
      }),
    ]);
  }
  return (await paylasilanOku<GolgeOlcum | null>([anahtar])).get(anahtar)?.deger ?? null;
}

/**
 * Zaman sınırlı sürüm: bağlam kurulurken analiz gölgeyi beklemekten
 * yavaşlamasın. Süre dolarsa gölgesiz devam edilir; ölçüm arka planda
 * tamamlanıp önbelleğe girer, bir sonraki açılışta hazırdır.
 */
export function golgeOlcumuSinirli(instrument: Instrument, sureMs = 6_000): Promise<GolgeOlcum | null> {
  return Promise.race([
    golgeOlcumu(instrument),
    new Promise<null>((resolve) => {
      const zamanlayici = setTimeout(() => resolve(null), sureMs);
      // Süre sayacı süreci (test, betik) açık tutmasın.
      (zamanlayici as { unref?: () => void }).unref?.();
    }),
  ]);
}
