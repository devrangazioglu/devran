import assert from "node:assert/strict";
import { test } from "node:test";

import { hataMetniniTemizle } from "../lib/db";

test("tanı metni adres, kimlik ve kullanıcı adını gizler", () => {
  const ham =
    'getaddrinfo ENOTFOUND ep-cool-frost-123456-pooler.us-east-1.aws.neon.tech user "sahip_kullanici" ' +
    "postgres://ad:parola@ep-x.neon.tech/vt 10.1.2.3:5432 kisi@ornek.com";
  const temiz = hataMetniniTemizle(ham);
  for (const gizli of ["neon.tech", "ep-cool", "sahip_kullanici", "parola", "10.1.2.3", "ornek.com"]) {
    assert.ok(!temiz.includes(gizli), gizli);
  }
});

test("tanı metni sebebi korur", () => {
  const metin = "Veritabanı hatası: Your project has exceeded the compute time quota.";
  assert.equal(hataMetniniTemizle(metin), metin);
});
