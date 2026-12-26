import assert from "node:assert/strict";
import test from "node:test";

import { analyze } from "../lib/analysis";
import { stabilGibi, STABIL_COINLER } from "../lib/binance";
import { karsilastirmaMumu, katkiHaritasi, skorDegisimi } from "../lib/degisim";
import { tercihEdilenDil } from "../lib/i18n/routing";
import { birimeCevir, getiri } from "../lib/lens";
import type { Candle, Instrument } from "../lib/markets/types";

const GUN = 86_400_000;

function seri(adet: number, fiyat: (i: number) => number): Candle[] {
  return Array.from({ length: adet }, (_, i) => {
    const c = fiyat(i);
    const o = i === 0 ? c : fiyat(i - 1);
    return {
      openTime: i * GUN,
      open: o,
      high: Math.max(o, c) * 1.005,
      low: Math.min(o, c) * 0.995,
      close: c,
      volume: 1000 + (i % 7) * 50,
      closeTime: (i + 1) * GUN - 1,
      quoteVolume: 0,
      trades: 0,
    };
  });
}

const HISSE: Instrument = {
  id: "abd:TEST",
  market: "abd",
  symbol: "TEST",
  name: "Test",
  ticker: "TEST",
  currency: "USD",
  kind: "hisse",
};

test("katkıların toplamı skora, farkların toplamı skor farkına eşittir", () => {
  // Yükselişten düşüşe dönen bir seri: skor belirgin değişsin.
  const mumlar = seri(300, (i) => 100 + (i < 260 ? i * 0.5 : 130 - (i - 260) * 2) + Math.sin(i / 3));
  const simdi = analyze(HISSE, "1d", mumlar, "canli", { backtest: false });
  const onceki = analyze(HISSE, "1d", mumlar.slice(0, -5), "canli", { backtest: false });

  const toplam = [...katkiHaritasi(simdi).values()].reduce((s, k) => s + k.puan, 0);
  assert.ok(Math.abs(toplam - simdi.score) < 0.1, `${toplam} ≠ ${simdi.score}`);

  const d = skorDegisimi(simdi, onceki, 5, mumlar[294].closeTime);
  const farkToplami = d.katkilar.reduce((s, k) => s + k.fark, 0);
  assert.ok(Math.abs(farkToplami - (simdi.score - onceki.score)) < 0.6);
  // Mutlak etkiye göre sıralı.
  for (let k = 1; k < d.katkilar.length; k++) {
    assert.ok(Math.abs(d.katkilar[k - 1].fark) >= Math.abs(d.katkilar[k].fark));
  }
});

test("karşılaştırma mumu yaklaşık bir gün, sınırlar içinde", () => {
  assert.equal(karsilastirmaMumu("1d"), 1);
  assert.equal(karsilastirmaMumu("1w"), 1);
  assert.equal(karsilastirmaMumu("4h"), 6);
  assert.equal(karsilastirmaMumu("1h"), 24);
  assert.equal(karsilastirmaMumu("1m"), 48);
});

test("lens: bölen serisine böler; bölen bulunamayan mum atlanır", () => {
  const varlik = seri(10, (i) => 100 + i);
  const bolen = seri(10, () => 2).slice(2);
  const cevrilen = birimeCevir(varlik, bolen);
  assert.equal(cevrilen.length, 8);
  assert.equal(cevrilen[0].close, 102 / 2);
  // Kendi biriminde %X yükselen, bölen aynı oranda yükselirse yerinde sayar.
  const enflasyon = seri(100, (i) => 100 * 1.01 ** i);
  const sabit = birimeCevir(enflasyon, enflasyon);
  assert.ok(Math.abs(getiri(sabit, 63)!) < 1e-9);
  assert.ok(getiri(enflasyon, 63)! > 80);
  assert.equal(getiri(enflasyon, 200), null);
});

test("stablecoin listede yoksa da yakalanır; gerçek coin elenmez", () => {
  assert.ok(STABIL_COINLER.has("USDC"));
  assert.equal(stabilGibi({ lastPrice: 1.0002, highPrice: 1.001, lowPrice: 0.9995 }), true);
  // 1 dolar civarında ama gün içinde oynak bir coin stablecoin değildir.
  assert.equal(stabilGibi({ lastPrice: 1.01, highPrice: 1.08, lowPrice: 0.95 }), false);
  assert.equal(stabilGibi({ lastPrice: 2.5, highPrice: 2.51, lowPrice: 2.49 }), false);
});

test("tarayıcı dil tercihi: kaliteye göre ilk desteklenen dil", () => {
  assert.equal(tercihEdilenDil("en-US,en;q=0.9,tr;q=0.8"), "en");
  assert.equal(tercihEdilenDil("ja-JP,ja;q=0.9,de;q=0.5"), "de");
  assert.equal(tercihEdilenDil("tr;q=0.4, fr;q=0.8"), "fr");
  assert.equal(tercihEdilenDil("ja,ko"), null);
  assert.equal(tercihEdilenDil(null), null);
});
