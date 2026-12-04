/**
 * Google Gemini API ile analiz asistanı (ücretsiz katman).
 *
 * Anahtar `GEMINI_API_KEY` ortam değişkeninden okunur (Google AI Studio'dan
 * alınır). Model `GEMINI_MODEL` ile değiştirilebilir; verilmezse önce hafif
 * model, o kotada değilse ya da bulunamazsa ikinci model denenir. Ücretsiz
 * katmanın sınırları Google tarafından değiştirilebilir; istek başarısız
 * olursa arayüz yerel (anahtarsız) yanıt motoruna düşer.
 *
 * Yanıt SSE olarak akar (`streamGenerateContent?alt=sse`); burada düz metin
 * parçalarına çevrilir.
 */

import type { SohbetMesaji } from "./sohbet";

const ADRES = "https://generativelanguage.googleapis.com/v1beta/models";
const VARSAYILAN_MODELLER = ["gemini-flash-lite-latest", "gemini-flash-latest"];

export function geminiAcik(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

function modeller(): string[] {
  const secilen = process.env.GEMINI_MODEL?.trim();
  return secilen ? [secilen, ...VARSAYILAN_MODELLER.filter((m) => m !== secilen)] : VARSAYILAN_MODELLER;
}

export class GeminiHatasi extends Error {
  constructor(
    message: string,
    readonly durum: number,
  ) {
    super(message);
  }
}

/** Gemini istek gövdesi (rol adları: user / model). */
export function geminiGovdesi(talimat: string, mesajlar: SohbetMesaji[]) {
  return {
    systemInstruction: { parts: [{ text: talimat }] },
    contents: mesajlar.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    generationConfig: {
      // Düşünen modellerde düşünme de bu bütçeden harcar; yanıt kısa olsa da
      // pay bırakılır.
      maxOutputTokens: 2048,
      temperature: 0.4,
    },
  };
}

type GeminiParcasi = {
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
};

/** Tek bir SSE `data:` satırındaki metin ve bitiş nedeni. */
export function sseSatiriniCoz(satir: string): { metin: string; bitis: string | null; engel: string | null } | null {
  const veri = satir.startsWith("data:") ? satir.slice(5).trim() : null;
  if (!veri || veri === "[DONE]") return null;
  let json: GeminiParcasi;
  try {
    json = JSON.parse(veri) as GeminiParcasi;
  } catch {
    return null;
  }
  const aday = json.candidates?.[0];
  const metin = (aday?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
  return { metin, bitis: aday?.finishReason ?? null, engel: json.promptFeedback?.blockReason ?? null };
}

/**
 * Akışı başlatır. Model kotada değilse (429), bulunamazsa (404) ya da
 * sunucu hatasında (5xx) sıradaki model denenir; hepsi başarısızsa
 * `GeminiHatasi` fırlatılır. Başarılıysa metin parçalarını veren bir
 * async üreteç döner.
 */
export async function geminiAkisi(
  talimat: string,
  mesajlar: SohbetMesaji[],
  sinyal?: AbortSignal,
): Promise<AsyncGenerator<string>> {
  const anahtar = process.env.GEMINI_API_KEY?.trim();
  if (!anahtar) throw new GeminiHatasi("GEMINI_API_KEY tanımlı değil.", 503);
  const govde = JSON.stringify(geminiGovdesi(talimat, mesajlar));

  let sonHata: GeminiHatasi | null = null;
  for (const model of modeller()) {
    const yanit = await fetch(`${ADRES}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": anahtar },
      body: govde,
      // Kullanıcı ayrılırsa da 45 sn'yi aşarsa da istek kesilir.
      signal: sinyal ? AbortSignal.any([sinyal, AbortSignal.timeout(45_000)]) : AbortSignal.timeout(45_000),
    });
    if (yanit.ok && yanit.body) return metinParcalari(yanit.body);
    const ayrinti = (await yanit.text().catch(() => "")).slice(0, 300);
    sonHata = new GeminiHatasi(`Gemini ${model} ${yanit.status}: ${ayrinti}`, yanit.status);
    // Anahtar geçersiz ya da istek hatalıysa öbür modeli denemek boşuna.
    if (yanit.status === 400 || yanit.status === 401 || yanit.status === 403) break;
  }
  throw sonHata ?? new GeminiHatasi("Gemini yanıt vermedi.", 502);
}

async function* metinParcalari(govde: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const okuyucu = govde.getReader();
  const cozucu = new TextDecoder();
  let tampon = "";
  try {
    for (;;) {
      const { done, value } = await okuyucu.read();
      if (done) break;
      tampon += cozucu.decode(value, { stream: true });
      // Olaylar boş satırla ayrılır; satır sonu \r\n de olabilir.
      const satirlar = tampon.split(/\r?\n/);
      tampon = satirlar.pop() ?? "";
      for (const satir of satirlar) {
        const parca = sseSatiriniCoz(satir);
        if (!parca) continue;
        if (parca.metin) yield parca.metin;
        if (parca.engel || parca.bitis === "SAFETY" || parca.bitis === "PROHIBITED_CONTENT") {
          yield "\n\nBu soruya yanıt veremiyorum. Analizle ilgili başka bir şey sorabilirsiniz.";
          return;
        }
        if (parca.bitis === "MAX_TOKENS") yield "…";
      }
    }
    const kalan = sseSatiriniCoz(tampon.trim());
    if (kalan?.metin) yield kalan.metin;
  } finally {
    okuyucu.releaseLock();
  }
}
