/** Balina akışı ve büyük olaylar. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { balinaAkisi, buyukOlaylar, mumYonu } from "../lib/balina";
import type { Candle } from "../lib/markets/types";

function mumlar(n: number, ek?: (k: number, c: Candle) => Partial<Candle>): Candle[] {
  const out: Candle[] = [];
  let fiyat = 100;
  for (let k = 0; k < n; k++) {
    // Hafif dalgalı, sakin bir seri.
    const kapanis = fiyat * (1 + (k % 2 === 0 ? 0.002 : -0.0018));
    const c: Candle = {
      openTime: k * 3_600_000,
      open: fiyat,
      high: Math.max(fiyat, kapanis) * 1.002,
      low: Math.min(fiyat, kapanis) * 0.998,
      close: kapanis,
      volume: 1000,
      closeTime: (k + 1) * 3_600_000 - 1,
      quoteVolume: 1000 * kapanis,
      trades: 10,
      takerBuy: 500,
    };
    Object.assign(c, ek?.(k, c));
    out.push(c);
    fiyat = c.close;
  }
  return out;
}

test("taker alım payı yönü belirler", () => {
  const [c] = mumlar(1);
  assert.ok(mumYonu({ ...c, takerBuy: 700 }) > 0.5);
  assert.ok(mumYonu({ ...c, takerBuy: 300 }) < -0.5);
  // Taker verisi yoksa gövde kullanılır.
  const { takerBuy: _yok, ...govdeli } = c;
  assert.ok(mumYonu({ ...govdeli, open: 100, close: 101, high: 101, low: 100 }) > 0.9);
});

test("alıcı balinalar akışı artıya, satıcılar eksiye çeker", () => {
  const alim = mumlar(80, (k) => (k === 70 || k === 76 ? { volume: 5000, takerBuy: 3500 } : {}));
  const a = balinaAkisi(alim)!;
  assert.equal(a.adet, 2);
  assert.equal(a.alici, 2);
  assert.ok(a.akis > 0.5, `akış ${a.akis}`);

  const satim = mumlar(80, (k) => (k === 75 ? { volume: 6000, takerBuy: 1200 } : {}));
  assert.ok(balinaAkisi(satim)!.akis < -0.5);

  // Balina yoksa akış sıfır, adet sıfır.
  const sakin = balinaAkisi(mumlar(80))!;
  assert.equal(sakin.adet, 0);
  assert.equal(sakin.akis, 0);
});

test("hacim verisi olmayan seride akış hesaplanmaz", () => {
  assert.equal(balinaAkisi(mumlar(80, () => ({ volume: 0, takerBuy: 0 }))), null);
});

test("sert hareket, boşluk ve hacim patlaması olay olarak yazılır", () => {
  const seri = mumlar(150, (k, c) => {
    if (k === 140) return { close: c.open * 1.08, high: c.open * 1.08 };
    if (k === 130) return { volume: 4000 };
    return {};
  });
  // Boşluk: 145. mum önceki kapanıştan %3 yukarıda açılır.
  seri[145] = { ...seri[145], open: seri[144].close * 1.03, high: seri[144].close * 1.035, close: seri[144].close * 1.031 };
  const olaylar = buyukOlaylar(seri);
  const turler = olaylar.map((o) => o.tur);
  assert.ok(turler.includes("sert-yukselis"), turler.join(","));
  assert.ok(turler.includes("bosluk-yukari"), turler.join(","));
  assert.ok(turler.includes("hacim"), turler.join(","));
  assert.ok(olaylar[0].zaman >= olaylar[olaylar.length - 1].zaman, "en yeni başta");
});
