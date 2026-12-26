import assert from "node:assert/strict";
import test from "node:test";

import { kaldiracOlc } from "../lib/alternatif";
import { derinlikOlc, pompaGecmisi, rontgenNotu } from "../lib/kripto-rontgen";
import type { Candle } from "../lib/markets/types";

const GUN = 86_400_000;

function mum(i: number, open: number, close: number, high = Math.max(open, close), low = Math.min(open, close)): Candle {
  return { openTime: i * GUN, open, high, low, close, volume: 1, closeTime: (i + 1) * GUN - 1, quoteVolume: 0, trades: 0 };
}

test("derinlik: yalnızca orta fiyatın ±%2'si sayılır", () => {
  const d = derinlikOlc(
    [
      [0.0999, 100_000],
      [0.099, 100_000],
      [0.09, 1_000_000],
    ],
    [
      [0.1001, 50_000],
      [0.101, 50_000],
      [0.11, 1_000_000],
    ],
  )!;
  assert.ok(Math.abs(d.alis2 - (9_990 + 9_900)) < 1);
  assert.ok(Math.abs(d.satis2 - (5_005 + 5_050)) < 1);
  assert.ok(d.makas > 0 && d.makas < 0.3);
});

test("pompa geçmişi: art arda günler tek olay, geri verme ölçülür", () => {
  const m: Candle[] = [];
  for (let i = 0; i < 20; i++) m.push(mum(i, 1, 1));
  m.push(mum(20, 1, 1.6, 1.8));
  m.push(mum(21, 1.6, 2.4, 2.5)); // ertesi gün: aynı olay
  for (let i = 22; i < 30; i++) m.push(mum(i, 1.2, 1.1, 1.2, 1.05));
  const p = pompaGecmisi(m);
  assert.equal(p.adet, 1);
  assert.ok(p.ortGeriVerme! > 0.8);
});

test("risk notu: sığ, pompalı, seyrelen, yeni coin F alır ve güvene tavan konur", () => {
  const kotu = rontgenNotu({
    derinlik: { alis2: 8_000, satis2: 9_000, makas: 0.8 },
    pompa: { adet: 4, ortGeriVerme: 0.75, son: 0 },
    arz: { dolasimOrani: 0.2, fdvOrani: 5, piyasaDegeri: 5e6, sira: 900 },
    yasGun: 40,
    kaldirac: { fonlama: 0.09, acikPozisyonDegisim: 30, uzunKisa: 2.5 },
  });
  assert.equal(kotu.not, "F");
  assert.equal(kotu.guvenTavani, 40);
  const iyi = rontgenNotu({
    derinlik: { alis2: 20e6, satis2: 20e6, makas: 0.01 },
    pompa: { adet: 0, ortGeriVerme: null, son: null },
    arz: { dolasimOrani: 0.95, fdvOrani: 1.05, piyasaDegeri: 1e12, sira: 1 },
    yasGun: 2500,
    kaldirac: { fonlama: 0.01, acikPozisyonDegisim: 1, uzunKisa: 1.1 },
  });
  assert.equal(iyi.not, "A");
  assert.equal(iyi.guvenTavani, null);
});

test("kaldıraç: aşırı fonlamadan sonra düşen coinde ters ilişki doğrulanır", () => {
  let s = 17;
  const r = () => ((s = (s * 1664525 + 1013904223) % 4294967296), s / 4294967296);
  const fonlama: { zaman: number; oran: number }[] = [];
  const gunluk: Candle[] = [];
  const gunlukFon: number[] = [];
  for (let i = 0; i < 300; i++) {
    const asiri = i % 6 === 0 && i > 40;
    const f = asiri ? 0.002 : 0.0001 + (r() - 0.5) * 0.00005;
    gunlukFon.push(f);
    for (let k = 0; k < 3; k++) fonlama.push({ zaman: i * GUN + k * 8 * 3_600_000 + 1, oran: f });
  }
  let p = 1;
  for (let i = 0; i < 300; i++) {
    const oncekiAsiri = [0, 1, 2].some((g) => i - g >= 0 && gunlukFon[i - g] > 0.001);
    const o = p;
    p *= 1 + (oncekiAsiri ? -0.03 : 0.004) + (r() - 0.5) * 0.004;
    gunluk.push(mum(i, o, p));
  }
  const sinyal = kaldiracOlc({ fonlama, gunluk });
  assert.ok(sinyal);
  assert.ok(sinyal.beta < 0, `beta ${sinyal.beta}`);
  assert.equal(sinyal.dogrulandi, true);
});
