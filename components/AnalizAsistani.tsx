"use client";

/**
 * Analiz asistanı: varlık sayfasının sağ altında açılan sohbet.
 *
 * Kullanıcı sayfada anlamadığını sorar; asistan, sayfadaki analizin özetiyle
 * (bağlam) yanıt verir. Yanıt sunucudan parça parça akar (bkz. app/api/sohbet).
 */

import { useEffect, useMemo, useRef, useState } from "react";

import { useI18n } from "./I18nProvider";
import Ikon from "./Ikon";
import type { AnalyzeResponse } from "@/lib/api-types";
import { renderValue } from "@/lib/analysis-text";
import { yerelYanit } from "@/lib/yerel-asistan";

/**
 * Yapay zekâ kapalıysa (anahtar yok) ya da günlük hak dolduysa sayfa
 * yenilenene kadar yalnızca yerel, ücretsiz motor kullanılır.
 */
let yalnizYerel = false;
let durumSoruldu = false;
let saglayici: "gemini" | "claude" | null = null;

/*
 * Yapay zekâ izni. Sorular üçüncü taraf bir yapay zekâ hizmetine gittiği için
 * (App Store 5.1.2(i)) ilk kullanımda açık izin istenir; karar cihazda
 * saklanır. İzin verilmezse asistan yerel motorla çalışır, hiçbir şey dışarı
 * gönderilmez.
 */
const ONAY_ANAHTARI = "fibonex:asistan-onay";
type Onay = "" | "evet" | "hayir";
function onayOku(): Onay {
  try {
    const v = localStorage.getItem(ONAY_ANAHTARI);
    return v === "evet" || v === "hayir" ? v : "";
  } catch {
    return "";
  }
}
function onayYaz(v: Onay) {
  try {
    localStorage.setItem(ONAY_ANAHTARI, v);
  } catch {
    // Saklanamazsa karar yalnızca bu oturumda geçerli olur.
  }
}

type Mesaj = { role: "user" | "assistant"; content: string };

/** Sayfadaki analizden asistana giden kısa özet (kullanıcının dilinde). */
function baglamOlustur(data: AnalyzeResponse, t: ReturnType<typeof useI18n>["t"], intl: string): string {
  const a = data.analysis;
  const satirlar: string[] = [];
  satirlar.push(
    `Varlık: ${a.instrument.ticker} (${a.instrument.name}), piyasa: ${a.instrument.market}, periyot: ${a.interval}, ` +
      `fiyat: ${a.price} ${a.instrument.currency}, son mum değişimi: %${a.changePercent.toFixed(2)}.`,
  );
  satirlar.push(
    `Teknik görünüm: ${t(`signal.${a.signal}` as "signal.BUY")} — skor ${a.score} (-100…+100), güven %${a.confidence}. ` +
      `Göstergelerin oyları: ${a.tally.buy} yükseliş, ${a.tally.sell} düşüş, ${a.tally.neutral} nötr.`,
  );
  satirlar.push(`Piyasa rejimi: ${t(a.regime.key as "regime.up")}; trend gücü: ${t(a.trendStrength.labelKey as "trend.strong")}.`);
  satirlar.push("Göstergeler (ad: değer → yön):");
  for (const c of a.checks) {
    satirlar.push(`- ${t(c.labelKey as "ind.obv")}: ${renderValue(c.value, intl)} → ${c.verdict === "BUY" ? "yükseliş" : c.verdict === "SELL" ? "düşüş" : "nötr"}`);
  }
  const seviye = (l: { price: number; distancePercent: number }) => `${l.price} (%${l.distancePercent.toFixed(1)})`;
  if (a.levels.supports.length) satirlar.push(`Destekler: ${a.levels.supports.map(seviye).join(", ")}`);
  if (a.levels.resistances.length) satirlar.push(`Dirençler: ${a.levels.resistances.map(seviye).join(", ")}`);
  const akis = a.balina?.akis;
  if (akis) {
    satirlar.push(
      `Balina akışı: %${(akis.akis * 100).toFixed(0)} (son ${akis.pencere} mumda ${akis.adet} olağandışı hacimli mum; ${akis.alici} alım, ${akis.satici} satım yönlü).`,
    );
  }
  if (data.buyukIslemler) {
    const b = data.buyukIslemler;
    satirlar.push(`Son büyük işlemler: alım ${Math.round(b.alimTutari)} USDT, satım ${Math.round(b.satimTutari)} USDT (eşik ${Math.round(b.esik)} USDT).`);
  }
  if (a.balina?.olaylar.length) {
    satirlar.push(
      `Büyük olaylar: ${a.balina.olaylar
        .slice(0, 5)
        .map((o) => `${new Date(o.zaman).toISOString().slice(0, 10)} ${o.tur} %${o.degisim.toFixed(1)}`)
        .join("; ")}`,
    );
  }
  if (data.plain) {
    satirlar.push(`"Kısaca" özeti: ${data.plain.baslik} ${data.plain.maddeler.map((m) => m.metin).join(" ")}`);
  }
  satirlar.push(`Sayfadaki yorum: ${data.commentary.paragraphs.join(" ")}`);
  if (data.commentary.risks.length) satirlar.push(`Riskler: ${data.commentary.risks.join(" ")}`);
  return satirlar.join("\n").slice(0, 9_000);
}

export default function AnalizAsistani({ data }: { data: AnalyzeResponse }) {
  const { t, intl, locale } = useI18n();
  const [acik, setAcik] = useState(false);
  const [mesajlar, setMesajlar] = useState<Mesaj[]>([]);
  const [yazi, setYazi] = useState("");
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [kalan, setKalan] = useState<number | null>(null);
  const [yapayZekaYok, setYapayZekaYok] = useState(yalnizYerel);
  const [onay, setOnay] = useState<Onay>("");
  const [hizmet, setHizmet] = useState(saglayici);
  useEffect(() => setOnay(onayOku()), []);
  // Yapay zekâ kapalıysa ya da kullanıcı izin vermediyse yalnızca yerel motor.
  const yerel = yapayZekaYok || onay === "hayir";
  const izinGerekli = !yerel && onay === "";
  /** Yerel motorda son sorunun konuları ("peki neden?" için). */
  const sonKonular = useRef<string[]>([]);
  const liste = useRef<HTMLDivElement>(null);

  const baglam = useMemo(() => baglamOlustur(data, t, intl), [data, t, intl]);
  const varlik = `${data.analysis.instrument.ticker}:${data.analysis.interval}`;

  // Başka varlığa ya da periyoda geçince sohbet baştan başlar.
  useEffect(() => {
    setMesajlar([]);
    setHata(null);
    sonKonular.current = [];
  }, [varlik]);

  // Panel ilk açıldığında yapay zekânın açık olup olmadığını öğren.
  useEffect(() => {
    if (!acik || durumSoruldu) return;
    durumSoruldu = true;
    fetch("/api/sohbet")
      .then((r) => (r.ok ? (r.json() as Promise<{ yapayZeka?: boolean; saglayici?: "gemini" | "claude" | null }>) : null))
      .then((d) => {
        if (d && d.yapayZeka === false) {
          yalnizYerel = true;
          setYapayZekaYok(true);
        }
        if (d?.saglayici) {
          saglayici = d.saglayici;
          setHizmet(d.saglayici);
        }
      })
      .catch(() => undefined);
  }, [acik]);

  useEffect(() => {
    liste.current?.scrollTo({ top: liste.current.scrollHeight, behavior: "smooth" });
  }, [mesajlar, bekliyor]);

  /** Ücretsiz yerel yanıt: sayfadaki analizden ve hazır açıklamalardan. */
  async function yerelSor(gecmis: Mesaj[], metin: string) {
    const { metin: yanit, konular } = yerelYanit(metin, data, t, intl, locale === "tr" ? "tr" : "en", sonKonular.current);
    sonKonular.current = konular;
    await new Promise((r) => setTimeout(r, 350));
    setMesajlar([...gecmis, { role: "assistant", content: yanit }]);
  }

  async function sor(soru: string) {
    const metin = soru.trim();
    if (!metin || bekliyor || izinGerekli) return;
    const yeni: Mesaj[] = [...mesajlar, { role: "user", content: metin }];
    setMesajlar([...yeni, { role: "assistant", content: "" }]);
    setYazi("");
    setHata(null);
    setBekliyor(true);
    try {
      if (yalnizYerel || onay !== "evet") {
        await yerelSor(yeni, metin);
        return;
      }
      let yanit: Response;
      try {
        yanit = await fetch("/api/sohbet", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ baglam, mesajlar: yeni }),
        });
      } catch {
        await yerelSor(yeni, metin);
        return;
      }
      if (!yanit.ok || !yanit.body) {
        const govde = (await yanit.json().catch(() => null)) as { kod?: string } | null;
        // Yapay zekâ anahtarı yok ya da günlük hak doldu: bundan sonra yerel motor.
        if (govde?.kod === "sohbet-kapali" || govde?.kod === "sohbet-sinir") {
          yalnizYerel = true;
          setYapayZekaYok(true);
          setKalan(null);
        }
        await yerelSor(yeni, metin);
        return;
      }
      const k = yanit.headers.get("x-sohbet-kalan");
      if (k !== null) setKalan(Number(k));
      const okuyucu = yanit.body.getReader();
      const cozucu = new TextDecoder();
      let birikmis = "";
      for (;;) {
        const { done, value } = await okuyucu.read();
        if (done) break;
        birikmis += cozucu.decode(value, { stream: true });
        setMesajlar([...yeni, { role: "assistant", content: birikmis }]);
      }
      if (!birikmis.trim()) await yerelSor(yeni, metin);
    } catch {
      setHata(t("common.error"));
    } finally {
      setBekliyor(false);
    }
  }

  const oneriler = [t("chat.q.score"), t("chat.q.rsi"), t("chat.q.whale"), t("chat.q.levels")];

  return (
    <>
      {!acik && (
        <button className="asistan-dugme" onClick={() => setAcik(true)} aria-label={t("chat.open")}>
          <Ikon ad="mesaj" boyut={18} />
          <span>{t("chat.open")}</span>
        </button>
      )}
      {acik && (
        <section className="asistan-panel" role="dialog" aria-label={t("chat.title")}>
          <header>
            <div>
              <b>{t("chat.title")}</b>
              <span className="dim">
                {data.analysis.instrument.ticker} · {data.analysis.interval}
                {!yerel && kalan !== null && ` · ${t("chat.left", { count: kalan })}`}
              </span>
            </div>
            <button onClick={() => setAcik(false)} aria-label={t("chat.close")}>
              <Ikon ad="kapat" boyut={16} />
            </button>
          </header>

          <div className="asistan-mesajlar" ref={liste}>
            {izinGerekli && (
              <div className="asistan-izin">
                <b>{t("chat.consent.title")}</b>
                <p>
                  {t("chat.consent.text", {
                    hizmet: hizmet === "claude" ? "Anthropic (Claude)" : hizmet === "gemini" ? "Google (Gemini)" : t("chat.consent.generic"),
                  })}{" "}
                  <a href="/gizlilik" target="_blank" rel="noreferrer">{t("chat.consent.privacy")}</a>
                </p>
                <div className="asistan-izin-dugmeler">
                  <button className="btn btn-primary btn-sm" onClick={() => { onayYaz("evet"); setOnay("evet"); }}>
                    {t("chat.consent.accept")}
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => { onayYaz("hayir"); setOnay("hayir"); }}>
                    {t("chat.consent.decline")}
                  </button>
                </div>
              </div>
            )}
            {!izinGerekli && mesajlar.length === 0 && (
              <div className="asistan-karsilama">
                <p>{t("chat.welcome")}</p>
                <div className="asistan-oneriler">
                  {oneriler.map((o) => (
                    <button key={o} onClick={() => void sor(o)} disabled={bekliyor}>
                      {o}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {mesajlar.map((m, i) => (
              <div key={i} className={`asistan-mesaj ${m.role === "user" ? "kullanici" : "asistan"}`}>
                {m.content || (bekliyor && i === mesajlar.length - 1 ? <span className="asistan-yaziyor"><i /><i /><i /></span> : null)}
              </div>
            ))}
            {hata && <div className="notice notice-error" style={{ margin: 0 }}>{hata}</div>}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sor(yazi);
            }}
          >
            <input
              className="input"
              value={yazi}
              onChange={(e) => setYazi(e.target.value)}
              placeholder={t("chat.placeholder")}
              maxLength={600}
              disabled={bekliyor || izinGerekli}
            />
            <button className="btn btn-primary btn-sm" type="submit" disabled={bekliyor || izinGerekli || !yazi.trim()}>
              {bekliyor ? <span className="spinner" /> : t("chat.send")}
            </button>
          </form>
          <p className="asistan-not dim">{t(yerel ? "chat.noteLocal" : "chat.note")}</p>
        </section>
      )}
    </>
  );
}
