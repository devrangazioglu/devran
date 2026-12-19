import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { analyze } from "@/lib/analysis";
import { birimeCevir, getiri, type LensSatiri } from "@/lib/lens";
import { kurMumlari, SABIT_KUR } from "@/lib/markets/golge-kaynak";
import { getCandles, normalizeSymbol } from "@/lib/markets/provider";
import { marketAktif, type Candle, type Instrument } from "@/lib/markets/types";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Para birimi lensi: varlığın günlük skoru kendi biriminde, dolar, altın ve
 * Bitcoin bazında (bkz. `lib/lens.ts`).
 *
 * Kredi düşmez: aynı varlığın analizi zaten açılmış, bu onun ek bir görünümü.
 * Ayrı uçta durur ki analiz sayfası bu ek isteği beklemeden açılsın.
 */

const TTL_MS = 30 * 60_000;
const bellek = new Map<string, { biter: number; satirlar: LensSatiri[] }>();

const IUC_AY = 63;
const BIR_YIL = 252;

function satir(
  instrument: Instrument,
  birim: LensSatiri["birim"],
  etiket: string,
  mumlar: Candle[],
): LensSatiri | null {
  if (mumlar.length < 80) return null;
  try {
    const a = analyze({ ...instrument, currency: etiket }, "1d", mumlar, "canli", { backtest: false });
    return {
      birim,
      etiket,
      skor: a.score,
      sinyal: a.signal,
      getiri3a: getiri(mumlar, IUC_AY),
      getiri1y: getiri(mumlar, BIR_YIL),
    };
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Bu işlem için giriş yapmalısınız." }, { status: 401 });
  }
  const limiter = rateLimit(`lens:${session.user.email ?? clientIp(request)}`, 60, 60_000);
  if (!limiter.allowed) {
    return NextResponse.json({ error: "Çok sık istek yapıldı, biraz bekleyin." }, { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const market = searchParams.get("market") ?? "";
  if (!marketAktif(market)) return NextResponse.json({ error: "Geçersiz piyasa." }, { status: 400 });
  const symbol = normalizeSymbol(market, searchParams.get("symbol") ?? "");
  if (!symbol) return NextResponse.json({ error: "Geçersiz sembol." }, { status: 400 });

  const anahtar = `${market}:${symbol}`;
  const kayit = bellek.get(anahtar);
  if (kayit && kayit.biter > Date.now()) return NextResponse.json({ satirlar: kayit.satirlar });

  try {
    const { candles, instrument, source } = await getCandles(market, symbol, "1d", 300);
    // Döviz paritesinin "dolar bazında" görünümü kendisidir; lens anlamsız.
    if (instrument.kind === "doviz" || source !== "canli") {
      return NextResponse.json({ satirlar: [] });
    }

    const para = instrument.market === "kripto" ? "USD" : instrument.currency;
    const altinMi = symbol === "GC=F" || symbol === "PAXGUSDT" || symbol === "XAUTUSDT";
    const btcMi = symbol === "BTCUSDT";

    const [kur, altin, btc] = await Promise.all([
      SABIT_KUR.has(para) ? Promise.resolve(null) : kurMumlari(para, "1d"),
      altinMi
        ? Promise.resolve(null)
        : getCandles("emtia", "GC=F", "1d", 300).then((r) => r.candles).catch(() => null),
      btcMi
        ? Promise.resolve(null)
        : getCandles("kripto", "BTCUSDT", "1d", 300).then((r) => r.candles).catch(() => null),
    ]);

    const satirlar: (LensSatiri | null)[] = [];
    // Dolar bazındaki mumlar: diğer iki lensin tabanı.
    let dolar: Candle[] | null = null;
    if (SABIT_KUR.has(para)) {
      dolar = candles;
      satirlar.push(satir(instrument, "USD", para === "USDT" ? "USD" : para, candles));
    } else {
      satirlar.push(satir(instrument, "yerel", instrument.currency, candles));
      if (kur) {
        dolar = birimeCevir(candles, kur);
        satirlar.push(satir(instrument, "USD", "USD", dolar));
      }
    }
    if (dolar && altin) satirlar.push(satir(instrument, "XAU", "XAU", birimeCevir(dolar, altin)));
    if (dolar && btc) satirlar.push(satir(instrument, "BTC", "BTC", birimeCevir(dolar, btc)));

    const sonuc = satirlar.filter((s): s is LensSatiri => s !== null);
    bellek.set(anahtar, { biter: Date.now() + TTL_MS, satirlar: sonuc });
    if (bellek.size > 500) {
      for (const [k, v] of bellek) if (v.biter < Date.now()) bellek.delete(k);
    }
    return NextResponse.json({ satirlar: sonuc });
  } catch {
    return NextResponse.json({ error: "Veri alınamadı." }, { status: 503 });
  }
}
