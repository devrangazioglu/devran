"use client";

/**
 * Uygulama içi abonelik (App Store).
 *
 * Yalnızca mobil uygulamanın StoreKit eklentisini taşıyan sürümünde görünür
 * (`window.Capacitor.Plugins.Abonelik`, bkz. mobil/ios/App/App/AbonelikPlugin.swift).
 * Eklentisi olmayan eski sürümlerde ve web'de hiçbir şey çizmez; oralarda
 * ücretli plan gösterilmez (App Store 3.1.1, bkz. lib/uygulama.ts).
 *
 * Fiyatlar App Store'dan gelir (kullanıcının ülkesinin para birimiyle);
 * satın alma kaydı sunucuda doğrulanır (app/api/apple/dogrula).
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { useI18n } from "./I18nProvider";
import { urunKimligi } from "@/lib/apple-urunler";
import { PLANS, UCRETLI_PLAN_IDS, YILLIK_BEDAVA_AY, type Faturalama, type PlanId } from "@/lib/plans";

type Urun = { kimlik: string; ad: string; fiyat: string; donem: string };

type AbonelikEklentisi = {
  urunler(o: { kimlikler: string[] }): Promise<{ urunler: Urun[] }>;
  satinAl(o: { kimlik: string; hesap: string }): Promise<{ durum: string; jws?: string }>;
  geriYukle(): Promise<{ jwsler: string[] }>;
  yonet(): Promise<void>;
};

function eklenti(): AbonelikEklentisi | null {
  if (typeof window === "undefined") return null;
  const cap = (window as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } }).Capacitor;
  const e = cap?.Plugins?.Abonelik as AbonelikEklentisi | undefined;
  return e && typeof e.satinAl === "function" ? e : null;
}

const TUM_KIMLIKLER = UCRETLI_PLAN_IDS.flatMap((id) =>
  (["aylik", "yillik"] as Faturalama[]).map((f) => urunKimligi(id, f)).filter((k): k is string => Boolean(k)),
);

async function sunucuyaGonder(jwsler: string[]): Promise<{ ok: boolean; hata?: string; etkin?: boolean }> {
  const yanit = await fetch("/api/apple/dogrula", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jws: jwsler }),
  }).catch(() => null);
  const govde = (await yanit?.json().catch(() => null)) as { error?: string; etkin?: boolean } | null;
  if (!yanit?.ok) return { ok: false, hata: govde?.error };
  return { ok: true, etkin: govde?.etkin };
}

export default function AppleAbonelik({
  hesap,
  mevcutPlan,
  mevcutUrun,
}: {
  /** Kullanıcı kimliği: satın alma bu hesaba bağlanır. */
  hesap: string;
  mevcutPlan: PlanId;
  /** Etkin App Store ürünü (varsa). */
  mevcutUrun: string | null;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [hazir, setHazir] = useState(false);
  const [urunler, setUrunler] = useState<Record<string, Urun>>({});
  const [faturalama, setFaturalama] = useState<Faturalama>("aylik");
  const [bekleyen, setBekleyen] = useState<string | null>(null);
  const [mesaj, setMesaj] = useState<{ tur: "ok" | "hata"; metin: string } | null>(null);

  useEffect(() => {
    const e = eklenti();
    if (!e) return;
    setHazir(true);
    e.urunler({ kimlikler: TUM_KIMLIKLER })
      .then(({ urunler: liste }) => setUrunler(Object.fromEntries(liste.map((u) => [u.kimlik, u]))))
      .catch(() => setMesaj({ tur: "hata", metin: t("iap.loadError") }));
  }, [t]);

  const satinAl = useCallback(
    async (kimlik: string) => {
      const e = eklenti();
      if (!e) return;
      setBekleyen(kimlik);
      setMesaj(null);
      try {
        const sonuc = await e.satinAl({ kimlik, hesap });
        if (sonuc.durum === "tamam" && sonuc.jws) {
          const gonderim = await sunucuyaGonder([sonuc.jws]);
          if (gonderim.ok) {
            setMesaj({ tur: "ok", metin: t("iap.success") });
            router.refresh();
          } else {
            setMesaj({ tur: "hata", metin: gonderim.hata ?? t("iap.verifyError") });
          }
        } else if (sonuc.durum === "bekliyor") {
          setMesaj({ tur: "ok", metin: t("iap.pending") });
        }
        // "iptal": kullanıcı vazgeçti, mesaj gerekmez.
      } catch {
        setMesaj({ tur: "hata", metin: t("iap.purchaseError") });
      } finally {
        setBekleyen(null);
      }
    },
    [hesap, router, t],
  );

  const geriYukle = useCallback(async () => {
    const e = eklenti();
    if (!e) return;
    setBekleyen("geri-yukle");
    setMesaj(null);
    try {
      const { jwsler } = await e.geriYukle();
      if (!jwsler.length) {
        setMesaj({ tur: "hata", metin: t("iap.nothingToRestore") });
        return;
      }
      const gonderim = await sunucuyaGonder(jwsler);
      if (gonderim.ok && gonderim.etkin) {
        setMesaj({ tur: "ok", metin: t("iap.restored") });
        router.refresh();
      } else {
        setMesaj({ tur: "hata", metin: gonderim.hata ?? t("iap.nothingToRestore") });
      }
    } catch {
      setMesaj({ tur: "hata", metin: t("iap.purchaseError") });
    } finally {
      setBekleyen(null);
    }
  }, [router, t]);

  const yonet = useCallback(async () => {
    await eklenti()?.yonet().catch(() => {
      window.location.href = "https://apps.apple.com/account/subscriptions";
    });
  }, []);

  if (!hazir) return null;

  return (
    <section className="apple-abonelik" style={{ marginTop: 22 }}>
      <div className="card-title" style={{ marginBottom: 6 }}>
        {t("iap.title")}
      </div>
      <p className="muted" style={{ fontSize: 14, marginTop: 0 }}>
        {t("iap.sub")}
      </p>

      <div className="fatura-anahtari">
        <div className="segmented">
          <button className={faturalama === "aylik" ? "active" : ""} onClick={() => setFaturalama("aylik")}>
            {t("plans.monthly")}
          </button>
          <button className={faturalama === "yillik" ? "active" : ""} onClick={() => setFaturalama("yillik")}>
            {t("plans.yearly")}
          </button>
        </div>
        <span className="fatura-rozet">{t("plans.yearlySave", { count: YILLIK_BEDAVA_AY })}</span>
      </div>

      {mesaj && <div className={mesaj.tur === "ok" ? "notice" : "notice notice-error"}>{mesaj.metin}</div>}

      <div className="plan-grid">
        {UCRETLI_PLAN_IDS.map((id) => {
          const plan = PLANS[id];
          const kimlik = urunKimligi(id, faturalama)!;
          const urun = urunler[kimlik];
          const secili = mevcutUrun === kimlik;
          const oneCikan = id === "premium";
          return (
            <div key={id} className={`plan-card${oneCikan ? " plan-card-featured" : ""}`}>
              {oneCikan && <span className="plan-tag">{t("plans.popular")}</span>}
              <h3>{t(`plan.${id}` as "plan.basic")}</h3>
              <p className="plan-price">
                <b>{urun?.fiyat ?? "…"}</b>
                <span>{faturalama === "yillik" ? t("plans.perYear") : t("plans.perMonth")}</span>
              </p>
              <ul className="plan-list">
                <li>
                  <b>{plan.aylikKredi}</b> {t("plans.creditLine")}
                </li>
                <li>{t("plans.scanLine", { count: plan.taramaSiniri })}</li>
                <li>{t("plans.watchLine", { count: plan.takipSiniri })}</li>
                {plan.vurgu && <li>{t(plan.vurgu as "plan.vurgu.oncelik")}</li>}
              </ul>
              {secili ? (
                <span className="btn btn-ghost btn-block plan-current" aria-disabled>
                  {t("plans.current")}
                </span>
              ) : (
                <button
                  className={`btn btn-block ${oneCikan ? "btn-primary" : "btn-ghost"}`}
                  disabled={bekleyen !== null || !urun}
                  onClick={() => void satinAl(kimlik)}
                >
                  {bekleyen === kimlik && <span className="spinner" />}
                  {t("iap.subscribe")}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="hesap-islemleri" style={{ marginTop: 16 }}>
        <button className="btn btn-ghost btn-sm" disabled={bekleyen !== null} onClick={() => void geriYukle()}>
          {bekleyen === "geri-yukle" && <span className="spinner" />}
          {t("iap.restore")}
        </button>
        {mevcutUrun && (
          <button className="btn btn-ghost btn-sm" onClick={() => void yonet()}>
            {t("iap.manage")}
          </button>
        )}
      </div>

      {/* App Store 3.1.2: yenileme koşulları ve yasal bağlantılar satın alma ekranında. */}
      <p className="dim" style={{ fontSize: 12, marginTop: 14, lineHeight: 1.6 }}>
        {t("iap.terms")}{" "}
        <Link href="/kosullar">{t("iap.termsLink")}</Link> · <Link href="/gizlilik">{t("iap.privacyLink")}</Link>
      </p>
    </section>
  );
}
