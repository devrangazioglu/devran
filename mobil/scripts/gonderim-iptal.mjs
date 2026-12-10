/**
 * "Çözülmemiş sorun" (UNRESOLVED_ISSUES) durumundaki eski inceleme
 * gönderimini kapatır. Sürüm, derleme ve metinler silinmez; yalnızca eski
 * gönderim kaydı kapanır. Böylece sürüm sayfasında abonelikler seçilebilir
 * ve sürüm yeniden "Add for Review" ile gönderilebilir.
 *
 *   ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8, PAKET_KIMLIGI
 */

import { istemci } from "./asc-istemci.mjs";

const ENV = process.env;
const { istek } = istemci({
  keyId: ENV.ASC_KEY_ID.trim(),
  issuerId: ENV.ASC_ISSUER_ID.trim(),
  p8: ENV.ASC_KEY_P8,
});

const uygulama = (await istek(`/apps?filter[bundleId]=${encodeURIComponent(ENV.PAKET_KIMLIGI)}`)).data[0];
if (!uygulama) throw new Error("Uygulama kaydı bulunamadı.");

const gonderimler = await istek(`/reviewSubmissions?filter[app]=${uygulama.id}&limit=10`);
const acik = gonderimler.data.filter((g) => g.attributes.state === "UNRESOLVED_ISSUES");
if (acik.length === 0) {
  console.log("Kapatılacak (UNRESOLVED_ISSUES) gönderim yok.");
  for (const g of gonderimler.data) console.log(`- ${g.id.slice(0, 8)}: ${g.attributes.state}`);
  process.exit(0);
}

for (const g of acik) {
  console.log(`Gönderim ${g.id.slice(0, 8)} (${g.attributes.state}) kapatılıyor…`);
  try {
    await istek(`/reviewSubmissions/${g.id}`, {
      method: "PATCH",
      body: { data: { type: "reviewSubmissions", id: g.id, attributes: { canceled: true } } },
    });
    console.log("  ✓ gönderim iptal edildi");
  } catch (hata) {
    console.log(`  iptal kabul edilmedi (${hata?.durum ?? ""} ${hata?.ayrinti ?? hata?.message}); öğeler çıkarılıyor…`);
    const ogeler = await istek(`/reviewSubmissions/${g.id}/items?limit=20`);
    for (const o of ogeler.data) {
      try {
        await istek(`/reviewSubmissionItems/${o.id}`, { method: "DELETE" });
        console.log(`  ✓ öğe çıkarıldı (${o.attributes?.state})`);
      } catch (h) {
        console.log(`  ✗ öğe çıkarılamadı: ${h?.durum ?? ""} ${h?.ayrinti ?? h?.message}`);
      }
    }
  }
}

const sonra = await istek(`/reviewSubmissions?filter[app]=${uygulama.id}&limit=10`);
console.log("\nSon durum:");
for (const g of sonra.data) console.log(`- ${g.id.slice(0, 8)}: ${g.attributes.state}`);
const surumler = await istek(`/apps/${uygulama.id}/appStoreVersions?limit=3`);
for (const s of surumler.data) console.log(`- sürüm ${s.attributes.versionString}: ${s.attributes.appVersionState ?? s.attributes.appStoreState}`);
