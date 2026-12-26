/**
 * Canlı doğruluk: sitenin verdiği sinyaller gerçekte tuttu mu?
 *
 * Veri `lib/sinyal-gunlugu.ts`'ten gelir: her gün sabit bir listenin sinyali
 * yazılır, 10 işlem günü sonra sonucu eklenir. Metinler bilerek sade: sayfa
 * teknik analiz bilmeyen birinin "bu siteye ne kadar güvenebilirim?" sorusunu
 * yanıtlamak için var.
 */

import Link from "next/link";

import { formatNumber, formatPercent, formatPrice } from "@/lib/format";
import { intlTag, type Locale, type Translator } from "@/lib/i18n";
import { localeHref } from "@/lib/i18n/routing";
import { getI18n } from "@/lib/i18n/server";
import { isBuySignal, isSellSignal } from "@/lib/analysis";
import { istatistikHesapla, kayitlariOku, TAKIP_LISTESI, UFUK, type Istatistik, type YonOzeti } from "@/lib/sinyal-gunlugu";
import { paylasilanHesap } from "@/lib/markets/cache-store";
import { karneOku, karneOzeti, type KarneOzeti } from "@/lib/karne";
import Ikon from "@/components/Ikon";

/** Bu kadar sonuçtan azıyla kesin konuşulmaz. */
const AZ_ORNEK = 30;

function tarihYaz(tarih: string, intl: string): string {
  return new Date(`${tarih}T12:00:00Z`).toLocaleDateString(intl, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function YonKarti({
  baslik,
  ozet,
  yon,
  t,
  intl,
}: {
  baslik: string;
  ozet: YonOzeti;
  yon: "al" | "sat";
  t: Translator;
  intl: string;
}) {
  const yuzde = (oran: number | null) => (oran === null ? "—" : `%${formatNumber(oran * 100, intl, 0)}`);
  // Fark, ekranda görünen yuvarlanmış yüzdelerden hesaplanır: "%82 ile %69
  // arası 12 puan" gibi okuyucunun sağlayamadığı bir sayı yazılmasın.
  const fark =
    ozet.oran !== null && ozet.taban !== null ? Math.round(ozet.oran * 100) - Math.round(ozet.taban * 100) : null;
  const hukum =
    ozet.n === 0
      ? t("dogru.none")
      : ozet.n < AZ_ORNEK
        ? t("dogru.few", { n: ozet.n })
        : fark !== null && fark >= 3
          ? t("dogru.better", { fark: formatNumber(fark, intl, 0) })
          : fark !== null && fark <= -3
            ? t("dogru.worse", { fark: formatNumber(Math.abs(fark), intl, 0) })
            : t("dogru.same");

  return (
    <div className="card">
      <div className="card-title">
        <span>{baslik}</span>
        <span className={`badge ${yon === "al" ? "badge-up" : "badge-down"}`}>
          {t(yon === "al" ? "signal.BUY" : "signal.SELL")}
        </span>
      </div>
      <div className="dogru-buyuk mono">{yuzde(ozet.oran)}</div>
      <p className="muted" style={{ fontSize: 14, marginBottom: 14 }}>
        {ozet.n === 0
          ? t("dogru.noneYet")
          : t(yon === "al" ? "dogru.buyLine" : "dogru.sellLine", { n: ozet.n, tutan: ozet.tutan, ufuk: UFUK })}
      </p>
      <div className="dogru-kiyas">
        <div>
          <span className="dim">{t("dogru.withSignal")}</span>
          <div className="meter">
            <i style={{ width: `${(ozet.oran ?? 0) * 100}%`, background: "var(--accent)" }} />
          </div>
          <strong className="mono">{yuzde(ozet.oran)}</strong>
        </div>
        <div>
          <span className="dim">{t(yon === "al" ? "dogru.baseUp" : "dogru.baseDown")}</span>
          <div className="meter">
            <i style={{ width: `${(ozet.taban ?? 0) * 100}%`, background: "var(--text-dim)" }} />
          </div>
          <strong className="mono">{yuzde(ozet.taban)}</strong>
        </div>
      </div>
      <p style={{ fontSize: 14, marginTop: 14 }}>{hukum}</p>
      {ozet.ortalama !== null && (
        <p className="dim" style={{ fontSize: 13, marginTop: 6 }}>
          {/* Ortalama, görünüm yönünde tutulur; burada fiyatın gerçek değişimi
              yazılır ki düşüş görünümünde "+%7" fiyat yükseldi sanılmasın. */}
          {t("dogru.avg", { ufuk: UFUK, getiri: formatPercent(yon === "al" ? ozet.ortalama : -ozet.ortalama, intl) })}
        </p>
      )}
    </div>
  );
}

function Durum({ ist, t, intl }: { ist: Istatistik; t: Translator; intl: string }) {
  if (ist.toplam === 0) {
    return <div className="notice">{t("dogru.empty")}</div>;
  }
  if (ist.degerlendirilen === 0) {
    return (
      <div className="notice">
        {t("dogru.waiting", {
          toplam: ist.toplam,
          baslangic: ist.baslangic ? tarihYaz(ist.baslangic, intl) : "—",
          ilk: ist.ilkSonuc ? tarihYaz(ist.ilkSonuc, intl) : "—",
        })}
      </div>
    );
  }
  return (
    <div className="notice">
      {t("dogru.status", {
        toplam: ist.toplam,
        degerlendirilen: ist.degerlendirilen,
        bekleyen: ist.bekleyen,
        baslangic: ist.baslangic ? tarihYaz(ist.baslangic, intl) : "—",
      })}
    </div>
  );
}

/** Kayıtlar gecede bir değişir; bir saatlik paylaşım veritabanını boşuna uyandırmaz. */
const ISTATISTIK_TTL_MS = 60 * 60_000;

/**
 * Sayfa gövdesi. Üye alanında (`/dogruluk`) ve herkese açık şeffaflık
 * sayfasında (`/seffaflik`) aynı içerik gösterilir; `kamu` modunda varlık
 * bağlantıları herkese açık özet sayfasına gider.
 */
export default async function DogrulukIcerik({ locale: istenen, kamu = false }: { locale?: Locale; kamu?: boolean } = {}) {
  const { t, locale } = await getI18n(istenen);
  const intl = intlTag(locale);

  let ist: Istatistik | null = null;
  let hata: string | null = null;
  // Karne ayrı okunur: okunamaması doğruluk sayfasının geri kalanını bozmasın.
  const karne: KarneOzeti[] = await paylasilanHesap("seffaflik:karne", ISTATISTIK_TTL_MS, async () =>
    karneOzeti(await karneOku()),
  ).catch(() => []);
  try {
    ist = await paylasilanHesap("seffaflik:istatistik", ISTATISTIK_TTL_MS, async () =>
      istatistikHesapla(await kayitlariOku()),
    );
  } catch (error) {
    hata = error instanceof Error ? error.message : "bilinmeyen hata";
  }

  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="page-head">
        <div>
          <h1>{t("dogru.title")}</h1>
          <p className="sub" style={{ maxWidth: 760 }}>
            {t("dogru.intro", { ufuk: UFUK, adet: TAKIP_LISTESI.length })}
          </p>
        </div>
      </div>

      {hata || !ist ? (
        <div className="notice notice-error">{t("dogru.error")}</div>
      ) : (
        <>
          <Durum ist={ist} t={t} intl={intl} />

          {/* Sonuç yokken boş kartlar ("—") bir şey anlatmaz; durum kutusu yeter. */}
          {ist.degerlendirilen > 0 && (
            <div className="grid-2">
              <YonKarti baslik={t("dogru.buyTitle")} ozet={ist.al} yon="al" t={t} intl={intl} />
              <YonKarti baslik={t("dogru.sellTitle")} ozet={ist.sat} yon="sat" t={t} intl={intl} />
            </div>
          )}

          {ist.piyasalar.length > 0 && (
            <div className="card">
              <div className="card-title">{t("dogru.byMarket")}</div>
              <div className="tablo-kaydir">
                <table className="sinama-tablo">
                  <thead>
                    <tr>
                      <th />
                      <th>{t("dogru.colBuy")}</th>
                      <th>{t("dogru.colSell")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ist.piyasalar.map((p) => (
                      <tr key={p.market}>
                        <th scope="row">{t(`market.${p.market}` as "market.kripto")}</th>
                        <td className="mono">
                          {p.al.oran === null ? "—" : `%${formatNumber(p.al.oran * 100, intl, 0)}`}
                          <span className="dim"> ({p.al.n})</span>
                        </td>
                        <td className="mono">
                          {p.sat.oran === null ? "—" : `%${formatNumber(p.sat.oran * 100, intl, 0)}`}
                          <span className="dim"> ({p.sat.n})</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {ist.son.length > 0 && (
            <div className="card">
              <div className="card-title">{t("dogru.recent")}</div>
              <div className="dogru-liste">
                {ist.son.map((k) => {
                  const yon = isBuySignal(k.sinyal) ? 1 : isSellSignal(k.sinyal) ? -1 : 0;
                  const tuttu = k.getiri === null || yon === 0 ? null : k.getiri * yon > 0;
                  return (
                    <div className="dogru-satir" key={k.id}>
                      <div>
                        <Link
                          href={
                            kamu
                              ? localeHref(locale, `/analiz/${k.market}/${encodeURIComponent(k.symbol)}`)
                              : `/varlik/${k.market}/${encodeURIComponent(k.symbol)}?interval=1d`
                          }
                        >
                          <strong>{k.ticker}</strong>
                        </Link>
                        <span className="dim"> · {tarihYaz(k.tarih, intl)}</span>
                      </div>
                      <span
                        className={`badge ${yon > 0 ? "badge-up" : yon < 0 ? "badge-down" : "badge-flat"}`}
                      >
                        {t(`signal.${k.sinyal}` as "signal.BUY")}
                      </span>
                      <span className="mono dim">{formatPrice(k.fiyat, intl)}</span>
                      <span className={`mono ${k.getiri === null ? "dim" : k.getiri >= 0 ? "up" : "down"}`}>
                        {k.getiri === null ? t("dogru.pending") : formatPercent(k.getiri, intl)}
                      </span>
                      <span className={tuttu === null ? "dim" : tuttu ? "up" : "down"}>
                        {tuttu === null ? "" : (
                          <span className="ikonlu-baslik">
                            <Ikon ad={tuttu ? "onay" : "kapat"} boyut={13} />
                            {tuttu ? t("dogru.hit") : t("dogru.miss")}
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {karne.length > 0 && <KarneKarti karne={karne} t={t} intl={intl} />}

          <div className="card">
            <div className="card-title">{t("dogru.howTitle")}</div>
            <ul className="bullet-list">
              <li>{t("dogru.how1")}</li>
              <li>{t("dogru.how2", { ufuk: UFUK })}</li>
              <li>{t("dogru.how3")}</li>
              <li>{t("dogru.how4")}</li>
            </ul>
            {/* Herkese açık sayfada aynı not altbilgide zaten var. */}
            {!kamu && (
              <p className="dim" style={{ fontSize: 12, marginTop: 12 }}>
                {t("footer.disclaimerShort")}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** Yeni sinyallerin canlı karnesi: her tür için ileriye dönük isabet. */
function KarneKarti({ karne, t, intl }: { karne: KarneOzeti[]; t: Translator; intl: string }) {
  const yuzde = (oran: number | null) => (oran === null ? "—" : `%${formatNumber(oran * 100, intl, 0)}`);
  const yeni = karne.find((k) => k.tur === "skor-yeni");
  const eski = karne.find((k) => k.tur === "skor-eski");
  const kiyas =
    yeni && eski && yeni.isabet !== null && eski.isabet !== null && yeni.n >= 20 && eski.n >= 20
      ? t("karne.compare", { yeni: yuzde(yeni.isabet), eski: yuzde(eski.isabet) })
      : t("karne.compareWaiting");
  return (
    <div className="card">
      <div className="card-title">{t("karne.title")}</div>
      <p className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
        {t("karne.intro")}
      </p>
      <div className="notice" style={{ marginBottom: 12 }}>
        {kiyas}
      </div>
      <div className="tablo-kaydir">
        <table className="sinama-tablo">
          <thead>
            <tr>
              <th />
              <th>{t("karne.col.hit")}</th>
              <th>{t("karne.col.verified")}</th>
              <th>{t("karne.col.pending")}</th>
            </tr>
          </thead>
          <tbody>
            {karne.map((k) => (
              <tr key={k.tur}>
                <th scope="row">{t(`karne.tur.${k.tur}` as "karne.tur.golge")}</th>
                <td className="mono">
                  {yuzde(k.isabet)} <span className="dim">({k.n})</span>
                </td>
                <td className="mono">
                  {yuzde(k.dogrulanmisIsabet)} <span className="dim">({k.dogrulanmisN})</span>
                </td>
                <td className="mono dim">{k.bekleyen}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
