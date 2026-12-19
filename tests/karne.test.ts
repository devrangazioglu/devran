import assert from "node:assert/strict";
import test from "node:test";

import { korkuOlc, stablecoinOlc } from "../lib/alternatif";
import { karneOzeti, karneSonucu, sayilirMi, type KarneKaydi } from "../lib/karne";
import { binanceUyarisi } from "../lib/kripto-rontgen";
import type { Candle } from "../lib/markets/types";

const SAAT = 3_600_000;
const GUN = 24 * SAAT;

function mum(t: number, sure: number, c: number): Candle {
  return { openTime: t, open: c, high: c, low: c, close: c, volume: 1, closeTime: t + sure - 1, quoteVolume: 0, trades: 0 };
}

function kayit(p: Partial<KarneKaydi>): KarneKaydi {
  return {
    id: "x",
    tarih: "2026-12-01",
    market: "kripto",
    symbol: "BTCUSDT",
    tur: "golge",
    beklenen: 1,
    dogrulandi: true,
    ufukSaat: 24,
    fiyat: 100,
    zaman: 0,
    sonucFiyat: null,
    getiri: null,
    ...p,
  };
}

test("karne sonucu: günlük ufuk işlem günü sayar, gün içi ufuk saatlik mumla ölçülür", () => {
  const gunluk = [0, 1, 2, 3, 4].map((i) => mum(i * GUN, GUN, 100 + i));
  const g = karneSonucu(kayit({ zaman: 0, ufukSaat: 24 }), gunluk, null)!;
  assert.equal(g.fiyat, 101);
  assert.ok(Math.abs(g.getiri - 1) < 1e-9);
  assert.equal(karneSonucu(kayit({ zaman: 3 * GUN, ufukSaat: 48 }), gunluk, null), null);
  const saatlik = Array.from({ length: 10 }, (_, i) => mum(i * SAAT, SAAT, 200 + i));
  const r = karneSonucu(kayit({ tur: "oncu-kripto", ufukSaat: 3, zaman: 2 * SAAT - 1, fiyat: 201 }), gunluk, saatlik)!;
  assert.equal(r.fiyat, 204);
});

test("karne özeti: skorda yalnızca belirgin skorlar, doğrulanmışlar ayrı sayılır", () => {
  const ozet = karneOzeti([
    kayit({ id: "1", tur: "skor-yeni", beklenen: 30, getiri: 2 }),
    kayit({ id: "2", tur: "skor-yeni", beklenen: 5, getiri: -2 }),
    kayit({ id: "3", tur: "golge", beklenen: 0.5, getiri: 1, dogrulandi: true }),
    kayit({ id: "4", tur: "golge", beklenen: 0.5, getiri: -1, dogrulandi: false }),
    kayit({ id: "5", tur: "golge", beklenen: 0.5, getiri: null }),
  ]);
  const skor = ozet.find((o) => o.tur === "skor-yeni")!;
  assert.equal(skor.n, 1);
  assert.equal(skor.isabet, 1);
  const golge = ozet.find((o) => o.tur === "golge")!;
  assert.equal(golge.n, 2);
  assert.equal(golge.isabet, 0.5);
  assert.equal(golge.dogrulanmisIsabet, 1);
  assert.equal(golge.bekleyen, 1);
  assert.equal(sayilirMi(kayit({ getiri: null })), false);
});

test("Binance uyarısı: tam kelime, yakın tarih, etiket kaldırma uyarı değildir", () => {
  const simdi = Date.UTC(2026, 11, 4);
  const d = [
    { baslik: "Binance Will Delist ALPACA, PDA, VIB on 2026-11-20", zaman: simdi - 10 * GUN },
    { baslik: "Binance Will Extend the Monitoring Tag to Include ZEC", zaman: simdi - 5 * GUN },
    { baslik: "Binance Will Remove the Monitoring Tag for SOL", zaman: simdi - 5 * GUN },
    { baslik: "Binance Will Delist OLD on 2025-01-01", zaman: simdi - 400 * GUN },
  ];
  assert.equal(binanceUyarisi("ALPACA", d, simdi)?.tur, "delist");
  assert.equal(binanceUyarisi("ZEC", d, simdi)?.tur, "izleme");
  assert.equal(binanceUyarisi("SOL", d, simdi), null);
  assert.equal(binanceUyarisi("OLD", d, simdi), null);
  // "PDA" geçiyor ama "DA" ayrı kelime değil.
  assert.equal(binanceUyarisi("DA", d, simdi), null);
});

test("para girişi: stablecoin arzındaki artışın ardından yükselen coinde doğrulanır", () => {
  let s = 5;
  const r = () => ((s = (s * 1664525 + 1013904223) % 4294967296), s / 4294967296);
  const bas = 20_000;
  const seri: { gun: number; deger: number }[] = [];
  let arz = 1e11;
  const buyume: number[] = [];
  for (let d = 0; d < 450; d++) {
    const g = Math.sin(d / 20) * 0.004;
    buyume.push(g);
    arz *= 1 + g;
    seri.push({ gun: bas + d, deger: arz });
  }
  const mumlar: Candle[] = [];
  let p = 100;
  for (let d = 150; d < 450; d++) {
    // Fiyat, iki hafta önceki arz büyümesini izliyor.
    p *= 1 + buyume[d - 10] * 1.5 + (r() - 0.5) * 0.004;
    mumlar.push(mum((bas + d) * GUN, GUN, p));
  }
  const sinyal = stablecoinOlc({ seri, mumlar });
  assert.ok(sinyal);
  assert.ok(sinyal.beta > 0);
  assert.equal(sinyal.dogrulandi, true);

  const korku = korkuOlc({ seri: seri.map((x) => ({ ...x, deger: 50 + r() })), mumlar, kaynak: "DVOL" });
  assert.ok(korku);
  assert.equal(korku.dogrulandi, false);
});
