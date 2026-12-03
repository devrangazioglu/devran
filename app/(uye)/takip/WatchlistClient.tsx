"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import AssetSearch from "@/components/AssetSearch";
import HataNotu from "@/components/HataNotu";
import { useI18n } from "@/components/I18nProvider";
import { AssetAvatar, Change, MarketBadge, Score, SignalBadge } from "@/components/ui";
import { getJson, type ScanResponse } from "@/lib/api-types";
import { formatNumber, formatPrice } from "@/lib/format";
import { MARKETS, type Instrument, type Interval } from "@/lib/markets/types";
import Ikon from "@/components/Ikon";

const PERIODS: Interval[] = ["15m", "1h", "4h", "1d", "1w"];
/** Tek taramada gönderilen varlık sayısı. */
const PARCA = 40;

export default function WatchlistClient({
  initialIds,
  defaultInterval,
}: {
  initialIds: string[];
  defaultInterval: string;
}) {
  const { t, intl } = useI18n();
  const [ids, setIds] = useState(initialIds);
  const [period, setPeriod] = useState<Interval>(defaultInterval as Interval);
  const [data, setData] = useState<ScanResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    async (list: string[], selected: Interval) => {
      if (list.length === 0) {
        setData(null);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        // Liste parça parça taranır: uzun listeler tek istekte sunucu süre
        // sınırına takılıyor, plan tarama sınırını aşan kısım da görünmüyordu.
        // Parçalar aynı kredi anahtarını kullanır; yalnızca ilki ücretlidir.
        let birlesik: ScanResponse | null = null;
        for (let i = 0; i < list.length; i += PARCA) {
          const parca = list.slice(i, i + PARCA);
          const yanit: ScanResponse = await getJson<ScanResponse>(
            `/api/scan?interval=${selected}&ids=${encodeURIComponent(parca.join(","))}`,
          );
          birlesik = birlesik
            ? {
                ...yanit,
                rows: [...birlesik.rows, ...yanit.rows],
                scanned: birlesik.scanned + yanit.scanned,
                source: birlesik.source === "demo" ? "demo" : yanit.source,
              }
            : yanit;
          setData(birlesik);
        }
      } catch (caught) {
        setData(null);
        setError(caught ?? new Error(t("common.error")));
      } finally {
        setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void load(ids, period);
  }, [ids, period, load]);

  async function toggle(id: string, takip = false) {
    setSaving(true);
    try {
      const response = await fetch("/api/watchlist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, takip }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? t("common.error"));
        return;
      }
      const body = (await response.json()) as { watchlist: string[] };
      setIds(body.watchlist);
    } finally {
      setSaving(false);
    }
  }

  function add(instrument: Instrument) {
    if (ids.includes(instrument.id)) {
      setError(t("watch.already", { symbol: instrument.ticker }));
      return;
    }
    setError(null);
    void toggle(instrument.id, true);
  }

  // Satırlar listedeki sırayla; verisi alınamayan varlık da görünür kalır
  // (eskiden sessizce kayboluyor, "ekledim ama yok" sanılıyordu).
  const sira = new Map(ids.map((id, i) => [id, i]));
  const rows = (data?.rows ?? [])
    .filter((row) => sira.has(row.id))
    .sort((a, b) => (sira.get(a.id) ?? 0) - (sira.get(b.id) ?? 0));
  const gelenler = new Set(rows.map((row) => row.id));
  const eksikler = loading ? [] : ids.filter((id) => !gelenler.has(id));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t("watch.title")}</h1>
          <p className="sub">{t("watch.sub", { count: ids.length, interval: period })}</p>
        </div>
        <div className="toolbar">
          <div className="segmented">
            {PERIODS.map((value) => (
              <button
                key={value}
                className={value === period ? "active" : ""}
                onClick={() => setPeriod(value)}
              >
                {value}
              </button>
            ))}
          </div>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => void load(ids, period)}
            disabled={loading || ids.length === 0}
          >
            {loading ? <span className="spinner" /> : <Ikon ad="yenile" boyut={14} />} {t("common.refresh")}
          </button>
        </div>
      </div>

      <HataNotu hata={error} />
      {data?.source === "demo" && <div className="notice notice-warn">{t("common.demoNotice")}</div>}

      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-title">{t("watch.add")}</div>
        <AssetSearch onPick={add} placeholderKey="watch.addPlaceholder" />
        {saving && <p className="dim" style={{ fontSize: 12, marginTop: 8 }}>…</p>}
      </div>

      {ids.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: 40 }}>
          <p className="muted" style={{ marginBottom: 16 }}>
            {t("watch.empty")}
          </p>
          <Link href="/panel" className="btn btn-primary">
            {t("nav.panel")}
          </Link>
        </div>
      ) : (
        <>
          <div className="only-desktop">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t("common.asset")}</th>
                    <th>{t("nav.markets")}</th>
                    <th className="num">{t("common.price")}</th>
                    <th className="num">{t("common.change")}</th>
                    <th>{t("common.signal")}</th>
                    <th className="num">{t("common.score")}</th>
                    <th className="num">{t("common.confidence")}</th>
                    <th className="num">RSI</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {loading && rows.length === 0
                    ? ids.map((id) => (
                        <tr key={id}>
                          <td colSpan={9}>
                            <div className="skeleton" style={{ height: 18 }} />
                          </td>
                        </tr>
                      ))
                    : rows.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <Link
                              href={`/varlik/${row.market}/${encodeURIComponent(row.symbol)}?interval=${period}`}
                              className="coin-cell"
                            >
                              <AssetAvatar ticker={row.ticker} market={row.market} />
                              <span>
                                <strong style={{ fontWeight: 500 }}>{row.ticker}</strong>
                                <span className="dim block-sub">{row.name}</span>
                              </span>
                            </Link>
                          </td>
                          <td>
                            <MarketBadge market={row.market} />
                          </td>
                          <td className="num mono">{formatPrice(row.price, intl)}</td>
                          <td className="num">
                            <Change value={row.changePercent} />
                          </td>
                          <td>
                            <SignalBadge signal={row.signal} />
                          </td>
                          <td className="num">
                            <Score value={row.score} />
                          </td>
                          <td className="num mono">%{row.confidence}</td>
                          <td className="num mono">
                            {row.rsi === null ? "—" : formatNumber(row.rsi, intl, 0)}
                          </td>
                          <td className="num">
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => void toggle(row.id)}
                              disabled={saving}
                            >
                              {t("watch.remove")}
                            </button>
                          </td>
                        </tr>
                      ))}
                  {eksikler.map((id) => (
                    <tr key={id}>
                      <td>
                        <span className="coin-cell">
                          <AssetAvatar ticker={id.split(":")[1] ?? id} market={id.split(":")[0] as Instrument["market"]} />
                          <span>
                            <strong style={{ fontWeight: 500 }}>{id.split(":")[1] ?? id}</strong>
                            <span className="dim block-sub">{t("watch.noData")}</span>
                          </span>
                        </span>
                      </td>
                      <td colSpan={7} className="dim">
                        {t("watch.noDataHint")}
                      </td>
                      <td className="num">
                        <button className="btn btn-ghost btn-sm" onClick={() => void toggle(id)} disabled={saving}>
                          {t("watch.remove")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="only-mobile quote-cards">
            {eksikler.map((id) => (
              <div key={id} className="quote-card">
                <span className="quote-card-link">
                  <AssetAvatar ticker={id.split(":")[1] ?? id} market={id.split(":")[0] as Instrument["market"]} size={32} />
                  <div className="quote-card-main">
                    <strong>{id.split(":")[1] ?? id}</strong>
                    <span className="dim">{t("watch.noData")}</span>
                  </div>
                </span>
                <button className="btn btn-ghost btn-sm" onClick={() => void toggle(id)} disabled={saving} aria-label={t("watch.unfollow")}>
                  <Ikon ad="kapat" boyut={14} />
                </button>
              </div>
            ))}
            {rows.map((row) => (
              <div key={row.id} className="quote-card">
                <Link
                  href={`/varlik/${row.market}/${encodeURIComponent(row.symbol)}?interval=${period}`}
                  className="quote-card-link"
                >
                  <AssetAvatar ticker={row.ticker} market={row.market} size={32} />
                  <div className="quote-card-main">
                    <strong>{row.ticker}</strong>
                    <span className="dim">
                      <Score value={row.score} /> · %{row.confidence}
                    </span>
                  </div>
                  <div className="quote-card-side">
                    <SignalBadge signal={row.signal} />
                    <span className="mono dim">{formatPrice(row.price, intl)}</span>
                  </div>
                </Link>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => void toggle(row.id)}
                  disabled={saving}
                  aria-label={t("watch.unfollow")}
                >
                  <Ikon ad="kapat" boyut={14} />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
