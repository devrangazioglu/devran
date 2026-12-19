/**
 * Kripto gündemi: GET /api/gundem
 *
 * Herkese açık (kripto piyasa sayfasında da gösteriliyor) ve kullanıcıya göre
 * değişmiyor; ara önbellekler 5 dakika saklayabilir. Bkz. lib/gundem.ts.
 */

import { NextResponse } from "next/server";

import { gundemGetir } from "@/lib/markets/gundem-kaynak";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const sinir = rateLimit(`gundem:${clientIp(request)}`, 30, 60_000);
  if (!sinir.allowed) {
    return NextResponse.json({ error: "Çok fazla istek; biraz bekleyin." }, { status: 429 });
  }

  const gundem = await gundemGetir();
  return NextResponse.json(gundem, {
    headers: { "cache-control": "public, max-age=120, s-maxage=300, stale-while-revalidate=600" },
  });
}
