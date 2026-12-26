import Link from "next/link";

import type { Translator } from "@/lib/i18n";
import { sosyalHesaplar } from "@/lib/sosyal";

/**
 * Gizlilik, koşullar ve destek bağlantıları.
 *
 * Her alt bilgide bulunur: mağaza incelemesi ve KVKK, politikaya her
 * sayfadan bir tıkla ulaşılmasını bekler. Bu sayfalar dilsizdir; dili
 * çerezden okurlar (bkz. middleware.ts), bu yüzden bağlantılar öneksizdir.
 */
export default function YasalBaglantilar({ t }: { t: Translator }) {
  const sosyal = sosyalHesaplar();
  return (
    <>
      <nav className="yasal-baglantilar" aria-label={t("legal.nav")}>
        {/* Şeffaflık sayfası dilli; öneksiz adres dil çerezine göre yönlenir (middleware). */}
        <Link href="/seffaflik">{t("transparency.link")}</Link>
        <Link href="/gizlilik">{t("legal.privacy")}</Link>
        <Link href="/kosullar">{t("legal.terms")}</Link>
        <Link href="/destek">{t("legal.support")}</Link>
      </nav>
      {sosyal.length > 0 && (
        <nav className="yasal-baglantilar sosyal-baglantilar" aria-label={t("social.nav")}>
          {sosyal.map((h) => (
            <a key={h.ad} href={h.url} target="_blank" rel="noopener noreferrer me">
              {h.ad}
            </a>
          ))}
        </nav>
      )}
    </>
  );
}
