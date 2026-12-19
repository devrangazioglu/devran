import { headers } from "next/headers";
import Link from "next/link";

import { auth } from "@/auth";
import LanguageSwitcher from "./LanguageSwitcher";
import TemaDugmesi from "./TemaDugmesi";
import { LogoWord } from "./Logo";
import MobileMenu from "./MobileMenu";
import MobilArama from "./MobilArama";
import { getI18n } from "@/lib/i18n/server";
import { localeHref } from "@/lib/i18n/routing";
import type { Locale } from "@/lib/i18n";
import { MARKETS, AKTIF_MARKET_IDS, ANA_MARKET_IDS } from "@/lib/markets/types";
import { uygulamaUa } from "@/lib/uygulama";

/**
 * Herkese açık sayfaların üst menüsü.
 *
 * Dil URL'den gelir: menüdeki her bağlantı aynı dilde kalmalı, yoksa
 * ziyaretçi İngilizce sayfadan Türkçe sayfaya düşer ve arama motoru dil
 * sürümleri arasında kopuk bir bağlantı ağı görür.
 */
export default async function SiteNav({ locale: istenen }: { locale?: Locale } = {}) {
  const [session, { t, locale }, basliklar] = await Promise.all([auth(), getI18n(istenen), headers()]);
  // Uygulamada planlar bağlantısı yok (App Store 3.1.1, bkz. lib/uygulama.ts).
  const uygulama = uygulamaUa(basliklar.get("user-agent"));
  const yol = (path: string) => localeHref(locale, path);

  // Menüde ana dört piyasa ve tek bir "Dünya borsaları" bağlantısı: on bir
  // ülkeyi tek tek yazmak menüyü taşırırdı. Ülkeler tanıtım sayfasındaki
  // bölümde ve her piyasa sayfasının bayrak satırında.
  const marketLinks = [
    ...ANA_MARKET_IDS.filter((id) => AKTIF_MARKET_IDS.includes(id)).map((id) => ({
      href: yol(`/piyasa/${MARKETS[id].slug}`),
      label: t(`market.${id}` as "market.kripto"),
    })),
    { href: `${yol("/")}#dunya`, label: t("market.dunya") },
  ];

  const menuLinks = [
    ...marketLinks,
    ...(uygulama ? [] : [{ href: yol("/planlar"), label: t("nav.plans") }]),
    { href: yol("/seffaflik"), label: t("transparency.link") },
    { href: `${yol("/")}#nasil`, label: t("nav.how") },
    { href: `${yol("/")}#sss`, label: t("nav.faq") },
    ...(session?.user
      ? [{ href: "/panel", label: t("nav.panel") }]
      : [
          { href: yol("/giris"), label: t("nav.login") },
          { href: yol("/kayit"), label: t("nav.register") },
        ]),
  ];

  return (
    <header className="nav">
      <div className="container container-wide nav-inner">
        <Link href={yol("/")} className="logo">
          <LogoWord />
        </Link>

        <nav className="nav-links">
          {marketLinks.map((link) => (
            <Link key={link.href} href={link.href}>
              {link.label}
            </Link>
          ))}
          {!uygulama && <Link href={yol("/planlar")}>{t("nav.plans")}</Link>}
          <a href={`${yol("/")}#nasil`}>{t("nav.how")}</a>
          <a href={`${yol("/")}#sss`}>{t("nav.faq")}</a>
        </nav>

        <div className="nav-actions">
          <span className="only-desktop">
            <LanguageSwitcher compact />
          </span>
          <TemaDugmesi />
          {session?.user ? (
            <Link href="/panel" className="btn btn-primary btn-sm">
              {t("nav.goPanel")}
            </Link>
          ) : (
            <>
              <Link href={yol("/giris")} className="btn btn-ghost btn-sm only-desktop">
                {t("nav.login")}
              </Link>
              <Link href={yol("/kayit")} className="btn btn-primary btn-sm">
                {t("nav.register")}
              </Link>
            </>
          )}
          {/* Girişli kullanıcı telefonda da her sayfadan varlık arayabilsin. */}
          {session?.user && (
            <span className="only-mobile">
              <MobilArama />
            </span>
          )}
          <span className="only-mobile">
            <MobileMenu links={menuLinks} />
          </span>
        </div>
      </div>
    </header>
  );
}
