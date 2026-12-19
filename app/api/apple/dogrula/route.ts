import { NextResponse } from "next/server";

import { auth } from "@/auth";
import {
  AppleImzaHatasi,
  appleJwsCoz,
  islemEtkin,
  islemGecerli,
  type AppleIslem,
} from "@/lib/apple-iap";
import { appleAboneligiIsle, krediOzeti } from "@/lib/credits";
import { findUserByEmail, UserStoreError } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Uygulamadan gelen App Store işlemlerini (satın alma ya da geri yükleme)
 * doğrular ve hesaba işler.
 *
 * Gövde: { jws: string[] } — StoreKit 2'nin `jwsRepresentation` değerleri.
 * İşlem, satın alırken uygulamanın verdiği hesap kimliğini (appAccountToken)
 * taşıyorsa başka bir hesaba işlenemez.
 */
export async function POST(request: Request) {
  const email = (await auth())?.user?.email;
  if (!email) return NextResponse.json({ error: "Giriş gerekli." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { jws?: unknown } | null;
  const liste = Array.isArray(body?.jws)
    ? body.jws.filter((x): x is string => typeof x === "string").slice(0, 20)
    : [];
  if (!liste.length) {
    return NextResponse.json({ error: "Satın alma kaydı bulunamadı." }, { status: 400 });
  }

  try {
    const kullanici = await findUserByEmail(email);
    if (!kullanici) return NextResponse.json({ error: "Hesap bulunamadı." }, { status: 404 });

    const islemler: AppleIslem[] = [];
    for (const jws of liste) {
      try {
        const islem = appleJwsCoz<AppleIslem>(jws);
        const hesap = islem.appAccountToken?.toLowerCase();
        if (islemGecerli(islem) && (!hesap || hesap === kullanici.id.toLowerCase())) islemler.push(islem);
      } catch (error) {
        if (!(error instanceof AppleImzaHatasi)) throw error;
        console.warn("App Store işlemi reddedildi:", error.message);
      }
    }
    if (!islemler.length) {
      return NextResponse.json({ error: "Satın alma doğrulanamadı." }, { status: 400 });
    }

    // Birden çok kayıt (geri yükleme): en geç biten etkin abonelik geçerli.
    const etkinler = islemler.filter((i) => islemEtkin(i)).sort((a, b) => (b.expiresDate ?? 0) - (a.expiresDate ?? 0));
    const secilen = etkinler[0] ?? islemler.sort((a, b) => (b.expiresDate ?? 0) - (a.expiresDate ?? 0))[0];
    const durum = await appleAboneligiIsle(email, secilen);

    return NextResponse.json({ ozet: krediOzeti(durum), etkin: etkinler.length > 0 });
  } catch (error) {
    if (error instanceof UserStoreError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("App Store doğrulaması başarısız:", error);
    return NextResponse.json({ error: "Satın alma işlenemedi." }, { status: 500 });
  }
}
