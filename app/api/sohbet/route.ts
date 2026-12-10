/**
 * Analiz asistanı: POST /api/sohbet  { baglam, mesajlar }
 *
 * Yanıt düz metin olarak akar (parça parça). Üst bilgide günlük hak:
 * `x-sohbet-kalan`. Hata durumunda JSON `{ error, kod }` döner.
 */

import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { yoneticiMi } from "@/lib/admin";
import { kullanicidanDurum } from "@/lib/credits";
import { geminiAkisi } from "@/lib/gemini";
import { rateLimit } from "@/lib/rate-limit";
import {
  baglamiTemizle,
  GUNLUK_SOHBET,
  mesajlariTemizle,
  SOHBET_MODELI,
  SOHBET_TALIMATI,
  sohbetAcik,
  sohbetSaglayici,
  sohbetHakkiKullan,
} from "@/lib/sohbet";
import { findUserByEmail } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

let istemci: Anthropic | null = null;
function anthropic(): Anthropic {
  // Anahtar ANTHROPIC_API_KEY ortam değişkeninden okunur.
  istemci ??= new Anthropic();
  return istemci;
}

/** Arayüz, yapay zekânın açık olup olmadığını buradan öğrenir. */
export async function GET() {
  return NextResponse.json(
    { yapayZeka: sohbetAcik(), saglayici: sohbetSaglayici() },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return NextResponse.json({ error: "Giriş gerekli." }, { status: 401 });

  if (!sohbetAcik()) {
    return NextResponse.json(
      { error: "Analiz asistanı henüz etkin değil.", kod: "sohbet-kapali" },
      { status: 503 },
    );
  }

  const user = await findUserByEmail(email).catch(() => null);
  if (!user) return NextResponse.json({ error: "Hesap bulunamadı." }, { status: 404 });

  const dakikalik = rateLimit(`sohbet:${user.id}`, 8, 60_000);
  if (!dakikalik.allowed) {
    return NextResponse.json(
      { error: "Çok hızlı soruyorsunuz; biraz bekleyip yeniden deneyin.", kod: "sohbet-hiz" },
      { status: 429, headers: { "retry-after": String(dakikalik.retryAfterSeconds) } },
    );
  }

  const govde = (await request.json().catch(() => null)) as { baglam?: unknown; mesajlar?: unknown } | null;
  const mesajlar = mesajlariTemizle(govde?.mesajlar);
  if (!mesajlar) return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  const baglam = baglamiTemizle(govde?.baglam);

  // Günlük hak (yönetici sınırsız).
  const yonetici = yoneticiMi(user.email);
  const sinir = yonetici ? Number.MAX_SAFE_INTEGER : GUNLUK_SOHBET[kullanicidanDurum(user).kayitliPlan];
  const hak = await sohbetHakkiKullan(user.id, sinir).catch(() => ({ ok: true, kullanilan: 0, sinir }));
  if (!hak.ok) {
    return NextResponse.json(
      { error: `Bugünkü ${hak.sinir} soru hakkınız doldu; yarın yenilenir.`, kod: "sohbet-sinir" },
      { status: 429 },
    );
  }
  const kalan = yonetici ? null : Math.max(0, hak.sinir - hak.kullanilan);
  const ustBilgi = {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
    ...(kalan === null ? {} : { "x-sohbet-kalan": String(kalan) }),
  };

  if (sohbetSaglayici() === "gemini") {
    const talimat = `${SOHBET_TALIMATI}\n\nSayfadaki analizin özeti:\n\n${baglam || "(özet gelmedi)"}`;
    let parcalar: AsyncGenerator<string>;
    try {
      parcalar = await geminiAkisi(talimat, mesajlar, request.signal);
    } catch (error) {
      // Ücretsiz kota dolmuş ya da servis yanıt vermiyor: arayüz bu soruyu
      // yerel motorla yanıtlar.
      console.error("Gemini hatası:", error instanceof Error ? error.message : error);
      return NextResponse.json(
        { error: "Asistan şu anda çok yoğun; birazdan yeniden deneyin.", kod: "sohbet-yogun" },
        { status: 503 },
      );
    }
    const kodlayici = new TextEncoder();
    const govdeAkisi = new ReadableStream<Uint8Array>({
      async start(denetleyici) {
        try {
          for await (const parca of parcalar) denetleyici.enqueue(kodlayici.encode(parca));
        } catch (error) {
          console.error("Gemini akış hatası:", error instanceof Error ? error.message : error);
          denetleyici.enqueue(kodlayici.encode("\n\nYanıt yarıda kesildi; birazdan yeniden deneyin."));
        } finally {
          denetleyici.close();
        }
      },
      async cancel() {
        await parcalar.return(undefined);
      },
    });
    return new Response(govdeAkisi, { headers: ustBilgi });
  }

  const stream = anthropic().beta.messages.stream({
    model: SOHBET_MODELI,
    max_tokens: 4096,
    // Sohbet kısa yanıtlı ve gecikmeye duyarlı: düşük çaba yeterli.
    output_config: { effort: "low" },
    // Güvenlik sınıflandırıcısı bir isteği reddederse sunucu uygun bir
    // yedek modelle yeniden dener.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [
      { type: "text", text: SOHBET_TALIMATI },
      {
        type: "text",
        text: `Sayfadaki analizin özeti:\n\n${baglam || "(özet gelmedi)"}`,
        // Aynı varlık hakkındaki sonraki sorularda bu kısım önbellekten okunur.
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: mesajlar,
  });

  const kodlayici = new TextEncoder();
  const govdeAkisi = new ReadableStream<Uint8Array>({
    async start(denetleyici) {
      try {
        for await (const olay of stream) {
          if (olay.type === "content_block_delta" && olay.delta.type === "text_delta") {
            denetleyici.enqueue(kodlayici.encode(olay.delta.text));
          }
        }
        const son = await stream.finalMessage();
        if (son.stop_reason === "refusal") {
          denetleyici.enqueue(
            kodlayici.encode("\n\nBu soruya yanıt veremiyorum. Analizle ilgili başka bir şey sorabilirsiniz."),
          );
        } else if (son.stop_reason === "max_tokens") {
          denetleyici.enqueue(kodlayici.encode("…"));
        }
      } catch (error) {
        if (error instanceof Anthropic.RateLimitError) {
          console.error("Asistan hız sınırı:", error.message);
          denetleyici.enqueue(kodlayici.encode("\n\nAsistan şu anda çok yoğun; birazdan yeniden deneyin."));
        } else if (error instanceof Anthropic.AuthenticationError) {
          console.error("Asistan anahtarı geçersiz:", error.message);
          denetleyici.enqueue(kodlayici.encode("\n\nAnaliz asistanı şu anda kullanılamıyor."));
        } else if (error instanceof Anthropic.APIError) {
          console.error(`Asistan API hatası ${error.status}:`, error.message);
          denetleyici.enqueue(kodlayici.encode("\n\nYanıt alınamadı; birazdan yeniden deneyin."));
        } else {
          console.error("Asistan hatası:", error);
          denetleyici.enqueue(kodlayici.encode("\n\nYanıt alınamadı; birazdan yeniden deneyin."));
        }
      } finally {
        denetleyici.close();
      }
    },
    cancel() {
      stream.abort();
    },
  });

  return new Response(govdeAkisi, { headers: ustBilgi });
}
