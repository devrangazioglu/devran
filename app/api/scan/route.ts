import { NextResponse } from "next/server";

import { enYakinPeriyot, varlikPeriyotlari } from "@/lib/markets/anlik";

import { auth } from "@/auth";
import { uygulamaIstegi, yukseltmeNotu } from "@/lib/uygulama";
import { analyze } from "@/lib/analysis";
import type { ScanRow } from "@/lib/api-types";
import { krediHarca, krediIade, krediOzeti, kullanicidanDurum } from "@/lib/credits";
import { displayTicker } from "@/lib/markets/instruments";
import { analizBaglami } from "@/lib/markets/baglam";
import { getCandles, getInstruments, getQuotes, mapWithLimit } from "@/lib/markets/provider";
import { getFundamentals } from "@/lib/markets/temel";
import {
  isInterval,
  marketAktif,
  MarketDataError,
  MARKETS,
  parseInstrumentId,
  type DataSource,
  type Instrument,
  type Interval,
} from "@/lib/markets/types";
import { TARAMA_KREDISI } from "@/lib/plans";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { findUserByEmail } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Aynı anda en fazla kaç istek. Kripto sağlayıcısı yüksek hacme dayanıklıdır;
 * Yahoo tarafı çok daha çabuk hız sınırı uygular, bu yüzden daha yavaş gidilir.
 */
// Kripto dışı mumlar artık kotasız grafik akışından (bkz. `tv-mum.ts`); 3'lük
// sınır aktarıcının dakikada ~20 istek sınırı içindi.
const CONCURRENCY = { kripto: 6, diger: 6 } as const;

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Bu işlem için giriş yapmalısınız." }, { status: 401 });
  }
  const limiter = rateLimit(`scan:${session.user.email ?? clientIp(request)}`, 30, 60_000);
  if (!limiter.allowed) {
    return NextResponse.json(
      { error: "Çok sık tarama yapıldı, biraz bekleyip tekrar deneyin." },
      { status: 429, headers: { "retry-after": String(limiter.retryAfterSeconds) } },
    );
  }

  const { searchParams } = new URL(request.url);
  const marketParam = searchParams.get("market") ?? "kripto";
  const intervalParam = searchParams.get("interval") ?? "4h";
  const istenenLimit = Math.min(Math.max(Number(searchParams.get("limit") ?? 30), 5), 100);
  const idsParam = searchParams.get("ids");

  if (!marketAktif(marketParam)) {
    return NextResponse.json({ error: "Bu piyasa şu anda kapalı." }, { status: 404 });
  }
  if (!isInterval(intervalParam)) {
    return NextResponse.json({ error: "Geçersiz zaman dilimi." }, { status: 400 });
  }
  const interval = intervalParam as Interval;

  // Plan: tarama boyutu ve periyot hakkı buradan gelir.
  const email = session.user.email ?? "";
  const kullanici = email ? await findUserByEmail(email).catch(() => null) : null;
  const durum = kullanici ? kullanicidanDurum(kullanici) : null;

  if (durum && !durum.plan.periyotlar.includes(interval)) {
    return NextResponse.json(
      {
        error: `${interval} periyodu ${durum.plan.ad} planında kapalı.${yukseltmeNotu(request)}`,
        kod: "plan-periyot",
      },
      { status: 403 },
    );
  }
  // Takip listesi kendi sınırıyla taranır (istemci parça parça ister):
  // eskiden tarama sınırı uygulanıyor, planın izin verdiği takip listesinin
  // fazlası sayfada hiç görünmüyordu.
  const vitrin = !idsParam && searchParams.get("vitrin") === "1";
  const limit = idsParam
    ? Math.min(60, durum?.plan.takipSiniri ?? 60)
    : Math.min(vitrin ? 30 : istenenLimit, durum?.plan.taramaSiniri ?? istenenLimit);

  // Bir tarama çalıştırması bir kredi — kaç varlık tarandığından bağımsız.
  // Aynı tarama kısa süre içinde tekrarlanırsa (sayfa yenileme, sekme dönüşü)
  // ücret alınmaz.
  const anahtar = idsParam ? `tarama:takip:${interval}` : `tarama:${marketParam}:${interval}`;
  // Panelin özet listeleri (vitrin) ücretsizdir: panel açmak ya da piyasa
  // sekmesi değiştirmek kullanıcının bilmeden kredi harcamasına yol açıyordu.
  const harcama = email && !vitrin
    ? await krediHarca(email, anahtar, TARAMA_KREDISI)
    : ({ ok: true, ucretsiz: true, odenen: 0, durum: null } as const);

  if (!harcama.ok) {
    return NextResponse.json(
      {
        error:
          uygulamaIstegi(request)
            ? "Bu dönemki analiz krediniz bitti. Krediniz dönem yenilendiğinde yeniden dolar."
            : "Bu dönemki analiz krediniz bitti. Planlar sayfasından yükseltebilir ya da dönemin " +
              "yenilenmesini bekleyebilirsiniz.",
        kod: "kredi-yetersiz",
        kredi: krediOzeti(harcama.durum),
      },
      { status: 402 },
    );
  }

  try {
    // Taranacak varlıklar: ya verilen kimlikler (takip listesi) ya da piyasanın ilk N'i.
    let targets: { instrument: Instrument; price: number; changePercent: number; volume: number }[] = [];
    let source: DataSource = "canli";

    if (idsParam) {
      const ids = idsParam
        .split(",")
        .map((id) => parseInstrumentId(id.trim()))
        .filter((v): v is { market: typeof marketParam; symbol: string } => v !== null)
        .filter(({ market }) => marketAktif(market))
        .slice(0, limit);

      const quoteCache = new Map<string, Awaited<ReturnType<typeof getQuotes>>>();
      for (const { market } of ids) {
        if (!quoteCache.has(market)) {
          const quotes = await getQuotes(market, 60).catch(() => null);
          if (quotes) {
            quoteCache.set(market, quotes);
            if (quotes.source === "demo") source = "demo";
          }
        }
      }

      targets = ids.map(({ market, symbol }) => {
        const quote = quoteCache.get(market)?.quotes.find((q) => q.symbol === symbol);
        return {
          instrument:
            quote ??
            ({
              id: `${market}:${symbol}`,
              market,
              symbol,
              name: symbol,
              ticker: displayTicker(market, symbol),
              currency: MARKETS[market].currency,
              kind: market === "kripto" ? "kripto" : "hisse",
            } satisfies Instrument),
          price: quote?.price ?? 0,
          changePercent: quote?.changePercent ?? 0,
          volume: quote?.volume ?? 0,
        };
      });
    } else if (marketParam === "kripto") {
      const { quotes, source: quoteSource } = await getQuotes(marketParam, limit);
      source = quoteSource;
      targets = quotes.slice(0, limit).map((quote) => ({
        instrument: quote,
        price: quote.price,
        changePercent: quote.changePercent,
        volume: quote.volume,
      }));
    } else {
      // Kripto dışı piyasalarda fiyat listesi ayrıca çekilmez: taramada zaten
      // her sembolün mumları alınıyor, fiyat ve değişim oradan türetilir.
      // Aksi hâlde sembol başına iki istek atılır ve sağlayıcı hız sınırına
      // takılır (60 varlık = 120 istek).
      targets = (await getInstruments(marketParam, limit)).slice(0, limit).map((instrument) => ({
        instrument,
        price: 0,
        changePercent: 0,
        volume: 0,
      }));
    }

    if (targets.length === 0) {
      // Taranacak varlık yoksa ortada bir hizmet de yok; kredi geri verilir.
      if (email && harcama.ok && !harcama.ucretsiz) {
        await krediIade(email, anahtar, TARAMA_KREDISI);
      }
      return NextResponse.json({
        market: idsParam ? "mixed" : marketParam,
        interval,
        source,
        updatedAt: Date.now(),
        scanned: 0,
        rows: [],
        kredi: null,
      });
    }

    const concurrency = marketParam === "kripto" && !idsParam ? CONCURRENCY.kripto : CONCURRENCY.diger;
    // Hepsi başarısız olursa kullanıcıya boş tablo değil sebep gösterilir.
    let firstFailure: unknown = null;
    const rows = await mapWithLimit(targets, concurrency, async (target): Promise<ScanRow | null> => {
      const { instrument } = target;
      // Bu varlıkta olmayan periyotta en yakın desteklenene düş (ABD
      // taramasında 1 dk; gecikmeli bir varlık varsa onu 15 dk'da tarar).
      const effective = enYakinPeriyot(varlikPeriyotlari(instrument.market, instrument.symbol), interval);

      try {
        const { candles, source: candleSource } = await getCandles(
          instrument.market,
          instrument.symbol,
          effective,
          // Detay sayfasıyla aynı mum sayısı: farklı uzunlukta seri, aynı
          // varlık için farklı skor demek (EMA 200 ve geçmiş sınaması değişir).
          300,
        );
        const [baglam, temel] = await Promise.all([
          // Gölge Piyasa yalnızca önbellekten: tarama onlarca varlığı aynı anda
          // açar, her biri için ağa çıkmak taramayı yavaşlatırdı.
          analizBaglami(instrument, effective, { golge: "onbellek" }),
          instrument.kind === "hisse"
            ? getFundamentals(instrument.market, instrument.symbol)
            : Promise.resolve(null),
        ]);
        const analysis = analyze(instrument, effective, candles, candleSource, baglam);
        if (candleSource === "demo") source = "demo";
        const last = candles[candles.length - 1];
        return {
          id: instrument.id,
          market: instrument.market,
          symbol: instrument.symbol,
          name: instrument.name,
          ticker: instrument.ticker,
          currency: instrument.currency,
          price: target.price || analysis.price,
          changePercent: target.changePercent || analysis.changePercent,
          // Fiyat listesi çekilmediğinde hacim son mumdan gelir.
          volume: target.volume || last.quoteVolume,
          signal: analysis.signal,
          score: analysis.score,
          confidence: analysis.confidence,
          rsi: analysis.indicators.rsi,
          adx: analysis.indicators.adx,
          atrPercent: analysis.volatility.atrPercent,
          trendLabelKey: analysis.trendStrength.labelKey,
          regimeKey: analysis.regime.key,
          fundamental: temel?.score ?? null,
          patterns: analysis.patterns.map((p) => p.id),
        };
      } catch (error) {
        // Tek bir varlık düşerse tarama devam etsin; sebebi yine de sakla.
        firstFailure ??= error;
        return null;
      }
    });

    const clean = rows.filter((row): row is ScanRow => row !== null);
    if (clean.length === 0 && firstFailure) throw firstFailure;
    clean.sort((a, b) => b.score - a.score);

    return NextResponse.json({
      market: idsParam ? "mixed" : marketParam,
      interval,
      source,
      updatedAt: Date.now(),
      scanned: clean.length,
      rows: clean,
      kredi: krediOzeti(harcama.durum),
    });
  } catch (error) {
    if (email && harcama.ok && !harcama.ucretsiz) {
      await krediIade(email, anahtar, TARAMA_KREDISI);
    }
    const status = error instanceof MarketDataError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Tarama yapılamadı." },
      { status },
    );
  }
}
