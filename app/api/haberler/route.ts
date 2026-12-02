/**
 * Varlık haberleri: GET /api/haberler?id=bist:THYAO
 * Dil kullanıcının tercihinden gelir (bkz. lib/haberler.ts).
 */

import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { varlikHaberleri } from "@/lib/haberler";
import { getLocale } from "@/lib/i18n/server";
import { normalizeSymbol } from "@/lib/markets/provider";
import { marketAktif, parseInstrumentId } from "@/lib/markets/types";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Giriş gerekli." }, { status: 401 });

  const sinir = rateLimit(`haber:${clientIp(request)}`, 40, 60_000);
  if (!sinir.allowed) {
    return NextResponse.json({ error: "Çok fazla istek; biraz bekleyin." }, { status: 429 });
  }

  const id = new URL(request.url).searchParams.get("id") ?? "";
  const cozum = parseInstrumentId(id.slice(0, 40));
  const symbol = cozum ? normalizeSymbol(cozum.market, cozum.symbol) : null;
  if (!cozum || !symbol || !marketAktif(cozum.market)) {
    return NextResponse.json({ error: "Geçersiz varlık." }, { status: 400 });
  }

  try {
    const liste = await varlikHaberleri(cozum.market, symbol, await getLocale());
    return NextResponse.json(liste, {
      headers: { "cache-control": "private, max-age=300" },
    });
  } catch (error) {
    console.error("Haber hatası:", error);
    return NextResponse.json({ error: "Haberler şu anda alınamadı." }, { status: 503 });
  }
}
