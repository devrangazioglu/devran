import type { Metadata } from "next";

import DogrulukIcerik from "@/components/pages/Dogruluk";
import SiteNav from "@/components/SiteNav";
import YasalBaglantilar from "@/components/YasalBaglantilar";
import { makeT, type Locale } from "@/lib/i18n";
import { getI18n } from "@/lib/i18n/server";
import { dilAlternatifleri, ogLocale, SITE_NAME } from "@/lib/seo";

/**
 * Herkese açık şeffaflık sayfası: motorun canlı isabet kaydı.
 *
 * Hiçbir analiz sitesi kendi isabet oranını yayımlamıyor; bu sayfa her gün
 * sabit bir listenin sinyalini yazıp 10 işlem günü sonra sonucunu ekliyor ve
 * tutmayanları da gösteriyor. Güven, iddiayla değil kayıtla kurulur.
 */
export function seffaflikMetadata(locale: Locale): Metadata {
  const t = makeT(locale);
  const title = t("transparency.title");
  const description = t("transparency.description");
  return {
    title,
    description,
    alternates: dilAlternatifleri("/seffaflik", locale),
    openGraph: { type: "website", siteName: SITE_NAME, title, description, locale: ogLocale(locale) },
  };
}

export default async function Seffaflik({ locale: istenen }: { locale: Locale }) {
  const { t, locale } = await getI18n(istenen);
  return (
    <>
      <SiteNav locale={locale} />
      <main className="app-main">
        <div className="container container-wide">
          <DogrulukIcerik locale={locale} kamu />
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
