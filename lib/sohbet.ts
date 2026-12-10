/**
 * Analiz asistanı (sohbet botu): ayarlar, günlük kullanım sınırı ve
 * talimat metni.
 *
 * Sağlayıcı: `ANTHROPIC_API_KEY` tanımlıysa Claude (Anthropic API), değilse
 * `GEMINI_API_KEY` tanımlıysa Google Gemini (ücretsiz katman). İkisi de
 * yoksa yapay zekâ kapalıdır ve arayüz yerel, anahtarsız yanıt motorunu
 * kullanır (bkz. lib/yerel-asistan.ts). Sohbet analiz kredisi harcamaz;
 * maliyeti ve ücretsiz kotayı korumak için plana göre günlük mesaj sınırı
 * vardır.
 */

import { ensureSchema, postgresEnabled, query } from "./db";
import type { PlanId } from "./plans";

export const SOHBET_MODELI = "claude-opus-5-5";

export type SohbetSaglayici = "claude" | "gemini";

export function sohbetSaglayici(): SohbetSaglayici | null {
  if (process.env.ANTHROPIC_API_KEY?.trim()) return "claude";
  if (process.env.GEMINI_API_KEY?.trim()) return "gemini";
  return null;
}

export function sohbetAcik(): boolean {
  return sohbetSaglayici() !== null;
}

/** Plana göre günlük mesaj hakkı. */
export const GUNLUK_SOHBET: Record<PlanId, number> = {
  ucretsiz: 10,
  basic: 40,
  premium: 120,
  ultimate: 300,
};

/** Sohbet geçmişinden gönderilen en fazla mesaj ve uzunluklar. */
export const EN_FAZLA_MESAJ = 16;
export const EN_UZUN_MESAJ = 2_000;
export const EN_UZUN_BAGLAM = 9_000;

/* ────────────────────────── Günlük sayaç ────────────────────────── */

const bellekte = new Map<string, { sayac: number; biter: number }>();

function gunSonu(now = Date.now()): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

/**
 * Günlük haktan bir mesaj düşer. `sinir` aşılmışsa düşmez ve `ok: false`.
 * Postgres'te atomik artırılır (aynı anda iki istek sınırı aşamaz).
 */
export async function sohbetHakkiKullan(
  kullaniciId: string,
  sinir: number,
  now = Date.now(),
): Promise<{ ok: boolean; kullanilan: number; sinir: number }> {
  const gun = new Date(now).toISOString().slice(0, 10);
  const anahtar = `sohbet:${kullaniciId}:${gun}`;
  const biter = gunSonu(now);

  if (!postgresEnabled()) {
    const kayit = bellekte.get(anahtar);
    const sayac = kayit && kayit.biter > now ? kayit.sayac : 0;
    if (sayac >= sinir) return { ok: false, kullanilan: sayac, sinir };
    bellekte.set(anahtar, { sayac: sayac + 1, biter });
    return { ok: true, kullanilan: sayac + 1, sinir };
  }

  await ensureSchema();
  const satirlar = await query<{ sayac: number }>(
    `insert into piyasa_kota (anahtar, sayac, biter)
     values ($1, 1, $2)
     on conflict (anahtar) do update
       set sayac = case when piyasa_kota.biter < $3 then 1 else piyasa_kota.sayac + 1 end,
           biter = case when piyasa_kota.biter < $3 then $2 else piyasa_kota.biter end
     returning sayac`,
    [anahtar, biter, now],
  );
  const sayac = Number(satirlar[0]?.sayac ?? 1);
  if (sayac > sinir) {
    await query("update piyasa_kota set sayac = greatest(0, sayac - 1) where anahtar = $1", [anahtar]).catch(
      () => undefined,
    );
    return { ok: false, kullanilan: sinir, sinir };
  }
  return { ok: true, kullanilan: sayac, sinir };
}

/* ────────────────────────── Talimat ────────────────────────── */

export const SOHBET_TALIMATI = `Sen Fibonex360'ın analiz asistanısın. Kullanıcı şu anda bir varlığın (hisse, kripto, emtia ya da döviz) teknik analiz sayfasında. Aşağıda, o sayfada kullanıcıya gösterilen analizin özeti var.

Görevin, kullanıcının sayfada anlamadığı şeyleri açıklamak: terimler (RSI, MACD, ADX, Bollinger, destek/direnç, balina akışı, ATR vb.), skorun ve güven puanının nasıl okunacağı, göstergelerin bu varlıkta ne söylediği, grafikteki ve kartlardaki bilgilerin anlamı.

Nasıl yanıt verirsin:
- Kullanıcının yazdığı dilde yanıt ver; kullanıcı Türkçe yazıyorsa Türkçe.
- Sade ve kısa: çoğu yanıt 2–6 cümle. Gerekirse kısa bir madde listesi kullan; başlık kullanma.
- Teknik terimi ilk geçtiği yerde bir cümleyle açıkla, sonra bu varlıktaki değerine bağla ("RSI 48: ne aşırı alım ne aşırı satım bölgesinde").
- Yalnızca aşağıdaki analiz verisine ve genel finans bilgisine dayan. Veride olmayan bir fiyatı, haberi, tarihi ya da şirket bilgisini uydurma; bilmiyorsan bilmediğini söyle ve sayfanın ilgili bölümüne (Haberler sekmesi, Göstergeler tablosu vb.) yönlendir.
- Sayfadaki bölümlerin adlarını kullan: sinyal kartı, "Kısaca" özeti, grafik, balina hareketleri kartı, göstergeler tablosu, seviyeler, Haberler sekmesi, Demo işlem.

Sınırlar:
- Yatırım tavsiyesi verme. "Al", "sat", "tut" önerme; fiyat hedefi ya da getiri vaat etme; kesinlik iddia etme. Kullanıcı "almalı mıyım", "ne zaman satayım" gibi sorarsa kararın kendisine ait olduğunu nazikçe söyle, analizin ne gösterdiğini ve karşı senaryoyu/riskleri anlat. Fibonex360'ın içeriği yatırım danışmanlığı kapsamında değildir.
- Bu sayfanın ve piyasaların dışındaki konularda kısa yanıt ver ve konuyu analize geri getir.`;

/** Arayüzden gelen bağlam metnini sınırlar (kontrol karakterleri atılır). */
export function baglamiTemizle(baglam: unknown): string {
  if (typeof baglam !== "string") return "";
  return baglam.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").slice(0, EN_UZUN_BAGLAM);
}

export type SohbetMesaji = { role: "user" | "assistant"; content: string };

/**
 * Sohbet geçmişini doğrular: rol sırası kullanıcıyla başlar ve biter,
 * mesajlar kısaltılır, en fazla son `EN_FAZLA_MESAJ` mesaj tutulur.
 */
export function mesajlariTemizle(ham: unknown): SohbetMesaji[] | null {
  if (!Array.isArray(ham)) return null;
  const mesajlar = ham
    .filter(
      (m): m is SohbetMesaji =>
        !!m &&
        typeof m === "object" &&
        ((m as SohbetMesaji).role === "user" || (m as SohbetMesaji).role === "assistant") &&
        typeof (m as SohbetMesaji).content === "string" &&
        (m as SohbetMesaji).content.trim().length > 0,
    )
    .map((m) => ({ role: m.role, content: m.content.slice(0, EN_UZUN_MESAJ) }))
    .slice(-EN_FAZLA_MESAJ);
  while (mesajlar.length && mesajlar[0].role !== "user") mesajlar.shift();
  if (!mesajlar.length || mesajlar[mesajlar.length - 1].role !== "user") return null;
  return mesajlar;
}
