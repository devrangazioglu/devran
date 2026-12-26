"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import {
  BeklentiKarti,
  IstatistikKarti,
  OlasilikKarti,
  RejimKarti,
  SinamaKarti,
  TemelKarti,
} from "@/components/AnalizKartlari";
import Bakis360Karti from "@/components/Bakis360";
import { Aciklama, SadeOzetKarti } from "@/components/SadeOzet";
import CandleChart, { type Gorunum } from "@/components/CandleChart";
import { GundemRozeti } from "@/components/Gundem";
import HataNotu from "@/components/HataNotu";
import { useI18n } from "@/components/I18nProvider";
import IlkUyari from "@/components/IlkUyari";
import PaylasDugmesi from "@/components/PaylasDugmesi";
import IndicatorChart from "@/components/IndicatorChart";
import Reveal from "@/components/motion/Reveal";
import SpotlightCard from "@/components/motion/SpotlightCard";
import VarlikHaberleri from "@/components/VarlikHaberleri";
import BalinaKarti from "@/components/BalinaKarti";
import { DegisimKarti, GolgeKarti, LensKarti, RadarKarti, RontgenKarti } from "@/components/GolgeKartlari";
import AnalizAsistani from "@/components/AnalizAsistani";
import {
  AssetAvatar,
  Change,
  Dots,
  MarketBadge,
  Meter,
  ScoreGauge,
  SignalBadge,
  VerdictBadge,
} from "@/components/ui";
import { groupChecks, patternName, patternNote, renderNote, renderValue } from "@/lib/analysis-text";
import { getJson, type AnalyzeResponse, ApiHatasi } from "@/lib/api-types";
import {
  formatCompact,
  formatNumber,
  formatPercent,
  formatPrice,
  formatRelative,
} from "@/lib/format";
import { anlikMi, varlikPeriyotlari } from "@/lib/markets/anlik";
import { MARKETS, type Instrument, type Interval } from "@/lib/markets/types";
import { ANALIZ_KREDISI, PRO_ANALIZ_KREDISI, type AnalizModu } from "@/lib/plans";
import Ikon from "@/components/Ikon";

/** Son seçilen analiz modu (yalnızca bu cihazda hatırlanır). */
const MOD_ANAHTARI = "fibonex.analizModu";

export default function AssetClient({
  instrument,
  initialInterval,
  inWatchlist,
  planPeriyotlar,
  proAcik,
  davetKodu = null,
  kosulOnayli = true,
}: {
  instrument: Instrument;
  initialInterval: string;
  inWatchlist: boolean;
  /** Paylaşılan bağlantıya eklenen davet kodu. */
  davetKodu?: string | null;
  /** Kullanıcı yasal uyarıyı daha önce onayladı mı (onaylamadıysa pencere açılır). */
  kosulOnayli?: boolean;
  /** Planın açtığı periyotlar; defter okunamıyorsa null (kısıtlama yok). */
  planPeriyotlar: Interval[] | null;
  /** Plan Pro analiz modunu açıyor mu (Premium ve Ultimate). */
  proAcik: boolean;
}) {
  const { t, intl } = useI18n();
  const intervals = varlikPeriyotlari(instrument.market, instrument.symbol);

  const [period, setPeriod] = useState<Interval>(() => {
    const istenen = initialInterval as Interval;
    if (!planPeriyotlar || planPeriyotlar.includes(istenen)) return istenen;
    // Plana kapalı bir periyotla açılmak, sayfayı hatayla karşılamak demek.
    return planPeriyotlar.includes("4h") ? "4h" : planPeriyotlar[planPeriyotlar.length - 1];
  });
  const [data, setData] = useState<AnalyzeResponse | null>(null);
  // Hata nesnesi olduğu gibi saklanır: kodu (kredi/plan) HataNotu okuyor.
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [watched, setWatched] = useState(inWatchlist);
  // Grafiklerin ortak zaman penceresi (yakınlaştırma); null = tamamı.
  const [gorunum, setGorunum] = useState<Gorunum | null>(null);
  const [savingWatch, setSavingWatch] = useState(false);
  // Analiz ve haberler aynı sayfada iki sekme.
  const [sekme, setSekme] = useState<"analiz" | "haberler">("analiz");
  // Analiz modu. Sunucuda bilinmez (son seçim tarayıcıda saklı); okunana
  // kadar istek atılmaz, yoksa sayfa iki kez analiz edip iki kez kredi düşerdi.
  const [mod, setMod] = useState<AnalizModu | null>(null);
  const [proKilitNotu, setProKilitNotu] = useState(false);

  useEffect(() => {
    let kayitli: string | null = null;
    try {
      kayitli = localStorage.getItem(MOD_ANAHTARI);
    } catch {
      kayitli = null;
    }
    setMod(kayitli === "pro" && proAcik ? "pro" : "basit");
  }, [proAcik]);

  function modSec(yeni: AnalizModu) {
    if (yeni === "pro" && !proAcik) {
      setProKilitNotu(true);
      return;
    }
    setProKilitNotu(false);
    setMod(yeni);
    try {
      localStorage.setItem(MOD_ANAHTARI, yeni);
    } catch {
      // Gizli sekme vb.: seçim yalnızca bu ziyarette geçerli olur.
    }
  }

  const load = useCallback(
    async (selected: Interval, secilenMod: AnalizModu) => {
      setLoading(true);
      setError(null);
      try {
        setData(
          await getJson<AnalyzeResponse>(
            `/api/analyze?market=${instrument.market}&symbol=${encodeURIComponent(
              instrument.symbol,
            )}&interval=${selected}&mod=${secilenMod}`,
          ),
        );
      } catch (caught) {
        setError(caught ?? new Error(t("common.error")));
        setData(null);
      } finally {
        setLoading(false);
      }
    },
    [instrument.market, instrument.symbol, t],
  );

  useEffect(() => {
    if (!mod) return;
    void load(period, mod);
    // Periyot değişince eski yakınlaştırma yeni seriye uymaz.
    setGorunum(null);
  }, [period, mod, load]);

  async function toggleWatch() {
    setSavingWatch(true);
    try {
      const response = await fetch("/api/watchlist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: instrument.id, takip: !watched }),
      });
      const body = (await response.json().catch(() => null)) as
        | { added?: boolean; watchlist?: string[]; error?: string; kod?: string }
        | null;
      if (response.ok && body?.watchlist) {
        setWatched(body.watchlist.includes(instrument.id));
      } else if (body?.error) {
        setError(new ApiHatasi(body.error, body.kod, response.status));
      }
    } finally {
      setSavingWatch(false);
    }
  }

  const analysis = data?.analysis;
  const commentary = data?.commentary;
  const quote = data?.quote;

  return (
    <>
      {/* ── Başlık ─────────────────────────────────────── */}
      <div className="page-head">
        <div className="coin-cell">
          <AssetAvatar ticker={instrument.ticker} market={instrument.market} size={42} />
          <div>
            <h1>{instrument.ticker}</h1>
            <p className="sub">
              <span className="dim">{instrument.name}</span>
              {analysis && (
                <>
                  {" · "}
                  <span className="mono" style={{ color: "var(--text)", fontSize: 16 }}>
                    {formatPrice(analysis.price, intl)}
                  </span>{" "}
                  <span>{instrument.currency}</span>{" "}
                  {quote && <Change value={quote.changePercent} />}{" "}
                  <span className="dim">· {formatRelative(analysis.updatedAt, intl)}</span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="toolbar">
          <MarketBadge market={instrument.market} />
          <div className="segmented">
            {intervals.map((value) => {
              const acik = !planPeriyotlar || planPeriyotlar.includes(value);
              return (
                <button
                  key={value}
                  className={value === period ? "active" : ""}
                  onClick={() => setPeriod(value)}
                  disabled={!acik}
                  title={acik ? undefined : t("credit.periodLocked")}
                >
                  {acik ? (
                    value
                  ) : (
                    <>
                      <Ikon ad="kilit" boyut={12} /> {value}
                    </>
                  )}
                </button>
              );
            })}
          </div>
          <button className="btn btn-ghost btn-sm" onClick={toggleWatch} disabled={savingWatch}>
            <Ikon ad="yildiz" boyut={14} dolu={watched} />{" "}
            {watched ? t("watch.unfollow") : t("watch.follow")}
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => mod && void load(period, mod)}
            disabled={loading || !mod}
          >
            {loading ? <span className="spinner" /> : <Ikon ad="yenile" boyut={14} />} {t("common.refresh")}
          </button>
          {analysis && (
            <PaylasDugmesi
              metin={t("share.assetText", {
                ticker: instrument.ticker,
                signal: t(`signal.${analysis.signal}` as "signal.BUY"),
                period,
              })}
              davetKodu={davetKodu}
            />
          )}
        </div>
      </div>

      {analysis?.source === "demo" && <div className="notice notice-warn">{t("common.demoNotice")}</div>}
      {data && !data.analysisLocalized && (
        <div className="notice">{t("asset.analysisLangNote")}</div>
      )}
      {/* Gecikme analiz sayfasında da yazılır: işlem kararı burada veriliyor.
          Seans notuyla aynı kutuda, ikisi de verinin güncelliğiyle ilgili. */}
      {instrument.market !== "kripto" && (
        <div className="notice">
          {[
            t("market.closedNote"),
            MARKETS[instrument.market].gecikmeDk > 0 && !anlikMi(instrument.market, instrument.symbol)
              ? t("market.delayNote", { dakika: MARKETS[instrument.market].gecikmeDk })
              : null,
          ]
            .filter(Boolean)
            .join(" ")}
        </div>
      )}
      {error ? (
        <>
          <HataNotu hata={error} />
          <p className="muted" style={{ marginTop: -8 }}>
            <Link href="/panel" style={{ textDecoration: "underline" }}>
              {t("asset.backToPanel")}
            </Link>
          </p>
        </>
      ) : null}

      <div className="varlik-sekmeleri" role="tablist">
        <button
          role="tab"
          aria-selected={sekme === "analiz"}
          className={sekme === "analiz" ? "active" : ""}
          onClick={() => setSekme("analiz")}
        >
          <Ikon ad="grafik" boyut={15} /> {t("asset.tabAnalysis")}
        </button>
        <button
          role="tab"
          aria-selected={sekme === "haberler"}
          className={sekme === "haberler" ? "active" : ""}
          onClick={() => setSekme("haberler")}
        >
          <Ikon ad="mesaj" boyut={15} /> {t("asset.tabNews")}
        </button>
        <Link href={`/demo?varlik=${encodeURIComponent(instrument.id)}`} className="varlik-demo">
          <Ikon ad="cuzdan" boyut={15} /> {t("demo.tryCta")}
        </Link>
      </div>

      {sekme === "analiz" && (
        <ModSecici mod={mod} proAcik={proAcik} kilitNotu={proKilitNotu} onSec={modSec} yukleniyor={loading} />
      )}

      {sekme === "haberler" && <VarlikHaberleri id={instrument.id} />}

      {/* Analiz yüklendiğinde sağ altta asistan düğmesi belirir. */}
      {data && <AnalizAsistani data={data} />}

      {sekme === "analiz" && loading && !data && (
        <div className="stack">
          <div className="skeleton" style={{ height: 180 }} />
          <div className="skeleton" style={{ height: 340 }} />
          <div className="skeleton" style={{ height: 240 }} />
        </div>
      )}

      {sekme === "analiz" && analysis && commentary && data && data.mod !== "pro" && (
        <BasitGorunum
          data={data}
          gorunum={gorunum}
          onGorunum={setGorunum}
          proAcik={proAcik}
          onPro={() => modSec("pro")}
        />
      )}

      {sekme === "analiz" && analysis && commentary && data && data.mod === "pro" && (
        <div className="stack">
          {/* ── Sinyal kartı ────────────────────────────── */}
          <Reveal>
            <SpotlightCard className="card" tilt={false}>
              <div className="signal-hero">
                <div style={{ display: "grid", justifyItems: "center", gap: 10 }}>
                  <ScoreGauge score={analysis.score} signal={analysis.signal} />
                  <SignalBadge signal={analysis.signal} />
                </div>

                <div style={{ width: "100%" }}>
                  <h2 style={{ fontSize: 19, marginBottom: 10 }}>{commentary.headline}</h2>
                  <p className="muted" style={{ fontSize: 14, marginBottom: 18 }}>
                    {t("asset.tally", {
                      buy: analysis.tally.buy,
                      sell: analysis.tally.sell,
                      neutral: analysis.tally.neutral,
                      trend: t(analysis.trendStrength.labelKey as "trend.strong"),
                      volatility: t(analysis.volatility.regimeKey as "vol.normal"),
                    })}
                  </p>

                  <div className="grid-3" style={{ gap: 14 }}>
                    <div>
                      <div className="dim card-label">
                        {t("common.confidence")} %{analysis.confidence}
                      </div>
                      <Meter value={analysis.confidence} />
                    </div>
                    <div>
                      <div className="dim card-label">{t("asset.buyVotes")}</div>
                      <Meter
                        value={(analysis.tally.buy / analysis.checks.length) * 100}
                        tone="var(--up)"
                      />
                    </div>
                    <div>
                      <div className="dim card-label">{t("asset.sellVotes")}</div>
                      <Meter
                        value={(analysis.tally.sell / analysis.checks.length) * 100}
                        tone="var(--down)"
                      />
                    </div>
                  </div>

                  {/* Başka sitelerde de öne çıkıyorsa: yalnızca bilgi, skora karışmaz. */}
                  {instrument.market === "kripto" && (
                    <GundemRozeti sembol={instrument.symbol.replace(/USDT$/, "")} />
                  )}

                  {data.timeframes.length > 0 && (
                    <div className="timeframe-row">
                      <span className="dim" style={{ fontSize: 12 }}>
                        {t("asset.otherTimeframes")}:
                      </span>
                      {data.timeframes.map((frame) => (
                        <button
                          key={frame.interval}
                          className="pill"
                          onClick={() => setPeriod(frame.interval)}
                        >
                          {frame.interval}
                          <span
                            className={
                              frame.score > 18 ? "up" : frame.score < -18 ? "down" : "flat"
                            }
                            style={{ fontWeight: 600 }}
                          >
                            {t(`signal.${frame.signal}` as "signal.BUY")}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </SpotlightCard>
          </Reveal>

          {/* ── Kripto Röntgeni: grafiğin göstermediği riskler ── */}
          {data.rontgen && (
            <Reveal>
              <RontgenKarti rontgen={data.rontgen} />
            </Reveal>
          )}

          {/* ── Kısaca: teknik terim bilmeden okunabilen özet ── */}
          <Reveal>
            <SadeOzetKarti ozet={data.plain} />
          </Reveal>
          <Reveal>
            <Bakis360Karti
              analysis={analysis}
              timeframes={data.timeframes}
              fundamentals={data.fundamentals}
            />
          </Reveal>

          {/* ── Gölge Piyasa ve skor değişimi ───────────── */}
          {(analysis.golge || data.degisim || analysis.alternatif?.length > 0) && (
            <div className="kart-sutunlari">
              {analysis.golge && (
                <Reveal>
                  <GolgeKarti golge={analysis.golge} />
                </Reveal>
              )}
              {analysis.alternatif?.length > 0 && (
                <Reveal>
                  <RadarKarti sinyaller={analysis.alternatif} />
                </Reveal>
              )}
              {data.degisim && (
                <Reveal>
                  <DegisimKarti degisim={data.degisim} />
                </Reveal>
              )}
            </div>
          )}

          {/* ── Grafikler ───────────────────────────────── */}
          <CandleChart
            candles={data.candles}
            overlays={{
              ema21: data.series.ema21,
              ema50: data.series.ema50,
              ema200: data.series.ema200,
              bbUpper: data.series.bbUpper,
              bbLower: data.series.bbLower,
            }}
            intl={intl}
            gorunum={gorunum}
            onGorunum={setGorunum}
            etiketler={{
              yatay: t("chart.time"),
              dikey: t("chart.price"),
              sifirla: t("chart.reset"),
              yakinlastir: t("chart.zoomIn"),
              uzaklastir: t("chart.zoomOut"),
              ipucu: t("chart.hint"),
            }}
          />

          <div className="grid-2">
            <IndicatorChart
              title="RSI (14)"
              lines={[{ values: data.series.rsi, color: "#8ff0a4", label: "RSI" }]}
              guides={[30, 50, 70]}
              min={0}
              max={100}
              gorunum={gorunum}
            />
            <IndicatorChart
              title="MACD (12, 26, 9)"
              lines={[
                { values: data.series.macd, color: "#60a5fa", label: "MACD" },
                { values: data.series.macdSignal, color: "#f59e0b", label: t("common.signal") },
              ]}
              histogram={data.series.macdHistogram}
              guides={[0]}
              gorunum={gorunum}
            />
          </div>

          {/* ── Balina hareketleri ve büyük olaylar ─────── */}
          <Reveal>
            <BalinaKarti
              balina={analysis.balina}
              buyukIslemler={data.buyukIslemler}
              gunluk={period === "1d" || period === "1w"}
            />
          </Reveal>

          {data.fundamentals && (
            <Reveal>
              <TemelKarti fundamentals={data.fundamentals} overallKey={data.overallKey} />
            </Reveal>
          )}

          {/* ── Bağlam, istatistik, yorum ve plan ───────── */}
          {/* Bütün kartlar tek bir iki sütunlu akışta (CSS sütunları). Önceden
              piyasa durumu / sınama ve olasılık / istatistik ikişerli satırlardı:
              satırdaki kısa kart uzunun boyuna esnetiliyor ve altında boş alan
              kalıyordu. Tek akışta her kart kendi boyunda, sütunlar da
              birbirine yakın uzunlukta biter. */}
          <div className="kart-sutunlari">
            <Reveal>
              <RejimKarti analysis={analysis} />
            </Reveal>
            <Reveal>
              <SinamaKarti analysis={analysis} />
            </Reveal>
            <Reveal>
              <OlasilikKarti analysis={analysis} />
            </Reveal>
            <Reveal>
              <IstatistikKarti analysis={analysis} />
            </Reveal>
            <Reveal>
              <LensKarti instrument={instrument} />
            </Reveal>
            <Reveal>
              <div className="card">
                <div className="card-title">
                  <span>{t("asset.analysisComment")}</span>
                  <span className="pill" style={{ fontSize: 12 }}>
                    {t(`interval.${analysis.interval}` as "interval.4h")}
                  </span>
                </div>
                {/* Ayrıntılı yorum göstergeleri tek tek anlatır ve terim bilgisi
                    ister; varsayılan kapalı. Herkes için olan özet yukarıda. */}
                <details className="ayrinti">
                  <summary>
                    <span>{t("plain.details")}</span>
                    <span className="dim">{t("plain.detailsHint")}</span>
                  </summary>
                  <div className="prose">
                    {commentary.paragraphs.map((paragraph, index) => (
                      <p key={index}>{paragraph}</p>
                    ))}
                  </div>
                  {commentary.highlights.length > 0 && (
                    <>
                      <h3 style={{ fontSize: 14, margin: "22px 0 12px" }}>{t("asset.highlights")}</h3>
                      <ul className="bullet-list">
                        {commentary.highlights.map((item, index) => (
                          <li key={index}>{item}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </details>

                <h3 style={{ fontSize: 14, margin: "22px 0 12px" }}>{t("asset.risks")}</h3>
                <ul className="bullet-list warn">
                  {commentary.risks.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </div>
            </Reveal>

            <>
              {/* İşlem planı */}
              <Reveal delay={60}>
                <PlanKarti analysis={analysis} />
              </Reveal>

              {/* Sinyalin geçmiş beklentisi ve pozisyon büyüklüğü — plana bağlı */}
              <Reveal delay={90}>
                <BeklentiKarti analysis={analysis} />
              </Reveal>

              {/* Seviyeler */}
              <Reveal delay={120}>
                <SeviyeKarti analysis={analysis} />
              </Reveal>

              {/* Formasyonlar */}
              <Reveal delay={160}>
                <div className="card">
                  <div className="card-title">{t("asset.patterns")}</div>
                  {analysis.patterns.length === 0 ? (
                    <p className="muted" style={{ fontSize: 13 }}>
                      {t("asset.noPatterns")}
                    </p>
                  ) : (
                    <div className="stack" style={{ gap: 12 }}>
                      {analysis.patterns.map((pattern) => (
                        <div key={pattern.id}>
                          <div className="pattern-head">
                            <strong style={{ fontSize: 14, fontWeight: 500 }}>
                              {patternName(t, pattern.id)}
                            </strong>
                            <VerdictBadge verdict={pattern.bias} />
                          </div>
                          <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                            {patternNote(t, pattern.id)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Reveal>

              {/* Gün içi */}
              {quote && (
                <Reveal delay={200}>
                  <GunIciKarti quote={quote} />
                </Reveal>
              )}
            </>
          </div>

          {/* ── Gösterge tablosu ────────────────────────── */}
          {/* Grupların gösterge sayısı farklı (2–6); ızgarada kısa kartın yanında
              boşluk kalıyordu, sütun düzeni boşluksuz dizer. */}
          <div className="kart-sutunlari">
            {groupChecks(analysis.checks).map((group) => (
              <Reveal key={group.category}>
                <div className="card">
                  <div className="card-title">
                    <span>{t(`category.${group.category}` as "category.trend")}</span>
                    <span className="dim" style={{ fontSize: 12 }}>
                      {t("common.indicatorCount", { count: group.items.length })}
                    </span>
                  </div>
                  {group.items.map((check) => (
                    <div className="check-row" key={check.id}>
                      <div>
                        <div className="name">
                          {t(check.labelKey as "ind.rsi")}
                          <Aciklama metin={t(`${check.labelKey}.what` as "ind.rsi.what")} etiket={t("plain.what")} />
                        </div>
                        <div className="note">{renderNote(t, check, intl)}</div>
                      </div>
                      <div className="value mono dim" style={{ fontSize: 13 }}>
                        {renderValue(check.value, intl)}
                      </div>
                      <VerdictBadge verdict={check.verdict} />
                    </div>
                  ))}

                  {group.category === "volatility" && (
                    <div style={{ marginTop: 14 }}>
                      <div className="kv">
                        <span>{t("asset.atr")}</span>
                        <strong className="mono">
                          {formatPrice(analysis.trade.atr, intl)} (%
                          {formatNumber(analysis.volatility.atrPercent, intl)})
                        </strong>
                      </div>
                      <div className="kv">
                        <span>{t("asset.bandwidth")}</span>
                        <strong className="mono">
                          {analysis.indicators.bbBandwidth === null
                            ? "—"
                            : `%${formatNumber(analysis.indicators.bbBandwidth, intl)}`}
                        </strong>
                      </div>
                      <div className="kv">
                        <span>{t("asset.volatilityRegime")}</span>
                        <strong>{t(analysis.volatility.regimeKey as "vol.normal")}</strong>
                      </div>
                      <div className="kv">
                        <span>{t("asset.squeeze")}</span>
                        <strong className={analysis.volatility.squeeze ? "flat" : "muted"}>
                          {analysis.volatility.squeeze
                            ? t("asset.squeezeYes")
                            : t("asset.squeezeNo")}
                        </strong>
                      </div>
                    </div>
                  )}
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      )}

      {/* Standart yasal uyarı: her analizin altında, görünür biçimde. */}
      <p className="yasal-uyari">{t("legal.spk")}</p>

      {!kosulOnayli && <IlkUyari />}
    </>
  );
}

/**
 * Basit / Pro anahtarı.
 *
 * Krediyi düğmenin üstünde yazar: kullanıcı Pro'ya geçmenin kaç kredi
 * olduğunu tıklamadan bilmeli. Plan Pro'yu açmıyorsa düğme kilitli görünür
 * ama tıklanır; tıklayınca neden kapalı olduğu yazılır.
 */
function ModSecici({
  mod,
  proAcik,
  kilitNotu,
  onSec,
  yukleniyor,
}: {
  mod: AnalizModu | null;
  proAcik: boolean;
  kilitNotu: boolean;
  onSec: (mod: AnalizModu) => void;
  yukleniyor: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="mod-secici">
      <div className="segmented" role="radiogroup" aria-label={t("mode.label")}>
        <button
          role="radio"
          aria-checked={mod === "basit"}
          className={mod === "basit" ? "active" : ""}
          onClick={() => onSec("basit")}
          disabled={yukleniyor && mod !== "basit"}
        >
          {t("mode.simple")}
          <span className="mod-kredi">{t("mode.cost", { kredi: ANALIZ_KREDISI })}</span>
        </button>
        <button
          role="radio"
          aria-checked={mod === "pro"}
          className={`${mod === "pro" ? "active" : ""}${proAcik ? "" : " kilitli"}`}
          onClick={() => onSec("pro")}
          disabled={yukleniyor && mod !== "pro"}
          title={proAcik ? undefined : t("mode.proLocked")}
        >
          {!proAcik && <Ikon ad="kilit" boyut={12} />} {t("mode.pro")}
          <span className="mod-kredi">{t("mode.cost", { kredi: PRO_ANALIZ_KREDISI })}</span>
        </button>
      </div>
      <span className="dim mod-aciklama">{mod === "pro" ? t("mode.proHint") : t("mode.simpleHint")}</span>
      {kilitNotu && (
        <div className="notice" style={{ width: "100%", margin: 0 }}>
          {t("mode.proLocked")}
          {/* Uygulamada ücretli plana yönlendirme yok (App Store 3.1.1). */}
          <span className="yalniz-web">
            {" "}
            <Link href="/abonelik" style={{ color: "var(--accent)", whiteSpace: "nowrap" }}>
              {t("credit.upgrade")} →
            </Link>
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * Basit mod: teknik analiz bilmeyen birinin bir bakışta okuyacağı kadar.
 *
 * Görünüm ve güven, sade dilde özet (yön, takip edilecek fiyatlar,
 * senaryonun bozulacağı yer, geçmişte tutup tutmadığı) ve yalnızca
 * mumlardan oluşan fiyat grafiği. Gösterge tabloları, seviyeler, işlem
 * planı ve diğer kartlar Pro'da.
 */
function BasitGorunum({
  data,
  gorunum,
  onGorunum,
  proAcik,
  onPro,
}: {
  data: AnalyzeResponse;
  gorunum: Gorunum | null;
  onGorunum: (gorunum: Gorunum | null) => void;
  proAcik: boolean;
  onPro: () => void;
}) {
  const { t, intl } = useI18n();
  const { analysis, plain, commentary, quote } = data;
  const { buy, sell, neutral } = analysis.tally;
  const oyToplam = Math.max(buy + sell + neutral, 1);

  return (
    <div className="stack">
      <Reveal>
        <div className={`card sade-kart sade-${plain.ton}`}>
          <div className="signal-hero basit-hero">
            <div style={{ display: "grid", justifyItems: "center", gap: 10 }}>
              <ScoreGauge score={analysis.score} signal={analysis.signal} />
              <SignalBadge signal={analysis.signal} />
            </div>
            <div style={{ width: "100%" }}>
              <p className="sade-baslik" style={{ marginTop: 0 }}>
                {plain.baslik}
              </p>
              {/* Göstergelerin oy dağılımı: kaç gösterge hangi yönde. */}
              <div className="oy-cubugu" aria-hidden>
                <span className="oy-al" style={{ width: `${(buy / oyToplam) * 100}%` }} />
                <span className="oy-notr" style={{ width: `${(neutral / oyToplam) * 100}%` }} />
                <span className="oy-sat" style={{ width: `${(sell / oyToplam) * 100}%` }} />
              </div>
              <p className="dim oy-metni">{t("mode.votes", { buy, sell, neutral })}</p>
              {/* Güven ilk maddede sade dille yazılı; ayrıca çubuk gösterilmez. */}
              <ul className="sade-liste">
                {plain.maddeler.map((madde, index) => (
                  <li key={index} className={`sade-${madde.ton}`}>
                    {madde.metin}
                  </li>
                ))}
              </ul>
              <p className="dim" style={{ fontSize: 12, marginTop: 14 }}>
                {plain.uyari}
              </p>
            </div>
          </div>
        </div>
      </Reveal>

      <CandleChart
        candles={data.candles}
        // Yalnızca iki uzun ortalama: fiyatın genel gidişini görmeye yeter.
        overlays={{ ema50: data.series.ema50, ema200: data.series.ema200 }}
        height={320}
        showBands={false}
        intl={intl}
        gorunum={gorunum}
        onGorunum={onGorunum}
        etiketler={{
          yatay: t("chart.time"),
          dikey: t("chart.price"),
          sifirla: t("chart.reset"),
          yakinlastir: t("chart.zoomIn"),
          uzaklastir: t("chart.zoomOut"),
          ipucu: t("chart.hint"),
        }}
      />

      <div className="kart-sutunlari">
        <Reveal>
          <SeviyeKarti analysis={analysis} sade />
        </Reveal>
        <Reveal>
          <PlanKarti analysis={analysis} sade />
        </Reveal>
        {commentary.risks.length > 0 && (
          <Reveal>
            <div className="card">
              <div className="card-title">{t("asset.risks")}</div>
              <ul className="bullet-list warn">
                {commentary.risks.slice(0, 3).map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            </div>
          </Reveal>
        )}
        {quote && (
          <Reveal>
            <GunIciKarti quote={quote} />
          </Reveal>
        )}
      </div>

      <Reveal>
        <div className="card pro-tanitim">
          <div className="card-title">
            <span>{t("mode.proTitle")}</span>
            <span className="pill" style={{ fontSize: 12 }}>
              {t("mode.cost", { kredi: PRO_ANALIZ_KREDISI })}
            </span>
          </div>
          <p className="muted" style={{ fontSize: 14 }}>
            {t("mode.proPitch")}
          </p>
          {proAcik ? (
            <button className="btn btn-primary btn-sm" style={{ marginTop: 14 }} onClick={onPro}>
              {t("mode.proSwitch")}
            </button>
          ) : (
            <p className="dim" style={{ fontSize: 13, marginTop: 12 }}>
              {t("mode.proLocked")}
              <span className="yalniz-web">
                {" "}
                <Link href="/abonelik" style={{ color: "var(--accent)", whiteSpace: "nowrap" }}>
                  {t("credit.upgrade")} →
                </Link>
              </span>
            </p>
          )}
        </div>
      </Reveal>
    </div>
  );
}

/* ── Ortak kartlar (Basit ve Pro modda aynı) ───────────────── */

/** İşlem planı: yön, giriş, zarar kes, hedefler, risk ve risk/ödül. */
function PlanKarti({
  analysis,
  sade = false,
}: {
  analysis: AnalyzeResponse["analysis"];
  /** Basit mod: kısa açıklama eklenir, ATR satırı gösterilmez. */
  sade?: boolean;
}) {
  const { t, intl } = useI18n();
  return (
    <div className="card">
      <div className="card-title">
        <span>{sade ? t("mode.planTitle") : t("asset.plan")}</span>
        <span
          className={`badge ${analysis.trade.side === "LONG" ? "badge-up" : "badge-down"}`}
        >
          {analysis.trade.side === "LONG" ? t("asset.planLong") : t("asset.planShort")}
        </span>
      </div>
      {sade && <p className="dim kart-notu">{t("mode.planHint")}</p>}
      {analysis.trade.advisory && (
        <div className="notice" style={{ marginBottom: 14 }}>
          {t("asset.planAdvisory")}
        </div>
      )}
      <div className="kv">
        <span>{t("asset.entry")}</span>
        <strong className="mono">{formatPrice(analysis.trade.entry, intl)}</strong>
      </div>
      <div className="kv">
        <span>{t("asset.stopLoss")}</span>
        <strong className="mono down">
          {formatPrice(analysis.trade.stopLoss, intl)}
        </strong>
      </div>
      {analysis.trade.targets.map((target, index) => (
        <div className="kv" key={index}>
          <span>{t("asset.target", { n: index + 1 })}</span>
          <strong className="mono up">{formatPrice(target, intl)}</strong>
        </div>
      ))}
      <div className="kv">
        <span>{t("asset.risk")}</span>
        <strong className="mono">
          %{formatNumber(analysis.trade.riskPercent, intl)}
        </strong>
      </div>
      <div className="kv">
        <span>{t("asset.riskReward")}</span>
        <strong className="mono">
          {formatNumber(analysis.trade.riskReward, intl, 2)} : 1
        </strong>
      </div>
      {!sade && (
        <div className="kv">
          <span>{t("asset.atr")}</span>
          <strong className="mono">
            {formatPrice(analysis.trade.atr, intl)} (%
            {formatNumber(analysis.trade.atrPercent, intl)})
          </strong>
        </div>
      )}
    </div>
  );
}

/** Destek ve direnç seviyeleri, aradaki şu anki fiyatla. */
function SeviyeKarti({
  analysis,
  sade = false,
}: {
  analysis: AnalyzeResponse["analysis"];
  /** Basit mod: seviyelerin ne demek olduğu bir cümleyle yazılır. */
  sade?: boolean;
}) {
  const { t, intl } = useI18n();
  return (
    <div className="card">
      <div className="card-title">{sade ? t("mode.levelsTitle") : t("asset.levels")}</div>
      {sade && <p className="dim kart-notu">{t("mode.levelsHint")}</p>}
      {analysis.levels.resistances.length === 0 &&
      analysis.levels.supports.length === 0 ? (
        <p className="muted" style={{ fontSize: 13 }}>
          {t("asset.noLevels")}
        </p>
      ) : (
        <>
          {[...analysis.levels.resistances].reverse().map((level, index) => (
            <div className="level-bar" key={`r${index}`}>
              <span className="down">{t("asset.resistance")}</span>
              <strong className="mono">{formatPrice(level.price, intl)}</strong>
              <span className="dim">
                {formatPercent(level.distancePercent, intl)}
              </span>
              <Dots value={level.strength} />
            </div>
          ))}
          <div className="level-bar level-current">
            <span className="muted">{t("asset.current")}</span>
            <strong className="mono">{formatPrice(analysis.price, intl)}</strong>
            <span />
            <span />
          </div>
          {analysis.levels.supports.map((level, index) => (
            <div className="level-bar" key={`s${index}`}>
              <span className="up">{t("asset.support")}</span>
              <strong className="mono">{formatPrice(level.price, intl)}</strong>
              <span className="dim">
                {formatPercent(level.distancePercent, intl)}
              </span>
              <Dots value={level.strength} />
            </div>
          ))}
        </>
      )}
    </div>
  );
}

/** Gün içi en yüksek, en düşük, değişim ve hacim. */
function GunIciKarti({ quote }: { quote: NonNullable<AnalyzeResponse["quote"]> }) {
  const { t, intl } = useI18n();
  return (
    <div className="card">
      <div className="card-title">{t("asset.dayStats")}</div>
      <div className="kv">
        <span>{t("common.high")}</span>
        <strong className="mono">{formatPrice(quote.high, intl)}</strong>
      </div>
      <div className="kv">
        <span>{t("common.low")}</span>
        <strong className="mono">{formatPrice(quote.low, intl)}</strong>
      </div>
      <div className="kv">
        <span>{t("common.change")}</span>
        <strong>
          <Change value={quote.changePercent} />
        </strong>
      </div>
      <div className="kv">
        <span>{t("common.volume")}</span>
        <strong className="mono">
          {formatCompact(quote.volume, intl)} {quote.currency}
        </strong>
      </div>
    </div>
  );
}
