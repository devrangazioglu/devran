/**
 * Kullanıcı deposunun arka uçtan bağımsız kısmı: tipler, varsayılanlar,
 * parola karma (hash) işlemleri ve doğrulama.
 *
 * Hem dosya tabanlı hem Postgres tabanlı depo bu modülü kullanır.
 */

import { randomUUID, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

import { HOSGELDIN_KREDISI, isFaturalama, isPlanId, type Faturalama, type PlanId } from "./plans";

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

export type UserSettings = {
  /** Varsayılan analiz zaman dilimi. */
  defaultInterval: string;
  /** Panelde ve tarayıcıda açılacak varsayılan piyasa. */
  defaultMarket: string;
  /** Tarayıcıda taranacak coin sayısı. */
  scanLimit: number;
  /** Sinyal listesinde yalnızca güçlü sinyalleri göster. */
  onlyStrongSignals: boolean;
  /**
   * Kullanım koşulları ve "yatırım danışmanlığı değildir" beyanının
   * onaylandığı an (ms). Kayıtta ya da ilk analizdeki uyarıda yazılır.
   */
  kosulOnayi?: number;
};

/**
 * Kullanıcının üyeliği ve kredi sayacı.
 *
 * Kredi, kullanıcının bu dönemde kaç varlık analiz edebileceğini söyler.
 * Sayaç "kalan" değil "harcanan" tutar: plan değiştiğinde kalan krediyi
 * yeniden hesaplamak gerekmez, yeni planın hakkı doğrudan geçerli olur.
 */
export type AppleAbonelik = {
  /** App Store'un ilk işlem kimliği: yenilemelerde değişmez. */
  orijinal: string;
  /** Ürün kimliği (com.….premium.aylik). */
  urun: string;
  /** Geçerli dönemin bitişi (ms). */
  bitis: number;
  /** "Production" ya da "Sandbox". */
  ortam: string;
};

export type Subscription = {
  plan: PlanId;
  /** Aylık mı yıllık mı ödeniyor. Kredi hakkını değiştirmez, fiyatı değiştirir. */
  faturalama: Faturalama;
  /** Bu kredi döneminin başlangıcı (ms). */
  donemBasi: number;
  /** Dönem içinde harcanan kredi. */
  harcanan: number;
  /**
   * Ücretsiz tekrar penceresi: "kripto:BTCUSDT:4h" → son ödemenin anı (ms).
   * Aynı analizi kısa süre içinde yeniden açmak kredi yakmaz.
   */
  sonAnalizler: Record<string, number>;
  /**
   * Hoş geldin kredisi verildi mi. Bir kez verilir; eski kayıtlarda alan
   * yoksa ilk okumada verilir (bkz. normalizeSubscription).
   */
  hosgeldin: boolean;
  /**
   * App Store aboneliği (uygulama içi satın alma). Varsa plan buradan gelir;
   * süresi dolunca (`bitis` + ek süre) plan ücretsize döner (bkz. credits.ts).
   */
  apple?: AppleAbonelik;
  /**
   * Devreden ek kredi (davet ödülü). Aylık kredi bitince buradan harcanır,
   * dönem yenilenince sıfırlanmaz.
   */
  bonus: number;
  /** Bu hesabın davetiyle kayıt olan kişi sayısı (ödül sınırı için). */
  davetSayisi: number;
  /** Bu hesabı davet eden kullanıcının kimliği (bir kez yazılır). */
  davetEden?: string;
};

export type User = {
  id: string;
  email: string;
  name: string;
  passwordHash: string | null;
  createdAt: number;
  watchlist: string[];
  settings: UserSettings;
  abonelik: Subscription;
};

export type PublicUser = Omit<User, "passwordHash">;

export const DEFAULT_SETTINGS: UserSettings = {
  defaultInterval: "4h",
  defaultMarket: "kripto",
  scanLimit: 30,
  onlyStrongSignals: false,
};

/**
 * Yeni hesabın hazır takip listesi.
 *
 * Yalnızca açık piyasalardan seçilir; kapalı bir piyasanın varlığı listeye
 * konursa kullanıcı ilk girişte açılmayan satırlar görür.
 */
export const DEFAULT_WATCHLIST = [
  "kripto:BTCUSDT",
  "kripto:ETHUSDT",
  "kripto:SOLUSDT",
  "kripto:XRPUSDT",
  "kripto:BNBUSDT",
];

/** Depo yazılamadığında/erişilemediğinde fırlatılır. */
export class UserStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserStoreError";
  }
}

/** Depo arka uçlarının uyması gereken sözleşme. */
export type UserStore = {
  /** İnsan okur adı (hata mesajları ve tanılama için). */
  readonly name: string;
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  /** Kullanıcıyı ekler; e-posta zaten kayıtlıysa false döner. */
  insert(user: User): Promise<boolean>;
  /** OAuth ile gelen kullanıcıyı bulur ya da oluşturur. */
  upsertOAuth(email: string, name: string | null | undefined): Promise<User>;
  /**
   * Kullanıcıyı kilitleyip değiştirir. `mutate` doğrudan kayıt üzerinde çalışır;
   * kullanıcı yoksa null döner.
   */
  update(email: string, mutate: (user: User) => void): Promise<PublicUser | null>;
  /**
   * Kullanıcıyı ve ona bağlı her şeyi (takip listesi, ayarlar, abonelik ve
   * kredi defteri aynı kayıtta) geri dönüşsüz siler. Kayıt yoksa false.
   */
  remove(email: string): Promise<boolean>;
  /** Davet kodundan (bkz. `davetKodu`) kullanıcıyı bulur. */
  findByDavetKodu(kod: string): Promise<User | null>;
  /** Yönetim paneli için: en yeni kayıttan başlayarak en fazla `limit` kullanıcı. */
  list(limit: number): Promise<User[]>;
};

/* ────────────────────── Parola ────────────────────── */

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt:${salt.toString("hex")}:${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  stored: string | null,
): Promise<boolean> {
  if (!stored) return false;
  const [scheme, saltHex, hashHex] = stored.split(":");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const derived = await scrypt(password, Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(hashHex, "hex");
  if (expected.length !== derived.length) return false;
  return timingSafeEqual(derived, expected);
}

/* ────────────────────── Yardımcılar ────────────────────── */

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function toPublicUser(user: User): PublicUser {
  const { passwordHash: _passwordHash, ...rest } = user;
  return rest;
}

/** Yeni kullanıcı kaydı oluşturur (henüz depoya yazmaz). */
export function buildUser(input: {
  email: string;
  name?: string;
  passwordHash: string | null;
}): User {
  const email = normalizeEmail(input.email);
  return {
    id: randomUUID(),
    email,
    name: input.name?.trim() || email.split("@")[0],
    passwordHash: input.passwordHash,
    createdAt: Date.now(),
    watchlist: [...DEFAULT_WATCHLIST],
    settings: { ...DEFAULT_SETTINGS },
    abonelik: yeniAbonelik(),
  };
}

/* ────────────────────── Abonelik ────────────────────── */

export function yeniAbonelik(now = Date.now()): Subscription {
  return {
    plan: "ucretsiz",
    faturalama: "aylik",
    donemBasi: now,
    harcanan: 0,
    sonAnalizler: {},
    bonus: 0,
    davetSayisi: 0,
    // İlk okumada hoş geldin kredisi eklenir (bkz. normalizeSubscription).
    hosgeldin: false,
  };
}

/**
 * Depodan gelen ham abonelik verisini eksiksiz bir kayda tamamlar.
 *
 * Alan hiç yoksa (kredi sisteminden önce açılmış hesaplar) ücretsiz planla
 * ve dönemi bugün başlamış gibi doldurulur; kimse geçmişe dönük borçlu olmaz.
 */
export function normalizeSubscription(raw: unknown, now = Date.now()): Subscription {
  const value = (raw ?? {}) as Partial<Subscription>;
  const sonAnalizler: Record<string, number> = {};
  if (value.sonAnalizler && typeof value.sonAnalizler === "object") {
    for (const [key, at] of Object.entries(value.sonAnalizler)) {
      if (typeof at === "number" && Number.isFinite(at)) sonAnalizler[key] = at;
    }
  }
  return {
    plan: isPlanId(value.plan) ? value.plan : "ucretsiz",
    faturalama: isFaturalama(value.faturalama) ? value.faturalama : "aylik",
    donemBasi:
      typeof value.donemBasi === "number" && Number.isFinite(value.donemBasi)
        ? value.donemBasi
        : now,
    harcanan:
      typeof value.harcanan === "number" && Number.isFinite(value.harcanan) && value.harcanan > 0
        ? Math.floor(value.harcanan)
        : 0,
    sonAnalizler,
    // Hoş geldin kredisi devreden ek krediye eklenir; bayrakla birlikte
    // yazıldığı için ikinci kez verilmez. Eski denemenin (`deneme`) yerini aldı.
    bonus: sayiyaTamamla(value.bonus) + (value.hosgeldin === true ? 0 : HOSGELDIN_KREDISI),
    hosgeldin: true,
    davetSayisi: sayiyaTamamla(value.davetSayisi),
    ...(typeof value.davetEden === "string" && value.davetEden ? { davetEden: value.davetEden } : {}),
    ...(appleAboneligiOku(value.apple) ? { apple: appleAboneligiOku(value.apple)! } : {}),
  };
}

function appleAboneligiOku(x: unknown): AppleAbonelik | null {
  const a = x as Partial<AppleAbonelik> | null | undefined;
  if (!a || typeof a !== "object") return null;
  if (typeof a.orijinal !== "string" || typeof a.urun !== "string") return null;
  if (typeof a.bitis !== "number" || !Number.isFinite(a.bitis)) return null;
  return {
    orijinal: a.orijinal,
    urun: a.urun,
    bitis: a.bitis,
    ortam: typeof a.ortam === "string" ? a.ortam : "Production",
  };
}

/** Negatif olmayan tam sayı; bozuk değer 0. */
function sayiyaTamamla(x: unknown): number {
  return typeof x === "number" && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0;
}

/**
 * Davet kodu: kullanıcı kimliğinin tiresiz ilk 10 karakteri.
 *
 * Kimlik rastgele bir UUID olduğundan 10 onaltılık hane (≈10¹² olasılık)
 * çakışmaya karşı fazlasıyla yeter; ayrı bir sütun ve dizin gerektirmez.
 */
export function davetKodu(userId: string): string {
  return userId.replace(/-/g, "").slice(0, 10).toLowerCase();
}

export function gecerliDavetKodu(kod: unknown): kod is string {
  return typeof kod === "string" && /^[0-9a-f]{10}$/.test(kod);
}

/** Depodan gelen ham ayarları eksiksiz bir UserSettings'e tamamlar. */
export function normalizeSettings(raw: unknown): UserSettings {
  const value = (raw ?? {}) as Partial<UserSettings>;
  return {
    defaultInterval:
      typeof value.defaultInterval === "string"
        ? value.defaultInterval
        : DEFAULT_SETTINGS.defaultInterval,
    defaultMarket:
      typeof value.defaultMarket === "string"
        ? value.defaultMarket
        : DEFAULT_SETTINGS.defaultMarket,
    scanLimit:
      typeof value.scanLimit === "number" && Number.isFinite(value.scanLimit)
        ? value.scanLimit
        : DEFAULT_SETTINGS.scanLimit,
    onlyStrongSignals:
      typeof value.onlyStrongSignals === "boolean"
        ? value.onlyStrongSignals
        : DEFAULT_SETTINGS.onlyStrongSignals,
    ...(typeof value.kosulOnayi === "number" && Number.isFinite(value.kosulOnayi)
      ? { kosulOnayi: value.kosulOnayi }
      : {}),
  };
}

/**
 * Depodan gelen ham takip listesini temizler.
 *
 * Liste artık "piyasa:sembol" kimliklerini tutar (ör. "kripto:BTCUSDT").
 * Yalnızca sembol içeren eski kayıtlar kripto piyasasına eşlenir.
 */
export function normalizeWatchlist(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_WATCHLIST];
  // Sembol büyük harfe çevrilir ve tekrarlar atılır: eski kayıtlarda
  // "kripto:btcusdt" gibi biçimler, varlık sayfasının "takipte" kontrolünü
  // şaşırtıyor ve aynı varlık iki kez görünebiliyordu.
  const gorulen = new Set<string>();
  return raw
    .filter((item): item is string => typeof item === "string" && item.length > 0)
    .map((item) => (item.includes(":") ? item : `kripto:${item}`))
    .map((item) => {
      const i = item.indexOf(":");
      return `${item.slice(0, i)}:${item.slice(i + 1).toUpperCase()}`;
    })
    .filter((item) => (gorulen.has(item) ? false : (gorulen.add(item), true)));
}
