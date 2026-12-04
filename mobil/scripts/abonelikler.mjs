/**
 * App Store Connect'te uygulama içi abonelikleri kurar (yeniden çalıştırılabilir).
 *
 *   1. Abonelik grubu ve grup adı (tr, en-US)
 *   2. Altı ürün: Basic / Premium / Ultimate × aylık / yıllık
 *   3. Ürün adları ve açıklamaları (tr, en-US)
 *   4. Satış ülkeleri: hepsi
 *   5. Fiyat: ABD doları temel; diğer ülkeler Apple'ın eşdeğeri, Türkiye elle
 *   6. İnceleme görseli (satın alma ekranı)
 *   7. Sunucu bildirim adresi (App Store Server Notifications V2)
 *   8. GONDER=evet ise ürünleri sürümle birlikte incelemeye hazırlar
 *
 * Ürün kimlikleri lib/apple-urunler.ts ile aynı olmalı.
 * Ortam: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8, PAKET_KIMLIGI, SITE (isteğe bağlı)
 */

import { appendFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { AscHatasi, istemci } from "./asc-istemci.mjs";

const ENV = process.env;
const PAKET = ENV.PAKET_KIMLIGI || "com.devrangaziolu.fibonex";
const SITE = ENV.SITE || "https://www.fibonex360.com";
const GONDER = ENV.GONDER === "evet";
const GORSEL = ENV.GORSEL_KLASORU || "abonelik-gorselleri";

const { istek, parcaliYukle } = istemci({
  keyId: ENV.ASC_KEY_ID.trim(),
  issuerId: ENV.ASC_ISSUER_ID.trim(),
  p8: ENV.ASC_KEY_P8,
});

/* ─────────────────────────── ürünler ─────────────────────────── */

const PLANLAR = {
  basic: { ad: "Basic", seviye: 3, kredi: "600", tarama: 30, usd: ["9.99", "99.99"], tl: ["249.99", "2499.99"] },
  premium: { ad: "Premium", seviye: 2, kredi: "2.500", krediEn: "2,500", tarama: 60, usd: ["29.99", "299.99"], tl: ["749.99", "7499.99"] },
  ultimate: { ad: "Ultimate", seviye: 1, kredi: "7.500", krediEn: "7,500", tarama: 100, usd: ["59.99", "599.99"], tl: ["1499.99", "14999.99"] },
};

const URUNLER = Object.entries(PLANLAR).flatMap(([id, p]) =>
  [
    ["aylik", "ONE_MONTH", 0, "Aylık", "Monthly", "ayda", "a month"],
    ["yillik", "ONE_YEAR", 1, "Yıllık", "Yearly", "ayda", "a month"],
  ].map(([fat, donem, i, tr, en, ayTr, ayEn]) => ({
    kimlik: `${PAKET}.${id}.${fat}`,
    referans: `${p.ad} ${tr}`,
    donem,
    seviye: p.seviye,
    usd: p.usd[i],
    tl: p.tl[i],
    yerel: {
      tr: { name: `${p.ad} (${tr})`, description: `${ayTr} ${p.kredi} analiz, ${p.tarama} varlık tarama`.slice(0, 45) },
      "en-US": {
        name: `${p.ad} (${en})`,
        description: `${p.krediEn ?? p.kredi} analyses ${ayEn}, ${p.tarama}-asset scans`.slice(0, 45),
      },
    },
  })),
);

/* ─────────────────────────── özet ─────────────────────────── */

const sonuclar = [];
const elle = [];

async function adim(ad, is) {
  try {
    const not = await is();
    sonuclar.push([ad, true, not ?? ""]);
    console.log(`✓ ${ad}${not ? ` — ${not}` : ""}`);
    return true;
  } catch (hata) {
    const not = hata instanceof AscHatasi ? hata.message : hata?.message ?? String(hata);
    sonuclar.push([ad, false, not]);
    console.log(`✗ ${ad} — ${not}`);
    return false;
  }
}

function ozetYaz() {
  const satirlar = [
    "## Uygulama içi abonelikler",
    "",
    "| Adım | Durum | Ayrıntı |",
    "|---|---|---|",
    ...sonuclar.map(([ad, ok, not]) => `| ${ad} | ${ok ? "tamam" : "**hata**"} | ${String(not).replace(/\|/g, "/")} |`),
    "",
  ];
  if (elle.length) satirlar.push("### Elle yapılacaklar", "", ...elle.map((x, i) => `${i + 1}. ${x}`), "");
  const metin = satirlar.join("\n");
  console.log(metin);
  if (ENV.GITHUB_STEP_SUMMARY) appendFileSync(ENV.GITHUB_STEP_SUMMARY, metin + "\n");
}

/** Sayfalı listeyi sonuna kadar okur. */
async function hepsi(yol) {
  const sonuc = [];
  let adres = yol;
  while (adres) {
    const yanit = await istek(adres);
    sonuc.push(...yanit.data);
    adres = yanit.links?.next ?? null;
  }
  return sonuc;
}

/** Aynı anda en fazla `n` istek. */
async function sirayla(isler, n = 6) {
  const sonuclar = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < isler.length) {
        const j = i++;
        sonuclar[j] = await isler[j]();
      }
    }),
  );
  return sonuclar;
}

/* ─────────────────────────── uygulama ─────────────────────────── */

const uygulama = (await istek(`/apps?filter[bundleId]=${encodeURIComponent(PAKET)}&limit=5`)).data.find(
  (u) => u.attributes.bundleId === PAKET,
);
if (!uygulama) {
  sonuclar.push(["Uygulama", false, `${PAKET} bulunamadı`]);
  ozetYaz();
  process.exit(1);
}
const APP = uygulama.id;

/* ─────────────────────────── 1. grup ─────────────────────────── */

let grup = null;
await adim("Abonelik grubu", async () => {
  const gruplar = await istek(`/apps/${APP}/subscriptionGroups?limit=10`);
  grup = gruplar.data[0] ?? null;
  if (!grup) {
    grup = (
      await istek(`/subscriptionGroups`, {
        method: "POST",
        body: {
          data: {
            type: "subscriptionGroups",
            attributes: { referenceName: "Fibonex360 Planlari" },
            relationships: { app: { data: { type: "apps", id: APP } } },
          },
        },
      })
    ).data;
  }
  const yereller = await istek(`/subscriptionGroups/${grup.id}/subscriptionGroupLocalizations?limit=10`);
  for (const [dil, ad] of [["tr", "Fibonex360 Planları"], ["en-US", "Fibonex360 Plans"]]) {
    if (yereller.data.some((y) => y.attributes.locale === dil)) continue;
    await istek(`/subscriptionGroupLocalizations`, {
      method: "POST",
      body: {
        data: {
          type: "subscriptionGroupLocalizations",
          attributes: { locale: dil, name: ad, customAppName: "Fibonex360" },
          relationships: { subscriptionGroup: { data: { type: "subscriptionGroups", id: grup.id } } },
        },
      },
    });
  }
  return grup.id;
});
if (!grup) {
  ozetYaz();
  process.exit(1);
}

/* ─────────────────────── 2–3. ürünler ve adları ─────────────────────── */

const kayitlar = {};
for (const u of URUNLER) {
  await adim(`Ürün: ${u.referans}`, async () => {
    const mevcut = await istek(`/subscriptionGroups/${grup.id}/subscriptions?limit=50`);
    let kayit = mevcut.data.find((s) => s.attributes.productId === u.kimlik);
    if (!kayit) {
      kayit = (
        await istek(`/subscriptions`, {
          method: "POST",
          body: {
            data: {
              type: "subscriptions",
              attributes: {
                name: u.referans,
                productId: u.kimlik,
                subscriptionPeriod: u.donem,
                groupLevel: u.seviye,
                familySharable: false,
                reviewNote:
                  "Open the app, sign in with the demo account, tap the Credits tab (bottom bar) and choose a plan under Subscription plans. Purchases are verified on our server with the App Store signed transaction.",
              },
              relationships: { group: { data: { type: "subscriptionGroups", id: grup.id } } },
            },
          },
        })
      ).data;
    }
    kayitlar[u.kimlik] = kayit;

    const yereller = await istek(`/subscriptions/${kayit.id}/subscriptionLocalizations?limit=10`);
    for (const [dil, alan] of Object.entries(u.yerel)) {
      const var_ = yereller.data.find((y) => y.attributes.locale === dil);
      if (var_) {
        await istek(`/subscriptionLocalizations/${var_.id}`, {
          method: "PATCH",
          body: { data: { type: "subscriptionLocalizations", id: var_.id, attributes: alan } },
        });
      } else {
        await istek(`/subscriptionLocalizations`, {
          method: "POST",
          body: {
            data: {
              type: "subscriptionLocalizations",
              attributes: { locale: dil, ...alan },
              relationships: { subscription: { data: { type: "subscriptions", id: kayit.id } } },
            },
          },
        });
      }
    }
    return `${u.kimlik} (${kayit.attributes.state ?? "?"})`;
  });
}

/* ─────────────────────────── 4. ülkeler ─────────────────────────── */

const ulkeler = await hepsi(`/territories?limit=200`);
for (const u of URUNLER) {
  const kayit = kayitlar[u.kimlik];
  if (!kayit) continue;
  await adim(`Ülkeler: ${u.referans}`, async () => {
    try {
      await istek(`/subscriptions/${kayit.id}/subscriptionAvailability`);
      return "zaten ayarlı";
    } catch (hata) {
      if (!(hata instanceof AscHatasi) || hata.durum !== 404) throw hata;
    }
    await istek(`/subscriptionAvailabilities`, {
      method: "POST",
      body: {
        data: {
          type: "subscriptionAvailabilities",
          attributes: { availableInNewTerritories: true },
          relationships: {
            subscription: { data: { type: "subscriptions", id: kayit.id } },
            availableTerritories: { data: ulkeler.map((t) => ({ type: "territories", id: t.id })) },
          },
        },
      },
    });
    return `${ulkeler.length} ülke`;
  });
}

/* ─────────────────────────── 5. fiyatlar ─────────────────────────── */

async function fiyatNoktasi(aboneId, ulke, hedef) {
  const noktalar = await hepsi(`/subscriptions/${aboneId}/pricePoints?filter[territory]=${ulke}&limit=200`);
  const tam = noktalar.find((n) => n.attributes.customerPrice === hedef);
  if (tam) return tam;
  // Tam karşılığı yoksa en yakın fiyat basamağı.
  const h = Number(hedef);
  return noktalar.sort((a, b) => Math.abs(a.attributes.customerPrice - h) - Math.abs(b.attributes.customerPrice - h))[0];
}

for (const u of URUNLER) {
  const kayit = kayitlar[u.kimlik];
  if (!kayit) continue;
  await adim(`Fiyat: ${u.referans}`, async () => {
    // Fiyatı zaten olan ülkeler atlanır; yarıda kalan bir çalışma kaldığı yerden tamamlanır.
    const mevcut = await hepsi(`/subscriptions/${kayit.id}/prices?include=territory&limit=200`);
    const fiyatli = new Set(mevcut.map((p) => p.relationships?.territory?.data?.id).filter(Boolean));

    const abd = await fiyatNoktasi(kayit.id, "USA", u.usd);
    const tr = await fiyatNoktasi(kayit.id, "TUR", u.tl);
    const esler = await hepsi(`/subscriptionPricePoints/${abd.id}/equalizations?limit=200&include=territory`);
    const hedefler = [
      { ulke: "USA", nokta: abd },
      { ulke: "TUR", nokta: tr },
      ...esler
        .map((e) => ({ ulke: e.relationships?.territory?.data?.id, nokta: e }))
        .filter((h) => h.ulke && h.ulke !== "USA" && h.ulke !== "TUR"),
    ];
    const eksik = hedefler.filter((h) => !fiyatli.has(h.ulke));
    if (!eksik.length) return `zaten ayarlı (${fiyatli.size} ülke)`;

    const hatalar = [];
    await sirayla(
      eksik.map((h) => async () => {
        // Apple bu uçta sık sık 503 veriyor; aralıklı birkaç kez daha dene.
        for (let deneme = 0; ; deneme++) {
          try {
            await istek(`/subscriptionPrices`, {
              method: "POST",
              body: {
                data: {
                  type: "subscriptionPrices",
                  attributes: { startDate: null, preserveCurrentPrice: false },
                  relationships: {
                    subscription: { data: { type: "subscriptions", id: kayit.id } },
                    subscriptionPricePoint: { data: { type: "subscriptionPricePoints", id: h.nokta.id } },
                    territory: { data: { type: "territories", id: h.ulke } },
                  },
                },
              },
            });
            return;
          } catch (hata) {
            if (hata instanceof AscHatasi && hata.durum === 503 && deneme < 3) {
              await new Promise((r) => setTimeout(r, 10_000 * (deneme + 1)));
              continue;
            }
            hatalar.push(`${h.ulke}: ${hata.message}`);
            return;
          }
        }
      }),
      3,
    );
    for (const h of hatalar.slice(0, 5)) console.log(`  fiyat yazılamadı — ${h}`);
    if (hatalar.length) throw new Error(`${hatalar.length}/${eksik.length} ülke fiyatı yazılamadı (yeniden çalıştırın)`);
    return `ABD ${abd.attributes.customerPrice} USD, Türkiye ${tr.attributes.customerPrice} TRY, ${eksik.length} ülke eklendi (toplam ${fiyatli.size + eksik.length})`;
  });
}

/* ─────────────────────── 6. inceleme görseli ─────────────────────── */

async function gorselUret() {
  mkdirSync(GORSEL, { recursive: true });
  const yol = join(GORSEL, "abonelik-inceleme.png");
  const { chromium } = createRequire(import.meta.url)("playwright");
  const kart = (ad, fiyat, satirlar, oneCikan) => `
    <div class="kart${oneCikan ? " one" : ""}">
      ${oneCikan ? '<span class="etiket">En çok seçilen</span>' : ""}
      <h3>${ad}</h3><p class="fiyat"><b>${fiyat}</b><span>/ay</span></p>
      <ul>${satirlar.map((s) => `<li>${s}</li>`).join("")}</ul>
      <div class="dugme${oneCikan ? " dolu" : ""}">Abone ol</div>
    </div>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;background:#05070c;color:#e8eef6;font:16px -apple-system,Helvetica,Arial,sans-serif;padding:36px 22px}
    h1{font-size:30px;margin:0 0 6px} .alt{color:#8b98a9;margin:0 0 20px}
    .seg{display:inline-flex;background:#0d131d;border-radius:999px;padding:4px;margin-bottom:18px}
    .seg span{padding:8px 16px;border-radius:999px;color:#8b98a9}.seg .a{background:#8ff0a4;color:#05070c;font-weight:600}
    .kart{position:relative;background:#0b111a;border:1px solid #1c2633;border-radius:18px;padding:20px;margin-bottom:14px}
    .kart.one{border-color:#3d7a52}.etiket{position:absolute;top:-11px;left:16px;background:#8ff0a4;color:#05070c;font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px}
    h3{margin:0 0 6px;font-size:18px;color:#c9d4e1}.fiyat b{font-size:30px}.fiyat span{color:#8b98a9;margin-left:4px}
    ul{padding:0;list-style:none;margin:12px 0}li{color:#b7c3d1;margin:6px 0}li:before{content:"✓  ";color:#8ff0a4}
    .dugme{text-align:center;border:1px solid #2a3646;border-radius:999px;padding:12px;font-weight:600}.dugme.dolu{background:#8ff0a4;color:#05070c;border:0}
    .not{color:#6d7a8b;font-size:12px;line-height:1.5;margin-top:14px}
    </style></head><body>
    <h1>Abonelik planları</h1><p class="alt">Aboneliğinizi App Store hesabınızla alın.</p>
    <div class="seg"><span class="a">Aylık</span><span>Yıllık</span></div>
    ${kart("Basic", "₺249,99", ["600 analiz kredisi / ay", "Tarayıcıda 30 varlık", "50 varlıklık takip listesi"])}
    ${kart("Premium", "₺749,99", ["2500 analiz kredisi / ay", "Tarayıcıda 60 varlık", "200 varlıklık takip listesi"], true)}
    ${kart("Ultimate", "₺1.499,99", ["7500 analiz kredisi / ay", "Tarayıcıda 100 varlık", "500 varlıklık takip listesi"])}
    <div class="dugme">Satın alımları geri yükle</div>
    <p class="not">Abonelik, seçtiğiniz dönem sonunda otomatik yenilenir; dönem bitmeden en az 24 saat önce iptal edilmezse ücret Apple hesabınızdan alınır. Kullanım Koşulları (EULA) · Gizlilik Politikası</p>
    </body></html>`;
  const tarayici = await chromium.launch();
  const sayfa = await (await tarayici.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 3 })).newPage();
  await sayfa.setContent(html);
  await sayfa.screenshot({ path: yol, type: "png" });
  await tarayici.close();
  return yol;
}

let gorselYolu = null;
await adim("İnceleme görseli: üretim", async () => {
  gorselYolu = await gorselUret();
  return "1290×2796";
});

for (const u of URUNLER) {
  const kayit = kayitlar[u.kimlik];
  if (!kayit || !gorselYolu) continue;
  await adim(`İnceleme görseli: ${u.referans}`, async () => {
    try {
      const var_ = await istek(`/subscriptions/${kayit.id}/appStoreReviewScreenshot`);
      if (var_.data) return "zaten var";
    } catch (hata) {
      if (!(hata instanceof AscHatasi) || hata.durum !== 404) throw hata;
    }
    const veri = readFileSync(gorselYolu);
    const rezervasyon = (
      await istek(`/subscriptionAppStoreReviewScreenshots`, {
        method: "POST",
        body: {
          data: {
            type: "subscriptionAppStoreReviewScreenshots",
            attributes: { fileName: "abonelik-inceleme.png", fileSize: statSync(gorselYolu).size },
            relationships: { subscription: { data: { type: "subscriptions", id: kayit.id } } },
          },
        },
      })
    ).data;
    const md5 = await parcaliYukle(rezervasyon.attributes.uploadOperations, veri);
    await istek(`/subscriptionAppStoreReviewScreenshots/${rezervasyon.id}`, {
      method: "PATCH",
      body: {
        data: {
          type: "subscriptionAppStoreReviewScreenshots",
          id: rezervasyon.id,
          attributes: { uploaded: true, sourceFileChecksum: md5 },
        },
      },
    });
    return "yüklendi";
  });
}

/* ─────────────────── 7. sunucu bildirim adresi ─────────────────── */

await adim("Sunucu bildirim adresi (V2)", async () => {
  const adres = `${SITE}/api/apple/bildirim`;
  await istek(`/apps/${APP}`, {
    method: "PATCH",
    body: {
      data: {
        type: "apps",
        id: APP,
        attributes: {
          subscriptionStatusUrl: adres,
          subscriptionStatusUrlVersion: "V2",
          subscriptionStatusUrlForSandbox: adres,
          subscriptionStatusUrlVersionForSandbox: "V2",
        },
      },
    },
  });
  return adres;
}).then((ok) => {
  if (!ok) {
    elle.push(
      `App Store Connect → Uygulama Bilgileri → App Store Sunucu Bildirimleri: Üretim ve Sandbox adresine ${SITE}/api/apple/bildirim yazın, sürüm V2.`,
    );
  }
});

/* ─────────────────────────── 8. durum ─────────────────────────── */

await adim("Ürün durumları", async () => {
  const liste = await istek(`/subscriptionGroups/${grup.id}/subscriptions?limit=50`);
  return liste.data.map((s) => `${s.attributes.name}: ${s.attributes.state}`).join(", ");
});

if (GONDER) {
  for (const u of URUNLER) {
    const kayit = kayitlar[u.kimlik];
    if (!kayit) continue;
    await adim(`İncelemeye ekle: ${u.referans}`, async () => {
      try {
        await istek(`/subscriptionSubmissions`, {
          method: "POST",
          body: {
            data: {
              type: "subscriptionSubmissions",
              relationships: { subscription: { data: { type: "subscriptions", id: kayit.id } } },
            },
          },
        });
      } catch (hata) {
        // Uygulamanın ilk aboneliği API ile gönderilemiyor; App Store Connect'te
        // sürüm sayfasından sürümle birlikte seçilmesi gerekiyor.
        if (hata instanceof AscHatasi && /first subscription/i.test(hata.message)) {
          if (!elle.some((m) => m.includes("In-App Purchases and Subscriptions"))) {
            elle.push(
              "App Store Connect → sürüm sayfası → In-App Purchases and Subscriptions → aboneliklerin hepsini seçin → Save; sonra sürümü incelemeye gönderin (ilk abonelik yalnızca sürümle birlikte gönderilebiliyor).",
            );
          }
          return "ilk abonelik: sürüm sayfasından elle eklenmeli";
        }
        throw hata;
      }
      return "sürümle birlikte incelenecek";
    });
  }
}

ozetYaz();
if (sonuclar.some(([, ok]) => !ok)) process.exitCode = 1;
