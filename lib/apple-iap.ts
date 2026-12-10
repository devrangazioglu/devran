/**
 * App Store uygulama içi abonelik: ürünler ve imza doğrulama.
 *
 * Uygulama (StoreKit 2) satın almadan sonra Apple'ın imzaladığı işlem
 * kaydını (JWS) gönderir; App Store da yenileme, iptal ve iadeleri sunucu
 * bildirimiyle (App Store Server Notifications V2, yine JWS) haber verir.
 * İkisi de aynı yolla doğrulanır:
 *
 *   1. Başlıktaki x5c zinciri: yaprak → ara → kök; her sertifika bir
 *      üstündekiyle imzalanmış olmalı.
 *   2. Kök, Apple Root CA - G3 olmalı (parmak izi aşağıda sabit).
 *   3. Yaprak ve ara sertifika Apple'ın App Store uzantılarını taşımalı.
 *   4. İmza (ES256) yaprak sertifikanın anahtarıyla doğrulanmalı.
 *
 * Doğrulanmamış hiçbir kayıt plan değiştirmez.
 */

import { verify, X509Certificate } from "node:crypto";

import { APPLE_URUNLERI, PAKET_KIMLIGI } from "./apple-urunler";

export { APPLE_URUNLERI, PAKET_KIMLIGI, urunKimligi } from "./apple-urunler";

/**
 * Apple Root CA - G3, SHA-256 parmak izi.
 * Kaynak: https://www.apple.com/certificateauthority/AppleRootCA-G3.cer
 * (bkz. .github/workflows/apple-sertifika.yml).
 */
export const APPLE_KOK_G3_SHA256 =
  "63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79";

/** StoreKit 2 işlem kaydı (yalnızca kullanılan alanlar). */
export type AppleIslem = {
  bundleId: string;
  productId: string;
  transactionId: string;
  originalTransactionId: string;
  expiresDate?: number;
  revocationDate?: number;
  appAccountToken?: string;
  environment?: string;
  type?: string;
};

/** App Store Server Notifications V2 gövdesi (yalnızca kullanılan alanlar). */
export type AppleBildirim = {
  notificationType: string;
  subtype?: string;
  notificationUUID?: string;
  data?: {
    bundleId?: string;
    environment?: string;
    signedTransactionInfo?: string;
    signedRenewalInfo?: string;
  };
};

export class AppleImzaHatasi extends Error {}

/** Apple'ın App Store uzantıları (DER kodlu OID'ler). */
const YAPRAK_OID = Buffer.from("060a2a864886f76364060b01", "hex"); // 1.2.840.113635.100.6.11.1
const ARA_OID = Buffer.from("060a2a864886f763640602 01".replace(/ /g, ""), "hex"); // 1.2.840.113635.100.6.2.1

function b64url(parca: string): Buffer {
  return Buffer.from(parca.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

/**
 * Apple imzalı bir JWS'yi doğrular ve gövdesini döndürür.
 * Zincir ya da imza tutmazsa `AppleImzaHatasi` atar.
 */
export function appleJwsCoz<T>(jws: string, kokParmakIzi = APPLE_KOK_G3_SHA256): T {
  const parcalar = typeof jws === "string" ? jws.split(".") : [];
  if (parcalar.length !== 3) throw new AppleImzaHatasi("Geçersiz imza biçimi.");
  const [basHam, govdeHam, imzaHam] = parcalar;

  let baslik: { alg?: string; x5c?: string[] };
  try {
    baslik = JSON.parse(b64url(basHam).toString("utf8"));
  } catch {
    throw new AppleImzaHatasi("İmza başlığı okunamadı.");
  }
  if (baslik.alg !== "ES256" || !Array.isArray(baslik.x5c) || baslik.x5c.length < 3) {
    throw new AppleImzaHatasi("Beklenmeyen imza türü.");
  }

  let zincir: X509Certificate[];
  try {
    zincir = baslik.x5c.map((s) => new X509Certificate(Buffer.from(s, "base64")));
  } catch {
    throw new AppleImzaHatasi("Sertifika zinciri okunamadı.");
  }

  const kok = zincir[zincir.length - 1];
  if (kok.fingerprint256.toUpperCase() !== kokParmakIzi.toUpperCase()) {
    throw new AppleImzaHatasi("Sertifika Apple köküne bağlanmıyor.");
  }
  for (let i = 0; i < zincir.length - 1; i++) {
    if (!zincir[i].verify(zincir[i + 1].publicKey)) {
      throw new AppleImzaHatasi("Sertifika zinciri kırık.");
    }
  }
  if (!zincir[0].raw.includes(YAPRAK_OID) || !zincir[1].raw.includes(ARA_OID)) {
    throw new AppleImzaHatasi("Sertifika App Store'a ait değil.");
  }

  const imza = b64url(imzaHam);
  const tamam = verify(
    "sha256",
    Buffer.from(`${basHam}.${govdeHam}`),
    { key: zincir[0].publicKey, dsaEncoding: "ieee-p1363" },
    imza,
  );
  if (!tamam) throw new AppleImzaHatasi("İmza doğrulanamadı.");

  try {
    return JSON.parse(b64url(govdeHam).toString("utf8")) as T;
  } catch {
    throw new AppleImzaHatasi("İmza gövdesi okunamadı.");
  }
}

/** İşlem bu uygulamaya ve bilinen bir aboneliğe mi ait. */
export function islemGecerli(islem: AppleIslem): boolean {
  return islem.bundleId === PAKET_KIMLIGI && islem.productId in APPLE_URUNLERI;
}

/** Abonelik şu anda etkin mi (iade edilmemiş ve süresi dolmamış). */
export function islemEtkin(islem: AppleIslem, now = Date.now()): boolean {
  return !islem.revocationDate && typeof islem.expiresDate === "number" && islem.expiresDate > now;
}
