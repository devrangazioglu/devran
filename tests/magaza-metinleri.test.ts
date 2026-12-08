/**
 * App Store metinleri Apple'ın sınırlarına uyuyor mu?
 * (alt başlık 30, anahtar kelimeler 100, promosyon 170, açıklama 4000)
 */

import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

type Metin = { altBaslik: string; promosyon: string; anahtarKelimeler: string; aciklama: string };

test("mağaza metinleri: 8 dil ve Apple sınırları", async () => {
  const adres = pathToFileURL(path.join(process.cwd(), "mobil/magaza/diller.mjs")).href;
  // Derlenen testler CommonJS; .mjs dosyası yerel import ile yüklenir.
  const yukle = new Function("u", "return import(u)") as (u: string) => Promise<{ DILLER: Record<string, Metin> }>;
  const { DILLER } = await yukle(adres);
  assert.deepEqual(Object.keys(DILLER).sort(), ["ar-SA", "de-DE", "en-US", "es-ES", "fr-FR", "ru", "tr", "zh-Hans"]);
  for (const [dil, m] of Object.entries(DILLER)) {
    const uzunluk = (s: string) => [...s].length;
    assert.ok(uzunluk(m.altBaslik) <= 30, `${dil} alt başlık ${uzunluk(m.altBaslik)}`);
    assert.ok(uzunluk(m.anahtarKelimeler) <= 100, `${dil} anahtar kelimeler ${uzunluk(m.anahtarKelimeler)}`);
    assert.ok(!/,\s|\s,/.test(m.anahtarKelimeler), `${dil} anahtar kelimelerde virgül yanında boşluk`);
    assert.ok(uzunluk(m.promosyon) <= 170, `${dil} promosyon ${uzunluk(m.promosyon)}`);
    assert.ok(uzunluk(m.aciklama) <= 4000, `${dil} açıklama ${uzunluk(m.aciklama)}`);
    // Kâr vaadi yok (tarafsız dil).
    assert.ok(!/garantili kazanç|guaranteed profit/i.test(m.aciklama));
  }
});
