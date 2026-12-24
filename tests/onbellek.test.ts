import assert from "node:assert/strict";
import test, { after, before } from "node:test";

import {
  onbellekDurumu,
  paylasilanBayatOku,
  paylasilanHesap,
  paylasilanOku,
  paylasilanYaz,
} from "../lib/markets/cache-store";

// Canlı ortam gibi: Vercel'de, ama veritabanı ulaşılamaz (kota dolu). Buradaki
// her işlem veritabanına hiç dokunmadan çalışmalı.
const eski = { vercel: process.env.VERCEL, vt: process.env.DATABASE_URL };
before(() => {
  process.env.VERCEL = "1";
  process.env.DATABASE_URL = "postgres://a:b@127.0.0.1:1/yok";
});
after(() => {
  if (eski.vercel === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = eski.vercel;
  if (eski.vt === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = eski.vt;
});

test("canlıda piyasa verisi veritabanı olmadan yazılıp okunur", async () => {
  await paylasilanYaz("t:taze", { mum: [1, 2] }, 60_000);
  const sonuc = await paylasilanOku<{ mum: number[] }>(["t:taze", "t:yok"]);
  assert.deepEqual(sonuc.get("t:taze")?.deger, { mum: [1, 2] });
  assert.equal(sonuc.has("t:yok"), false);
  assert.equal(await onbellekDurumu(), "ok");
});

test("süresi geçen kayıt taze okumada yok, bayat okumada var", async () => {
  await paylasilanYaz("t:bayat", 7, -1_000);
  assert.equal((await paylasilanOku("t:bayat".split(","))).size, 0);
  assert.equal((await paylasilanBayatOku<number>(["t:bayat"])).get("t:bayat")?.deger, 7);
});

test("null değer de saklanır (ölçüldü ama sonuç yok)", async () => {
  await paylasilanYaz("t:null", null, 60_000);
  const kayit = (await paylasilanOku<null>(["t:null"])).get("t:null");
  assert.ok(kayit);
  assert.equal(kayit.deger, null);
});

test("paylaşılan hesap bir kez çalışır, hata saklanmaz", async () => {
  let sayac = 0;
  const say = () => paylasilanHesap("t:hesap", 60_000, async () => ++sayac);
  assert.equal(await say(), 1);
  assert.equal(await say(), 1);

  await assert.rejects(paylasilanHesap("t:hata", 60_000, async () => Promise.reject(new Error("vt"))));
  assert.equal(await paylasilanHesap("t:hata", 60_000, async () => 5), 5);
});
