"use client";

/**
 * Demo işlem ekranı: sanal bakiye, emir formu, pozisyonlar ve işlem geçmişi.
 * Hesap ve fiyatlar sunucuda tutulur (bkz. app/api/demo/route.ts).
 */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import AssetSearch from "@/components/AssetSearch";
import { useI18n } from "@/components/I18nProvider";
import Ikon from "@/components/Ikon";
import { AssetAvatar } from "@/components/ui";
import type { DictionaryKey } from "@/lib/i18n/dictionaries/tr";
import type { DemoIslem, FiyatBilgisi, HesapOzeti, PozisyonDegeri } from "@/lib/demo-islem";
import { formatNumber, formatPercent, formatPrice } from "@/lib/format";
import { parseInstrumentId, type Instrument, type MarketId } from "@/lib/markets/types";

type Durum = {
  baslangicBakiyesi: number;
  baslangic: number;
  sifirlama: number;
  ozet: HesapOzeti;
  pozisyonlar: PozisyonDegeri[];
  islemler: DemoIslem[];
  guncellendi: number;
  islem?: DemoIslem;
};

type Secili = { id: string; ticker: string; ad: string; market: MarketId };

/** Sunucu hata kodu → çeviri anahtarı. */
const HATA_ANAHTARI: Record<string, DictionaryKey> = {
  bakiye: "demo.err.balance",
  tutar: "demo.err.amount",
  adet: "demo.err.quantity",
  pozisyon: "demo.err.noPosition",
  fiyat: "demo.err.price",
  kur: "demo.err.fx",
  sinir: "demo.err.limit",
  varlik: "demo.err.asset",
  hiz: "demo.err.rate",
};

function piyasasi(id: string): MarketId {
  return parseInstrumentId(id)?.market ?? "kripto";
}

/** Varlık sayfasının adresi: /varlik/kripto/BTCUSDT */
function varlikAdresi(id: string): string {
  const c = parseInstrumentId(id);
  return c ? `/varlik/${c.market}/${encodeURIComponent(c.symbol)}` : "/panel";
}

export default function DemoClient({
  baslangicVarligi,
  takip,
}: {
  baslangicVarligi: string | null;
  /** Kullanıcının takip listesi (yan panelde fiyatlarıyla). */
  takip: string[];
}) {
  const { t, intl } = useI18n();
  const [durum, setDurum] = useState<Durum | null>(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [mesaj, setMesaj] = useState<string | null>(null);

  const [secili, setSecili] = useState<Secili | null>(null);
  const [fiyat, setFiyat] = useState<FiyatBilgisi | null>(null);
  const [fiyatHatasi, setFiyatHatasi] = useState<string | null>(null);
  const [yon, setYon] = useState<"al" | "sat">("al");
  const [tutar, setTutar] = useState("");
  const [tumu, setTumu] = useState(false);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [takipFiyatlari, setTakipFiyatlari] = useState<Record<string, FiyatBilgisi>>({});

  const usd = useCallback(
    (x: number | null | undefined, basamak = 2) =>
      x === null || x === undefined || !Number.isFinite(x) ? "—" : `$${formatNumber(x, intl, basamak)}`,
    [intl],
  );

  const hataMetni = useCallback(
    (govde: { error?: string; kod?: string } | null) =>
      (govde?.kod && HATA_ANAHTARI[govde.kod] ? t(HATA_ANAHTARI[govde.kod]) : govde?.error) ??
      t("common.error"),
    [t],
  );

  const yukle = useCallback(async () => {
    setYukleniyor(true);
    try {
      const yanit = await fetch("/api/demo", { cache: "no-store" });
      const govde = (await yanit.json().catch(() => null)) as (Durum & { error?: string; kod?: string }) | null;
      if (!yanit.ok || !govde) throw new Error(hataMetni(govde));
      setDurum(govde);
      setHata(null);
    } catch (e) {
      setHata(e instanceof Error ? e.message : t("common.error"));
    } finally {
      setYukleniyor(false);
    }
  }, [hataMetni, t]);

  const takipYukle = useCallback(async () => {
    if (takip.length === 0) return;
    const yanit = await fetch(`/api/demo?fiyatlar=${encodeURIComponent(takip.join(","))}`, { cache: "no-store" }).catch(() => null);
    const govde = (await yanit?.json().catch(() => null)) as { fiyatlar?: Record<string, FiyatBilgisi> } | null;
    if (govde?.fiyatlar) setTakipFiyatlari(govde.fiyatlar);
  }, [takip]);

  useEffect(() => {
    void takipYukle();
    const zamanlayici = setInterval(() => {
      if (document.visibilityState === "visible") void takipYukle();
    }, 60_000);
    return () => clearInterval(zamanlayici);
  }, [takipYukle]);

  useEffect(() => {
    void yukle();
    // Açık pozisyonların değeri dakikada bir tazelenir.
    const zamanlayici = setInterval(() => {
      if (document.visibilityState === "visible") void yukle();
    }, 60_000);
    return () => clearInterval(zamanlayici);
  }, [yukle]);

  // Seçili varlığın güncel fiyatı.
  useEffect(() => {
    if (!secili) return;
    let iptal = false;
    setFiyat(null);
    setFiyatHatasi(null);
    fetch(`/api/demo?fiyat=${encodeURIComponent(secili.id)}`, { cache: "no-store" })
      .then(async (yanit) => {
        const govde = (await yanit.json().catch(() => null)) as { fiyat?: FiyatBilgisi; error?: string; kod?: string } | null;
        if (iptal) return;
        if (!yanit.ok || !govde?.fiyat) setFiyatHatasi(hataMetni(govde));
        else {
          setFiyat(govde.fiyat);
          // Aramadan gelen ad yoksa sunucunun bulduğu ad kullanılır.
          setSecili((s) => (s && s.id === secili.id && !s.ad ? { ...s, ad: govde.fiyat!.ad, ticker: govde.fiyat!.ticker } : s));
        }
      })
      .catch(() => !iptal && setFiyatHatasi(t("demo.err.price")));
    return () => {
      iptal = true;
    };
  }, [secili?.id, hataMetni, t]); // eslint-disable-line react-hooks/exhaustive-deps

  // Adresten gelen varlık (?varlik=bist:THYAO) ilk açılışta seçilir.
  useEffect(() => {
    if (!baslangicVarligi) return;
    const c = parseInstrumentId(baslangicVarligi);
    if (c) setSecili({ id: `${c.market}:${c.symbol}`, ticker: c.symbol, ad: "", market: c.market });
  }, [baslangicVarligi]);

  const pozisyon = useMemo(
    () => (secili ? durum?.pozisyonlar.find((p) => p.id === secili.id) ?? null : null),
    [durum, secili],
  );

  function sec(instrument: Instrument) {
    setSecili({ id: instrument.id, ticker: instrument.ticker, ad: instrument.name, market: instrument.market });
    setTutar("");
    setTumu(false);
    setMesaj(null);
    setHata(null);
  }

  function idSec(id: string, ticker: string, ad: string) {
    setSecili({ id, ticker, ad, market: piyasasi(id) });
    setYon("al");
    setTutar("");
    setTumu(false);
    setMesaj(null);
    document.getElementById("demo-emir")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function pozisyonuSec(p: PozisyonDegeri, satis: boolean) {
    setSecili({ id: p.id, ticker: p.ticker, ad: p.ad, market: piyasasi(p.id) });
    setYon(satis ? "sat" : "al");
    setTutar("");
    setTumu(false);
    setMesaj(null);
    document.getElementById("demo-emir")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const birimUsd = fiyat ? fiyat.fiyat * fiyat.kur : null;
  const tutarSayi = Number(tutar.replace(",", "."));
  const pozisyonDegeri = pozisyon && birimUsd ? pozisyon.adet * birimUsd : pozisyon?.deger ?? 0;
  const ust = yon === "al" ? (durum?.ozet.nakit ?? 0) : pozisyonDegeri;
  const tahminiAdet = tumu && pozisyon ? pozisyon.adet : birimUsd && tutarSayi > 0 ? tutarSayi / birimUsd : null;

  function oran(yuzde: number) {
    if (yuzde === 100 && yon === "sat") {
      setTumu(true);
      setTutar(formatNumber(ust, "en-US", 2).replace(/,/g, ""));
      return;
    }
    setTumu(false);
    setTutar((Math.floor(ust * yuzde) / 100).toFixed(2));
  }

  async function gonder(govde: Record<string, unknown>) {
    setGonderiliyor(true);
    setHata(null);
    setMesaj(null);
    try {
      const yanit = await fetch("/api/demo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(govde),
      });
      const veri = (await yanit.json().catch(() => null)) as (Durum & { error?: string; kod?: string }) | null;
      if (!yanit.ok || !veri) {
        setHata(hataMetni(veri));
        return null;
      }
      setDurum(veri);
      return veri;
    } finally {
      setGonderiliyor(false);
    }
  }

  async function emirVer() {
    if (!secili) return;
    const veri = await gonder(
      yon === "al"
        ? { islem: "al", id: secili.id, tutar: tutarSayi }
        : tumu
          ? { islem: "sat", id: secili.id, tumu: true }
          : { islem: "sat", id: secili.id, tutar: tutarSayi },
    );
    if (veri?.islem) {
      const i = veri.islem;
      setMesaj(
        t(i.yon === "al" ? "demo.done.buy" : "demo.done.sell", {
          adet: formatNumber(i.adet, intl, i.adet >= 1 ? 4 : 8),
          ticker: i.ticker,
          tutar: usd(i.tutar),
        }),
      );
      setTutar("");
      setTumu(false);
    }
  }

  async function sifirla() {
    if (!window.confirm(t("demo.resetConfirm", { bakiye: usd(durum?.baslangicBakiyesi ?? 100_000, 0) }))) return;
    if (await gonder({ islem: "sifirla" })) {
      setMesaj(t("demo.resetDone"));
      setSecili(null);
    }
  }

  const ozet = durum?.ozet;
  const gecerliTutar = tumu || (tutarSayi >= 1 && tutarSayi <= ust + 0.005);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t("demo.title")}</h1>
          <p className="sub">{t("demo.sub", { bakiye: usd(durum?.baslangicBakiyesi ?? 100_000, 0) })}</p>
        </div>
        <div className="toolbar">
          <button className="btn btn-ghost btn-sm" onClick={() => void yukle()} disabled={yukleniyor}>
            {yukleniyor ? <span className="spinner" /> : <Ikon ad="yenile" boyut={14} />} {t("common.refresh")}
          </button>
        </div>
      </div>

      <div className="demo-arama">
        <AssetSearch size="large" onPick={sec} placeholderKey="common.searchPlaceholder" />
      </div>

      <div className="notice" style={{ marginBottom: 18 }}>
        {t("demo.notice")}
      </div>

      {hata && <div className="notice notice-error" style={{ marginBottom: 18 }}>{hata}</div>}
      {mesaj && <div className="notice demo-basari" style={{ marginBottom: 18 }}>{mesaj}</div>}

      <div className="demo-duzen">
      <div className="demo-ana">
      <div className="demo-ozet">
        <div className="card compact">
          <div className="card-label">{t("demo.total")}</div>
          <b className="demo-buyuk">{usd(ozet?.toplam)}</b>
          {ozet && (
            <span className={ozet.kz >= 0 ? "up" : "down"}>
              {ozet.kz >= 0 ? "+" : "−"}
              {usd(Math.abs(ozet.kz))} ({formatPercent(ozet.kzYuzde, intl)})
            </span>
          )}
        </div>
        <div className="card compact">
          <div className="card-label">{t("demo.cash")}</div>
          <b className="demo-buyuk">{usd(ozet?.nakit)}</b>
          <span className="dim">{t("demo.cashHint")}</span>
        </div>
        <div className="card compact">
          <div className="card-label">{t("demo.invested")}</div>
          <b className="demo-buyuk">{usd(ozet?.pozisyonDegeri)}</b>
          <span className="dim">{t("demo.positionCount", { count: durum?.pozisyonlar.length ?? 0 })}</span>
        </div>
        <div className="card compact">
          <div className="card-label">{t("demo.realized")}</div>
          <b className={`demo-buyuk ${ozet && ozet.gerceklesen !== 0 ? (ozet.gerceklesen > 0 ? "up" : "down") : ""}`}>
            {ozet ? `${ozet.gerceklesen > 0 ? "+" : ozet.gerceklesen < 0 ? "−" : ""}${usd(Math.abs(ozet.gerceklesen))}` : "—"}
          </b>
          <span className="dim">{t("demo.realizedHint")}</span>
        </div>
      </div>

      <section className="card demo-emir" id="demo-emir">
        <div className="card-title">{t("demo.orderTitle")}</div>

        {secili ? (
          <div className="demo-secili">
            <AssetAvatar ticker={secili.ticker} market={secili.market} size={36} />
            <div style={{ minWidth: 0 }}>
              <b>{secili.ticker}</b>
              <div className="dim demo-ad">{secili.ad || fiyat?.ad}</div>
            </div>
            <div className="demo-fiyat">
              {fiyat ? (
                <>
                  <b>
                    {formatPrice(fiyat.fiyat, intl)} {fiyat.para}
                  </b>
                  {fiyat.kur !== 1 && <div className="dim">≈ {usd(birimUsd, birimUsd && birimUsd < 1 ? 6 : 2)}</div>}
                </>
              ) : fiyatHatasi ? (
                <span className="down">{fiyatHatasi}</span>
              ) : (
                <span className="spinner" />
              )}
            </div>
            <Link href={varlikAdresi(secili.id)} className="btn btn-ghost btn-sm">
              {t("demo.analyze")}
            </Link>
          </div>
        ) : (
          <p className="muted" style={{ marginTop: 12 }}>{t("demo.pickHint")}</p>
        )}

        {secili && (
          <>
            <div className="segmented demo-yon">
              <button className={yon === "al" ? "active demo-al" : ""} onClick={() => { setYon("al"); setTumu(false); }}>
                {t("demo.buy")}
              </button>
              <button
                className={yon === "sat" ? "active demo-sat" : ""}
                onClick={() => { setYon("sat"); setTumu(false); }}
                disabled={!pozisyon}
                title={!pozisyon ? t("demo.err.noPosition") : undefined}
              >
                {t("demo.sell")}
              </button>
            </div>

            <div className="field" style={{ marginTop: 14 }}>
              <label htmlFor="demo-tutar">{t("demo.amount")}</label>
              <input
                id="demo-tutar"
                className="input"
                inputMode="decimal"
                placeholder="1000"
                value={tutar}
                onChange={(e) => {
                  setTutar(e.target.value.replace(/[^0-9.,]/g, ""));
                  setTumu(false);
                }}
              />
            </div>
            <div className="demo-oranlar">
              {[25, 50, 75, 100].map((y) => (
                <button key={y} className="btn btn-ghost btn-sm" onClick={() => oran(y)} disabled={ust <= 0}>
                  {y === 100 ? t("demo.max") : `%${y}`}
                </button>
              ))}
            </div>
            <p className="dim demo-bilgi">
              {yon === "al"
                ? t("demo.available", { tutar: usd(durum?.ozet.nakit) })
                : t("demo.holding", {
                    adet: formatNumber(pozisyon?.adet ?? 0, intl, (pozisyon?.adet ?? 0) >= 1 ? 4 : 8),
                    tutar: usd(pozisyonDegeri),
                  })}
              {tahminiAdet !== null && (
                <>
                  {" · "}
                  {t("demo.estimate", {
                    adet: formatNumber(tahminiAdet, intl, tahminiAdet >= 1 ? 4 : 8),
                    ticker: secili.ticker,
                  })}
                </>
              )}
            </p>
            <button
              className={`btn btn-block ${yon === "al" ? "btn-primary" : "btn-danger"}`}
              disabled={gonderiliyor || !fiyat || !gecerliTutar}
              onClick={() => void emirVer()}
            >
              {gonderiliyor && <span className="spinner" />}
              {yon === "al" ? t("demo.buyBtn", { ticker: secili.ticker }) : t("demo.sellBtn", { ticker: secili.ticker })}
            </button>
          </>
        )}
      </section>
      </div>

      <aside className="demo-yan">
        <section className="card compact">
          <div className="card-title">{t("demo.wallet")}</div>
          {durum && ozet ? (
            <ul className="demo-liste">
              <li>
                <span className="demo-liste-ad">
                  <b>{t("demo.cash")}</b>
                  <span className="dim">USD</span>
                </span>
                <span className="demo-liste-deger">
                  <b>{usd(ozet.nakit)}</b>
                  <span className="dim">{formatPercent(ozet.toplam > 0 ? (ozet.nakit / ozet.toplam) * 100 : 0, intl, 1).replace("+", "")}</span>
                </span>
                <span className="demo-pay" style={{ width: `${ozet.toplam > 0 ? (ozet.nakit / ozet.toplam) * 100 : 0}%` }} />
              </li>
              {durum.pozisyonlar.map((p) => {
                const pay = ozet.toplam > 0 ? (p.deger / ozet.toplam) * 100 : 0;
                return (
                  <li key={p.id}>
                    <button className="demo-liste-ad" onClick={() => pozisyonuSec(p, false)}>
                      <b>{p.ticker}</b>
                      <span className="dim">{formatNumber(p.adet, intl, p.adet >= 1 ? 4 : 8)}</span>
                    </button>
                    <span className="demo-liste-deger">
                      <b>{usd(p.deger)}</b>
                      <span className={p.kz === null ? "dim" : p.kz >= 0 ? "up" : "down"}>
                        {p.kzYuzde === null ? "—" : formatPercent(p.kzYuzde, intl)}
                      </span>
                    </span>
                    <span className="demo-pay" style={{ width: `${pay}%` }} />
                  </li>
                );
              })}
            </ul>
          ) : (
            <span className="spinner" />
          )}
        </section>

        <section className="card compact">
          <div className="card-title" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            {t("demo.watchlist")}
            <Link href="/takip" className="dim" style={{ fontSize: 12.5, fontWeight: 400 }}>
              {t("demo.editList")}
            </Link>
          </div>
          {takip.length === 0 ? (
            <p className="muted" style={{ fontSize: 13.5, margin: 0 }}>{t("demo.watchEmpty")}</p>
          ) : (
            <ul className="demo-liste">
              {takip.map((id) => {
                const f = takipFiyatlari[id];
                const ticker = f?.ticker ?? parseInstrumentId(id)?.symbol ?? id;
                return (
                  <li key={id}>
                    <button className="demo-liste-ad" onClick={() => idSec(id, ticker, f?.ad ?? "")}>
                      <AssetAvatar ticker={ticker} market={piyasasi(id)} size={24} />
                      <b>{ticker}</b>
                    </button>
                    <span className="demo-liste-deger">
                      <b>{f ? `${formatPrice(f.fiyat, intl)}` : "—"}</b>
                      <span className="dim">{f?.para ?? ""}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </aside>
      </div>

      <section style={{ marginTop: 26 }}>
        <div className="card-title" style={{ marginBottom: 10 }}>{t("demo.positions")}</div>
        {durum && durum.pozisyonlar.length === 0 ? (
          <div className="card compact muted">{t("demo.noPositions")}</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t("common.asset")}</th>
                  <th>{t("demo.qty")}</th>
                  <th>{t("demo.avgCost")}</th>
                  <th>{t("demo.lastPrice")}</th>
                  <th>{t("demo.value")}</th>
                  <th>{t("demo.pnl")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(durum?.pozisyonlar ?? []).map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link href={varlikAdresi(p.id)} className="demo-varlik">
                        <AssetAvatar ticker={p.ticker} market={piyasasi(p.id)} />
                        <span>
                          <b>{p.ticker}</b>
                          <span className="dim demo-ad">{p.ad}</span>
                        </span>
                      </Link>
                    </td>
                    <td>{formatNumber(p.adet, intl, p.adet >= 1 ? 4 : 8)}</td>
                    <td>{usd(p.maliyet / p.adet, p.maliyet / p.adet < 1 ? 6 : 2)}</td>
                    <td>
                      {p.fiyat === null ? "—" : `${formatPrice(p.fiyat, intl)} ${p.para}`}
                    </td>
                    <td>{usd(p.deger)}</td>
                    <td className={p.kz === null ? "" : p.kz >= 0 ? "up" : "down"}>
                      {p.kz === null ? "—" : `${p.kz >= 0 ? "+" : "−"}${usd(Math.abs(p.kz))} (${formatPercent(p.kzYuzde, intl)})`}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button className="btn btn-ghost btn-sm" onClick={() => pozisyonuSec(p, false)}>
                        {t("demo.buy")}
                      </button>{" "}
                      <button className="btn btn-ghost btn-sm" onClick={() => pozisyonuSec(p, true)}>
                        {t("demo.sell")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {ozet && ozet.eksikFiyat > 0 && <p className="dim" style={{ fontSize: 13 }}>{t("demo.missingPrice")}</p>}
      </section>

      <section style={{ marginTop: 26 }}>
        <div className="card-title" style={{ marginBottom: 10 }}>{t("demo.history")}</div>
        {durum && durum.islemler.length === 0 ? (
          <div className="card compact muted">{t("demo.noHistory")}</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t("demo.time")}</th>
                  <th>{t("common.asset")}</th>
                  <th>{t("demo.side")}</th>
                  <th>{t("demo.qty")}</th>
                  <th>{t("common.price")}</th>
                  <th>{t("demo.amountShort")}</th>
                  <th>{t("demo.pnl")}</th>
                </tr>
              </thead>
              <tbody>
                {(durum?.islemler ?? []).map((i) => (
                  <tr key={i.no}>
                    <td className="dim">
                      {new Date(i.zaman).toLocaleString(intl, { dateStyle: "short", timeStyle: "short" })}
                    </td>
                    <td><b>{i.ticker}</b></td>
                    <td className={i.yon === "al" ? "up" : "down"}>{i.yon === "al" ? t("demo.buy") : t("demo.sell")}</td>
                    <td>{formatNumber(i.adet, intl, i.adet >= 1 ? 4 : 8)}</td>
                    <td>{formatPrice(i.fiyat, intl)} {i.para}</td>
                    <td>{usd(i.tutar)}</td>
                    <td className={i.kz === undefined ? "" : i.kz >= 0 ? "up" : "down"}>
                      {i.kz === undefined ? "—" : `${i.kz >= 0 ? "+" : "−"}${usd(Math.abs(i.kz))}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="demo-sifirla">
        <p className="dim">
          {t("demo.since", {
            tarih: durum ? new Date(durum.baslangic).toLocaleDateString(intl, { dateStyle: "medium" }) : "—",
          })}
        </p>
        <button className="btn btn-ghost btn-sm" onClick={() => void sifirla()} disabled={gonderiliyor || !durum}>
          <Ikon ad="yenile" boyut={14} /> {t("demo.reset")}
        </button>
      </div>
    </>
  );
}
