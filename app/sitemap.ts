/**
 * Site haritası: herkese açık her sayfa, her dilde.
 *
 * Her kayda dil alternatifleri de eklenir; böylece arama motoru sekiz sürümün
 * birbirinin kopyası değil çevirisi olduğunu görür ve kullanıcıya kendi
 * dilindekini gösterir.
 */
import type { MetadataRoute } from "next";

import { LOCALES } from "@/lib/i18n";
import { localeHref } from "@/lib/i18n/routing";
import { staticInstruments } from "@/lib/markets/instruments";
import { getInstruments } from "@/lib/markets/provider";
import { MARKETS, AKTIF_MARKET_IDS } from "@/lib/markets/types";
import { dilAlternatifleri, mutlakUrl } from "@/lib/seo";

/** Site haritası saatte bir yenilenir (kripto listesi hacme göre değişir). */
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const simdi = new Date();

  // Ana sayfa en önemli, piyasa sayfaları hemen ardından.
  const yollar: { path: string; priority: number; changeFrequency: "daily" | "hourly" }[] = [
    { path: "/", priority: 1, changeFrequency: "daily" },
    ...AKTIF_MARKET_IDS.map((id) => ({
      path: `/piyasa/${MARKETS[id].slug}`,
      priority: 0.9,
      changeFrequency: "hourly" as const,
    })),
    { path: "/planlar", priority: 0.8, changeFrequency: "daily" },
    { path: "/seffaflik", priority: 0.7, changeFrequency: "daily" },
  ];

  // Herkese açık varlık özetleri (/analiz/…): tanımlı listeler ve hacimce
  // ilk 60 kripto paritesi. Kripto listesi alınamazsa yalnızca o kısım düşer.
  const kripto = await getInstruments("kripto", 60).catch(() => []);
  const varliklar = [
    ...kripto,
    ...AKTIF_MARKET_IDS.filter((id) => id !== "kripto").flatMap((id) => staticInstruments(id)),
  ];
  for (const v of varliklar) {
    yollar.push({
      path: `/analiz/${v.market}/${encodeURIComponent(v.symbol)}`,
      priority: v.kind === "endeks" ? 0.7 : 0.6,
      changeFrequency: "daily",
    });
  }

  // Dilsiz sayfalar (dili çerezden okur): tek adres.
  const dilsiz: MetadataRoute.Sitemap = ["/destek", "/gizlilik", "/kosullar"].map((path) => ({
    url: mutlakUrl(path),
    lastModified: simdi,
    changeFrequency: "monthly",
    priority: 0.3,
  }));

  return [...dilsiz, ...yollar.flatMap(({ path, priority, changeFrequency }) =>
    LOCALES.map((meta) => ({
      url: mutlakUrl(localeHref(meta.code, path)),
      lastModified: simdi,
      changeFrequency,
      priority,
      alternates: { languages: dilAlternatifleri(path, meta.code).languages },
    })),
  )];
}
