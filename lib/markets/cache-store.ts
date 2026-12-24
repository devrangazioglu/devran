/**
 * Piyasa verisi için paylaşımlı önbellek.
 *
 * Canlıda (Vercel) **Runtime Cache**, başka yerde Postgres kullanılır. Eskiden
 * canlıda da Postgres'ti: her grafik, 30 saniyede bir yenilenen kripto listesi
 * ve haberler kullanıcı hesaplarıyla aynı veritabanından okunup yazılıyordu.
 * Bu, veritabanının ücretsiz kotasını doldurdu (2026-12-24) ve giriş dahil
 * bütün üye sayfaları açılmaz oldu. Artık piyasa trafiği veritabanına hiç
 * dokunmaz; o yalnızca hesaplar ve gecelik kayıtlar içindir.
 *
 * Neden bellek yetmiyor: ücretsiz veri katmanı günde sabit sayıda kredi
 * veriyor ve her sembol bir kredi harcıyor. Uygulama sunucusuz çalıştığı için
 * her örneğin kendi belleği var ve soğuk başlangıçta siliniyor; aynı sembol
 * gün içinde defalarca isteniyor, günlük kota öğlene kalmadan bitiyordu.
 *
 * Günlük mumlar günde bir kez değiştiğinden veriyi veritabanında paylaşmak
 * hem kotayı koruyor hem de bir kez dolan listenin dolu kalmasını sağlıyor:
 * bir ziyaretçinin doldurduğu sembolleri sonraki ziyaretçi bedavaya görüyor.
 *
 * Önbellek asla sayfayı düşürmemeli; bu yüzden buradaki tüm hatalar yutulur,
 * hata durumunda çağıran "önbellekte yok" muamelesi görür.
 */

import { getCache } from "@vercel/functions";

import { ensureSchema, postgresEnabled, query } from "../db";

export type SharedEntry<T> = { deger: T; biter: number };

type Satir = { anahtar: string; deger: unknown; biter: string };

/**
 * Süresi geçmiş kayıtlar hemen silinmez.
 *
 * Sağlayıcının günlük kotası bittiğinde taze veri alma imkânı yok; o anda
 * kaydı silmek sayfayı bomboş bırakır. Eski veri, hiç veri olmamasından iyidir:
 * kayıtlar bir hafta saklanır, "tazelik" süresi geçenler yaşı belirtilerek
 * gösterilir (bkz. `paylasilanBayatOku`).
 */
const SAKLAMA_MS = 7 * 24 * 60 * 60_000;

let sonTemizlik = 0;
const TEMIZLIK_ARASI_MS = 10 * 60_000;

async function temizle(): Promise<void> {
  const simdi = Date.now();
  if (simdi - sonTemizlik < TEMIZLIK_ARASI_MS) return;
  sonTemizlik = simdi;
  await eskiKayitlariSil();
}

/**
 * Süresi bir haftadan uzun zaman önce geçmiş Postgres kayıtlarını siler.
 * Canlıda tabloya artık yazılmadığı için eskiler gecelik görevde temizlenir.
 */
export async function eskiKayitlariSil(): Promise<void> {
  if (!postgresEnabled()) return;
  await query("delete from piyasa_onbellek where biter < $1", [Date.now() - SAKLAMA_MS]).catch(
    () => undefined,
  );
}

/* ────────────────────────── Vercel Runtime Cache ────────────────────────── */

/** Canlıda mıyız? (Vercel bu değişkeni derlemede ve çalışırken tanımlar.) */
function vercelde(): boolean {
  return process.env.VERCEL === "1";
}

/**
 * Piyasa verisi Postgres'te paylaşılsın mı?
 *
 * Tek sunuculu barındırmada (bkz. `render.yaml`) paylaşacak ikinci örnek yok;
 * bellek önbelleği yeter. `PIYASA_ONBELLEK_VT=kapali` ile veritabanının
 * ücretsiz kotası yalnızca hesaplara kalır.
 */
function postgresOnbellek(): boolean {
  return postgresEnabled() && process.env.PIYASA_ONBELLEK_VT !== "kapali";
}

const vercelOnbellek = () => getCache({ namespace: "piyasa" });

/** Bulunan kayıtlar; `bayat` değilse süresi geçenler elenir. */
async function vercelOku<T>(
  anahtarlar: string[],
  bayat: boolean,
): Promise<Map<string, SharedEntry<T>>> {
  const out = new Map<string, SharedEntry<T>>();
  const simdi = Date.now();
  await Promise.all(
    anahtarlar.map(async (anahtar) => {
      try {
        const kayit = (await vercelOnbellek().get(anahtar)) as SharedEntry<T> | null;
        if (kayit && typeof kayit.biter === "number" && (bayat || kayit.biter > simdi)) {
          out.set(anahtar, kayit);
        }
      } catch {
        // Önbellek okunamazsa kayıt yokmuş gibi devam edilir.
      }
    }),
  );
  return out;
}

async function vercelYaz(anahtar: string, deger: unknown, ttlMs: number): Promise<void> {
  try {
    // Kayıt, tazeliği geçtikten sonra da saklanır (bkz. SAKLAMA_MS); taze olup
    // olmadığına `biter` karar verir. Yer dolarsa Vercel en az kullanılanı atar.
    await vercelOnbellek().set(
      anahtar,
      { deger, biter: Date.now() + ttlMs },
      { ttl: Math.ceil((ttlMs + SAKLAMA_MS) / 1000) },
    );
  } catch {
    // Yazamamak veriyi bozmaz, yalnızca bir sonraki istekte yeniden çekilir.
  }
}

/**
 * Pahalı bir hesabı canlıda `ttlMs` boyunca bütün örnekler arasında paylaşır.
 *
 * Şeffaflık istatistikleri için: sayfa sekiz dilde ayrı ayrı üretiliyor ve her
 * biri gecede bir değişen aynı tabloları baştan okuyordu. Hata saklanmaz.
 */
export async function paylasilanHesap<T>(
  anahtar: string,
  ttlMs: number,
  hesapla: () => Promise<T>,
): Promise<T> {
  if (!vercelde()) return hesapla();
  const kayit = (await vercelOku<T>([anahtar], false)).get(anahtar);
  if (kayit) return kayit.deger;
  const deger = await hesapla();
  await vercelYaz(anahtar, deger, ttlMs);
  return deger;
}

/** Tanı: önbelleğe yazılan değer geri okunabiliyor mu? (bkz. `/api/tani`) */
export async function onbellekDurumu(): Promise<string> {
  if (!vercelde()) return postgresOnbellek() ? "postgres" : "yok";
  const damga = Date.now();
  await vercelYaz("tani", damga, 60_000);
  const okunan = (await vercelOku<number>(["tani"], false)).get("tani")?.deger;
  return okunan === damga ? "ok" : "yazılan değer geri okunamadı";
}

/* ────────────────────────── Ortak arayüz ────────────────────────── */

/** Verilen anahtarların süresi geçmemiş kayıtları. */
export async function paylasilanOku<T>(anahtarlar: string[]): Promise<Map<string, SharedEntry<T>>> {
  if (vercelde()) return vercelOku<T>(anahtarlar, false);
  const out = new Map<string, SharedEntry<T>>();
  if (!postgresOnbellek() || anahtarlar.length === 0) return out;

  try {
    await ensureSchema();
    const satirlar = await query<Satir>(
      "select anahtar, deger, biter from piyasa_onbellek where anahtar = any($1) and biter > $2",
      [anahtarlar, Date.now()],
    );
    for (const satir of satirlar) {
      out.set(satir.anahtar, { deger: satir.deger as T, biter: Number(satir.biter) });
    }
  } catch {
    // Veritabanı erişilemezse önbellek yokmuş gibi devam edilir.
  }
  return out;
}

/**
 * Süresi geçmiş olsa bile kayıtları getirir (son çare).
 *
 * Yalnızca taze veri alınamadığında kullanılır; çağıran, kaydın yaşını
 * kullanıcıya göstermekle yükümlüdür.
 */
export async function paylasilanBayatOku<T>(
  anahtarlar: string[],
): Promise<Map<string, SharedEntry<T>>> {
  if (vercelde()) return vercelOku<T>(anahtarlar, true);
  const out = new Map<string, SharedEntry<T>>();
  if (!postgresOnbellek() || anahtarlar.length === 0) return out;

  try {
    await ensureSchema();
    const satirlar = await query<Satir>(
      "select anahtar, deger, biter from piyasa_onbellek where anahtar = any($1)",
      [anahtarlar],
    );
    for (const satir of satirlar) {
      out.set(satir.anahtar, { deger: satir.deger as T, biter: Number(satir.biter) });
    }
  } catch {
    // Erişilemezse önbellek yokmuş gibi devam edilir.
  }
  return out;
}

/** Tek kaydı yazar (varsa üzerine). */
export async function paylasilanYaz(
  anahtar: string,
  deger: unknown,
  ttlMs: number,
): Promise<void> {
  if (vercelde()) return vercelYaz(anahtar, deger, ttlMs);
  if (!postgresOnbellek()) return;

  try {
    await ensureSchema();
    await query(
      `insert into piyasa_onbellek (anahtar, deger, biter)
       values ($1, $2::jsonb, $3)
       on conflict (anahtar) do update set deger = excluded.deger, biter = excluded.biter`,
      [anahtar, JSON.stringify(deger), Date.now() + ttlMs],
    );
    await temizle();
  } catch {
    // Yazamamak veriyi bozmaz, yalnızca bir sonraki istekte yeniden çekilir.
  }
}
