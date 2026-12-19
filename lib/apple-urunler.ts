/**
 * App Store abonelik ürünleri. Tarayıcıda da kullanıldığı için sunucuya özgü
 * hiçbir şey içe aktarmaz (imza doğrulaması lib/apple-iap.ts içinde).
 *
 * Ürünler App Store Connect'te mobil/scripts/abonelikler.mjs ile açılır;
 * kimlikler ikisinde de aynı olmalı.
 */

import type { Faturalama, PlanId } from "./plans";

/** App Store'daki uygulamanın paket kimliği. */
export const PAKET_KIMLIGI = "com.devrangaziolu.fibonex";

/** Abonelik ürünleri: App Store ürün kimliği → plan ve faturalama. */
export const APPLE_URUNLERI: Record<string, { plan: PlanId; faturalama: Faturalama }> = {
  [`${PAKET_KIMLIGI}.basic.aylik`]: { plan: "basic", faturalama: "aylik" },
  [`${PAKET_KIMLIGI}.basic.yillik`]: { plan: "basic", faturalama: "yillik" },
  [`${PAKET_KIMLIGI}.premium.aylik`]: { plan: "premium", faturalama: "aylik" },
  [`${PAKET_KIMLIGI}.premium.yillik`]: { plan: "premium", faturalama: "yillik" },
  [`${PAKET_KIMLIGI}.ultimate.aylik`]: { plan: "ultimate", faturalama: "aylik" },
  [`${PAKET_KIMLIGI}.ultimate.yillik`]: { plan: "ultimate", faturalama: "yillik" },
};

export function urunKimligi(plan: PlanId, faturalama: Faturalama): string | null {
  const bulunan = Object.entries(APPLE_URUNLERI).find(
    ([, u]) => u.plan === plan && u.faturalama === faturalama,
  );
  return bulunan?.[0] ?? null;
}
