"use client";

/**
 * "Balina hareketleri ve büyük olaylar" kartı (varlık sayfası).
 *
 *   • Balina akışı: olağandışı hacimli mumların yönü (skora giren gösterge).
 *   • Kriptoda son büyük işlemler: Binance'teki en büyük emirler, alım/satım.
 *   • Büyük olaylar: sert hareketler, fiyat boşlukları, hacim patlamaları.
 */

import { useI18n } from "./I18nProvider";
import type { Analysis } from "@/lib/analysis";
import type { BuyukIslemler } from "@/lib/binance";
import type { OlayTuru } from "@/lib/balina";
import { formatCompact, formatNumber, formatPercent, formatPrice, formatShortDate, formatTime } from "@/lib/format";

const OLAY_ANAHTARI: Record<OlayTuru, "whale.ev.volume" | "whale.ev.up" | "whale.ev.down" | "whale.ev.gapUp" | "whale.ev.gapDown"> = {
  hacim: "whale.ev.volume",
  "sert-yukselis": "whale.ev.up",
  "sert-dusus": "whale.ev.down",
  "bosluk-yukari": "whale.ev.gapUp",
  "bosluk-asagi": "whale.ev.gapDown",
};

function sure(ms: number, t: ReturnType<typeof useI18n>["t"]): string {
  const dk = Math.max(1, Math.round(ms / 60_000));
  if (dk < 90) return t("whale.minutes", { count: dk });
  return t("whale.hours", { count: Math.round(dk / 60) });
}

export default function BalinaKarti({
  balina,
  buyukIslemler,
  gunluk,
}: {
  balina: Analysis["balina"];
  buyukIslemler: BuyukIslemler | null | undefined;
  /** Günlük/haftalık mumda tarih, gün içinde saat yazılır. */
  gunluk: boolean;
}) {
  const { t, intl } = useI18n();
  const akis = balina.akis;
  const zaman = (ms: number) => (gunluk ? formatShortDate(ms, intl) : formatTime(ms, intl));

  const yonAnahtari =
    !akis || akis.adet === 0
      ? "whale.none"
      : akis.akis > 0.15
        ? "whale.buyers"
        : akis.akis < -0.15
          ? "whale.sellers"
          : "whale.mixed";
  const ton = !akis || akis.adet === 0 ? "flat" : akis.akis > 0.15 ? "up" : akis.akis < -0.15 ? "down" : "flat";

  const toplamIslem = buyukIslemler ? buyukIslemler.alimTutari + buyukIslemler.satimTutari : 0;
  const alimPayi = toplamIslem > 0 ? (buyukIslemler!.alimTutari / toplamIslem) * 100 : 50;

  return (
    <section className="card balina-karti">
      <div className="card-title">
        <span>{t("whale.title")}</span>
        <span className={`badge badge-${ton}`}>{t(yonAnahtari)}</span>
      </div>

      {akis ? (
        <>
          <div className="balina-ozet">
            <div>
              <span className="dim">{t("whale.flow")}</span>
              <b className={ton}>{formatPercent(akis.akis * 100, intl, 0)}</b>
            </div>
            <div>
              <span className="dim">{t("whale.candles", { count: akis.pencere })}</span>
              <b>{akis.adet}</b>
            </div>
            <div>
              <span className="dim">{t("whale.buySell")}</span>
              <b>
                <span className="up">{akis.alici}</span> / <span className="down">{akis.satici}</span>
              </b>
            </div>
          </div>
          {/* -100 … +100 arası akış çubuğu */}
          <div className="balina-cubuk" aria-hidden>
            <span className="balina-cubuk-orta" />
            <span
              className={`balina-cubuk-dolgu ${akis.akis >= 0 ? "up" : "down"}`}
              style={
                akis.akis >= 0
                  ? { left: "50%", width: `${akis.akis * 50}%` }
                  : { right: "50%", width: `${-akis.akis * 50}%` }
              }
            />
          </div>
          {akis.mumlar.length > 0 && (
            <ul className="balina-liste">
              {akis.mumlar.slice(0, 6).map((m) => (
                <li key={m.index}>
                  <span className="dim">{zaman(m.zaman)}</span>
                  <span>{formatNumber(m.oran, intl, 1)}× {t("whale.volume")}</span>
                  <span className={m.yon > 0.1 ? "up" : m.yon < -0.1 ? "down" : "dim"}>
                    {m.yon > 0.1 ? t("whale.buySide") : m.yon < -0.1 ? t("whale.sellSide") : t("whale.neutralSide")}
                  </span>
                  <span className={m.degisim >= 0 ? "up" : "down"}>{formatPercent(m.degisim, intl)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="muted" style={{ fontSize: 13.5 }}>{t("whale.noVolume")}</p>
      )}

      {buyukIslemler && buyukIslemler.islemler.length > 0 && (
        <div className="balina-bolum">
          <div className="balina-alt-baslik">
            {t("whale.liveTitle", { esik: formatCompact(buyukIslemler.esik, intl), sure: sure(buyukIslemler.bit - buyukIslemler.bas, t) })}
          </div>
          <div className="balina-pay" aria-label={t("whale.buySell")}>
            <span className="up" style={{ width: `${alimPayi}%` }} />
            <span className="down" style={{ width: `${100 - alimPayi}%` }} />
          </div>
          <div className="balina-pay-yazi">
            <span className="up">{t("whale.bought")} ${formatCompact(buyukIslemler.alimTutari, intl)}</span>
            <span className="down">{t("whale.sold")} ${formatCompact(buyukIslemler.satimTutari, intl)}</span>
          </div>
          <ul className="balina-liste">
            {buyukIslemler.islemler.slice(0, 8).map((x, i) => (
              <li key={`${x.zaman}-${i}`}>
                <span className="dim">{formatTime(x.zaman, intl)}</span>
                <span className={x.alim ? "up" : "down"}>{x.alim ? t("whale.buySide") : t("whale.sellSide")}</span>
                <span>${formatCompact(x.tutar, intl)}</span>
                <span className="dim">@ {formatPrice(x.fiyat, intl)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="balina-bolum">
        <div className="balina-alt-baslik">{t("whale.eventsTitle")}</div>
        {balina.olaylar.length === 0 ? (
          <p className="muted" style={{ fontSize: 13.5, margin: 0 }}>{t("whale.noEvents")}</p>
        ) : (
          <ul className="balina-liste">
            {balina.olaylar.map((o) => (
              <li key={`${o.tur}-${o.zaman}`}>
                <span className="dim">{zaman(o.zaman)}</span>
                <span>{t(OLAY_ANAHTARI[o.tur])}</span>
                <span className={o.degisim >= 0 ? "up" : "down"}>{formatPercent(o.degisim, intl)}</span>
                <span className="dim">
                  {o.hacimOrani !== null ? `${formatNumber(o.hacimOrani, intl, 1)}× ${t("whale.volume")}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="dim" style={{ fontSize: 12, marginTop: 12, marginBottom: 0 }}>{t("whale.note")}</p>
    </section>
  );
}
