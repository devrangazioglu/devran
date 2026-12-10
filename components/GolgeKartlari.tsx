"use client";

/**
 * Fibonex360'a özgü üç kart:
 *   • Gölge Piyasa   — kapalı borsanın açık piyasadaki izinden açılış tahmini
 *   • Skor neden değişti — skor farkının gösterge gösterge aritmetiği
 *   • Para birimi lensi — aynı varlığın dolar, altın ve Bitcoin bazında skoru
 *   • Radar — Öncü Radar (Bitcoin / tedarik zinciri) ve Dikkat Endeksi
 */

import { useEffect, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import { Meter, SignalBadge } from "@/components/ui";
import type { SignalLabel } from "@/lib/analysis";
import { getJson, type LensResponse } from "@/lib/api-types";
import type { SkorDegisimi } from "@/lib/degisim";
import { formatNumber, formatPercent, formatRelative } from "@/lib/format";
import { ALT_ANAHTAR, okumaBirimi, type AltSinyal } from "@/lib/alternatif";
import type { GolgeOlcum } from "@/lib/golge";
import type { KriptoRontgen } from "@/lib/kripto-rontgen";
import type { Instrument } from "@/lib/markets/types";

/* ────────────────────────── Gölge Piyasa ────────────────────────── */

export function GolgeKarti({ golge }: { golge: GolgeOlcum | null }) {
  const { t, intl } = useI18n();
  if (!golge) return null;

  const prim = golge.tur === "prim";
  const beklenen = golge.beklenenBosluk;
  const ton = beklenen === null ? "flat" : beklenen > 0.05 ? "up" : beklenen < -0.05 ? "down" : "flat";

  return (
    <div className="card golge-karti">
      <div className="card-title">
        <span>
          {t("shadow.title")}{" "}
          <span className="pill" style={{ fontSize: 11 }}>
            {t(`shadow.kind.${golge.tur}` as "shadow.kind.adr")} · {golge.golgeTicker}
          </span>
        </span>
        <span className={`badge ${golge.dogrulandi ? "badge-up" : "badge-flat"}`}>
          {golge.dogrulandi ? t("shadow.verified") : t("shadow.watching")}
        </span>
      </div>

      <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
        {prim ? t("shadow.introPremium") : t("shadow.intro", { shadow: golge.golgeTicker })}
      </p>

      {golge.durum === "acik" ? (
        <div className="notice" style={{ marginBottom: 12 }}>
          {t("shadow.sessionOpen")}
        </div>
      ) : (
        <div className="golge-ana">
          <div>
            <div className="dim card-label">{prim ? t("shadow.premiumNow") : t("shadow.moveSinceClose")}</div>
            <strong className="mono" style={{ fontSize: 20 }}>
              {golge.hareket === null
                ? "—"
                : prim
                  ? `${golge.hareket > 0 ? "+" : ""}${formatNumber(golge.hareket, intl, 1)}σ`
                  : formatPercent(golge.hareket, intl)}
            </strong>
          </div>
          <div aria-hidden className="golge-ok">→</div>
          <div>
            <div className="dim card-label">{prim ? t("shadow.expected4h") : t("shadow.expectedGap")}</div>
            <strong className={`mono ${ton}`} style={{ fontSize: 24 }}>
              {beklenen === null ? "—" : formatPercent(beklenen, intl)}
            </strong>
          </div>
        </div>
      )}

      {golge.dogrulandi ? (
        <GolgeAyrinti golge={golge} />
      ) : (
        <details className="ayrinti" style={{ marginTop: 12 }}>
          <summary>
            <span>{t("common.moreDetails")}</span>
          </summary>
          <GolgeAyrinti golge={golge} />
        </details>
      )}

      <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
        {golge.dogrulandi ? t("shadow.noteVerified") : t("shadow.noteWatching")}
      </p>
    </div>
  );
}


/** Gölge kartının istatistikleri ve son eşleşmeleri. */
function GolgeAyrinti({ golge }: { golge: GolgeOlcum }) {
  const { t, intl } = useI18n();
  const prim = golge.tur === "prim";
  const yuzde = (oran: number) => `%${formatNumber(oran * 100, intl, 0)}`;
  return (
    <>
      <div className="grid-2" style={{ gap: 14, margin: "14px 0" }}>
        <div>
          <div className="dim card-label">
            {t("shadow.hitRate")} {golge.isabetOrnegi > 0 ? yuzde(golge.isabet) : "—"}{" "}
            <span className="dim">({t("shadow.cases", { n: golge.isabetOrnegi })})</span>
          </div>
          <Meter value={golge.isabet * 100} tone={golge.isabet >= 0.6 ? "var(--up)" : "var(--accent)"} />
        </div>
        <div>
          <div className="dim card-label">
            {t("shadow.errorCut")} {yuzde(golge.hataAzalmasi)}
          </div>
          <Meter value={golge.hataAzalmasi * 100} />
        </div>
      </div>

      <div className="kv">
        <span>{t("shadow.transmission")}</span>
        <strong className="mono">{formatNumber(golge.beta, intl, 2)}</strong>
      </div>
      <div className="kv">
        <span>{t("shadow.correlation")}</span>
        <strong className="mono">{formatNumber(golge.korelasyon, intl, 2)}</strong>
      </div>
      {!prim && golge.kurDahil && <p className="dim" style={{ fontSize: 12, marginTop: 6 }}>{t("shadow.fxIncluded")}</p>}

      {golge.sonOrnekler.length > 0 && (
        <details className="ayrinti" style={{ marginTop: 10 }}>
          <summary>
            <span>{t("shadow.recent")}</span>
          </summary>
          <div className="table-wrap">
            <table className="golge-tablo">
              <thead>
                <tr>
                  <th>{t("shadow.col.date")}</th>
                  <th className="num">{t("shadow.col.shadow")}</th>
                  <th className="num">{t("shadow.col.gap")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {golge.sonOrnekler.map((o) => {
                  const anlamli = Math.abs(o.hareket) >= 0.25;
                  const tuttu = Math.sign(o.hareket) === Math.sign(o.bosluk);
                  return (
                    <tr key={o.tarih}>
                      <td className="mono">{o.tarih}</td>
                      <td className="num mono">{formatPercent(o.hareket, intl)}</td>
                      <td className="num mono">{formatPercent(o.bosluk, intl)}</td>
                      <td className="num">{anlamli ? (tuttu ? "✓" : "✗") : <span className="dim">·</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}

    </>
  );
}

/* ────────────────────────── Skor neden değişti ────────────────────────── */

export function DegisimKarti({ degisim }: { degisim: SkorDegisimi | null }) {
  const { t, intl } = useI18n();
  if (!degisim) return null;

  const fark = degisim.simdi.skor - degisim.onceki.skor;
  const onemli = degisim.katkilar.filter((k) => Math.abs(k.fark) >= 0.5).slice(0, 6);
  const puan = (v: number) => `${v > 0 ? "+" : ""}${formatNumber(v, intl, 1)}`;

  return (
    <div className="card">
      <div className="card-title">
        <span>{t("change.title")}</span>
        <span className="pill" style={{ fontSize: 12 }}>
          {t("change.since", { when: formatRelative(degisim.onceki.zaman, intl) })}
        </span>
      </div>

      <div className="degisim-ust">
        <div>
          <div className="dim card-label">{t("change.before")}</div>
          <strong className="mono">{puan(degisim.onceki.skor)}</strong>{" "}
          <SignalBadge signal={degisim.onceki.sinyal as SignalLabel} />
        </div>
        <div aria-hidden className="golge-ok">→</div>
        <div>
          <div className="dim card-label">{t("change.now")}</div>
          <strong className="mono">{puan(degisim.simdi.skor)}</strong>{" "}
          <SignalBadge signal={degisim.simdi.sinyal as SignalLabel} />
        </div>
        <div>
          <div className="dim card-label">{t("change.delta")}</div>
          <strong className={`mono ${fark > 0 ? "up" : fark < 0 ? "down" : "flat"}`}>{puan(fark)}</strong>
        </div>
      </div>

      {onemli.length === 0 ? (
        <p className="muted" style={{ fontSize: 13 }}>{t("change.none")}</p>
      ) : (
        <ul className="degisim-liste">
          {onemli.map((k) => (
            <li key={k.id}>
              <span>
                {t(k.labelKey as "ind.rsi")}
                {k.onceki === null && <span className="pill" style={{ fontSize: 10, marginInlineStart: 6 }}>{t("change.new")}</span>}
                {k.simdi === null && <span className="pill" style={{ fontSize: 10, marginInlineStart: 6 }}>{t("change.gone")}</span>}
              </span>
              <span className="degisim-cubuk" aria-hidden>
                <i
                  style={{
                    width: `${Math.min(100, (Math.abs(k.fark) / Math.max(1, Math.abs(onemli[0].fark))) * 100)}%`,
                    background: k.fark > 0 ? "var(--up)" : "var(--down)",
                  }}
                />
              </span>
              <strong className={`mono ${k.fark > 0 ? "up" : "down"}`}>{puan(k.fark)}</strong>
            </li>
          ))}
        </ul>
      )}
      <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>{t("change.note")}</p>
    </div>
  );
}

/* ────────────────────────── Para birimi lensi ────────────────────────── */

export function LensKarti({ instrument }: { instrument: Instrument }) {
  const { t, intl } = useI18n();
  const [veri, setVeri] = useState<LensResponse | null>(null);
  const [hata, setHata] = useState(false);

  useEffect(() => {
    let iptal = false;
    setVeri(null);
    setHata(false);
    getJson<LensResponse>(
      `/api/lens?market=${instrument.market}&symbol=${encodeURIComponent(instrument.symbol)}`,
    )
      .then((v) => !iptal && setVeri(v))
      .catch(() => !iptal && setHata(true));
    return () => {
      iptal = true;
    };
  }, [instrument.market, instrument.symbol]);

  if (hata || (veri && veri.satirlar.length < 2)) return null;

  const etiket = (birim: string, ham: string) =>
    birim === "XAU" ? t("lens.gold") : birim === "BTC" ? "Bitcoin" : ham;
  const skorlar = veri?.satirlar.map((s) => s.skor) ?? [];
  const celiski = skorlar.some((s) => s >= 18) && skorlar.some((s) => s <= -18);

  return (
    <div className="card">
      <div className="card-title">
        <span>{t("lens.title")}</span>
        <span className="pill" style={{ fontSize: 12 }}>{t("interval.1d")}</span>
      </div>
      <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>{t("lens.intro")}</p>
      {!veri ? (
        <div className="skeleton" style={{ height: 120 }} />
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t("lens.unit")}</th>
                  <th className="num">{t("common.score")}</th>
                  <th>{t("common.signal")}</th>
                  <th className="num">{t("lens.r3m")}</th>
                  <th className="num">{t("lens.r1y")}</th>
                </tr>
              </thead>
              <tbody>
                {veri.satirlar.map((s) => (
                  <tr key={s.birim}>
                    <td>
                      <strong style={{ fontWeight: 500 }}>{etiket(s.birim, s.etiket)}</strong>
                    </td>
                    <td className={`num mono ${s.skor >= 18 ? "up" : s.skor <= -18 ? "down" : "flat"}`}>
                      {formatNumber(s.skor, intl, 0)}
                    </td>
                    <td>
                      <SignalBadge signal={s.sinyal as SignalLabel} />
                    </td>
                    <td className="num mono">{formatPercent(s.getiri3a, intl, 1)}</td>
                    <td className="num mono">{formatPercent(s.getiri1y, intl, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {celiski && (
            <div className="notice notice-warn" style={{ marginTop: 12 }}>
              {t("lens.conflict")}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ────────────────────────── Radar: alternatif veri ────────────────────────── */

function RadarSatiri({ s }: { s: AltSinyal }) {
  const { t, intl } = useI18n();
  const anahtar = ALT_ANAHTAR[s.tur];
  const birim = okumaBirimi(s.tur);
  const ton = s.beklenen === null ? "flat" : s.beklenen > 0.05 ? "up" : s.beklenen < -0.05 ? "down" : "flat";
  const okuma =
    s.okuma === null
      ? "—"
      : birim === "kat"
        ? t("alt.attention.reading", { x: formatNumber(s.okuma, intl, 1) })
        : birim === "sigma"
          ? `${s.okuma > 0 ? "+" : ""}${formatNumber(s.okuma, intl, 1)}σ`
          : formatPercent(s.okuma, intl);
  return (
    <div className="radar-satir">
      <div className="radar-ust">
        <strong>{t(`alt.${anahtar}.title` as "alt.leadCrypto.title")}</strong>
        <span className="pill" style={{ fontSize: 11 }}>
          {s.kaynak}
        </span>
      </div>
      <div className="golge-ana">
        <div>
          <div className="dim card-label">{t(`alt.${anahtar}.readingLabel` as "alt.leadCrypto.readingLabel")}</div>
          <strong className="mono">{okuma}</strong>
        </div>
        <div aria-hidden className="golge-ok">
          →
        </div>
        <div>
          <div className="dim card-label">{t("alt.expected", { horizon: t(s.ufukKey) })}</div>
          <strong className={`mono ${ton}`}>{s.beklenen === null ? "—" : formatPercent(s.beklenen, intl)}</strong>
        </div>
        <div>
          <div className="dim card-label">{t("shadow.hitRate")}</div>
          <strong className="mono">
            {s.isabetOrnegi > 0 ? `%${formatNumber(s.isabet * 100, intl, 0)}` : "—"}{" "}
            <span className="dim" style={{ fontWeight: 400, fontSize: 12 }}>
              ({t("shadow.cases", { n: s.isabetOrnegi })})
            </span>
          </strong>
        </div>
      </div>
      <p className="dim" style={{ fontSize: 12, marginTop: 4 }}>
        {t(`alt.${anahtar}.desc` as "alt.leadCrypto.desc", { source: s.kaynak })}
      </p>
    </div>
  );
}

/**
 * Radar kartı. Sade kalsın diye yalnızca doğrulanmış (skora giren) işaretler
 * açık gösterilir; gözlemdekiler tek satırlık açılır listede durur.
 */
export function RadarKarti({ sinyaller }: { sinyaller: AltSinyal[] }) {
  const { t } = useI18n();
  if (sinyaller.length === 0) return null;
  const etkin = sinyaller.filter((s) => s.dogrulandi);
  const gozlem = sinyaller.filter((s) => !s.dogrulandi);

  return (
    <div className="card">
      <div className="card-title">
        <span>{t("alt.title")}</span>
        <span className={`badge ${etkin.length ? "badge-up" : "badge-flat"}`}>
          {t("alt.activeCount", { n: etkin.length })}
        </span>
      </div>
      {etkin.length > 0 ? (
        <div className="stack" style={{ gap: 14 }}>
          {etkin.map((s) => (
            <RadarSatiri key={s.tur} s={s} />
          ))}
        </div>
      ) : (
        <p className="muted" style={{ fontSize: 13 }}>
          {t("alt.noneActive")}
        </p>
      )}
      {gozlem.length > 0 && (
        <details className="ayrinti" style={{ marginTop: 12 }}>
          <summary>
            <span>{t("alt.watching", { n: gozlem.length })}</span>
          </summary>
          <div className="stack" style={{ gap: 14, marginTop: 10 }}>
            {gozlem.map((s) => (
              <RadarSatiri key={s.tur} s={s} />
            ))}
          </div>
        </details>
      )}
      <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
        {t("alt.note")}
      </p>
    </div>
  );
}

/* ────────────────────────── Kripto Röntgeni ────────────────────────── */

const NOT_RENGI: Record<KriptoRontgen["not"], string> = {
  A: "var(--up)",
  B: "var(--up)",
  C: "var(--accent)",
  D: "var(--down)",
  F: "var(--down)",
};

export function RontgenKarti({ rontgen }: { rontgen: KriptoRontgen | null | undefined }) {
  const { t, intl } = useI18n();
  if (!rontgen) return null;
  const usd = (v: number) =>
    v >= 1e9
      ? `$${formatNumber(v / 1e9, intl, 1)}B`
      : v >= 1e6
        ? `$${formatNumber(v / 1e6, intl, 1)}M`
        : `$${formatNumber(v / 1e3, intl, 0)}K`;
  const { derinlik, pompa, arz, kaldirac } = rontgen;

  return (
    <div className="card rontgen-karti">
      <div className="card-title">
        <span>{t("xray.title")}</span>
        <span className="rontgen-not" style={{ color: NOT_RENGI[rontgen.not], borderColor: NOT_RENGI[rontgen.not] }}>
          {rontgen.not}
        </span>
      </div>
      <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
        {t(`xray.grade.${rontgen.not}` as "xray.grade.A")}
      </p>

      <ul className="rontgen-liste">
        {rontgen.maddeler.map((m) => (
          <li key={m.anahtar} className={m.puan >= 2 ? "down" : m.puan === 1 ? "flat" : "up"}>
            <span aria-hidden>{m.puan >= 2 ? "●" : m.puan === 1 ? "◐" : "○"}</span>{" "}
            {t(m.anahtar as "xray.depth.thin", m.params)}
          </li>
        ))}
      </ul>

      <div className="grid-2" style={{ gap: 10, marginTop: 12 }}>
        {derinlik && (
          <div className="kv">
            <span>{t("xray.k.depth")}</span>
            <strong className="mono">
              {usd(derinlik.alis2)} / {usd(derinlik.satis2)}
            </strong>
          </div>
        )}
        {derinlik && (
          <div className="kv">
            <span>{t("xray.k.spread")}</span>
            <strong className="mono">%{formatNumber(derinlik.makas, intl, 2)}</strong>
          </div>
        )}
        {pompa && (
          <div className="kv">
            <span>{t("xray.k.pumps")}</span>
            <strong className="mono">{pompa.adet}</strong>
          </div>
        )}
        {arz?.piyasaDegeri != null && (
          <div className="kv">
            <span>{t("xray.k.mcap")}</span>
            <strong className="mono">
              {usd(arz.piyasaDegeri)}
              {arz.sira ? ` · #${arz.sira}` : ""}
            </strong>
          </div>
        )}
        {arz?.fdvOrani != null && (
          <div className="kv">
            <span>{t("xray.k.fdv")}</span>
            <strong className="mono">{formatNumber(arz.fdvOrani, intl, 1)}×</strong>
          </div>
        )}
        {rontgen.yasGun !== null && (
          <div className="kv">
            <span>{t("xray.k.age")}</span>
            <strong className="mono">{t("xray.days", { n: rontgen.yasGun })}</strong>
          </div>
        )}
        {kaldirac && (
          <div className="kv">
            <span>{t("xray.k.funding")}</span>
            <strong className="mono">%{formatNumber(kaldirac.fonlama, intl, 3)}</strong>
          </div>
        )}
        {kaldirac?.acikPozisyonDegisim != null && (
          <div className="kv">
            <span>{t("xray.k.oi")}</span>
            <strong className="mono">{formatPercent(kaldirac.acikPozisyonDegisim, intl, 1)}</strong>
          </div>
        )}
        {kaldirac?.uzunKisa != null && (
          <div className="kv">
            <span>{t("xray.k.ls")}</span>
            <strong className="mono">{formatNumber(kaldirac.uzunKisa, intl, 2)}</strong>
          </div>
        )}
      </div>

      {rontgen.guvenTavani !== null && (
        <div className="notice notice-warn" style={{ marginTop: 12 }}>
          {t("xray.cap", { cap: rontgen.guvenTavani })}
        </div>
      )}
      <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
        {t("xray.note")}
      </p>
    </div>
  );
}
