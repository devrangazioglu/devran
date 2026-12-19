import { NextResponse } from "next/server";

import {
  AppleImzaHatasi,
  appleJwsCoz,
  islemGecerli,
  PAKET_KIMLIGI,
  type AppleBildirim,
  type AppleIslem,
} from "@/lib/apple-iap";
import { appleAboneligiIsle } from "@/lib/credits";
import { findUserById } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Aboneliği sona erdiren bildirim türleri. */
const BITIREN = new Set(["EXPIRED", "GRACE_PERIOD_EXPIRED", "REVOKE", "REFUND"]);

/**
 * App Store Server Notifications V2.
 *
 * Apple; yenileme, plan değişimi, iptal, süre bitimi ve iadeyi buraya
 * bildirir. Gövde imzalıdır ({ signedPayload }); imzası doğrulanmayan istek
 * reddedilir. Kullanıcı, satın almada verilen hesap kimliğinden
 * (appAccountToken) bulunur.
 *
 * Apple 200 dışındaki yanıtları bir süre yeniden dener; bu yüzden işlenemeyen
 * ama imzası geçerli bildirimler de 200 ile yanıtlanır.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { signedPayload?: unknown } | null;
  if (typeof body?.signedPayload !== "string") {
    return NextResponse.json({ error: "Geçersiz bildirim." }, { status: 400 });
  }

  let bildirim: AppleBildirim;
  try {
    bildirim = appleJwsCoz<AppleBildirim>(body.signedPayload);
  } catch (error) {
    if (error instanceof AppleImzaHatasi) {
      return NextResponse.json({ error: "İmza doğrulanamadı." }, { status: 400 });
    }
    throw error;
  }

  if (bildirim.data?.bundleId !== PAKET_KIMLIGI || !bildirim.data.signedTransactionInfo) {
    return NextResponse.json({ ok: true, islendi: false });
  }

  try {
    const islem = appleJwsCoz<AppleIslem>(bildirim.data.signedTransactionInfo);
    const hesap = islem.appAccountToken?.toLowerCase();
    if (!islemGecerli(islem) || !hesap) return NextResponse.json({ ok: true, islendi: false });

    const kullanici = await findUserById(hesap);
    if (!kullanici) return NextResponse.json({ ok: true, islendi: false });

    await appleAboneligiIsle(kullanici.email, islem, { iptal: BITIREN.has(bildirim.notificationType) });
    return NextResponse.json({ ok: true, islendi: true });
  } catch (error) {
    console.error("App Store bildirimi işlenemedi:", bildirim.notificationType, error);
    // 500 dönülürse Apple yeniden dener; geçici depo hatasında istenen budur.
    return NextResponse.json({ error: "Bildirim işlenemedi." }, { status: 500 });
  }
}
