"use client";

import { useI18n } from "@/components/I18nProvider";

/**
 * Sunucu hatası ekranı (`error.tsx` dosyaları kullanır).
 *
 * Next'in varsayılanı beyaz zeminde İngilizce "Application error" yazısıydı;
 * veritabanı yanıt vermediğinde kullanıcı siteyi bozuk sanıyordu.
 */
export default function HataEkrani({ kod }: { kod?: string }) {
  const { t } = useI18n();
  return (
    <div className="auth-wrap">
      <div className="auth-card" style={{ textAlign: "center" }} role="alert">
        <h1>{t("hata.title")}</h1>
        <p className="sub">{t("hata.text")}</p>
        {/* Tam yenileme: sunucu bileşenleri baştan istenir. */}
        <button
          type="button"
          className="btn btn-primary"
          style={{ marginTop: 12 }}
          onClick={() => window.location.reload()}
        >
          {t("hata.retry")}
        </button>
        <p style={{ marginTop: 14 }}>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" style={{ color: "var(--accent)" }}>
            {t("hata.home")}
          </a>
        </p>
        {kod && <p className="mono dim" style={{ fontSize: 12, marginTop: 14 }}>{kod}</p>}
      </div>
    </div>
  );
}
