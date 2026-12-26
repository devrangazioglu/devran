"use client";

/**
 * Piyasa sayfasındaki fiyat tablosu: süzme ve sıralama.
 *
 * Sunucuda da çizilir (arama motoru tabloyu ve bağlantıları görür); süzme
 * ve sıralama yalnızca tarayıcıda çalışır, sunucuya istek atmaz.
 *
 * Varlık adı herkese açık özet sayfasına (`/analiz/…`) gider: giriş yapmamış
 * ziyaretçi de skoru görür, arama motoru da sayfayı dizine alabilir. "Analiz
 * et" düğmesi ayrıntılı (üye) analize gider.
 */

import Link from "next/link";
import { useMemo, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import { AssetAvatar, Change } from "@/components/ui";
import { formatCompact, formatPrice } from "@/lib/format";
import { foldText, type Quote } from "@/lib/markets/types";

type Alan = "hacim" | "degisim" | "ad" | "fiyat";

function CanliIsaret({ etiket }: { etiket: string }) {
  return (
    <span className="canli-isaret" title={etiket}>
      {etiket}
    </span>
  );
}

export default function PiyasaTablosu({ quotes, dilOneki }: { quotes: Quote[]; dilOneki: string }) {
  const { t, intl } = useI18n();
  const [arama, setArama] = useState("");
  // Varsayılan sıra kaynağın sırasıdır (kriptoda hacim, borsada liste sırası).
  const [alan, setAlan] = useState<Alan | null>(null);
  const [azalan, setAzalan] = useState(true);

  const satirlar = useMemo(() => {
    const igne = foldText(arama.trim());
    let liste = igne
      ? quotes.filter(
          (q) => foldText(q.ticker).includes(igne) || foldText(q.name).includes(igne) || foldText(q.symbol).includes(igne),
        )
      : quotes;
    if (alan) {
      const deger = (q: Quote): number | string =>
        alan === "ad" ? q.ticker : alan === "fiyat" ? q.price : alan === "degisim" ? q.changePercent : q.volume;
      liste = [...liste].sort((a, b) => {
        const x = deger(a);
        const y = deger(b);
        const fark = typeof x === "string" ? x.localeCompare(String(y)) : (x as number) - (y as number);
        return azalan ? -fark : fark;
      });
    }
    return liste;
  }, [quotes, arama, alan, azalan]);

  const sirala = (yeni: Alan) => {
    if (alan === yeni) setAzalan(!azalan);
    else {
      setAlan(yeni);
      setAzalan(yeni !== "ad");
    }
  };
  const ok = (a: Alan) => (alan === a ? (azalan ? "↓" : "↑") : "");
  const baslik = (a: Alan, etiket: string, sayi = true) => (
    <th
      className={`siralanir ${sayi ? "num" : ""}`}
      aria-sort={alan === a ? (azalan ? "descending" : "ascending") : "none"}
    >
      <button type="button" onClick={() => sirala(a)}>
        {etiket} <span aria-hidden>{ok(a)}</span>
      </button>
    </th>
  );
  const kamu = (q: Quote) => `${dilOneki}/analiz/${q.market}/${encodeURIComponent(q.symbol)}`;
  const uye = (q: Quote) => `/varlik/${q.market}/${encodeURIComponent(q.symbol)}`;

  return (
    <>
      <div className="tablo-arac">
        <input
          className="input"
          type="search"
          value={arama}
          onChange={(e) => setArama(e.target.value)}
          placeholder={t("market.filter")}
          aria-label={t("market.filter")}
        />
        <span className="dim" style={{ fontSize: 13 }}>
          {t("market.count", { n: satirlar.length })}
        </span>
      </div>

      {/* Masaüstü: tablo */}
      <div className="table-wrap only-desktop">
        <table>
          <thead>
            <tr>
              {baslik("ad", t("common.asset"), false)}
              {baslik("fiyat", t("common.price"))}
              {baslik("degisim", t("common.change"))}
              <th className="num">{t("common.high")}</th>
              <th className="num">{t("common.low")}</th>
              {baslik("hacim", t("common.volume"))}
              <th />
            </tr>
          </thead>
          <tbody>
            {satirlar.map((quote) => (
              <tr key={quote.id}>
                <td>
                  <Link href={kamu(quote)} className="coin-cell">
                    <AssetAvatar ticker={quote.ticker} market={quote.market} />
                    <span>
                      <strong style={{ fontWeight: 500 }}>
                        {quote.ticker}
                        {quote.anlik && <CanliIsaret etiket={t("market.canli")} />}
                      </strong>
                      <span className="dim block-sub">{quote.name}</span>
                    </span>
                  </Link>
                </td>
                <td className="num mono">{formatPrice(quote.price, intl)}</td>
                <td className="num">
                  <Change value={quote.changePercent} />
                </td>
                <td className="num mono dim">{formatPrice(quote.high, intl)}</td>
                <td className="num mono dim">{formatPrice(quote.low, intl)}</td>
                <td className="num mono">{formatCompact(quote.volume, intl)}</td>
                <td className="num">
                  <Link href={uye(quote)} className="btn btn-ghost btn-sm" rel="nofollow">
                    {t("common.analyze")}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobil: kart listesi */}
      <div className="only-mobile quote-cards">
        {satirlar.map((quote) => (
          <Link key={quote.id} href={kamu(quote)} className="quote-card">
            <AssetAvatar ticker={quote.ticker} market={quote.market} size={34} />
            <div className="quote-card-main">
              <strong>
                {quote.ticker}
                {quote.anlik && <CanliIsaret etiket={t("market.canli")} />}
              </strong>
              <span className="dim">{quote.name}</span>
            </div>
            <div className="quote-card-side">
              <span className="mono">{formatPrice(quote.price, intl)}</span>
              <Change value={quote.changePercent} />
            </div>
          </Link>
        ))}
      </div>

      {quotes.length > 0 && satirlar.length === 0 && <p className="muted">{t("common.noResults")}</p>}
    </>
  );
}
