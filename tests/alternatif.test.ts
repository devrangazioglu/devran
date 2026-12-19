import assert from "node:assert/strict";
import test from "node:test";

import { altKatkisi, dikkatOlc, ilgiOrani, oncuHisse, oncuKripto } from "../lib/alternatif";
import type { Seans } from "../lib/golge";
import { TEDARIK_ZINCIRI, WIKI_SAYFA } from "../lib/markets/alternatif-kaynak";
import { findStaticInstrument } from "../lib/markets/instruments";
import type { Candle, MarketId } from "../lib/markets/types";

const SAAT = 3_600_000;
const GUN = 24 * SAAT;

function tohumlu(tohum: number) {
  let s = tohum;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function mum(openTime: number, sure: number, open: number, close: number): Candle {
  return {
    openTime,
    open,
    high: Math.max(open, close),
    low: Math.min(open, close),
    close,
    volume: 1,
    closeTime: openTime + sure - 1,
    quoteVolume: 0,
    trades: 0,
  };
}

test("Öncü Radar (kripto): Bitcoin'i 2 saat geriden izleyen coin doğrulanır", () => {
  const r = tohumlu(3);
  const N = 300;
  const btcGetiri = Array.from({ length: N }, () => (r() - 0.5) * 0.02);
  const bas = Date.UTC(2026, 10, 1);
  let b = 100;
  let a = 10;
  const lider: Candle[] = [];
  const takipci: Candle[] = [];
  for (let k = 0; k < N; k++) {
    b *= 1 + btcGetiri[k];
    // Coin, Bitcoin'in 2 saat önceki hareketini izliyor.
    a *= 1 + (k >= 2 ? btcGetiri[k - 2] : 0) + (r() - 0.5) * 0.002;
    lider.push(mum(bas + k * SAAT, SAAT, b, b));
    takipci.push(mum(bas + k * SAAT, SAAT, a, a));
  }
  const s = oncuKripto({ lider, takipci, liderTicker: "BTC", simdi: bas + N * SAAT });
  assert.ok(s);
  assert.ok(s.isabet > 0.6, `isabet ${s.isabet}`);
  assert.equal(s.dogrulandi, true);
  assert.ok(s.okuma !== null);
});

test("Öncü Radar (kripto): ilişki yoksa doğrulanmaz", () => {
  const r = tohumlu(5);
  const bas = Date.UTC(2026, 10, 1);
  const lider: Candle[] = [];
  const takipci: Candle[] = [];
  let b = 100;
  let a = 10;
  for (let k = 0; k < 300; k++) {
    b *= 1 + (r() - 0.5) * 0.02;
    a *= 1 + (r() - 0.5) * 0.02;
    lider.push(mum(bas + k * SAAT, SAAT, b, b));
    takipci.push(mum(bas + k * SAAT, SAAT, a, a));
  }
  const s = oncuKripto({ lider, takipci, liderTicker: "BTC", simdi: bas + 300 * SAAT });
  assert.ok(s);
  assert.equal(s.dogrulandi, false);
});

test("Öncü Radar (tedarik zinciri): New York seansı ertesi Taipei gününe sızar", () => {
  const r = tohumlu(9);
  const taipei: Seans = { tz: "Asia/Taipei", acilis: [9, 0], kapanis: [13, 30] };
  const ny: Seans = { tz: "America/New_York", acilis: [9, 30], kapanis: [16, 0] };
  const gunler: number[] = [];
  for (let t = Date.UTC(2026, 0, 5); gunler.length < 200; t += GUN) {
    const g = new Date(t).getUTCDay();
    if (g !== 0 && g !== 6) gunler.push(t);
  }
  const lider: Candle[] = [];
  const takipci: Candle[] = [];
  let tw = 500;
  let ondekiHareket = 0;
  for (const gun of gunler) {
    // Takipçi: bugünkü getirisi dünkü ABD seansının 0,6'sı.
    const once = tw;
    tw *= 1 + 0.6 * ondekiHareket + (r() - 0.5) * 0.004;
    takipci.push(mum(gun, GUN, once, tw));
    const h = (r() - 0.5) * 0.04;
    lider.push(mum(gun + 13.5 * SAAT, 6.5 * SAAT, 100, 100 * (1 + h)));
    ondekiHareket = h;
  }
  const s = oncuHisse({ takipci, takipciSeans: taipei, lider, liderSeans: ny, liderTicker: "NVDA" });
  assert.ok(s);
  assert.ok(Math.abs(s.beta - 0.6) < 0.1, `beta ${s.beta}`);
  assert.equal(s.dogrulandi, true);
});

test("Dikkat Endeksi: aşırı ilginin ardından düşen varlıkta ters yönlü ilişki doğrulanır", () => {
  const r = tohumlu(21);
  const bas = Date.UTC(2025, 6, 1);
  const goruntulenme: { tarih: string; sayi: number }[] = [];
  const ilgi: number[] = [];
  for (let d = 0; d < 520; d++) {
    // Kısa ilgi patlamaları.
    const patlama = d % 37 < 6 && d > 120 ? 4 : 1;
    ilgi.push(patlama);
    const tarih = new Date(bas + d * GUN).toISOString().slice(0, 10);
    goruntulenme.push({ tarih, sayi: Math.round(1000 * patlama * (0.9 + r() * 0.2)) });
  }
  // Mumlar son 300 gün; ilgi patladıktan sonraki günlerde fiyat düşüyor.
  const mumlar: Candle[] = [];
  let p = 100;
  for (let d = 220; d < 520; d++) {
    const yakin = ilgi.slice(Math.max(0, d - 7), d).some((v) => v > 1);
    p *= 1 + (yakin ? -0.01 : 0.003) + (r() - 0.5) * 0.004;
    mumlar.push(mum(bas + d * GUN, GUN, p, p));
  }
  const s = dikkatOlc({ goruntulenme, mumlar, tz: "UTC", sayfa: "Test" });
  assert.ok(s);
  assert.ok(s.beta < 0, `beta ${s.beta}`);
  assert.equal(s.dogrulandi, true);
});

test("ilgi oranı o günün kendisini kullanmaz", () => {
  const harita = new Map<number, number>();
  for (let d = 0; d < 120; d++) harita.set(d, 100);
  harita.set(110, 100_000);
  assert.equal(ilgiOrani(harita, 110), 0);
  assert.ok(ilgiOrani(harita, 111)! > 1);
});

test("alternatif katkı: periyoda ve doğrulamaya bağlı", () => {
  const s = {
    tur: "oncu-kripto" as const,
    kaynak: "BTC",
    okuma: 1,
    beklenen: 0.8,
    ufukKey: "alt.horizon.3h" as const,
    beta: 0.8,
    korelasyon: 0.5,
    isabet: 0.62,
    isabetOrnegi: 80,
    ornek: 200,
    hataAzalmasi: 0.1,
    dogrulandi: true,
  };
  assert.ok(altKatkisi(s, "1h", 1)!.direction > 0);
  assert.equal(altKatkisi(s, "1d", 1), null);
  assert.equal(altKatkisi({ ...s, dogrulandi: false }, "1h", 1), null);
});

test("eşlemelerdeki semboller tanımlı listelerde var", () => {
  const piyasa = (sembol: string): MarketId => {
    if (sembol.endsWith(".T")) return "japonya";
    if (sembol.endsWith(".TW")) return "tayvan";
    if (sembol.endsWith(".KS")) return "kore";
    if (sembol.endsWith(".HK")) return "hongkong";
    if (sembol.endsWith(".SS") || sembol.endsWith(".SZ")) return "cin";
    if (sembol.endsWith(".NS")) return "hindistan";
    if (sembol.endsWith(".L")) return "ingiltere";
    if (sembol.endsWith(".DE")) return "almanya";
    if (sembol.endsWith(".PA")) return "fransa";
    if (sembol.endsWith(".SR")) return "suudi";
    if (sembol.endsWith(".IS")) return "bist";
    return "abd";
  };
  for (const [takipci, { symbol }] of Object.entries(TEDARIK_ZINCIRI)) {
    assert.ok(findStaticInstrument(piyasa(takipci), takipci), takipci);
    assert.ok(findStaticInstrument("abd", symbol), symbol);
  }
  for (const sembol of Object.keys(WIKI_SAYFA)) {
    if (sembol.endsWith("USDT")) continue;
    assert.ok(findStaticInstrument(piyasa(sembol), sembol), sembol);
  }
});
