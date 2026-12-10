/**
 * App Store imza doğrulaması ve abonelik işleme testleri.
 *
 * Apple'ın gerçek anahtarıyla imza üretilemeyeceği için openssl ile aynı
 * yapıda bir zincir (kök → ara → yaprak, Apple uzantılarıyla) üretilir ve
 * doğrulama bu kökün parmak iziyle çağrılır.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createPrivateKey, sign, X509Certificate } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { AppleImzaHatasi, appleJwsCoz, PAKET_KIMLIGI, type AppleIslem } from "../lib/apple-iap";
import { abonelikDurumu, appleAboneligiIsle, APPLE_EK_SURE_MS, donemiTazele } from "../lib/credits";
import { PLANS } from "../lib/plans";
import { fileStore } from "../lib/users-file";
import { buildUser, normalizeSubscription } from "../lib/users-shared";

let dizin = "";
let kokParmakIzi = "";
let yaprakAnahtar: ReturnType<typeof createPrivateKey>;
let x5c: string[] = [];

function ssl(...args: string[]) {
  execFileSync("openssl", args, { cwd: dizin, stdio: "pipe" });
}

async function der(ad: string): Promise<string> {
  ssl("x509", "-in", `${ad}.pem`, "-outform", "der", "-out", `${ad}.der`);
  return (await readFile(join(dizin, `${ad}.der`))).toString("base64");
}

function jwsUret(govde: object, zincir = x5c, anahtar = yaprakAnahtar): string {
  const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");
  const girdi = `${b64({ alg: "ES256", x5c: zincir })}.${b64(govde)}`;
  const imza = sign("sha256", Buffer.from(girdi), { key: anahtar, dsaEncoding: "ieee-p1363" });
  return `${girdi}.${imza.toString("base64url")}`;
}

before(async () => {
  dizin = await mkdtemp(join(tmpdir(), "fibonex-iap-"));
  process.env.USERS_FILE = join(dizin, "users.json");

  for (const ad of ["kok", "ara", "yaprak"]) ssl("ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", `${ad}.key`);
  ssl("req", "-x509", "-new", "-key", "kok.key", "-subj", "/CN=Test Kok", "-days", "30", "-out", "kok.pem");
  await writeFile(join(dizin, "ara.ext"), "basicConstraints=CA:TRUE\n1.2.840.113635.100.6.2.1=ASN1:NULL\n");
  await writeFile(join(dizin, "yaprak.ext"), "1.2.840.113635.100.6.11.1=ASN1:NULL\n");
  ssl("req", "-new", "-key", "ara.key", "-subj", "/CN=Test Ara", "-out", "ara.csr");
  ssl("x509", "-req", "-in", "ara.csr", "-CA", "kok.pem", "-CAkey", "kok.key", "-CAcreateserial", "-days", "30", "-extfile", "ara.ext", "-out", "ara.pem");
  ssl("req", "-new", "-key", "yaprak.key", "-subj", "/CN=Test Yaprak", "-out", "yaprak.csr");
  ssl("x509", "-req", "-in", "yaprak.csr", "-CA", "ara.pem", "-CAkey", "ara.key", "-CAcreateserial", "-days", "30", "-extfile", "yaprak.ext", "-out", "yaprak.pem");

  x5c = [await der("yaprak"), await der("ara"), await der("kok")];
  kokParmakIzi = new X509Certificate(Buffer.from(x5c[2], "base64")).fingerprint256;
  yaprakAnahtar = createPrivateKey(await readFile(join(dizin, "yaprak.key")));
});

after(async () => {
  if (dizin) await rm(dizin, { recursive: true, force: true });
});

const islem = (ek: Partial<AppleIslem> = {}): AppleIslem => ({
  bundleId: PAKET_KIMLIGI,
  productId: `${PAKET_KIMLIGI}.premium.aylik`,
  transactionId: "1000",
  originalTransactionId: "1000",
  expiresDate: Date.now() + 30 * 86_400_000,
  environment: "Sandbox",
  ...ek,
});

test("geçerli zincir ve imza kabul edilir", () => {
  const govde = appleJwsCoz<AppleIslem>(jwsUret(islem()), kokParmakIzi);
  assert.equal(govde.productId, `${PAKET_KIMLIGI}.premium.aylik`);
});

test("gövdesi değiştirilen kayıt reddedilir", () => {
  const [bas, , imza] = jwsUret(islem()).split(".");
  const sahte = Buffer.from(JSON.stringify(islem({ productId: "x" }))).toString("base64url");
  assert.throws(() => appleJwsCoz(`${bas}.${sahte}.${imza}`, kokParmakIzi), AppleImzaHatasi);
});

test("Apple köküne bağlanmayan zincir reddedilir", () => {
  // Gerçek Apple kökü beklenir; test kökü kabul edilmemeli.
  assert.throws(() => appleJwsCoz(jwsUret(islem())), AppleImzaHatasi);
});

test("kendinden imzalı yaprak (uzantısız zincir) reddedilir", () => {
  assert.throws(() => appleJwsCoz(jwsUret(islem(), [x5c[2], x5c[2], x5c[2]]), kokParmakIzi), AppleImzaHatasi);
});

test("bozuk biçim reddedilir", () => {
  assert.throws(() => appleJwsCoz("a.b", kokParmakIzi), AppleImzaHatasi);
  assert.throws(() => appleJwsCoz("e30.e30.e30", kokParmakIzi), AppleImzaHatasi);
});

async function kullanici(): Promise<string> {
  const user = buildUser({ email: `iap-${Date.now()}-${Math.random().toString(36).slice(2)}@ornek.com`, passwordHash: null });
  user.abonelik = { ...user.abonelik, hosgeldin: true };
  await fileStore.insert(user);
  return user.email;
}

test("satın alma planı açar, yenileme krediyi sıfırlamaz", async () => {
  const email = await kullanici();
  let durum = await appleAboneligiIsle(email, islem());
  assert.equal(durum?.plan.id, "premium");
  assert.equal(durum?.kalan, PLANS.premium.aylikKredi);

  await fileStore.update(email, (u) => {
    u.abonelik = { ...normalizeSubscription(u.abonelik), harcanan: 100 };
  });
  durum = await appleAboneligiIsle(email, islem({ transactionId: "1001", expiresDate: Date.now() + 60 * 86_400_000 }));
  assert.equal(durum?.harcanan, 100, "yenileme harcanan krediyi korur");

  // Yükseltme: aynı abonelikte farklı plan → kredi baştan.
  durum = await appleAboneligiIsle(email, islem({ productId: `${PAKET_KIMLIGI}.ultimate.yillik`, transactionId: "1002" }));
  assert.equal(durum?.plan.id, "ultimate");
  assert.equal(durum?.faturalama, "yillik");
  assert.equal(durum?.harcanan, 0);
});

test("iade ya da süre bitimi planı ücretsize döndürür", async () => {
  const email = await kullanici();
  await appleAboneligiIsle(email, islem({ originalTransactionId: "2000" }));
  let durum = await appleAboneligiIsle(email, islem({ originalTransactionId: "2000" }), { iptal: true });
  assert.equal(durum?.plan.id, "ucretsiz");

  // Başka bir aboneliğin bitişi mevcut aboneliğe dokunmaz.
  await appleAboneligiIsle(email, islem({ originalTransactionId: "3000" }));
  durum = await appleAboneligiIsle(email, islem({ originalTransactionId: "9999" }), { iptal: true });
  assert.equal(durum?.plan.id, "premium");
});

test("bildirim gelmese de süresi dolan abonelik ek süreden sonra biter", async () => {
  const email = await kullanici();
  await appleAboneligiIsle(email, islem({ originalTransactionId: "4000" }));
  const ab = normalizeSubscription((await fileStore.findByEmail(email))!.abonelik);
  const sonra = ab.apple!.bitis + APPLE_EK_SURE_MS + 1000;
  assert.equal(donemiTazele(ab, ab.apple!.bitis + 1000).plan, "premium", "ek süre içinde korunur");
  const biten = donemiTazele(ab, sonra);
  assert.equal(biten.plan, "ucretsiz");
  assert.equal(biten.apple, undefined);
  assert.equal((await abonelikDurumu(email))?.plan.id, "premium");
});
