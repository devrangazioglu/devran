/** API route'larının döndürdüğü gövdelerin paylaşılan tipleri. */

import type { Analysis, SignalLabel } from "./analysis";
import type { BuyukIslemler } from "./binance";
import type { KrediOzeti } from "./credits";
import type { Candle, DataSource, Instrument, Interval, MarketId, Quote } from "./markets/types";
import type { Commentary } from "./commentary";
import type { Fundamentals } from "./fundamentals";
import type { SadeOzet } from "./sade-ozet";
import type { SkorDegisimi } from "./degisim";
import type { LensSatiri } from "./lens";
import type { KriptoRontgen } from "./kripto-rontgen";
import type { AnalizModu } from "./plans";

export type MarketsResponse = {
  market: MarketId;
  source: DataSource;
  updatedAt: number;
  quotes: Quote[];
};


export type LensResponse = { satirlar: LensSatiri[] };

export type AnalyzeResponse = {
  /** Hangi modda üretildi. Basitte diğer periyotlar, skor değişimi ve büyük işlemler boş gelir. */
  mod: AnalizModu;
  analysis: Analysis;
  commentary: Commentary;
  /** Teknik analiz bilmeyenler için kısa özet. */
  plain: SadeOzet;
  /** Yaklaşık bir gün önceye göre skor farkı ve gerekçesi; veri yetmezse null. */
  degisim: SkorDegisimi | null;
  /** Kripto Röntgeni (yalnızca kriptoda; veri yoksa null). */
  rontgen?: KriptoRontgen | null;
  /** Temel analiz; hisse dışındaki varlıklarda ya da veri yoksa null. */
  fundamentals: Fundamentals | null;
  /** Teknik sinyal ile temel puanın birlikte okunuşu (çeviri anahtarı). */
  overallKey: string | null;
  /** Analiz metinleri aktif dilde hazır değilse arayüz not gösterir. */
  analysisLocalized: boolean;
  /** Bu istekten sonraki kredi durumu; defter tutulamıyorsa null. */
  kredi: KrediOzeti | null;
  /** Kriptoda son büyük işlemler (balina emirleri); diğerlerinde null. */
  buyukIslemler?: BuyukIslemler | null;
  quote: Quote | null;
  candles: Candle[];
  series: {
    ema21: (number | null)[];
    ema50: (number | null)[];
    ema200: (number | null)[];
    bbUpper: (number | null)[];
    bbLower: (number | null)[];
    rsi: (number | null)[];
    macd: (number | null)[];
    macdSignal: (number | null)[];
    macdHistogram: (number | null)[];
  };
  timeframes: {
    interval: Interval;
    signal: SignalLabel;
    score: number;
    confidence: number;
  }[];
};

export type ScanRow = {
  id: string;
  market: MarketId;
  symbol: string;
  name: string;
  ticker: string;
  currency: string;
  price: number;
  changePercent: number;
  volume: number;
  signal: SignalLabel;
  score: number;
  confidence: number;
  rsi: number | null;
  adx: number | null;
  atrPercent: number;
  trendLabelKey: string;
  regimeKey: string;
  /** Temel analiz puanı (0–100); hisse değilse ya da veri yoksa null. */
  fundamental: number | null;
  patterns: string[];
};

export type ScanResponse = {
  market: MarketId | "mixed";
  interval: Interval;
  source: DataSource;
  updatedAt: number;
  scanned: number;
  rows: ScanRow[];
  kredi: KrediOzeti | null;
};

export type SearchResponse = { results: Instrument[] };

export type AbonelikResponse = {
  ozet: KrediOzeti | null;
  /** Ödeme sağlayıcısı bağlı mı? Değilse arayüz sahte ödeme formu göstermez. */
  odemeAcik: boolean;
};

/** `kod`, arayüzün hatayı tanıyıp doğru eylemi sunması için. */
export type ApiError = { error: string; kod?: string };

/**
 * API hatası.
 *
 * Mesaj kullanıcıya gösterilebilir; `kod` ise makine okunur: arayüz "kredi
 * bitti" ile "sağlayıcı düştü" arasındaki farkı buradan anlar ve doğru
 * yönlendirmeyi (ör. planlar sayfası) gösterir.
 */
export class ApiHatasi extends Error {
  constructor(
    message: string,
    readonly kod?: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ApiHatasi";
  }
}

/** Kalan kredi değiştiğinde yayınlanan tarayıcı olayı (bkz. KrediRozeti). */
export const KREDI_OLAYI = "fibonex:kredi";
export type KrediOlayi = { kalan: number };

/** Yanıtta kredi özeti varsa menüdeki rozete haber verir. */
export function krediYayinla(govde: unknown): void {
  if (typeof window === "undefined" || !govde || typeof govde !== "object") return;
  const kredi = (govde as { kredi?: { kalan?: unknown } | null }).kredi;
  if (kredi && typeof kredi.kalan === "number") {
    window.dispatchEvent(new CustomEvent<KrediOlayi>(KREDI_OLAYI, { detail: { kalan: kredi.kalan } }));
  }
}

/** JSON getirir; hata gövdesindeki mesajı fırlatır. */
export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, cache: "no-store" });
  const body = (await response.json().catch(() => null)) as T | ApiError | null;
  krediYayinla(body);

  if (!response.ok) {
    const hata = body && typeof body === "object" && "error" in body ? (body as ApiError) : null;
    throw new ApiHatasi(
      hata?.error ?? `İstek başarısız (${response.status})`,
      hata?.kod,
      response.status,
    );
  }
  if (!body) throw new Error("Sunucudan boş yanıt geldi.");
  return body as T;
}
