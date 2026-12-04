import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { GolgeKarti, RadarKarti, RontgenKarti } from "@/components/GolgeKartlari";
import { kriptoRontgeniSinirli } from "@/lib/markets/kripto-kaynak";
import type { KriptoRontgen } from "@/lib/kripto-rontgen";
import { SadeOzetKarti } from "@/components/SadeOzet";
import SiteNav from "@/components/SiteNav";
import YasalBaglantilar from "@/components/YasalBaglantilar";
import { AssetAvatar, Change, MarketBadge, ScoreGauge, SignalBadge } from "@/components/ui";
import { analyze, type Analysis } from "@/lib/analysis";
import { formatPrice } from "@/lib/format";
import { intlTag, makeT, type Locale } from "@/lib/i18n";
import { localeHref } from "@/lib/i18n/routing";
import { getI18n } from "@/lib/i18n/server";
import { analizBaglami } from "@/lib/markets/baglam";
import { findStaticInstrument } from "@/lib/markets/instruments";
import { getCandles, getInstrument, normalizeSymbol } from "@/lib/markets/provider";
import { marketAktif, MARKETS, type Instrument, type MarketId } from "@/lib/markets/types";
import { sadeOzet } from "@/lib/sade-ozet";
import { breadcrumbJsonLd, dilAlternatifleri, ogLocale, SITE_NAME } from "@/lib/seo";

/**
 * Herkese açık varlık sayfası: `/analiz/<piyasa>/<sembol>`.
 *
 * Ayrıntılı analiz (`/varlik/…`) üye alanında ve kredi harcıyor; arama
 * motoru oraya giremediği için "BTC teknik analiz", "Toyota hisse yorumu"
 * gibi aramalarda site hiç görünmüyordu. Bu sayfa günlük periyotta aynı
 * motorun özetini herkese gösterir: skor, görünüm, sade özet ve (varsa)
 * Gölge Piyasa. Grafik, seviyeler, işlem planı ve diğer periyotlar ayrıntılı
 * analizde kalır.
 *
 * Kredi harcamaz; çıktı herkese aynıdır (yatırım tavsiyesi değildir).
 */

const PERIYOT = "1d" as const;

/** Yalnızca tanımlı listelerdeki varlıklar ve USDT kripto pariteleri. */
export async function kamuEnstrumani(market: string, ham: string): Promise<Instrument | null> {
  if (!marketAktif(market)) return null;
  const symbol = normalizeSymbol(market, decodeURIComponent(ham));
  if (!symbol) return null;
  if (market === "kripto") {
    return symbol.endsWith("USDT") ? getInstrument(market, symbol) : null;
  }
  return findStaticInstrument(market as MarketId, symbol);
}

async function kamuAnalizi(
  instrument: Instrument,
): Promise<{ analysis: Analysis; rontgen: KriptoRontgen | null } | null> {
  try {
    const { candles, source } = await getCandles(instrument.market, instrument.symbol, PERIYOT, 300);
    if (source !== "canli") return null;
    const [baglam, rontgen] = await Promise.all([
      analizBaglami(instrument, PERIYOT),
      kriptoRontgeniSinirli(instrument),
    ]);
    const analysis = analyze(instrument, PERIYOT, candles, source, {
      ...baglam,
      guvenTavani: rontgen?.guvenTavani ?? null,
    });
    return { analysis, rontgen };
  } catch {
    return null;
  }
}

export async function kamuMetadata(locale: Locale, market: string, symbol: string): Promise<Metadata> {
  const instrument = await kamuEnstrumani(market, symbol);
  if (!instrument) return { title: SITE_NAME };
  const t = makeT(locale);
  const title = t("public.title", { ticker: instrument.ticker, name: instrument.name });
  const description = t("public.description", { ticker: instrument.ticker, name: instrument.name });
  const yol = `/analiz/${instrument.market}/${encodeURIComponent(instrument.symbol)}`;
  return {
    title,
    description,
    alternates: dilAlternatifleri(yol, locale),
    openGraph: { type: "website", siteName: SITE_NAME, title, description, locale: ogLocale(locale) },
  };
}

export default async function KamuVarlik({
  locale: istenen,
  market,
  symbol,
}: {
  locale: Locale;
  market: string;
  symbol: string;
}) {
  const instrument = await kamuEnstrumani(market, symbol);
  if (!instrument) notFound();

  const { t, locale } = await getI18n(istenen);
  const intl = intlTag(locale);
  const yol = (path: string) => localeHref(locale, path);
  const sonuc = await kamuAnalizi(instrument);
  const analysis = sonuc?.analysis ?? null;
  const ozet = analysis ? sadeOzet(analysis, locale) : null;
  const ayrinti = `/varlik/${instrument.market}/${encodeURIComponent(instrument.symbol)}`;
  const marketAdi = t(MARKETS[instrument.market].labelKey as "market.kripto");

  const yapisalVeri = [
    breadcrumbJsonLd(
      [
        { ad: t("nav.home"), path: "/" },
        { ad: marketAdi, path: `/piyasa/${MARKETS[instrument.market].slug}` },
        { ad: instrument.ticker, path: `/analiz/${instrument.market}/${encodeURIComponent(instrument.symbol)}` },
      ],
      locale,
    ),
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(yapisalVeri) }} />
      <SiteNav locale={locale} />

      <main className="app-main">
        <div className="container">
          <nav className="dim" style={{ fontSize: 13, marginBottom: 12 }} aria-label="breadcrumb">
            <Link href={yol("/")}>{t("nav.home")}</Link> ·{" "}
            <Link href={yol(`/piyasa/${MARKETS[instrument.market].slug}`)}>{marketAdi}</Link> · {instrument.ticker}
          </nav>

          <div className="page-head">
            <div className="coin-cell">
              <AssetAvatar ticker={instrument.ticker} market={instrument.market} size={42} />
              <div>
                <h1>{t("public.h1", { ticker: instrument.ticker })}</h1>
                <p className="sub">
                  <span className="dim">{instrument.name}</span>
                  {analysis && (
                    <>
                      {" · "}
                      <span className="mono" style={{ color: "var(--text)", fontSize: 16 }}>
                        {formatPrice(analysis.price, intl)}
                      </span>{" "}
                      <span>{instrument.currency}</span> <Change value={analysis.changePercent} />
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="toolbar">
              <MarketBadge market={instrument.market} />
            </div>
          </div>

          {!analysis || !ozet ? (
            <div className="notice">{t("public.dataError")}</div>
          ) : (
            <div className="stack">
              <div className="card">
                <div className="kamu-ozet">
                  <div style={{ display: "grid", justifyItems: "center", gap: 10 }}>
                    <ScoreGauge score={analysis.score} signal={analysis.signal} />
                    <SignalBadge signal={analysis.signal} />
                  </div>
                  <div>
                    <p className="dim" style={{ fontSize: 13, marginBottom: 6 }}>
                      {t("public.dailyNote")}
                    </p>
                    <p style={{ fontSize: 15, marginBottom: 10 }}>
                      {t("asset.tally", {
                        buy: analysis.tally.buy,
                        sell: analysis.tally.sell,
                        neutral: analysis.tally.neutral,
                        trend: t(analysis.trendStrength.labelKey as "trend.strong"),
                        volatility: t(analysis.volatility.regimeKey as "vol.normal"),
                      })}
                    </p>
                    <p className="muted" style={{ fontSize: 14 }}>
                      {t("common.confidence")} %{analysis.confidence}
                    </p>
                  </div>
                </div>
              </div>

              <SadeOzetKarti ozet={ozet} />

              <RontgenKarti rontgen={sonuc?.rontgen ?? null} />

              {analysis.golge && <GolgeKarti golge={analysis.golge} />}
              {analysis.alternatif.length > 0 && <RadarKarti sinyaller={analysis.alternatif} />}

              <div className="card">
                <div className="card-title">{t("public.ctaTitle")}</div>
                <p className="muted" style={{ fontSize: 14, marginBottom: 14 }}>
                  {t("public.ctaText")}
                </p>
                <div className="toolbar" style={{ justifyContent: "flex-start" }}>
                  <Link href={ayrinti} className="btn btn-primary" rel="nofollow">
                    {t("public.ctaOpen")}
                  </Link>
                  <Link href={yol("/kayit")} className="btn btn-ghost">
                    {t("public.ctaSignup")}
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="footer">
        <div className="container container-wide">
          <p className="disclaimer" style={{ marginTop: 0 }}>
            {t("footer.disclaimerShort")}
          </p>
          <YasalBaglantilar t={t} />
        </div>
      </footer>
    </>
  );
}
