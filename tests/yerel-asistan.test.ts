/**
 * Yerel (ücretsiz) analiz asistanı: soru → konu eşleşmesi ve yanıtın
 * sayfadaki analizden beslenmesi.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { analyze } from "../lib/analysis";
import type { AnalyzeResponse } from "../lib/api-types";
import { buildCommentary } from "../lib/commentary";
import { intlTag, makeT } from "../lib/i18n";
import type { Candle, Instrument } from "../lib/markets/types";
import { sadeOzet } from "../lib/sade-ozet";
import { konulariBul, sadelestir, yerelYanit } from "../lib/yerel-asistan";

const KRIPTO: Instrument = {
  id: "kripto:BTCUSDT",
  market: "kripto",
  symbol: "BTCUSDT",
  name: "Bitcoin",
  ticker: "BTC",
  currency: "USDT",
  kind: "kripto",
} as Instrument;

function mumlar(adet = 260): Candle[] {
  return Array.from({ length: adet }, (_, i) => {
    const close = 100 + i * 0.4 + Math.sin(i / 5) * 3;
    const open = i === 0 ? close : 100 + (i - 1) * 0.4 + Math.sin((i - 1) / 5) * 3;
    const volume = i % 23 === 0 ? 9000 : 1000 + ((i * 37) % 300);
    return {
      openTime: Date.UTC(2025, 0, 1) + i * 86_400_000,
      open,
      high: Math.max(open, close) * 1.006,
      low: Math.min(open, close) * 0.994,
      close,
      volume,
      takerBuy: volume * 0.62,
      closeTime: Date.UTC(2025, 0, 1) + (i + 1) * 86_400_000 - 1,
      quoteVolume: close * volume,
      trades: 10,
    };
  });
}

function yanitVerisi(): AnalyzeResponse {
  const analysis = analyze(KRIPTO, "1d", mumlar(), "canli");
  return {
    analysis,
    commentary: buildCommentary(analysis, "tr"),
    plain: sadeOzet(analysis, "tr"),
    fundamentals: null,
    overallKey: null,
    analysisLocalized: true,
    kredi: null,
    buyukIslemler: null,
    quote: null,
    candles: [],
  } as unknown as AnalyzeResponse;
}

const t = makeT("tr");
const intl = intlTag("tr");

test("sadelestir: Türkçe karakterler ve noktalama", () => {
  assert.equal(sadelestir("RSI'ın DESTEĞİ, Güven?"), "rsi in destegi guven");
  assert.equal(sadelestir("Işık Çöğüş"), "isik cogus");
});

test("konulariBul: terimler doğru konuya eşlenir", () => {
  assert.deepEqual(konulariBul("RSI ne demek?"), ["rsi"]);
  assert.deepEqual(konulariBul("Desteği nerede?"), ["seviye"]);
  assert.ok(konulariBul("RSI ve MACD burada ne söylüyor?").includes("macd"));
  assert.ok(konulariBul("RSI ve MACD burada ne söylüyor?").includes("rsi"));
  assert.deepEqual(konulariBul("Balina akışı ne demek?"), ["balina"]);
  // "yapıyor" piyasa yapısı değildir.
  assert.deepEqual(konulariBul("peki balinalar ne yapıyor"), ["balina"]);
  // Kısa kısaltmalar tam kelime olmalı.
  assert.ok(!konulariBul("emanet bıraktım").includes("ortalama"));
  // Tavsiye sorusu her zaman önce gelir.
  assert.equal(konulariBul("RSI'a göre şimdi almalı mıyım?")[0], "tavsiye");
});

test("yerelYanit: göstergenin sayfadaki değerini ve notunu yazar", () => {
  const data = yanitVerisi();
  const { metin, konular } = yerelYanit("RSI nedir?", data, t, intl, "tr");
  assert.deepEqual(konular, ["rsi"]);
  assert.match(metin, /Göreceli Güç Endeksi/);
  assert.match(metin, /BTC için sayfada/);
});

test("yerelYanit: skor sorusunda skor ve güven yazılır", () => {
  const data = yanitVerisi();
  const { metin } = yerelYanit("Bu skor ne anlama geliyor?", data, t, intl, "tr");
  assert.ok(metin.includes(`skor ${Math.round(data.analysis.score)}`));
  assert.ok(metin.includes(`%${data.analysis.confidence}`));
});

test("yerelYanit: tavsiye istenince yatırım tavsiyesi vermez", () => {
  const data = yanitVerisi();
  const { metin } = yerelYanit("Şimdi almalı mıyım?", data, t, intl, "tr");
  assert.match(metin, /yatırım tavsiyesi veremem/);
  assert.doesNotMatch(metin, /\balın\b|\bsatın\b/i);
});

test("yerelYanit: balina sorusu akış değerini verir", () => {
  const data = yanitVerisi();
  const { metin } = yerelYanit("balinalar ne yapıyor", data, t, intl, "tr");
  assert.match(metin, /balina akışı/i);
});

test("yerelYanit: devam sorusu önceki konuya döner, anlaşılmayan soru genel yanıt alır", () => {
  const data = yanitVerisi();
  const devam = yerelYanit("peki neden?", data, t, intl, "tr", ["seviye"]);
  assert.deepEqual(devam.konular, ["seviye"]);
  const genel = yerelYanit("kahve mi çay mı daha iyidir sizce bugün", data, t, intl, "tr");
  assert.deepEqual(genel.konular, []);
  assert.match(genel.metin, /Şunları sorabilirsiniz/);
});

test("yerelYanit: İngilizce", () => {
  const data = yanitVerisi();
  const { metin } = yerelYanit("What is support and resistance?", data, makeT("en"), intlTag("en"), "en");
  assert.match(metin, /Support is a zone/);
});
