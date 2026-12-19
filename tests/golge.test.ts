import assert from "node:assert/strict";
import test from "node:test";

import {
  anlikFiyat,
  golgeKatkisi,
  golgeOlc,
  ileriyeDonukSina,
  mumGunu,
  primOlc,
  seansAcikMi,
  seansKapanisi,
  yerelSaatUtc,
  type Seans,
} from "../lib/golge";
import { golgeAdaylari } from "../lib/markets/golge-kaynak";
import { findStaticInstrument } from "../lib/markets/instruments";
import type { Candle } from "../lib/markets/types";

const SAAT = 3_600_000;
const GUN = 24 * SAAT;
const TOKYO: Seans = { tz: "Asia/Tokyo", acilis: [9, 0], kapanis: [15, 30] };

function mum(openTime: number, sure: number, open: number, close: number): Candle {
  return {
    openTime,
    open,
    high: Math.max(open, close),
    low: Math.min(open, close),
    close,
    volume: 1000,
    closeTime: openTime + sure - 1,
    quoteVolume: 0,
    trades: 0,
  };
}

/** Tekrarlanabilir rastgele sayı (0–1). */
function tohumlu(tohum: number) {
  let s = tohum;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/**
 * Tokyo hissesi ve ABD'deki gölgesi: gece gölge m kadar oynar, ertesi sabah
 * hisse 0,8 × m kadar boşlukla açılır (artı küçük gürültü).
 */
function senaryo(gunSayisi: number, gecis = 0.8, gurultu = 0.05) {
  const r = tohumlu(42);
  const gunler: number[] = [];
  for (let t = Date.UTC(2026, 5, 1); gunler.length < gunSayisi; t += GUN) {
    const g = new Date(t).getUTCDay();
    if (g !== 0 && g !== 6) gunler.push(t);
  }
  const olaylar: { t: number; k: number }[] = [];
  const gunluk: Candle[] = [];
  let fiyat = 1000;
  for (let i = 0; i < gunler.length; i++) {
    const gun = gunler[i];
    const ici = (r() - 0.5) * 0.02;
    const acilis = fiyat;
    const kapanis = acilis * (1 + ici);
    gunluk.push(mum(gun, GUN, acilis, kapanis));
    // Seans içinde gölge de aynı oynar (eşzamanlı, bilgi taşımaz).
    olaylar.push({ t: gun + 3 * SAAT, k: 1 + ici });
    // Gece (Tokyo kapandıktan sonra, ABD seansında) gölgenin hareketi.
    const m = (r() - 0.5) * 0.04;
    olaylar.push({ t: gun + 15 * SAAT, k: 1 + m });
    const bosluk = gecis * m + (r() - 0.5) * gurultu * 0.02;
    fiyat = kapanis * (1 + bosluk);
  }
  const bitis = gunler[gunler.length - 1] + 2 * GUN;
  const golge: Candle[] = [];
  let g = 50;
  let j = 0;
  olaylar.sort((a, b) => a.t - b.t);
  for (let t = gunler[0] - GUN; t < bitis; t += SAAT) {
    const once = g;
    while (j < olaylar.length && olaylar[j].t < t + SAAT) g *= olaylar[j++].k;
    golge.push(mum(t, SAAT, once, g));
  }
  return { gunluk, golge, gunler };
}

test("yerel saat UTC'ye yaz saati dahil doğru çevrilir", () => {
  // Tokyo'da yaz saati yok: 15:30 JST = 06:30 UTC.
  assert.equal(yerelSaatUtc(2026, 7, 1, 15, 30, "Asia/Tokyo"), Date.UTC(2026, 6, 1, 6, 30));
  // New York yazın UTC−4, kışın UTC−5.
  assert.equal(yerelSaatUtc(2026, 7, 1, 9, 30, "America/New_York"), Date.UTC(2026, 6, 1, 13, 30));
  assert.equal(yerelSaatUtc(2026, 12, 1, 9, 30, "America/New_York"), Date.UTC(2026, 11, 1, 14, 30));
});

test("günlük mumun günü, zaman damgası biçiminden bağımsız bulunur", () => {
  const ny = { tz: "America/New_York", acilis: [9, 30], kapanis: [16, 0] } as Seans;
  // Aynı seans günü üç farklı damgayla: UTC gece yarısı, seans açılışı, yerel gece yarısı.
  for (const damga of [Date.UTC(2026, 6, 1), Date.UTC(2026, 6, 1, 13, 30), Date.UTC(2026, 6, 1, 4)]) {
    assert.deepEqual(mumGunu(mum(damga, GUN, 1, 1), ny.tz), { y: 2026, m: 7, d: 1 });
    assert.equal(seansKapanisi(mum(damga, GUN, 1, 1), ny), Date.UTC(2026, 6, 1, 20));
  }
});

test("anlık fiyat: kapanışı verilen andan önceki son mum", () => {
  const m = [mum(0, SAAT, 1, 2), mum(SAAT, SAAT, 2, 3), mum(2 * SAAT, SAAT, 3, 4)];
  assert.equal(anlikFiyat(m, 2 * SAAT)?.fiyat, 3);
  assert.equal(anlikFiyat(m, 2 * SAAT - 2)?.fiyat, 2);
  assert.equal(anlikFiyat(m, 10), null);
});

test("ileriye dönük sınama gerçek ilişkiyi bulur, rastgele ilişkiyi bulmaz", () => {
  const r = tohumlu(7);
  const x = Array.from({ length: 120 }, () => (r() - 0.5) * 4);
  const gercek = ileriyeDonukSina(x, x.map((v) => 0.7 * v + (r() - 0.5) * 0.3));
  assert.ok(Math.abs(gercek.beta - 0.7) < 0.1, `beta ${gercek.beta}`);
  assert.ok(gercek.isabet > 0.85, `isabet ${gercek.isabet}`);
  assert.ok(gercek.hataAzalmasi > 0.4);

  const rastgele = ileriyeDonukSina(x, x.map(() => (r() - 0.5) * 4));
  assert.ok(rastgele.isabet < 0.7, `rastgele isabet ${rastgele.isabet}`);
  assert.ok(rastgele.hataAzalmasi < 0.1);
});

test("gölge, gece hareketinden açılış boşluğunu doğrular ve tahmin eder", () => {
  const { gunluk, golge, gunler } = senaryo(90);
  const sonGun = gunler[gunler.length - 1];
  // Son kapanıştan sonra gölge %2 yükseldi; Tokyo henüz açılmadı.
  const simdi = sonGun + 18 * SAAT;
  const ek = golge.map((m) => ({ ...m }));
  const i = ek.findIndex((m) => m.openTime >= sonGun + 16 * SAAT);
  for (let k = i; k < ek.length; k++) {
    ek[k] = { ...ek[k], close: ek[k].close * 1.02, open: k === i ? ek[k].open : ek[k].open * 1.02 };
  }
  const olcum = golgeOlc({ tur: "adr", golgeTicker: "TM", seans: TOKYO, gunluk, golge: ek, simdi });
  assert.ok(olcum);
  assert.equal(olcum.durum, "kapali");
  assert.ok(Math.abs(olcum.beta - 0.8) < 0.05, `beta ${olcum.beta}`);
  assert.ok(olcum.isabet > 0.9, `isabet ${olcum.isabet}`);
  assert.equal(olcum.dogrulandi, true);
  assert.ok(olcum.hareket !== null && olcum.hareket > 1.5, `hareket ${olcum.hareket}`);
  assert.ok(olcum.beklenenBosluk !== null && Math.abs(olcum.beklenenBosluk - 0.8 * olcum.hareket!) < 0.2);
  assert.equal(olcum.sonOrnekler.length, 8);

  const katki = golgeKatkisi(olcum, 1.5);
  assert.ok(katki && katki.direction > 0 && katki.weight >= 1 && katki.weight <= 2);
});

test("seans açıkken açılış tahmini üretilmez, skora katılmaz", () => {
  const { gunluk, golge, gunler } = senaryo(90);
  const sonGun = gunler[gunler.length - 1];
  const olcum = golgeOlc({ tur: "etf", golgeTicker: "EWJ", seans: TOKYO, gunluk, golge, simdi: sonGun + 3 * SAAT });
  assert.ok(olcum);
  assert.equal(olcum.durum, "acik");
  assert.equal(olcum.beklenenBosluk, null);
  assert.equal(golgeKatkisi(olcum, 1.5), null);
});

test("ilişki yoksa gölge doğrulanmaz ve skora katılmaz", () => {
  const { gunluk, golge, gunler } = senaryo(90, 0, 3);
  const olcum = golgeOlc({
    tur: "etf",
    golgeTicker: "EWJ",
    seans: TOKYO,
    gunluk,
    golge,
    simdi: gunler[gunler.length - 1] + 18 * SAAT,
  });
  assert.ok(olcum);
  assert.equal(olcum.dogrulandi, false);
  assert.equal(golgeKatkisi(olcum, 1.5), null);
});

test("seans açık mı: hafta sonu ve Suudi çalışma haftası", () => {
  // 2026-12-05 cumartesi.
  assert.equal(seansAcikMi(TOKYO, Date.UTC(2026, 11, 5, 2)), false);
  assert.equal(seansAcikMi(TOKYO, Date.UTC(2026, 11, 4, 2)), true);
  const suudi: Seans = { tz: "Asia/Riyadh", acilis: [10, 0], kapanis: [15, 0], haftaSonu: [5, 6] };
  // 2026-12-06 pazar, Riyad 11:00 = 08:00 UTC: Tadawul açık.
  assert.equal(seansAcikMi(suudi, Date.UTC(2026, 11, 6, 8)), true);
  // 2026-12-04 cuma: kapalı.
  assert.equal(seansAcikMi(suudi, Date.UTC(2026, 11, 4, 8)), false);
});

test("kripto primi: Coinbase primindeki sapma sonraki getiriyi önceliyorsa doğrulanır", () => {
  const r = tohumlu(11);
  const binance: Candle[] = [];
  const coinbase: Candle[] = [];
  const bas = Date.UTC(2026, 10, 1);
  let p = 100;
  const primler: number[] = [];
  const N = 300;
  for (let k = 0; k < N; k++) primler.push((r() - 0.5) * 0.2);
  const fiyatlar: number[] = [];
  for (let k = 0; k < N; k++) {
    // Getiri, 4 saat önceki primle aynı yönde.
    const etki = k >= 4 ? primler[k - 4] * 0.01 : 0;
    p *= 1 + etki + (r() - 0.5) * 0.0004;
    fiyatlar.push(p);
  }
  for (let k = 0; k < N; k++) {
    const t = bas + k * SAAT;
    binance.push(mum(t, SAAT, fiyatlar[k], fiyatlar[k]));
    coinbase.push(mum(t, SAAT, fiyatlar[k], fiyatlar[k] * (1 + primler[k] / 100)));
  }
  const olcum = primOlc({ binance, coinbase, golgeTicker: "Coinbase X-USD", simdi: bas + N * SAAT });
  assert.ok(olcum);
  assert.equal(olcum.tur, "prim");
  assert.ok(olcum.isabet > 0.6, `isabet ${olcum.isabet}`);
  assert.equal(olcum.dogrulandi, true);
  assert.ok(olcum.hareket !== null);
});

test("gölge eşlemesi: ADR önce, ülke fonu yedek; ABD'de vadeli", () => {
  const toyota = findStaticInstrument("japonya", "7203.T")!;
  assert.deepEqual(golgeAdaylari(toyota).map((a) => a.ticker), ["TM", "EWJ"]);
  const nintendo = findStaticInstrument("japonya", "7974.T")!;
  assert.deepEqual(golgeAdaylari(nintendo).map((a) => a.ticker), ["EWJ"]);
  const apple = findStaticInstrument("abd", "AAPL")!;
  assert.deepEqual(golgeAdaylari(apple).map((a) => a.ticker), ["NQ", "ES"]);
  const altin = findStaticInstrument("emtia", "GC=F")!;
  assert.deepEqual(golgeAdaylari(altin), []);
  // Kanada New York'la aynı saatlerde açık: gölgesi bilgi taşımaz.
  const ry = findStaticInstrument("kanada", "RY.TO")!;
  assert.deepEqual(golgeAdaylari(ry), []);
});

test("doğrulanmış gölge skora ayrı gösterge olarak girer; haftalıkta girmez", async () => {
  const { analyze } = await import("../lib/analysis");
  const mumlar = Array.from({ length: 200 }, (_, i) => mum(i * GUN, GUN, 100 + Math.sin(i / 5), 100 + Math.sin((i + 1) / 5)));
  const enstruman = findStaticInstrument("japonya", "7203.T")!;
  const golge = {
    tur: "adr" as const,
    golgeTicker: "TM",
    durum: "kapali" as const,
    hareket: 2,
    beklenenBosluk: 1.6,
    beta: 0.8,
    korelasyon: 0.9,
    isabet: 0.75,
    isabetOrnegi: 60,
    ornek: 120,
    hataAzalmasi: 0.5,
    dogrulandi: true,
    kurDahil: true,
    sonOrnekler: [],
    golgeZamani: null,
  };
  const gunluk = analyze(enstruman, "1d", mumlar, "canli", { backtest: false, golge });
  const yok = analyze(enstruman, "1d", mumlar, "canli", { backtest: false });
  const check = gunluk.checks.find((c) => c.id === "shadow");
  assert.ok(check && check.direction > 0);
  assert.ok(gunluk.score > yok.score);
  assert.equal(gunluk.golge?.golgeTicker, "TM");

  const haftalik = analyze(enstruman, "1w", mumlar, "canli", { backtest: false, golge });
  assert.equal(haftalik.checks.some((c) => c.id === "shadow"), false);
  // Kart yine gösterilir.
  assert.equal(haftalik.golge?.golgeTicker, "TM");

  const dogrulanmamis = analyze(enstruman, "1d", mumlar, "canli", {
    backtest: false,
    golge: { ...golge, dogrulandi: false },
  });
  assert.equal(dogrulanmamis.checks.some((c) => c.id === "shadow"), false);
});
