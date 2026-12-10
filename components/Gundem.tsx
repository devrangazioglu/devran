"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useI18n } from "./I18nProvider";
import Ikon from "./Ikon";
import { gundemdeMi, type Gundem, type GundemCoini, type GundemSirasi } from "@/lib/gundem";
import { formatRelative } from "@/lib/format";

/**
 * "Dünyada gündemde": başka kripto sitelerinde ve borsalarda şu an öne çıkan
 * coinler. Yalnızca bir ilgi göstergesi; analize, skora ya da sinyale hiçbir
 * etkisi yok (bkz. lib/gundem.ts).
 */

/* Aynı sayfadaki bütün kartlar ve rozetler tek isteği paylaşır. */
let paylasilan: { biter: number; soz: Promise<Gundem | null> } | null = null;

function gundemiAl(): Promise<Gundem | null> {
  if (paylasilan && paylasilan.biter > Date.now()) return paylasilan.soz;
  const soz = fetch("/api/gundem")
    .then((y) => (y.ok ? (y.json() as Promise<Gundem>) : null))
    .catch(() => null);
  paylasilan = { biter: Date.now() + 2 * 60_000, soz };
  return soz;
}

export function useGundem(acik = true): Gundem | null | undefined {
  const [gundem, setGundem] = useState<Gundem | null | undefined>(undefined);
  useEffect(() => {
    if (!acik) return;
    let iptal = false;
    void gundemiAl().then((g) => {
      if (!iptal) setGundem(g);
    });
    return () => {
      iptal = true;
    };
  }, [acik]);
  return gundem;
}

function Yerler({ yerler }: { yerler: GundemSirasi[] }) {
  const { t } = useI18n();
  return (
    <span className="gundem-yerler">
      {yerler.map((y) => (
        <span key={y.kaynak} className="gundem-yer" title={t(`gundem.src.${y.kaynak}` as "gundem.title")}>
          {t(`gundem.kisa.${y.kaynak}` as "gundem.title")} <b>#{y.sira}</b>
        </span>
      ))}
    </span>
  );
}

function CoinSatiri({ coin, yolOneki }: { coin: GundemCoini; yolOneki: string }) {
  const { t } = useI18n();
  const ic = (
    <>
      <span className="gundem-sembol mono">{coin.sembol}</span>
      <span className="gundem-sayi dim">{t("gundem.places", { n: coin.yerler.length })}</span>
      <Yerler yerler={coin.yerler} />
    </>
  );
  return coin.analiz ? (
    <Link href={`${yolOneki}${encodeURIComponent(coin.analiz)}`} className="gundem-satir">
      {ic}
    </Link>
  ) : (
    <div className="gundem-satir">{ic}</div>
  );
}

/**
 * Gündem listesi kartı.
 * `yolOneki`: coin adına tıklanınca açılacak analiz sayfasının başı,
 * ör. "/varlik/kripto/" (üye) ya da "/analiz/kripto/" (herkese açık).
 */
export function GundemKarti({ yolOneki, adet = 10 }: { yolOneki: string; adet?: number }) {
  const { t, intl } = useI18n();
  const gundem = useGundem();

  if (gundem === undefined) {
    return (
      <div className="card gundem-karti">
        <div className="card-title ikonlu-baslik">
          <Ikon ad="ates" boyut={18} /> {t("gundem.title")}
        </div>
        <div className="skeleton" style={{ height: 120 }} />
      </div>
    );
  }

  const coinler = gundem?.coinler.slice(0, adet) ?? [];

  return (
    <div className="card gundem-karti">
      <div className="card-title">
        <span className="ikonlu-baslik">
          <Ikon ad="ates" boyut={18} /> {t("gundem.title")}
        </span>
        {gundem && coinler.length > 0 && (
          <span className="dim" style={{ fontSize: 12, fontWeight: 400 }}>
            {formatRelative(gundem.zaman, intl)}
          </span>
        )}
      </div>
      <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
        {t("gundem.sub")}
      </p>

      {coinler.length === 0 ? (
        <p className="muted" style={{ fontSize: 14 }}>
          {t("gundem.empty")}
        </p>
      ) : (
        <>
          <div className="gundem-liste">
            {coinler.map((c) => (
              <CoinSatiri key={c.sembol} coin={c} yolOneki={yolOneki} />
            ))}
          </div>

          <details className="ayrinti" style={{ marginTop: 12 }}>
            <summary>
              <span>{t("gundem.lists")}</span>
            </summary>
            <div className="gundem-kaynaklar">
              {gundem!.listeler
                .filter((l) => l.semboller.length > 0)
                .map((l) => (
                  <div key={l.kaynak} className="gundem-kaynak">
                    <div className="dim" style={{ fontSize: 12, marginBottom: 4 }}>
                      {t(`gundem.src.${l.kaynak}` as "gundem.title")}
                    </div>
                    <div className="gundem-kaynak-liste mono">
                      {l.semboller.map((s, i) => (
                        <span key={s}>
                          <span className="dim">{i + 1}.</span> {s}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          </details>
        </>
      )}

      <p className="dim" style={{ fontSize: 12, marginTop: 12, marginBottom: 0 }}>
        {t("gundem.note")}
      </p>
    </div>
  );
}

/** Varlık sayfası: bu coin başka sitelerde de öne çıkıyorsa nerede. */
export function GundemRozeti({ sembol }: { sembol: string }) {
  const { t } = useI18n();
  const gundem = useGundem();
  const yerler = gundemdeMi(gundem, sembol);
  if (yerler.length === 0) return null;
  return (
    <div className="gundem-rozeti">
      <span className="gundem-rozeti-baslik">
        <Ikon ad="ates" boyut={15} /> {t("gundem.assetTitle")}
      </span>
      <Yerler yerler={yerler} />
      <span className="dim gundem-rozeti-not">{t("gundem.assetNote")}</span>
    </div>
  );
}

/** Sinyal satırlarında küçük işaret: kaç listede gündemde. */
export function GundemIsareti({ gundem, sembol }: { gundem: Gundem | null | undefined; sembol: string }) {
  const { t } = useI18n();
  const yerler = gundemdeMi(gundem, sembol);
  if (yerler.length === 0) return null;
  const aciklama = yerler
    .map((y) => `${t(`gundem.src.${y.kaynak}` as "gundem.title")} #${y.sira}`)
    .join(" · ");
  return (
    <span className="gundem-isareti" title={aciklama} aria-label={`${t("gundem.badge")}: ${aciklama}`}>
      <Ikon ad="ates" boyut={12} /> {yerler.length}
    </span>
  );
}
