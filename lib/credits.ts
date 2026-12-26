/**
 * Kredi defteri.
 *
 * Her kullanıcının planına bağlı aylık bir analiz kredisi var; bir varlığı
 * analiz etmek bir kredi düşürür. Bu dosya üç işi yapar:
 *
 *   1. **Dönem yenileme.** Krediler ayda bir sıfırlanır. Yenileme, ayrı bir
 *      zamanlanmış görev yerine kullanıcıya her dokunuşta yapılır: kullanıcı
 *      ayda bir kez bile girse doğru krediyle karşılaşır, uygulamanın da
 *      arka planda çalışan bir parçası olmaz.
 *   2. **Harcama.** Aynı varlık + aynı periyot kısa süre içinde yeniden
 *      açılırsa ücret alınmaz (bkz. `TEKRAR_UCRETSIZ_MS`); sayfa yenilemek
 *      ya da geri gelmek kredi yakmamalı.
 *   3. **İade.** Analiz veri hatasıyla düşerse kredi geri verilir; kullanıcı
 *      göremediği bir analize ödeme yapmaz.
 *
 * Sayaç kullanıcı kaydının içinde tutulur ve `store().update` ile değişir;
 * Postgres tarafında bu `select … for update` içinde çalıştığı için aynı anda
 * gelen iki istek birbirinin harcamasını ezmez.
 */

import {
  ANALIZ_KREDISI,
  DONEM_MS,
  EN_UST_PLAN,
  plan,
  planUcreti,
  TEKRAR_UCRETSIZ_MS,
  type Faturalama,
  type Plan,
  type PlanId,
} from "./plans";
import { yoneticiMi } from "./admin";
import { APPLE_URUNLERI, islemEtkin, type AppleIslem } from "./apple-iap";
import { store } from "./users";
import {
  davetKodu,
  normalizeSubscription,
  UserStoreError,
  type Subscription,
  type User,
} from "./users-shared";

/** Ücretsiz tekrar penceresinde tutulacak en fazla kayıt. */
const EN_FAZLA_ANAHTAR = 120;

export type KrediDurumu = {
  /** Etkin plan (yöneticide en üst plan). */
  plan: Plan;
  /** Ödenen (kayıtlı) plan. */
  kayitliPlan: PlanId;
  /** Devreden ek kredi (kalan'ın içinde). */
  bonus: number;
  /** Yönetici hesabı: kredi harcamaz, en üst planın sınırlarına sahiptir. */
  yonetici: boolean;
  /** Aylık mı yıllık mı ödeniyor. */
  faturalama: Faturalama;
  /** Dönem başına düşen kredi + ek kredi. */
  toplam: number;
  harcanan: number;
  kalan: number;
  /** Dönemin başlangıcı ve bitişi (ms). */
  donemBasi: number;
  donemSonu: number;
};

/** Arayüze gönderilen kısa özet (API yanıtlarının `kredi` alanı). */
export type KrediOzeti = {
  plan: PlanId;
  planAd: string;
  faturalama: Faturalama;
  /** Seçilen döneme göre ödenen tutar (USD). */
  ucret: number;
  kalan: number;
  toplam: number;
  /** Kredinin yenileneceği an (ms). */
  donemSonu: number;
  /** Yönetici: kalan kredi sınırsız gösterilir. */
  yonetici: boolean;
};

export function krediOzeti(durum: KrediDurumu | null): KrediOzeti | null {
  if (!durum) return null;
  return {
    plan: durum.plan.id,
    planAd: durum.plan.ad,
    faturalama: durum.faturalama,
    ucret: planUcreti(durum.plan, durum.faturalama),
    kalan: durum.kalan,
    toplam: durum.toplam,
    donemSonu: durum.donemSonu,
    yonetici: durum.yonetici,
  };
}

/**
 * `durum: null`, defterin tutulamadığı anlamına gelir (kullanıcı kaydı yok ya
 * da depo yazılamıyor). Bu durumda **kısıtlama uygulanmaz**: altyapı sorunu
 * yüzünden kimse ödediği hizmeti kaybetmemeli.
 */
export type HarcamaSonucu =
  | {
      ok: true;
      ucretsiz: boolean;
      /** Bu istekte gerçekten düşülen kredi (iade bu kadar yapılır). */
      odenen: number;
      durum: KrediDurumu | null;
    }
  | { ok: false; sebep: "yetersiz"; durum: KrediDurumu };

/**
 * Bir analizin başka bir analizle ilişkisi.
 *
 * Pro analiz, aynı varlık + periyodun basit görünümünü de kapsar: Pro'yu
 * açan kullanıcı sonra basite dönerse yeniden ödemez (`kapsadigi`). Tersi
 * için mahsup: önce basit açıldıysa Pro'da yalnızca aradaki fark alınır.
 */
export type HarcamaSecenekleri = {
  /** Ödeme yapılınca bu anahtarlar da ödenmiş sayılır (aynı pencereyle). */
  kapsadigi?: string[];
  /** Bu anahtar pencere içinde ödenmişse, ücretten `tutar` düşülür. */
  mahsup?: { anahtar: string; tutar: number };
};

/* ────────────────────── Davet ────────────────────── */

/** Davet kodunu kayıt anına kadar taşıyan çerez (bkz. middleware.ts). */
export const DAVET_CEREZI = "davet";

/** Davet eden ve davet edilenin kazandığı ek kredi. */
export const DAVET_ODULU = 50;
export const DAVETLI_ODULU = 25;
/** Bir hesabın davetle ödül kazanabileceği en fazla kişi (sahte hesap sınırı). */
export const DAVET_SINIRI = 20;

/* ────────────────────── Dönem ────────────────────── */

/**
 * Dönemi bugüne taşır.
 *
 * Aradan birden çok dönem geçmiş olabilir (kullanıcı üç ay uğramadıysa);
 * bu yüzden tek tek ilerlemek yerine kaç dönem geçtiği hesaplanır. Dönem
 * başlangıcı korunur: kullanıcı ayın 7'sinde katıldıysa kredisi hep ayın
 * 7'sinde yenilenir.
 */
export function donemiTazele(abonelik: Subscription, now = Date.now()): Subscription {
  // App Store aboneliği bitti ve yenilenmedi: plan ücretsize döner. Yenileme
  // bildirimi gecikebileceği için kısa bir ek süre tanınır.
  if (abonelik.apple && now > abonelik.apple.bitis + APPLE_EK_SURE_MS) {
    const { apple: _biten, ...kalan } = abonelik;
    abonelik = { ...kalan, plan: "ucretsiz", faturalama: "aylik" };
  }
  const gecen = Math.floor((now - abonelik.donemBasi) / DONEM_MS);
  if (gecen <= 0) return budaAnahtarlar(abonelik, now);

  return {
    ...abonelik,
    donemBasi: abonelik.donemBasi + gecen * DONEM_MS,
    harcanan: 0,
    sonAnalizler: {},
  };
}

/** Ücretsiz tekrar penceresi geçmiş kayıtları atar; defter şişmesin. */
function budaAnahtarlar(abonelik: Subscription, now: number): Subscription {
  const taze = Object.entries(abonelik.sonAnalizler)
    .filter(([, at]) => now - at < TEKRAR_UCRETSIZ_MS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, EN_FAZLA_ANAHTAR);

  if (taze.length === Object.keys(abonelik.sonAnalizler).length) return abonelik;
  return { ...abonelik, sonAnalizler: Object.fromEntries(taze) };
}

/** App Store aboneliğinin bitişinden sonra planın korunduğu süre. */
export const APPLE_EK_SURE_MS = 3 * 24 * 60 * 60_000;

/** Yöneticiye gösterilen "sınırsız" kredi (JSON'da Infinity taşınamıyor). */
export const YONETICI_KREDISI = 999_999;

export function durumOlustur(
  abonelik: Subscription,
  now = Date.now(),
  yonetici = false,
): KrediDurumu {
  if (yonetici) {
    const ust = plan(EN_UST_PLAN);
    return {
      plan: ust,
      kayitliPlan: abonelik.plan,
      bonus: abonelik.bonus,
      yonetici: true,
      faturalama: abonelik.faturalama,
      toplam: YONETICI_KREDISI,
      harcanan: 0,
      kalan: YONETICI_KREDISI,
      donemBasi: abonelik.donemBasi,
      donemSonu: abonelik.donemBasi + DONEM_MS,
    };
  }
  const secili = plan(abonelik.plan);
  return {
    yonetici: false,
    plan: secili,
    kayitliPlan: abonelik.plan,
    bonus: abonelik.bonus,
    faturalama: abonelik.faturalama,
    toplam: secili.aylikKredi + abonelik.bonus,
    harcanan: abonelik.harcanan,
    kalan: Math.max(secili.aylikKredi - abonelik.harcanan, 0) + abonelik.bonus,
    donemBasi: abonelik.donemBasi,
    donemSonu: abonelik.donemBasi + DONEM_MS,
  };
}

/** Kullanıcı kaydından, dönem yenilemesi uygulanmış durum. */
export function kullanicidanDurum(user: User, now = Date.now()): KrediDurumu {
  return durumOlustur(
    donemiTazele(normalizeSubscription(user.abonelik, now), now),
    now,
    yoneticiMi(user.email),
  );
}

/* ────────────────────── Okuma ────────────────────── */

/**
 * Kullanıcının kredi durumu. Dönem geçmişse yenilenmiş hâli **yazılır**;
 * böylece kullanıcı panelde gördüğü kalanla analizde karşılaştığı kalanın
 * aynı olduğuna güvenebilir.
 */
export async function abonelikDurumu(email: string): Promise<KrediDurumu | null> {
  let durum: KrediDurumu | null = null;
  try {
    await store().update(email, (user) => {
      const now = Date.now();
      user.abonelik = donemiTazele(normalizeSubscription(user.abonelik, now), now);
      durum = durumOlustur(user.abonelik, now, yoneticiMi(user.email));
    });
  } catch (error) {
    console.error("Kredi durumu okunamadı:", error);
    return null;
  }
  return durum;
}

/* ────────────────────── Harcama ────────────────────── */

/**
 * Bir analiz için kredi düşer.
 *
 * `anahtar` aynı analizi tanımlar ("kripto:BTCUSDT:4h"). Aynı anahtar
 * `TEKRAR_UCRETSIZ_MS` içinde yeniden gelirse ücret alınmaz ve pencere
 * uzatılmaz — pencere ilk **ödenen** andan başlar.
 */
export async function krediHarca(
  email: string,
  anahtar: string,
  maliyet: number = ANALIZ_KREDISI,
  secenekler: HarcamaSecenekleri = {},
): Promise<HarcamaSonucu> {
  // Kullanıcı kaydı bulunamazsa defter tutulamaz; istek geçer.
  let sonuc: HarcamaSonucu = { ok: true, ucretsiz: true, odenen: 0, durum: null };

  try {
    await store().update(email, (user) => {
      const now = Date.now();
      const abonelik = donemiTazele(normalizeSubscription(user.abonelik, now), now);
      const oncekiOdeme = abonelik.sonAnalizler[anahtar];
      const yonetici = yoneticiMi(user.email);
      if (yonetici) {
        // Yönetici kredi harcamaz.
        user.abonelik = abonelik;
        sonuc = { ok: true, ucretsiz: true, odenen: 0, durum: durumOlustur(abonelik, now, true) };
        return;
      }
      const tazeMi = (at: number | undefined) => at !== undefined && now - at < TEKRAR_UCRETSIZ_MS;
      const ucretsiz = tazeMi(oncekiOdeme);
      let odenen = 0;

      if (!ucretsiz) {
        const { mahsup } = secenekler;
        const tutar =
          mahsup && tazeMi(abonelik.sonAnalizler[mahsup.anahtar])
            ? Math.max(maliyet - mahsup.tutar, 0)
            : maliyet;
        const hak = plan(abonelik.plan).aylikKredi;
        if (abonelik.harcanan + tutar <= hak) {
          abonelik.harcanan += tutar;
        } else if (abonelik.bonus >= tutar) {
          // Aylık hak bitti; devreden ek krediden düşülür.
          abonelik.bonus -= tutar;
        } else {
          // Dönem yenilemesi yine de kaydedilir; yalnızca harcama yapılmaz.
          user.abonelik = abonelik;
          sonuc = { ok: false, sebep: "yetersiz", durum: durumOlustur(abonelik, now) };
          return;
        }
        odenen = tutar;
        const kapsanan = Object.fromEntries((secenekler.kapsadigi ?? []).map((k) => [k, now]));
        abonelik.sonAnalizler = { ...abonelik.sonAnalizler, ...kapsanan, [anahtar]: now };
      }

      user.abonelik = abonelik;
      sonuc = { ok: true, ucretsiz, odenen, durum: durumOlustur(abonelik, now) };
    });
  } catch (error) {
    // Depo yazılamıyorsa (yerel dosya deposu, salt okunur disk) kredi
    // sayılamaz. Kullanıcıyı cezalandırmak yerine isteği geçiririz.
    console.error("Kredi düşülemedi:", error);
    return { ok: true, ucretsiz: true, odenen: 0, durum: null };
  }

  return sonuc;
}

/**
 * Harcanan krediyi geri verir.
 *
 * Yalnızca gerçekten ücret alınmış bir istek başarısız olduğunda çağrılmalı
 * (`ok && !ucretsiz`); ücretsiz tekrar için çağrılırsa kullanıcının o dönemki
 * penceresi boşuna silinir.
 */
export async function krediIade(
  email: string,
  anahtar: string,
  maliyet: number = ANALIZ_KREDISI,
): Promise<void> {
  try {
    await store().update(email, (user) => {
      const abonelik = normalizeSubscription(user.abonelik);
      const { [anahtar]: _silinen, ...kalanlar } = abonelik.sonAnalizler;
      // Aylık hak doluysa harcama büyük olasılıkla ek krediden yapılmıştı;
      // iade oraya döner. (Son aylık kredi harcanmışsa da ek krediye dönmesi
      // kullanıcı lehine: ek kredi ay sonunda silinmez.)
      const hak = plan(abonelik.plan).aylikKredi;
      const sayactan = abonelik.harcanan >= maliyet && abonelik.harcanan < hak;
      user.abonelik = {
        ...abonelik,
        harcanan: sayactan ? abonelik.harcanan - maliyet : abonelik.harcanan,
        bonus: sayactan ? abonelik.bonus : abonelik.bonus + maliyet,
        sonAnalizler: kalanlar,
      };
    });
  } catch (error) {
    console.error("Kredi iadesi yazılamadı:", error);
  }
}

/* ────────────────────── Plan değişimi ────────────────────── */

/**
 * Planı değiştirir ve krediyi yeni dönemle sıfırdan başlatır.
 *
 * Ödeme sağlayıcısı bağlandığında çağıracak yer burasıdır (ödeme onayı →
 * `planDegistir`). Yükseltmede dönem baştan başlar: kullanıcı parasını
 * verdiği anda tam krediyle başlamalı, ayın kalanıyla değil.
 */
export async function planDegistir(
  email: string,
  yeni: PlanId,
  faturalama: Faturalama = "aylik",
): Promise<KrediDurumu> {
  let durum: KrediDurumu | null = null;
  await store().update(email, (user) => {
    const onceki = normalizeSubscription(user.abonelik);
    user.abonelik = {
      // Ek kredi ve davet geçmişi plan değişiminde korunur.
      ...onceki,
      plan: yeni,
      faturalama,
      donemBasi: Date.now(),
      harcanan: 0,
      sonAnalizler: {},
    };
    durum = durumOlustur(user.abonelik);
  });
  // Burada hata yutulmaz: plan değişimi kullanıcının açıkça istediği bir işlem,
  // sessizce başarısız olursa "değişti" sanır.
  if (!durum) throw new UserStoreError("Kullanıcı kaydı bulunamadı.");
  return durum;
}

/* ────────────────────── App Store aboneliği ────────────────────── */

/**
 * Doğrulanmış bir App Store işlemini hesaba işler.
 *
 *   • Etkin abonelik: plan ve faturalama üründen gelir. Yeni abonelik ya da
 *     plan değişimi krediyi baştan başlatır; aynı aboneliğin yenilemesi
 *     yalnızca bitişi uzatır (kredi zaten ayda bir yenileniyor).
 *   • Biten ya da iade edilen abonelik (`iptal`): kayıtlı abonelik bu işleme
 *     aitse plan ücretsize döner. Başka bir abonelikle ilgisi yoksa dokunulmaz.
 *
 * İşlemin imzası ve bu uygulamaya ait olduğu çağıran tarafta doğrulanmış olmalı.
 */
export async function appleAboneligiIsle(
  email: string,
  islem: AppleIslem,
  { iptal = false, now = Date.now() }: { iptal?: boolean; now?: number } = {},
): Promise<KrediDurumu | null> {
  const urun = APPLE_URUNLERI[islem.productId];
  if (!urun) return null;
  let durum: KrediDurumu | null = null;

  await store().update(email, (user) => {
    const ab = donemiTazele(normalizeSubscription(user.abonelik, now), now);
    const ayniAbonelik = ab.apple?.orijinal === islem.originalTransactionId;

    if (iptal || !islemEtkin(islem, now)) {
      if (ayniAbonelik) {
        const { apple: _biten, ...kalan } = ab;
        user.abonelik = { ...kalan, plan: "ucretsiz", faturalama: "aylik" };
      } else {
        user.abonelik = ab;
      }
    } else {
      // Yenileme: aynı abonelik, aynı plan. Yükseltme ya da yeni abonelik:
      // kullanıcı ödediği anda tam krediyle başlar.
      const yenileme = ayniAbonelik && ab.plan === urun.plan;
      user.abonelik = {
        ...ab,
        plan: urun.plan,
        faturalama: urun.faturalama,
        ...(yenileme ? {} : { donemBasi: now, harcanan: 0, sonAnalizler: {} }),
        apple: {
          orijinal: islem.originalTransactionId,
          urun: islem.productId,
          bitis: islem.expiresDate ?? now,
          ortam: islem.environment ?? "Production",
        },
      };
    }
    durum = durumOlustur(user.abonelik as Subscription, now, yoneticiMi(user.email));
  });
  return durum;
}

/* ────────────────────── Davet ödülü ────────────────────── */

/**
 * Davetle gelen yeni hesabı ödüllendirir: davet edene ve davetliye ek kredi.
 *
 * Kendi kendini davet etmek, ikinci kez davetli sayılmak ve sınırı aşan
 * davetler ödül getirmez. Hata kaydı engellemez; davet bir jest, kaydın
 * parçası değil.
 */
export async function davetOdulu(yeniEmail: string, kod: string): Promise<boolean> {
  try {
    const davetEden = await store().findByDavetKodu(kod);
    const yeni = await store().findByEmail(yeniEmail);
    if (!davetEden || !yeni || davetEden.id === yeni.id) return false;
    if (normalizeSubscription(yeni.abonelik).davetEden) return false;

    let odullendi = false;
    await store().update(davetEden.email, (user) => {
      const ab = normalizeSubscription(user.abonelik);
      if (ab.davetSayisi >= DAVET_SINIRI) return;
      user.abonelik = { ...ab, bonus: ab.bonus + DAVET_ODULU, davetSayisi: ab.davetSayisi + 1 };
      odullendi = true;
    });
    if (!odullendi) return false;

    await store().update(yeniEmail, (user) => {
      const ab = normalizeSubscription(user.abonelik);
      user.abonelik = { ...ab, bonus: ab.bonus + DAVETLI_ODULU, davetEden: davetEden.id };
    });
    return true;
  } catch (error) {
    console.error("Davet ödülü yazılamadı:", error);
    return false;
  }
}

/**
 * Yeni hesaba hoş geldin: (varsa) davet ödülü. Hoş geldin kredisi ayrıca
 * gerekmez; kaydın ilk okunuşunda verilir (bkz. normalizeSubscription).
 * Kayıt (e-posta) ve ilk Google/Apple girişinde çağrılır.
 */
export async function yeniHesapKarsila(email: string, davet?: string | null): Promise<void> {
  if (davet) await davetOdulu(email, davet);
}

/** Kullanıcının davet bağlantısı için kod ve şimdiye kadarki davet sayısı. */
export function davetBilgisi(user: User): { kod: string; sayi: number; sinir: number; odul: number } {
  return {
    kod: davetKodu(user.id),
    sayi: normalizeSubscription(user.abonelik).davetSayisi,
    sinir: DAVET_SINIRI,
    odul: DAVET_ODULU,
  };
}
