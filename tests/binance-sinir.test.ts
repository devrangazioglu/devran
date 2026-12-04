/**
 * Binance hız sınırı: 429 alan adres dinlendirilir, sıradaki denenir;
 * hiçbiri yanıt vermezse son başarılı veri gösterilir.
 */

import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { _binanceOnbellegiBosalt, _binanceSifirla, fetchCandles, fetchTicker } from "../lib/binance";
import { MarketDataError } from "../lib/markets/types";

const asilFetch = globalThis.fetch;

beforeEach(() => _binanceSifirla());
afterEach(() => {
  globalThis.fetch = asilFetch;
  _binanceSifirla();
});

const ticker = {
  symbol: "BTCUSDT",
  lastPrice: "100",
  priceChange: "1",
  priceChangePercent: "1",
  highPrice: "101",
  lowPrice: "99",
  volume: "10",
  quoteVolume: "1000",
  count: 5,
};

function json(veri: unknown, status = 200, basliklar: Record<string, string> = {}) {
  return new Response(JSON.stringify(veri), { status, headers: { "content-type": "application/json", ...basliklar } });
}

test("429 alan adres atlanır ve dinlendirilir, sıradaki adresten veri gelir", async () => {
  const adresler: string[] = [];
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    adresler.push(new URL(u).host);
    if (u.startsWith("https://api.binance.com")) return json({}, 429, { "retry-after": "60" });
    return json(ticker);
  }) as typeof fetch;

  const ilk = await fetchTicker("BTCUSDT");
  assert.equal(ilk.ticker.lastPrice, 100);
  assert.deepEqual(adresler, ["api.binance.com", "api-gcp.binance.com"]);

  // İkinci istekte dinlenen adrese hiç gidilmez.
  adresler.length = 0;
  await fetchCandles("ETHUSDT", "1h", 2).catch(() => undefined);
  assert.ok(!adresler.includes("api.binance.com"));
});

test("tüm adresler sınırdaysa son başarılı veri döner; hiç veri yoksa 429", async () => {
  let sinir = false;
  globalThis.fetch = (async () => (sinir ? json({}, 429) : json(ticker))) as typeof fetch;

  const iyi = await fetchTicker("BTCUSDT");
  assert.equal(iyi.ticker.lastPrice, 100);

  sinir = true;
  // Kısa önbelleğin süresi dolmuş gibi: Binance'e yeniden gidilir, sınır var.
  _binanceOnbellegiBosalt();
  const { ticker: t } = await fetchTicker("BTCUSDT");
  assert.equal(t.lastPrice, 100);

  await assert.rejects(
    () => fetchTicker("SOLUSDT"),
    (e) => e instanceof MarketDataError && e.status === 429,
  );
});
