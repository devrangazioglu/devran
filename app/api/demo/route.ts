/**
 * Demo işlem uç noktası.
 *
 * GET  → hesabın güncel değerlemesi (nakit, pozisyonlar, işlem geçmişi).
 * POST → { islem: "al", id, tutar } | { islem: "sat", id, tutar? | adet? | tumu? }
 *        | { islem: "sifirla" }
 *
 * Fiyat her zaman sunucuda alınır; gövdedeki fiyat bilgisi yok sayılır.
 */

import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { demoFiyati, demoFiyatlari } from "@/lib/demo-fiyat";
import {
  BASLANGIC_BAKIYESI,
  DemoHatasi,
  demoHesabiGetir,
  demoHesabiGuncelle,
  emriUygula,
  hesabiDegerle,
  hesabiSifirla,
  type DemoHesap,
  type Emir,
} from "@/lib/demo-islem";
import { rateLimit } from "@/lib/rate-limit";
import { findUserByEmail, UserStoreError } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** İstemciye gönderilen işlem geçmişi uzunluğu. */
const GOSTERILEN_GECMIS = 50;

async function durum(hesap: DemoHesap) {
  const fiyatlar = await demoFiyatlari(hesap.pozisyonlar.map((p) => p.id));
  const { pozisyonlar, ozet } = hesabiDegerle(hesap, fiyatlar);
  return {
    baslangicBakiyesi: BASLANGIC_BAKIYESI,
    baslangic: hesap.baslangic,
    sifirlama: hesap.sifirlama,
    ozet,
    pozisyonlar,
    islemler: hesap.islemler.slice(0, GOSTERILEN_GECMIS),
    guncellendi: Date.now(),
  };
}

async function kullanici() {
  const session = await auth();
  const email = session?.user?.email;
  return email ? findUserByEmail(email) : null;
}

function hataYaniti(error: unknown) {
  if (error instanceof DemoHatasi) {
    return NextResponse.json({ error: error.message, kod: error.kod }, { status: 400 });
  }
  if (error instanceof UserStoreError) {
    return NextResponse.json({ error: error.message }, { status: 503 });
  }
  console.error("Demo işlem hatası:", error);
  return NextResponse.json({ error: "Sunucu hatası; birazdan yeniden deneyin." }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    const user = await kullanici();
    if (!user) return NextResponse.json({ error: "Giriş gerekli." }, { status: 401 });
    // ?fiyat=kripto:BTCUSDT → emir formundaki önizleme için tek varlığın fiyatı.
    const fiyatIstegi = new URL(request.url).searchParams.get("fiyat");
    if (fiyatIstegi) return NextResponse.json({ fiyat: await demoFiyati(fiyatIstegi.slice(0, 40)) });
    // ?fiyatlar=a,b,c → yan paneldeki takip listesinin fiyatları (en çok 30).
    const liste = new URL(request.url).searchParams.get("fiyatlar");
    if (liste !== null) {
      const ids = liste.split(",").map((s) => s.trim().slice(0, 40)).filter(Boolean).slice(0, 30);
      return NextResponse.json({ fiyatlar: Object.fromEntries(await demoFiyatlari(ids)) });
    }
    return NextResponse.json(await durum(await demoHesabiGetir(user.id)));
  } catch (error) {
    return hataYaniti(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await kullanici();
    if (!user) return NextResponse.json({ error: "Giriş gerekli." }, { status: 401 });

    const sinir = rateLimit(`demo:${user.id}`, 30, 60_000);
    if (!sinir.allowed) {
      return NextResponse.json(
        { error: "Çok hızlı işlem; biraz bekleyip yeniden deneyin.", kod: "hiz" },
        { status: 429, headers: { "retry-after": String(sinir.retryAfterSeconds) } },
      );
    }

    const govde = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const islem = govde?.islem;

    if (islem === "sifirla") {
      const { hesap } = await demoHesabiGuncelle(user.id, (h) => ({
        hesap: hesabiSifirla(h),
        sonuc: null,
      }));
      return NextResponse.json(await durum(hesap));
    }

    if ((islem !== "al" && islem !== "sat") || typeof govde?.id !== "string") {
      return NextResponse.json({ error: "Geçersiz istek.", kod: "istek" }, { status: 400 });
    }
    const sayiOku = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
    const emir: Emir =
      islem === "al"
        ? { yon: "al", id: govde.id, tutar: sayiOku(govde.tutar) ?? 0 }
        : {
            yon: "sat",
            id: govde.id,
            tutar: sayiOku(govde.tutar),
            adet: sayiOku(govde.adet),
            tumu: govde.tumu === true,
          };

    // Fiyat kilitten önce alınır: ağ isteği hesap kaydını bekletmesin.
    const fiyat = await demoFiyati(emir.id);
    const { hesap, sonuc } = await demoHesabiGuncelle(user.id, (h) => {
      const r = emriUygula(h, { ...emir, id: fiyat.id }, fiyat);
      return { hesap: r.hesap, sonuc: r.islem };
    });
    return NextResponse.json({ ...(await durum(hesap)), islem: sonuc });
  } catch (error) {
    return hataYaniti(error);
  }
}
