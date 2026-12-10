/**
 * Gündem: kaynak yanıtlarını listeye çevirme ve birleştirme.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  binanceHisseleri,
  cmcAramaCoz,
  coingeckoCoz,
  gundemBirlestir,
  gundemdeMi,
  hacimliler,
  LISTE_BOYU,
  okxKriptoOlmayanlar,
  okxSatirlari,
  yukselenler,
} from "../lib/gundem";

test("CoinGecko yanıtı sembol listesine çevrilir, tekrarlar ve bozuk kayıtlar atılır", () => {
  const yanit = {
    coins: [
      { item: { symbol: "btc" } },
      { item: { symbol: "PENGU" } },
      { item: { symbol: "btc" } },
      { item: {} },
      null,
    ],
  };
  assert.deepEqual(coingeckoCoz(yanit), ["BTC", "PENGU"]);
  assert.deepEqual(coingeckoCoz(null), []);
  assert.deepEqual(coingeckoCoz({ coins: "x" }), []);
});

test("CoinMarketCap arama listesi çözülür ve en fazla LISTE_BOYU kayıt alınır", () => {
  const yanit = {
    data: { cryptoTopSearchRanks: Array.from({ length: 15 }, (_, i) => ({ symbol: `C${i}` })) },
  };
  const liste = cmcAramaCoz(yanit);
  assert.equal(liste.length, LISTE_BOYU);
  assert.equal(liste[0], "C0");
  assert.deepEqual(cmcAramaCoz({ data: {} }), []);
});

test("Yükselenler: düşük hacimli, sabit ve düşen coinler elenir", () => {
  const satirlar = [
    { base: "AAA", degisim: 80, hacim: 100_000 }, // hacim düşük
    { base: "BBB", degisim: 12, hacim: 20_000_000 },
    { base: "CCC", degisim: 30, hacim: 8_000_000 },
    { base: "USDC", degisim: 0.1, hacim: 900_000_000, stabil: true },
    { base: "DDD", degisim: -5, hacim: 50_000_000 },
  ];
  assert.deepEqual(yukselenler(satirlar), ["CCC", "BBB"]);
  assert.deepEqual(hacimliler(satirlar), ["DDD", "BBB", "CCC", "AAA"]);
});

test("OKX: yalnızca USDT çiftleri, değişim açılış fiyatından hesaplanır", () => {
  const yanit = {
    data: [
      { instId: "SOL-USDT", last: "110", open24h: "100", volCcy24h: "9000000" },
      { instId: "SOL-EUR", last: "110", open24h: "100", volCcy24h: "9000000" },
      { instId: "USDC-USDT", last: "1", open24h: "1", volCcy24h: "1" },
      { instId: "BOZUK-USDT", last: "x", open24h: "1", volCcy24h: "1" },
    ],
  };
  const satirlar = okxSatirlari(yanit, new Set(["USDC"]));
  assert.equal(satirlar.length, 2);
  const sol = satirlar.find((s) => s.base === "SOL")!;
  assert.ok(Math.abs(sol.degisim - 10) < 1e-9);
  assert.equal(sol.hacim, 9_000_000);
  assert.equal(satirlar.find((s) => s.base === "USDC")!.stabil, true);
  assert.deepEqual(okxSatirlari(null, new Set()), []);
});

test("Birleştirme: birden çok listede olan önce, eşitlikte en iyi sıra; analiz sembolü eklenir", () => {
  const g = gundemBirlestir(
    [
      { kaynak: "coingecko-aranan", semboller: ["PENGU", "BTC", "SOL"] },
      { kaynak: "cmc-aranan", semboller: ["UMA", "BTC"] },
      { kaynak: "binance-yukselen", semboller: ["SOL"] },
      { kaynak: "binance-hacim", semboller: [] },
      { kaynak: "okx-yukselen", semboller: [] },
    ],
    new Set(["BTC", "SOL", "PENGU"]),
    1_000,
  );
  assert.deepEqual(
    g.coinler.map((c) => c.sembol),
    ["SOL", "BTC", "PENGU", "UMA"],
  );
  assert.equal(g.coinler[0].analiz, "SOLUSDT");
  assert.equal(g.coinler.find((c) => c.sembol === "UMA")!.analiz, undefined);
  assert.equal(g.zaman, 1_000);

  assert.deepEqual(gundemdeMi(g, "btc"), [
    { kaynak: "coingecko-aranan", sira: 2 },
    { kaynak: "cmc-aranan", sira: 2 },
  ]);
  assert.deepEqual(gundemdeMi(g, "ETH"), []);
  assert.deepEqual(gundemdeMi(null, "BTC"), []);
});

test("Hisse tokenları ayıklanır: Binance bStocks etiketi, OKX kripto dışı kategori", () => {
  const binance = {
    data: [
      { b: "NVDAB", an: "NVIDIA (bStocks)", tags: ["bStocks"] },
      { b: "MUB", an: "Micron Technology (bStocks)", tags: [] },
      { b: "BTC", an: "Bitcoin", tags: ["Payments"] },
      { b: "EDEN", an: "OpenEden", tags: ["RWA"] },
    ],
  };
  assert.deepEqual(binanceHisseleri(binance).sort(), ["MUB", "NVDAB"]);
  assert.deepEqual(binanceHisseleri(null), []);

  const okx = {
    data: [
      { instId: "XSOXS-USDT", instCategory: "3" },
      { instId: "BTC-USDT", instCategory: "1" },
      { instId: "LIT-USDT" },
    ],
  };
  assert.deepEqual(okxKriptoOlmayanlar(okx), ["XSOXS"]);
});
