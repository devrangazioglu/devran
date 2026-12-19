"use client";

/** Varlık sayfasındaki "Haberler" sekmesi (bkz. app/api/haberler). */

import { useEffect, useState } from "react";

import { useI18n } from "./I18nProvider";
import Ikon from "./Ikon";
import type { HaberListesi } from "@/lib/haberler";
import { formatRelative } from "@/lib/format";

export default function VarlikHaberleri({ id }: { id: string }) {
  const { t, intl } = useI18n();
  const [liste, setListe] = useState<HaberListesi | null>(null);
  const [hata, setHata] = useState(false);
  const [yukleniyor, setYukleniyor] = useState(true);

  useEffect(() => {
    let iptal = false;
    setYukleniyor(true);
    setHata(false);
    fetch(`/api/haberler?id=${encodeURIComponent(id)}`)
      .then(async (yanit) => {
        if (!yanit.ok) throw new Error(String(yanit.status));
        const veri = (await yanit.json()) as HaberListesi;
        if (!iptal) setListe(veri);
      })
      .catch(() => !iptal && setHata(true))
      .finally(() => !iptal && setYukleniyor(false));
    return () => {
      iptal = true;
    };
  }, [id]);

  if (yukleniyor) {
    return (
      <div className="stack">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton" style={{ height: 74 }} />
        ))}
      </div>
    );
  }

  if (hata || !liste) return <div className="notice notice-error">{t("news.error")}</div>;
  if (liste.haberler.length === 0) return <div className="card compact muted">{t("news.empty")}</div>;

  return (
    <section>
      <ul className="haber-listesi">
        {liste.haberler.map((h) => (
          <li key={h.link}>
            <a href={h.link} target="_blank" rel="noopener noreferrer nofollow" className="haber">
              <span className="haber-baslik">{h.baslik}</span>
              <span className="haber-alt dim">
                <b>{h.kaynak}</b>
                {h.zaman > 0 && <> · {formatRelative(h.zaman, intl)}</>}
                <Ikon ad="ok" boyut={12} />
              </span>
            </a>
          </li>
        ))}
      </ul>
      <p className="dim" style={{ fontSize: 12.5, marginTop: 12 }}>
        {t("news.note", { kaynak: liste.kaynak === "bing" ? "Bing News" : "Google News" })}
      </p>
    </section>
  );
}
