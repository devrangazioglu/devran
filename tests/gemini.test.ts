/**
 * Gemini asistanı: istek gövdesi, SSE çözümü ve kota dolunca sıradaki
 * modele geçiş (fetch taklit edilir; ağa çıkılmaz).
 */

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { geminiAkisi, geminiGovdesi, GeminiHatasi, sseSatiriniCoz } from "../lib/gemini";
import { sohbetSaglayici } from "../lib/sohbet";

const asilFetch = globalThis.fetch;
const asilOrtam = { ...process.env };

afterEach(() => {
  globalThis.fetch = asilFetch;
  process.env = { ...asilOrtam };
});

function sseYaniti(olaylar: unknown[]): Response {
  const metin = olaylar.map((o) => `data: ${JSON.stringify(o)}\r\n\r\n`).join("");
  return new Response(metin, { status: 200, headers: { "content-type": "text/event-stream" } });
}

const parca = (text: string, finishReason?: string) => ({
  candidates: [{ content: { role: "model", parts: [{ text }] }, ...(finishReason ? { finishReason } : {}) }],
});

test("geminiGovdesi: roller ve talimat", () => {
  const g = geminiGovdesi("talimat", [
    { role: "user", content: "a" },
    { role: "assistant", content: "b" },
    { role: "user", content: "c" },
  ]);
  assert.equal(g.systemInstruction.parts[0].text, "talimat");
  assert.deepEqual(
    g.contents.map((c) => c.role),
    ["user", "model", "user"],
  );
});

test("sseSatiriniCoz: metin, düşünce parçaları atlanır, bozuk satır yok sayılır", () => {
  const s = sseSatiriniCoz(
    `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: "gizli", thought: true }, { text: "Merhaba" }] } }] })}`,
  );
  assert.equal(s?.metin, "Merhaba");
  assert.equal(sseSatiriniCoz("data: {bozuk"), null);
  assert.equal(sseSatiriniCoz(": yorum"), null);
});

test("sohbetSaglayici: Claude önce, sonra Gemini, yoksa kapalı", () => {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.GEMINI_API_KEY;
  assert.equal(sohbetSaglayici(), null);
  process.env.GEMINI_API_KEY = "x";
  assert.equal(sohbetSaglayici(), "gemini");
  process.env.ANTHROPIC_API_KEY = "y";
  assert.equal(sohbetSaglayici(), "claude");
});

test("geminiAkisi: metni akıtır; ilk model kotadaysa ikinciye geçer", async () => {
  process.env.GEMINI_API_KEY = "deneme-anahtari";
  delete process.env.GEMINI_MODEL;
  const istekler: { url: string; anahtar: string | null }[] = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const adres = String(url);
    istekler.push({ url: adres, anahtar: new Headers(init?.headers).get("x-goog-api-key") });
    if (adres.includes("flash-lite")) return new Response('{"error":{"code":429}}', { status: 429 });
    return sseYaniti([parca("RSI "), parca("göreceli güçtür.", "STOP")]);
  }) as typeof fetch;

  let metin = "";
  for await (const p of await geminiAkisi("t", [{ role: "user", content: "RSI?" }])) metin += p;
  assert.equal(metin, "RSI göreceli güçtür.");
  assert.equal(istekler.length, 2);
  assert.match(istekler[0].url, /gemini-flash-lite-latest:streamGenerateContent\?alt=sse$/);
  assert.match(istekler[1].url, /gemini-flash-latest:streamGenerateContent/);
  assert.equal(istekler[1].anahtar, "deneme-anahtari");
  // Anahtar adreste değil, üst bilgide gider (günlüklere düşmesin).
  assert.ok(!istekler.some((i) => i.url.includes("deneme-anahtari")));
});

test("geminiAkisi: geçersiz anahtarda öbür modeli denemeden hata verir", async () => {
  process.env.GEMINI_API_KEY = "yanlis";
  let sayac = 0;
  globalThis.fetch = (async () => {
    sayac++;
    return new Response("{}", { status: 403 });
  }) as typeof fetch;
  await assert.rejects(geminiAkisi("t", [{ role: "user", content: "a" }]), (e) => e instanceof GeminiHatasi && e.durum === 403);
  assert.equal(sayac, 1);
});

test("geminiAkisi: güvenlik engelinde kibar yanıt", async () => {
  process.env.GEMINI_API_KEY = "k";
  globalThis.fetch = (async () => sseYaniti([{ candidates: [{ finishReason: "SAFETY" }] }])) as typeof fetch;
  let metin = "";
  for await (const p of await geminiAkisi("t", [{ role: "user", content: "a" }])) metin += p;
  assert.match(metin, /yanıt veremiyorum/);
});
