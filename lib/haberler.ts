/**
 * Varlık haberleri.
 *
 * Kaynak: Google Haberler RSS araması (anahtar istemez, ücretsiz, hisse,
 * kripto, emtia ve döviz için aynı yoldan çalışır). Google yanıt vermezse
 * Bing Haberler RSS denenir. Sonuç paylaşılan önbellekte 20 dakika tutulur;
 * aynı varlığa bakan herkes aynı listeyi görür, kaynağa yük binmez.
 *
 * Haberler yalnızca başlık, kaynak ve tarih olarak listelenir; metin
 * kopyalanmaz, bağlantı yayıncının sayfasına gider.
 */

import { paylasilanOku, paylasilanYaz } from "./markets/cache-store";
import { getInstrument } from "./markets/provider";
import type { Instrument, MarketId } from "./markets/types";

export type Haber = {
  baslik: string;
  kaynak: string;
  link: string;
  /** Yayın anı (ms); bilinmiyorsa 0. */
  zaman: number;
};

export type HaberListesi = {
  haberler: Haber[];
  /** Aramada kullanılan sorgu (şeffaflık için arayüzde gösterilir). */
  sorgu: string;
  kaynak: "google" | "bing" | "yok";
  guncellendi: number;
};

const TTL_MS = 20 * 60_000;
const EN_FAZLA = 30;

/** Google Haberler'in dil/bölge parametreleri. */
const BOLGE: Record<string, { hl: string; gl: string; ceid: string }> = {
  tr: { hl: "tr", gl: "TR", ceid: "TR:tr" },
  en: { hl: "en-US", gl: "US", ceid: "US:en" },
  de: { hl: "de", gl: "DE", ceid: "DE:de" },
  fr: { hl: "fr", gl: "FR", ceid: "FR:fr" },
  es: { hl: "es", gl: "ES", ceid: "ES:es" },
  ru: { hl: "ru", gl: "RU", ceid: "RU:ru" },
};

/** Şirket adındaki hukuki ekleri atar: "Apple Inc." → "Apple". */
function sadeAd(ad: string): string {
  return ad
    .replace(/\(.*?\)/g, " ")
    .replace(
      /\b(A\.?Ş\.?|AŞ|T\.?A\.?Ş\.?|Inc\.?|Incorporated|Corp\.?|Corporation|Co\.?|Ltd\.?|Limited|PLC|plc|N\.?V\.?|S\.?A\.?|SE|AG|Holding(s)?|Group|Class [A-C]|ADR)\b/gi,
      " ",
    )
    .replace(/[.,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Arama sorgusu: varlığın türüne ve dile göre. */
export function haberSorgusu(enstruman: Instrument, dil: string): string {
  const tr = dil === "tr";
  const ad = sadeAd(enstruman.name);
  const kod = enstruman.ticker.split("/")[0].split(".")[0].replace(/^\^/, "");

  switch (enstruman.kind) {
    case "kripto": {
      // "Bitcoin" OR BTC kripto
      const adli = ad && ad.toUpperCase() !== kod ? `"${ad}" OR ` : "";
      return `${adli}${kod} ${tr ? "kripto" : "crypto"}`;
    }
    case "hisse": {
      const adli = ad && ad.toUpperCase() !== kod ? `"${ad}" OR ` : "";
      return `${adli}${kod} ${tr ? "hisse" : "stock"}`;
    }
    case "endeks":
      return `"${ad || kod}"`;
    case "doviz":
    case "emtia":
    default:
      return `"${ad || kod}" ${tr ? "fiyat" : "price"}`;
  }
}

function metniCoz(x: string): string {
  return x
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&")
    .trim();
}

function etiket(item: string, ad: string): string {
  const m = new RegExp(`<${ad}(?:\\s[^>]*)?>([\\s\\S]*?)</${ad}>`, "i").exec(item);
  return m ? metniCoz(m[1]) : "";
}

/** RSS metnini haber listesine çevirir (Google ve Bing biçimleri). */
export function rssCoz(xml: string): Haber[] {
  const out: Haber[] = [];
  const goruldu = new Set<string>();
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    let baslik = etiket(item, "title");
    const link = etiket(item, "link");
    let kaynak = etiket(item, "source") || etiket(item, "News:Source");
    const tarih = Date.parse(etiket(item, "pubDate"));
    if (!baslik || !/^https?:\/\//.test(link)) continue;
    // Google başlığın sonuna " - Kaynak" ekler.
    if (kaynak && baslik.endsWith(` - ${kaynak}`)) baslik = baslik.slice(0, -(kaynak.length + 3));
    else if (!kaynak) {
      const i = baslik.lastIndexOf(" - ");
      if (i >= 8) {
        kaynak = baslik.slice(i + 3);
        baslik = baslik.slice(0, i);
      }
    }
    const anahtar = baslik.toLowerCase();
    if (goruldu.has(anahtar)) continue;
    goruldu.add(anahtar);
    out.push({ baslik, kaynak: kaynak || new URL(link).hostname, link, zaman: Number.isFinite(tarih) ? tarih : 0 });
  }
  return out.sort((a, b) => b.zaman - a.zaman).slice(0, EN_FAZLA);
}

async function rssGetir(adres: string): Promise<string> {
  const kontrol = new AbortController();
  const zamanlayici = setTimeout(() => kontrol.abort(), 10_000);
  try {
    const yanit = await fetch(adres, {
      signal: kontrol.signal,
      headers: { accept: "application/rss+xml, application/xml, text/xml", "user-agent": "Mozilla/5.0 (compatible; Fibonex360/1.0)" },
      cache: "no-store",
    });
    if (!yanit.ok) throw new Error(`HTTP ${yanit.status}`);
    return await yanit.text();
  } finally {
    clearTimeout(zamanlayici);
  }
}

/** Varlığın son haberleri (önbellekten ya da kaynaktan). */
export async function varlikHaberleri(market: MarketId, symbol: string, dil: string): Promise<HaberListesi> {
  const bolgeDili = BOLGE[dil] ? dil : "en";
  const anahtar = `haber:${bolgeDili}:${market}:${symbol}`;
  const onbellek = (await paylasilanOku<HaberListesi>([anahtar])).get(anahtar);
  if (onbellek) return onbellek.deger;
  const bellek = bellekte.get(anahtar);
  if (bellek && bellek.biter > Date.now()) return bellek.deger;

  const enstruman = await getInstrument(market, symbol);
  const sorgu = haberSorgusu(enstruman, bolgeDili);
  const b = BOLGE[bolgeDili];

  let sonuc: HaberListesi = { haberler: [], sorgu, kaynak: "yok", guncellendi: Date.now() };
  try {
    const xml = await rssGetir(
      `https://news.google.com/rss/search?q=${encodeURIComponent(`${sorgu} when:14d`)}&hl=${b.hl}&gl=${b.gl}&ceid=${b.ceid}`,
    );
    const haberler = rssCoz(xml);
    if (haberler.length > 0) sonuc = { ...sonuc, haberler, kaynak: "google" };
  } catch {
    // Bing denenir.
  }
  if (sonuc.haberler.length === 0) {
    try {
      const xml = await rssGetir(
        `https://www.bing.com/news/search?q=${encodeURIComponent(sorgu)}&format=rss&setlang=${bolgeDili}`,
      );
      const haberler = rssCoz(xml);
      if (haberler.length > 0) sonuc = { ...sonuc, haberler, kaynak: "bing" };
    } catch {
      // Haber yok olarak döner.
    }
  }

  // Boş sonuç kısa süre saklanır ki kaynak düzelince hemen dolsun.
  const ttl = sonuc.haberler.length > 0 ? TTL_MS : 3 * 60_000;
  bellekte.set(anahtar, { deger: sonuc, biter: Date.now() + ttl });
  if (bellekte.size > 300) bellekte.clear();
  await paylasilanYaz(anahtar, sonuc, ttl);
  return sonuc;
}

/** Veritabanı yoksa (yerel geliştirme) süreç içi önbellek. */
const bellekte = new Map<string, { deger: HaberListesi; biter: number }>();
