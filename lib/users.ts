/**
 * Kullanıcı deposunun genel arayüzü.
 *
 * Arka uç ortama göre seçilir:
 *   • `DATABASE_URL` (ya da `POSTGRES_URL`) tanımlıysa → **Postgres**
 *     (Vercel + Neon için önerilen yol; tablo ilk istekte oluşturulur).
 *   • Tanımlı değilse → **dosya deposu** (`data/users.json`), yalnızca yerel
 *     geliştirme için. Sunucusuz ortamda yazma denemesi anlaşılır bir hatayla
 *     başarısız olur.
 *
 * Parolalar her iki arka uçta da scrypt ile, kullanıcıya özel rastgele tuzla
 * saklanır; düz metin parola hiçbir yere yazılmaz.
 */

import { postgresEnabled } from "./db";
import { demoHesabiSil } from "./demo-islem";
import { marketAktif } from "./markets/types";
import { fileStore } from "./users-file";
import { postgresStore } from "./users-postgres";
import {
  buildUser,
  DEFAULT_SETTINGS,
  DEFAULT_WATCHLIST,
  hashPassword,
  isValidEmail,
  normalizeEmail,
  toPublicUser,
  UserStoreError,
  verifyPassword,
  type PublicUser,
  type User,
  type UserSettings,
  type UserStore,
} from "./users-shared";

export {
  DEFAULT_SETTINGS,
  DEFAULT_WATCHLIST,
  hashPassword,
  toPublicUser,
  UserStoreError,
  verifyPassword,
};
export type { PublicUser, User, UserSettings, UserStore };

/** Etkin depo arka ucu. */
export function store(): UserStore {
  return postgresEnabled() ? postgresStore : fileStore;
}

/** Arayüzde/günlüklerde gösterilecek arka uç adı. */
export function storeName(): string {
  return store().name;
}

export async function findUserByEmail(email: string): Promise<User | null> {
  return store().findByEmail(email);
}

export async function findUserById(id: string): Promise<User | null> {
  return store().findById(id);
}

/* ────────────────────── Kayıt ve giriş ────────────────────── */

export type CreateUserInput = { email: string; password: string; name?: string };

export type CreateUserResult =
  | { ok: true; user: PublicUser }
  | { ok: false; error: string };

export async function createUser(input: CreateUserInput): Promise<CreateUserResult> {
  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) return { ok: false, error: "Geçerli bir e-posta adresi girin." };
  if (input.password.length < 8) {
    return { ok: false, error: "Parola en az 8 karakter olmalı." };
  }

  const user = buildUser({
    email,
    name: input.name,
    passwordHash: await hashPassword(input.password),
  });

  const inserted = await store().insert(user);
  if (!inserted) {
    return { ok: false, error: "Bu e-posta ile kayıtlı bir hesap zaten var." };
  }
  return { ok: true, user: toPublicUser(user) };
}

/** Google ile giriş yapan kullanıcıyı kaydeder ya da mevcut kaydı döndürür. */
export async function upsertOAuthUser(email: string, name?: string | null): Promise<User> {
  return store().upsertOAuth(email, name);
}

/** E-posta + parola doğrular; başarılıysa kullanıcıyı döndürür. */
export async function authenticate(
  email: string,
  password: string,
): Promise<PublicUser | null> {
  const user = await findUserByEmail(email);
  if (!user) {
    // Kullanıcı yoksa da benzer sürede yanıt ver (kullanıcı sayımını zorlaştırır).
    await hashPassword(password);
    return null;
  }
  const valid = await verifyPassword(password, user.passwordHash);
  return valid ? toPublicUser(user) : null;
}

/* ────────────────────── Takip listesi & ayarlar ────────────────────── */

/**
 * Kullanıcının takip listesi — yalnızca **açık** piyasalardaki varlıklar.
 *
 * Kapalı piyasaların kayıtları silinmez, yalnızca gizlenir: piyasa yeniden
 * açıldığında kullanıcının eski listesi olduğu gibi geri gelir.
 */
export async function getWatchlist(email: string): Promise<string[]> {
  const user = await findUserByEmail(email);
  return (user?.watchlist ?? [...DEFAULT_WATCHLIST]).filter((id) =>
    marketAktif(id.split(":")[0]),
  );
}

/**
 * Varlığı takip listesine ekler ya da çıkarır.
 *
 * `limit` planın takip hakkıdır. Sınır yalnızca **eklerken** işler ve yalnızca
 * görünür (açık piyasadaki) varlıklar sayılır; kapalı piyasadan kalan eski
 * kayıtlar kullanıcının hakkını yemez.
 */
export async function toggleWatchlist(
  email: string,
  symbol: string,
  limit = Number.POSITIVE_INFINITY,
  /**
   * İstenen son durum. Verilirse işlem tersine çevirme değil ayarlamadır:
   * sayfadaki düğme eski durumu gösteriyorsa (iki sekme, geri tuşu) "ekle"
   * tıklaması varlığı listeden silmesin.
   */
  hedef?: boolean,
): Promise<{ watchlist: string[]; added: boolean; limitAsildi: boolean } | null> {
  let added = false;
  let limitAsildi = false;

  const user = await store().update(email, (current) => {
    const index = current.watchlist.indexOf(symbol);
    if (index >= 0) {
      if (hedef === true) {
        added = true;
        return;
      }
      current.watchlist.splice(index, 1);
      return;
    }
    if (hedef === false) return;
    const gorunur = current.watchlist.filter((id) => marketAktif(id.split(":")[0]));
    if (gorunur.length >= limit) {
      limitAsildi = true;
      return;
    }
    current.watchlist.push(symbol);
    added = true;
  });

  if (!user) return null;
  return {
    watchlist: user.watchlist.filter((id) => marketAktif(id.split(":")[0])),
    added,
    limitAsildi,
  };
}

export async function saveSettings(
  email: string,
  settings: Partial<UserSettings>,
): Promise<PublicUser | null> {
  return store().update(email, (current) => {
    current.settings = { ...DEFAULT_SETTINGS, ...current.settings, ...settings };
  });
}

/* ────────────────────── Hesap yönetimi ────────────────────── */

/**
 * Parola değiştirir. Parolası olan hesapta mevcut parola doğrulanır; Google
 * veya Apple ile açılmış (parolasız) hesap bu adımla parola edinir, böylece
 * e-postayla da giriş yapabilir.
 */
export async function changePassword(
  email: string,
  mevcut: string,
  yeni: string,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  if (yeni.length < 8) return { ok: false, error: "Yeni parola en az 8 karakter olmalı.", status: 400 };
  const user = await findUserByEmail(email);
  if (!user) return { ok: false, error: "Hesap bulunamadı.", status: 404 };
  if (user.passwordHash && !(await verifyPassword(mevcut, user.passwordHash))) {
    return { ok: false, error: "Mevcut parola yanlış.", status: 403 };
  }
  const hash = await hashPassword(yeni);
  await store().update(email, (current) => {
    current.passwordHash = hash;
  });
  return { ok: true };
}

/**
 * Hesabı siler (App Store 5.1.1(v): uygulama içinden silme zorunlu).
 *
 * Parolası olan hesapta parola yeniden istenir: açık unutulmuş bir oturumdan
 * başkasının hesabı silmesini önler. Parolasız (Google/Apple) hesapta
 * arayüz, e-postanın elle yazılmasını ister; sunucu bunu da doğrular.
 */
export async function deleteAccount(
  email: string,
  dogrulama: { parola?: string; eposta?: string },
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const user = await findUserByEmail(email);
  if (!user) return { ok: false, error: "Hesap bulunamadı.", status: 404 };
  if (user.passwordHash) {
    if (!dogrulama.parola || !(await verifyPassword(dogrulama.parola, user.passwordHash))) {
      return { ok: false, error: "Parola yanlış.", status: 403 };
    }
  } else if (normalizeEmail(dogrulama.eposta ?? "") !== user.email) {
    return { ok: false, error: "Onay için e-posta adresinizi aynen yazın.", status: 400 };
  }
  await store().remove(email);
  // Postgres'te kayıt kullanıcıyla birlikte silinir; dosya deposunda elle.
  await demoHesabiSil(user.id).catch(() => undefined);
  return { ok: true };
}
