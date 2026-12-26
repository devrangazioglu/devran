/** Demo işlem hesabı ve haber ayrıştırma testleri. */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import {
  BASLANGIC_BAKIYESI,
  DemoHatasi,
  demoHesabiGetir,
  demoHesabiGuncelle,
  demoHesabiOku,
  demoHesabiSil,
  emriUygula,
  hesabiDegerle,
  hesabiSifirla,
  yeniDemoHesap,
  type FiyatBilgisi,
} from "../lib/demo-islem";
import { haberSorgusu, rssCoz } from "../lib/haberler";
import type { Instrument } from "../lib/markets/types";

let dizin = "";
before(async () => {
  dizin = await mkdtemp(join(tmpdir(), "fibonex-demo-"));
  process.env.DEMO_FILE = join(dizin, "demo.json");
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
});
after(async () => {
  if (dizin) await rm(dizin, { recursive: true, force: true });
});

const btc = (fiyat: number): FiyatBilgisi => ({
  id: "kripto:BTCUSDT",
  ticker: "BTC/USDT",
  ad: "Bitcoin",
  para: "USDT",
  fiyat,
  kur: 1,
  zaman: 0,
});

const thy = (fiyat: number, kur = 1 / 40): FiyatBilgisi => ({
  id: "bist:THYAO",
  ticker: "THYAO",
  ad: "Türk Hava Yolları",
  para: "TRY",
  fiyat,
  kur,
  zaman: 0,
});

test("yeni hesap 100.000 $ ile başlar", () => {
  const h = yeniDemoHesap();
  assert.equal(h.nakit, BASLANGIC_BAKIYESI);
  assert.equal(h.pozisyonlar.length, 0);
  assert.deepEqual(demoHesabiOku(null).nakit, BASLANGIC_BAKIYESI);
});

test("alım nakdi düşer, pozisyon açar; ikinci alım ortalamayı günceller", () => {
  let { hesap } = emriUygula(yeniDemoHesap(), { yon: "al", id: "kripto:BTCUSDT", tutar: 10_000 }, btc(50_000));
  assert.equal(hesap.nakit, 90_000);
  assert.equal(hesap.pozisyonlar[0].adet, 0.2);
  ({ hesap } = emriUygula(hesap, { yon: "al", id: "kripto:BTCUSDT", tutar: 10_000 }, btc(100_000)));
  const p = hesap.pozisyonlar[0];
  assert.ok(Math.abs(p.adet - 0.3) < 1e-12);
  assert.equal(p.maliyet, 20_000);
  assert.equal(hesap.islemler.length, 2);
  assert.equal(hesap.islemler[0].fiyat, 100_000, "en yeni işlem başta");
});

test("yetersiz bakiye, küçük tutar ve elde olmayan satış reddedilir", () => {
  const h = yeniDemoHesap();
  assert.throws(() => emriUygula(h, { yon: "al", id: "kripto:BTCUSDT", tutar: 100_001 }, btc(1)), DemoHatasi);
  assert.throws(() => emriUygula(h, { yon: "al", id: "kripto:BTCUSDT", tutar: 0.5 }, btc(1)), DemoHatasi);
  assert.throws(() => emriUygula(h, { yon: "sat", id: "kripto:BTCUSDT", tumu: true }, btc(1)), DemoHatasi);
  assert.throws(() => emriUygula(h, { yon: "al", id: "kripto:ETHUSDT", tutar: 10 }, btc(1)), DemoHatasi, "fiyat başka varlığın");
});

test("bakiyenin tamamı kuruş artığıyla da alınabilir", () => {
  const { hesap } = emriUygula(yeniDemoHesap(), { yon: "al", id: "kripto:BTCUSDT", tutar: 100_000.004 }, btc(3));
  assert.equal(hesap.nakit, 0);
});

test("kısmi ve tam satış gerçekleşen kâr/zararı doğru yazar", () => {
  let { hesap } = emriUygula(yeniDemoHesap(), { yon: "al", id: "kripto:BTCUSDT", tutar: 10_000 }, btc(50_000));
  // Yarısını %20 kârla sat: 0.1 BTC × 60.000 = 6.000, maliyet payı 5.000.
  ({ hesap } = emriUygula(hesap, { yon: "sat", id: "kripto:BTCUSDT", adet: 0.1 }, btc(60_000)));
  assert.equal(hesap.islemler[0].kz, 1_000);
  assert.equal(hesap.gerceklesen, 1_000);
  assert.equal(hesap.nakit, 96_000);
  assert.ok(Math.abs(hesap.pozisyonlar[0].maliyet - 5_000) < 1e-9);
  // Kalanı zararla sat.
  ({ hesap } = emriUygula(hesap, { yon: "sat", id: "kripto:BTCUSDT", tumu: true }, btc(40_000)));
  assert.equal(hesap.pozisyonlar.length, 0);
  assert.equal(hesap.gerceklesen, 0);
  assert.equal(hesap.nakit, 100_000);
  assert.throws(
    () => emriUygula(hesap, { yon: "sat", id: "kripto:BTCUSDT", adet: 1 }, btc(1)),
    DemoHatasi,
  );
});

test("elde olandan fazlası satılamaz", () => {
  const { hesap } = emriUygula(yeniDemoHesap(), { yon: "al", id: "kripto:BTCUSDT", tutar: 1_000 }, btc(1_000));
  assert.throws(() => emriUygula(hesap, { yon: "sat", id: "kripto:BTCUSDT", adet: 2 }, btc(1_000)), DemoHatasi);
});

test("dolar dışı varlık kurla çevrilir, değerleme güncel kurla yapılır", () => {
  // 300 TL, 1 TL = 0,025 $ → birim 7,5 $; 750 $ ile 100 adet.
  const { hesap } = emriUygula(yeniDemoHesap(), { yon: "al", id: "bist:THYAO", tutar: 750 }, thy(300));
  assert.ok(Math.abs(hesap.pozisyonlar[0].adet - 100) < 1e-9);
  // Fiyat 330 TL'ye çıktı, kur aynı: değer 825 $, kâr 75 $ (%10).
  const { pozisyonlar, ozet } = hesabiDegerle(hesap, new Map([["bist:THYAO", thy(330)]]));
  assert.ok(Math.abs(pozisyonlar[0].deger - 825) < 1e-9);
  assert.ok(Math.abs((pozisyonlar[0].kzYuzde ?? 0) - 10) < 1e-9);
  assert.ok(Math.abs(ozet.toplam - (BASLANGIC_BAKIYESI + 75)) < 1e-9);
  // Fiyat alınamazsa maliyetten değerlenir.
  const eksik = hesabiDegerle(hesap, new Map());
  assert.equal(eksik.ozet.eksikFiyat, 1);
  assert.equal(eksik.ozet.toplam, BASLANGIC_BAKIYESI);
});

test("sıfırlama bakiyeyi geri getirir, sayacı artırır", () => {
  const { hesap } = emriUygula(yeniDemoHesap(), { yon: "al", id: "kripto:BTCUSDT", tutar: 5_000 }, btc(10));
  const yeni = hesabiSifirla(hesap);
  assert.equal(yeni.nakit, BASLANGIC_BAKIYESI);
  assert.equal(yeni.pozisyonlar.length, 0);
  assert.equal(yeni.islemler.length, 0);
  assert.equal(yeni.sifirlama, 1);
});

test("dosya deposu: kaydet, oku, hata durumunda yazmaz, sil", async () => {
  const id = "11111111-2222-3333-4444-555555555555";
  assert.equal((await demoHesabiGetir(id)).nakit, BASLANGIC_BAKIYESI);
  await demoHesabiGuncelle(id, (h) => {
    const r = emriUygula(h, { yon: "al", id: "kripto:BTCUSDT", tutar: 2_000 }, btc(100));
    return { hesap: r.hesap, sonuc: r.islem };
  });
  assert.equal((await demoHesabiGetir(id)).nakit, 98_000);
  await assert.rejects(
    demoHesabiGuncelle(id, (h) => {
      const r = emriUygula(h, { yon: "al", id: "kripto:BTCUSDT", tutar: 1_000_000 }, btc(100));
      return { hesap: r.hesap, sonuc: r.islem };
    }),
    DemoHatasi,
  );
  assert.equal((await demoHesabiGetir(id)).nakit, 98_000, "reddedilen emir yazılmaz");
  await demoHesabiSil(id);
  assert.equal((await demoHesabiGetir(id)).nakit, BASLANGIC_BAKIYESI);
});

/* ────────────────────────── Haberler ────────────────────────── */

const ins = (ek: Partial<Instrument>): Instrument => ({
  id: "x:y",
  market: "abd",
  symbol: "AAPL",
  name: "Apple Inc.",
  ticker: "AAPL",
  currency: "USD",
  kind: "hisse",
  ...ek,
});

test("haber sorgusu varlık türüne ve dile göre kurulur", () => {
  assert.equal(haberSorgusu(ins({}), "en"), '"Apple" OR AAPL stock');
  assert.equal(
    haberSorgusu(ins({ name: "Türk Hava Yolları A.O.", ticker: "THYAO", market: "bist" }), "tr"),
    '"Türk Hava Yolları A.O" OR THYAO hisse',
  );
  assert.equal(haberSorgusu(ins({ name: "Bitcoin", ticker: "BTC/USDT", kind: "kripto" }), "tr"), '"Bitcoin" OR BTC kripto');
  assert.equal(haberSorgusu(ins({ name: "Altın (ons)", ticker: "XAU/USD", kind: "emtia" }), "tr"), '"Altın" fiyat');
});

test("RSS ayrıştırma: Google biçimi, kaynak eki, tekrar ve sıralama", () => {
  const xml = `<?xml version="1.0"?><rss><channel><title>Google Haberler</title>
    <item><title>THY yeni uçak aldı - Anadolu Ajansı</title><link>https://news.google.com/a</link>
      <pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate><source url="https://aa.com.tr">Anadolu Ajansı</source></item>
    <item><title><![CDATA[THYAO &amp; borsa: rekor - Bloomberg HT]]></title><link>https://news.google.com/b</link>
      <pubDate>Tue, 01 Dec 2026 09:00:00 GMT</pubDate></item>
    <item><title>THY yeni uçak aldı - Anadolu Ajansı</title><link>https://news.google.com/c</link>
      <pubDate>Mon, 30 Nov 2026 08:00:00 GMT</pubDate><source url="https://aa.com.tr">Anadolu Ajansı</source></item>
    <item><title>Bağlantısız</title><link>javascript:alert(1)</link></item>
  </channel></rss>`;
  const h = rssCoz(xml);
  assert.equal(h.length, 2);
  assert.equal(h[0].baslik, "THYAO & borsa: rekor");
  assert.equal(h[0].kaynak, "Bloomberg HT");
  assert.equal(h[1].baslik, "THY yeni uçak aldı");
  assert.equal(h[1].kaynak, "Anadolu Ajansı");
});
