/**
 * Gündem: bir coinin şu an başka kripto sitelerinde ve borsalarda öne çıkıp
 * çıkmadığı.
 *
 * Bu bir ilgi göstergesidir, analiz değildir. Teknik görünümü, skoru ya da
 * sinyal günlüğünü hiçbir şekilde etkilemez; yalnızca yanında gösterilir.
 * Kalabalığın ilgisi çoğu zaman hareketin arkasından gelir, önüne geçmez.
 *
 * Kaynaklar (hepsi anahtarsız, herkese açık):
 *   • CoinGecko: en çok aranan coinler (son 24 saat)
 *   • CoinMarketCap: en çok aranan coinler (son 24 saat)
 *   • Binance: günün en çok yükselenleri ve en çok işlem görenleri (USDT)
 *   • OKX: günün en çok yükselenleri (USDT)
 *
 * Bu dosya yalnızca ham yanıtları listeye çevirir ve birleştirir; ağ işleri
 * `lib/markets/gundem-kaynak.ts`'te.
 */

export const GUNDEM_KAYNAKLARI = [
  "coingecko-aranan",
  "cmc-aranan",
  "binance-yukselen",
  "binance-hacim",
  "okx-yukselen",
] as const;

export type GundemKaynakId = (typeof GUNDEM_KAYNAKLARI)[number];

/** Bir listede kaçıncı sırada (1'den başlar). */
export type GundemSirasi = { kaynak: GundemKaynakId; sira: number };

export type GundemListesi = { kaynak: GundemKaynakId; semboller: string[] };

export type GundemCoini = {
  /** Coinin kısa adı (BTC, SOL…), büyük harf. */
  sembol: string;
  /** Göründüğü listeler, sırayla. */
  yerler: GundemSirasi[];
  /** Sitede analiz edilebiliyorsa sembolü (ör. "SOLUSDT"); değilse yok. */
  analiz?: string;
};

export type Gundem = {
  /** Her kaynağın kendi listesi (ulaşılamayan kaynak boş gelir). */
  listeler: GundemListesi[];
  /** Birden çok listede görünenler önce; eşitlikte en iyi sıra. */
  coinler: GundemCoini[];
  /** Verinin alındığı an (ms). */
  zaman: number;
};

/** Her listeden alınan en fazla kayıt. */
export const LISTE_BOYU = 10;

/**
 * Yükselenler listesine girmek için gereken en düşük 24 saatlik işlem hacmi
 * (dolar). Altında kalan çiftlerde birkaç emir fiyatı yüzde yüz oynatabiliyor;
 * öyle bir "yükseliş" ilgi değil, gürültüdür.
 */
export const EN_DUSUK_HACIM = 5_000_000;

/** OKX'te hacimler Binance'ten küçük; aynı eşik listeyi neredeyse boşaltıyor. */
export const OKX_EN_DUSUK_HACIM = 1_000_000;

const temiz = (s: unknown) =>
  typeof s === "string" ? s.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") : "";

function tekil(semboller: string[], boy = LISTE_BOYU): string[] {
  const out: string[] = [];
  for (const s of semboller) {
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= boy) break;
  }
  return out;
}

/* ─────────────────────────── çözümleyiciler ─────────────────────────── */

/** CoinGecko `/search/trending`. */
export function coingeckoCoz(yanit: unknown): string[] {
  const coins = (yanit as { coins?: { item?: { symbol?: unknown } }[] } | null)?.coins;
  if (!Array.isArray(coins)) return [];
  return tekil(coins.map((c) => temiz(c?.item?.symbol)));
}

/** CoinMarketCap `/data-api/v3/topsearch/rank`. */
export function cmcAramaCoz(yanit: unknown): string[] {
  const liste = (yanit as { data?: { cryptoTopSearchRanks?: { symbol?: unknown }[] } } | null)?.data
    ?.cryptoTopSearchRanks;
  if (!Array.isArray(liste)) return [];
  return tekil(liste.map((c) => temiz(c?.symbol)));
}

export type BorsaSatiri = {
  base: string;
  degisim: number;
  hacim: number;
  stabil?: boolean;
};

/** Hacim eşiğini geçen, sabit coin olmayan çiftler arasında en çok yükselenler. */
export function yukselenler(satirlar: BorsaSatiri[], esik = EN_DUSUK_HACIM): string[] {
  return tekil(
    satirlar
      .filter((s) => !s.stabil && s.hacim >= esik && Number.isFinite(s.degisim) && s.degisim > 0)
      .sort((a, b) => b.degisim - a.degisim)
      .map((s) => temiz(s.base)),
  );
}

/** Sabit coin olmayan çiftler arasında en çok işlem görenler. */
export function hacimliler(satirlar: BorsaSatiri[]): string[] {
  return tekil(
    satirlar
      .filter((s) => !s.stabil && s.hacim > 0)
      .sort((a, b) => b.hacim - a.hacim)
      .map((s) => temiz(s.base)),
  );
}

type OkxSatiri = { instId?: unknown; last?: unknown; open24h?: unknown; volCcy24h?: unknown };

/** OKX `/api/v5/market/tickers?instType=SPOT` → USDT çiftleri. */
export function okxSatirlari(yanit: unknown, stabiller: Set<string>): BorsaSatiri[] {
  const veri = (yanit as { data?: OkxSatiri[] } | null)?.data;
  if (!Array.isArray(veri)) return [];
  const out: BorsaSatiri[] = [];
  for (const r of veri) {
    if (typeof r?.instId !== "string" || !r.instId.endsWith("-USDT")) continue;
    const base = r.instId.slice(0, -5);
    const son = Number(r.last);
    const acilis = Number(r.open24h);
    // Spot çiftlerde volCcy24h karşı para (USDT) cinsinden hacimdir.
    const hacim = Number(r.volCcy24h);
    if (!(son > 0) || !(acilis > 0) || !Number.isFinite(hacim)) continue;
    out.push({ base, degisim: (son / acilis - 1) * 100, hacim, stabil: stabiller.has(base) });
  }
  return out;
}

/* ───────────────────── coin olmayanlar (hisse tokenları) ───────────────────── */

/**
 * Borsalar artık hisse ve fon tokenları da listeliyor (Binance "bStocks":
 * NVDAB, MUB…; OKX: XSOXS…). Bunlar coin değil; "kripto gündemi"ne girmemeli.
 */

/** Binance `product/get-products` → "bStocks" etiketli taban semboller. */
export function binanceHisseleri(yanit: unknown): string[] {
  const veri = (yanit as { data?: { b?: unknown; tags?: unknown; an?: unknown }[] } | null)?.data;
  if (!Array.isArray(veri)) return [];
  const out = new Set<string>();
  for (const r of veri) {
    const etiketli = Array.isArray(r?.tags) && r.tags.some((e) => typeof e === "string" && /bstocks/i.test(e));
    const adli = typeof r?.an === "string" && /\(bstocks\)/i.test(r.an);
    if (etiketli || adli) out.add(temiz(r.b));
  }
  out.delete("");
  return [...out];
}

/** OKX `public/instruments?instType=SPOT` → kripto olmayan (instCategory ≠ 1) tabanlar. */
export function okxKriptoOlmayanlar(yanit: unknown): string[] {
  const veri = (yanit as { data?: { instId?: unknown; instCategory?: unknown }[] } | null)?.data;
  if (!Array.isArray(veri)) return [];
  const out = new Set<string>();
  for (const r of veri) {
    if (typeof r?.instId !== "string") continue;
    const kategori = String(r.instCategory ?? "1");
    if (kategori !== "1" && kategori !== "") out.add(temiz(r.instId.split("-")[0]));
  }
  out.delete("");
  return [...out];
}

/* ─────────────────────────── birleştirme ─────────────────────────── */

/**
 * Listeleri birleştirir. `analizEdilebilir`: Binance'te USDT çifti olan,
 * sabit olmayan coinler; bunlara analiz sayfasının sembolü eklenir.
 */
export function gundemBirlestir(
  listeler: GundemListesi[],
  analizEdilebilir?: Set<string>,
  zaman = Date.now(),
): Gundem {
  const harita = new Map<string, GundemSirasi[]>();
  for (const l of listeler) {
    l.semboller.forEach((sembol, i) => {
      const yerler = harita.get(sembol) ?? [];
      yerler.push({ kaynak: l.kaynak, sira: i + 1 });
      harita.set(sembol, yerler);
    });
  }
  const coinler = [...harita.entries()]
    .map(([sembol, yerler]): GundemCoini =>
      analizEdilebilir?.has(sembol) ? { sembol, yerler, analiz: `${sembol}USDT` } : { sembol, yerler },
    )
    .sort(
      (a, b) =>
        b.yerler.length - a.yerler.length ||
        Math.min(...a.yerler.map((y) => y.sira)) - Math.min(...b.yerler.map((y) => y.sira)) ||
        a.sembol.localeCompare(b.sembol),
    );
  return { listeler, coinler, zaman };
}

/** Bir coinin gündemdeki yerleri (yoksa boş). */
export function gundemdeMi(gundem: Gundem | null | undefined, sembol: string): GundemSirasi[] {
  if (!gundem) return [];
  const s = temiz(sembol);
  return gundem.coinler.find((c) => c.sembol === s)?.yerler ?? [];
}
