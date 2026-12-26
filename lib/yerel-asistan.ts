/**
 * Yerel analiz asistanı: yapay zekâ anahtarı gerektirmeyen, ücretsiz yanıt
 * motoru.
 *
 * Soru, anahtar kelimelerle bir ya da birkaç konuya eşlenir (RSI, skor,
 * destek/direnç, balina akışı…). Her konu için önce terimin sade bir tanımı,
 * sonra sayfadaki analizden o varlığa özgü değerler ve gösterge notu yazılır.
 * Hiçbir dış servise istek atılmaz; tamamı tarayıcıda çalışır.
 *
 * `ANTHROPIC_API_KEY` tanımlıysa asistan önce yapay zekâyı dener; anahtar
 * yoksa, günlük hak dolduysa ya da istek başarısızsa bu motor yanıt verir.
 */

import type { AnalyzeResponse } from "./api-types";
import type { IndicatorCheck } from "./analysis";
import { patternName, patternNote, renderNote, renderValue } from "./analysis-text";
import { formatCompact, formatNumber, formatPercent, formatPrice } from "./format";
import type { DictionaryKey, Translator } from "./i18n";

export type AsistanDili = "tr" | "en";

type Baglam = {
  data: AnalyzeResponse;
  t: Translator;
  intl: string;
  dil: AsistanDili;
};

type Metin = Record<AsistanDili, string>;

type Konu = {
  id: string;
  /** Sadeleştirilmiş (küçük harf, Türkçe karaktersiz) anahtar kelimeler. */
  anahtar: string[];
  tanim: Metin;
  /** Bu konuda sayfadan gösterilecek göstergeler. */
  kontroller?: string[];
  /** Varlığa özgü ek satırlar. */
  ek?: (b: Baglam) => string[];
};

/* ────────────────────────── Metin yardımcıları ────────────────────────── */

/** Küçük harf, Türkçe karakterler sadeleşir, noktalama boşluk olur. */
export function sadelestir(s: string): string {
  return s
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const m = (b: Baglam, metin: Metin) => metin[b.dil];

function yonAdi(b: Baglam, verdict: string): string {
  return b.t(`verdict.${verdict}` as DictionaryKey).toLocaleLowerCase(b.intl);
}

function sinyalAdi(b: Baglam): string {
  return b.t(`signal.${b.data.analysis.signal}` as DictionaryKey).toLocaleLowerCase(b.intl);
}

function kontrol(b: Baglam, id: string): IndicatorCheck | undefined {
  return b.data.analysis.checks.find((c) => c.id === id);
}

/** "RSI (14): 48,2 → nötr. Not…" */
function kontrolSatiri(b: Baglam, c: IndicatorCheck): string {
  const ad = b.t(c.labelKey as DictionaryKey);
  const deger = renderValue(c.value, b.intl);
  const not = renderNote(b.t, c, b.intl);
  return `• ${ad}: ${deger} → ${yonAdi(b, c.verdict)}. ${not}`;
}

const fiyat = (b: Baglam, x: number) => formatPrice(x, b.intl);
const yuzde = (b: Baglam, x: number, basamak = 1) => formatPercent(x, b.intl, basamak);

/* ────────────────────────── Konular ────────────────────────── */

const KONULAR: Konu[] = [
  {
    id: "tavsiye",
    anahtar: [
      "almali", "alayim", "alinir", "alir miyim", "alsam", "alsak", "satmali", "satayim", "satilir", "satsam",
      "tutmali", "tutayim", "tavsiye", "oneri", "ne zaman al", "ne zaman sat", "yukselir mi", "duser mi",
      "kazandirir", "kar eder", "hedef fiyat", "yatirim yap", "girmeli", "girilir",
      "should i", "buy now", "sell now", "advice", "recommend", "will it go", "price target", "worth buying",
    ],
    tanim: {
      tr: "Al, sat ya da tut kararı size ait; ben yatırım tavsiyesi veremem. Size yalnızca bu analizin ne gösterdiğini ve hangi senaryonun onu bozacağını anlatabilirim.",
      en: "Whether to buy, sell or hold is your decision; I can't give investment advice. What I can do is tell you what this analysis shows and what would invalidate it.",
    },
    ek: (b) => {
      const a = b.data.analysis;
      const out = [
        m(b, {
          tr: `Teknik görünüm şu an ${sinyalAdi(b)} (skor ${Math.round(a.score)}, güven %${a.confidence}).`,
          en: `The technical view is currently ${sinyalAdi(b)} (score ${Math.round(a.score)}, confidence ${a.confidence}%).`,
        }),
      ];
      const destek = a.levels.supports[0];
      const direnc = a.levels.resistances[0];
      if (a.score >= 0 && destek) {
        out.push(
          m(b, {
            tr: `Karşı senaryo: fiyat en yakın destek olan ${fiyat(b, destek.price)} altına kapanırsa yükseliş görünümü zayıflar.`,
            en: `Counter-scenario: a close below the nearest support at ${fiyat(b, destek.price)} would weaken the bullish view.`,
          }),
        );
      } else if (a.score < 0 && direnc) {
        out.push(
          m(b, {
            tr: `Karşı senaryo: fiyat en yakın direnç olan ${fiyat(b, direnc.price)} üstüne kapanırsa düşüş görünümü zayıflar.`,
            en: `Counter-scenario: a close above the nearest resistance at ${fiyat(b, direnc.price)} would weaken the bearish view.`,
          }),
        );
      }
      const riskler = b.data.commentary.risks.slice(0, 2);
      if (riskler.length) {
        out.push(m(b, { tr: "Sayfadaki riskler:", en: "Risks noted on the page:" }));
        for (const r of riskler) out.push(`• ${r}`);
      }
      out.push(
        m(b, {
          tr: "Fikri gerçek para riske atmadan denemek isterseniz Demo işlem sekmesini kullanabilirsiniz.",
          en: "To try an idea without risking real money, you can use the Demo trading tab.",
        }),
      );
      return out;
    },
  },
  {
    id: "skor",
    anahtar: ["skor", "puan", "guven", "sinyal", "genel gorunum", "ozet", "score", "confidence", "signal", "overall", "summary"],
    tanim: {
      tr: "Skor, sayfadaki tüm göstergelerin oylarının ağırlıklı toplamıdır: -100 güçlü düşüş, 0 kararsız, +100 güçlü yükseliş. Güven puanı ise bu sinyale ne kadar dayanılabileceğini gösterir; skorun büyüklüğü, göstergelerin aynı yönde olup olmadığı, piyasanın trendli mi yatay mı olduğu, üst periyodun aynı yönü gösterip göstermediği ve geçmiş sınamanın sonucu birlikte hesaba katılır.",
      en: "The score is the weighted sum of all indicator votes on the page: -100 strongly bearish, 0 undecided, +100 strongly bullish. Confidence shows how much the signal can be relied on; it combines the size of the score, how much the indicators agree, whether the market is trending or ranging, whether the higher timeframe agrees, and the backtest result.",
    },
    ek: (b) => {
      const a = b.data.analysis;
      const out = [
        m(b, {
          tr: `Bu varlıkta skor ${Math.round(a.score)}, görünüm ${sinyalAdi(b)}, güven %${a.confidence}. ${a.tally.buy} gösterge yükseliş, ${a.tally.sell} gösterge düşüş, ${a.tally.neutral} gösterge nötr yönde.`,
          en: `Here the score is ${Math.round(a.score)}, the view is ${sinyalAdi(b)}, confidence ${a.confidence}%. ${a.tally.buy} indicators point up, ${a.tally.sell} down, ${a.tally.neutral} neutral.`,
        }),
      ];
      const sirali = [...a.checks].sort((x, y) => y.direction * y.weight - x.direction * x.weight);
      const destekleyen = sirali.filter((c) => c.verdict === "BUY").slice(0, 2);
      const karsi = sirali.filter((c) => c.verdict === "SELL").reverse().slice(0, 2);
      const adlar = (cs: IndicatorCheck[]) => cs.map((c) => b.t(c.labelKey as DictionaryKey)).join(", ");
      if (destekleyen.length) out.push(m(b, { tr: `En güçlü yükseliş oyları: ${adlar(destekleyen)}.`, en: `Strongest bullish votes: ${adlar(destekleyen)}.` }));
      if (karsi.length) out.push(m(b, { tr: `En güçlü düşüş oyları: ${adlar(karsi)}.`, en: `Strongest bearish votes: ${adlar(karsi)}.` }));
      if (a.confidence < 45) {
        out.push(
          m(b, {
            tr: "Güven düşük: göstergeler birbirini tutmuyor ya da piyasa yönsüz. Bu durumda sinyal zayıf kabul edilmeli.",
            en: "Confidence is low: indicators disagree or the market lacks direction, so treat the signal as weak.",
          }),
        );
      }
      return out;
    },
  },
  {
    id: "rsi",
    anahtar: ["rsi", "goreceli guc endeksi", "relative strength index", "asiri alim", "asiri satim", "overbought", "oversold"],
    tanim: {
      tr: "RSI (Göreceli Güç Endeksi), son 14 mumdaki yükselişlerin düşüşlere oranını 0–100 arasında ölçer. 70 üstü \"aşırı alım\" (yükseliş yorulmuş olabilir), 30 altı \"aşırı satım\" (düşüş yorulmuş olabilir) kabul edilir; 50 civarı dengedir. Güçlü trendlerde RSI uzun süre 70 üstünde ya da 30 altında kalabilir, tek başına dönüş sinyali değildir.",
      en: "RSI (Relative Strength Index) measures the ratio of gains to losses over the last 14 candles on a 0–100 scale. Above 70 is \"overbought\" (the rise may be tiring), below 30 \"oversold\" (the fall may be tiring); around 50 is balanced. In strong trends RSI can stay above 70 or below 30 for a long time, so on its own it is not a reversal signal.",
    },
    kontroller: ["rsi"],
  },
  {
    id: "macd",
    anahtar: ["macd"],
    tanim: {
      tr: "MACD, 12 ve 26 mumluk üssel ortalamalar arasındaki farktır; momentumu gösterir. MACD çizgisi sinyal çizgisinin (9 mumluk ortalaması) üstüne çıkarsa yükseliş, altına inerse düşüş momentumu güçleniyor demektir. Histogram bu iki çizgi arasındaki farktır; büyüyorsa ivme artıyor, küçülüyorsa azalıyor.",
      en: "MACD is the difference between the 12- and 26-candle exponential averages and shows momentum. When the MACD line crosses above its signal line (its 9-candle average), bullish momentum is building; below it, bearish momentum. The histogram is the gap between the two lines: growing means momentum is increasing, shrinking means it is fading.",
    },
    kontroller: ["macd"],
  },
  {
    id: "stokastik",
    anahtar: ["stokastik", "stochastic", "stoch"],
    tanim: {
      tr: "Stokastik, kapanışın son 14 mumun en düşük ve en yüksek fiyatı arasında nerede kaldığını 0–100 arasında gösterir. 80 üstü aşırı alım, 20 altı aşırı satım bölgesidir; %K çizgisinin %D çizgisini kesmesi kısa vadeli dönüş işareti sayılır.",
      en: "The stochastic shows where the close sits within the last 14 candles' low–high range on a 0–100 scale. Above 80 is overbought, below 20 oversold; %K crossing %D is read as a short-term turn signal.",
    },
    kontroller: ["stochastic"],
  },
  {
    id: "cci",
    anahtar: ["cci", "emtia kanal"],
    tanim: {
      tr: "CCI (Emtia Kanal Endeksi), fiyatın kendi ortalamasından ne kadar saptığını ölçer. +100 üstü güçlü yukarı sapma, -100 altı güçlü aşağı sapma demektir.",
      en: "CCI (Commodity Channel Index) measures how far price has deviated from its average. Above +100 is a strong upward deviation, below -100 a strong downward one.",
    },
    kontroller: ["cci"],
  },
  {
    id: "williams",
    anahtar: ["williams"],
    tanim: {
      tr: "Williams %R, stokastiğe benzer; kapanışın son dönemin en yükseğine ne kadar yakın olduğunu -100 ile 0 arasında gösterir. -20 üstü aşırı alım, -80 altı aşırı satım bölgesidir.",
      en: "Williams %R is similar to the stochastic: it shows how close the close is to the recent high, from -100 to 0. Above -20 is overbought, below -80 oversold.",
    },
    kontroller: ["williams"],
  },
  {
    id: "roc",
    anahtar: ["roc", "momentum", "degisim orani", "rate of change"],
    tanim: {
      tr: "ROC (değişim oranı), fiyatın belirli sayıda mum önceye göre yüzde kaç değiştiğini gösterir; momentumun basit ölçüsüdür. Sıfırın üstü yükseliş, altı düşüş momentumudur.",
      en: "ROC (rate of change) shows the percent change versus a fixed number of candles ago; it is a simple momentum gauge. Above zero is upward momentum, below zero downward.",
    },
    kontroller: ["roc"],
  },
  {
    id: "bollinger",
    anahtar: ["bollinger", "bant", "band", "sikisma", "squeeze"],
    tanim: {
      tr: "Bollinger bantları, 20 mumluk ortalamanın iki standart sapma üstü ve altıdır. Fiyat üst banda yaklaştıkça göreceli pahalı, alt banda yaklaştıkça göreceli ucuz bölgededir. Bantların daralması (sıkışma) oynaklığın azaldığını ve çoğu zaman sert bir hareketin yaklaştığını gösterir; yönü ise söylemez.",
      en: "Bollinger Bands sit two standard deviations above and below the 20-candle average. Near the upper band price is relatively stretched, near the lower band relatively cheap. Narrowing bands (a squeeze) mean volatility is low and a sharp move is often near, but they don't tell the direction.",
    },
    kontroller: ["bollinger"],
    ek: (b) =>
      b.data.analysis.volatility.squeeze
        ? [m(b, { tr: "Bu varlıkta şu an bant sıkışması var.", en: "There is currently a band squeeze on this asset." })]
        : [],
  },
  {
    id: "ortalama",
    anahtar: [
      "ema", "sma", "hareketli ortalama", "ortalama", "altin kesisim", "olum kesisim", "kesisim",
      "moving average", "golden cross", "death cross", "crossover",
    ],
    tanim: {
      tr: "Hareketli ortalamalar fiyatı yumuşatarak trendi gösterir. EMA (üssel ortalama) son fiyatlara daha çok ağırlık verir. Kısa ortalamanın uzun ortalamanın üstünde olması yükseliş trendine işarettir. EMA 50'nin EMA 200'ü yukarı kesmesine \"altın kesişim\", aşağı kesmesine \"ölüm kesişimi\" denir. Fiyatın EMA 200 üstünde olması uzun vadeli trendin yukarı olduğunu gösterir.",
      en: "Moving averages smooth price to show the trend. An EMA (exponential moving average) weights recent prices more. A short average above a long one points to an uptrend. EMA 50 crossing above EMA 200 is a \"golden cross\"; crossing below is a \"death cross\". Price above the EMA 200 means the long-term trend is up.",
    },
    kontroller: ["ema-cross", "ema-50-200", "price-ema200"],
  },
  {
    id: "supertrend",
    anahtar: ["supertrend", "super trend"],
    tanim: {
      tr: "Supertrend, oynaklığa (ATR) göre fiyatın altına ya da üstüne çizilen bir iz süren çizgidir. Fiyat çizginin üstündeyse trend yukarı, altındaysa aşağı kabul edilir; çizginin kırılması trend değişimine işaret eder.",
      en: "Supertrend is a trailing line drawn below or above price based on volatility (ATR). Price above the line means an uptrend, below means a downtrend; a break of the line signals a trend change.",
    },
    kontroller: ["supertrend"],
  },
  {
    id: "adx",
    anahtar: ["adx", "trend gucu", "dmi", "trend strength"],
    tanim: {
      tr: "ADX trendin yönünü değil gücünü ölçer: 20 altı zayıf ya da yatay piyasa, 25 üstü belirgin trend, 40 üstü çok güçlü trend. +DI ile -DI'dan hangisinin üstte olduğu yönü gösterir.",
      en: "ADX measures trend strength, not direction: below 20 is a weak or ranging market, above 25 a clear trend, above 40 a very strong one. Whether +DI or -DI is on top shows the direction.",
    },
    kontroller: ["adx"],
    ek: (b) => [
      m(b, {
        tr: `Sayfadaki trend gücü: ${b.t(b.data.analysis.trendStrength.labelKey as DictionaryKey)}.`,
        en: `Trend strength on the page: ${b.t(b.data.analysis.trendStrength.labelKey as DictionaryKey)}.`,
      }),
    ],
  },
  {
    id: "vwap",
    anahtar: ["vwap", "hacim agirlikli"],
    tanim: {
      tr: "VWAP, hacim ağırlıklı ortalama fiyattır; o dönemde işlem görenlerin ortalama maliyetine yakındır. Fiyatın VWAP üstünde olması alıcıların, altında olması satıcıların baskın olduğu şeklinde okunur.",
      en: "VWAP is the volume-weighted average price, close to the average cost of everyone who traded in the period. Price above VWAP is read as buyers in control, below as sellers in control.",
    },
    kontroller: ["vwap"],
  },
  {
    id: "yapi",
    anahtar: ["piyasa yapisi", "yapisi", "tepe", "dip", "kirilim", "kirilma", "breakout", "market structure", "higher high", "lower low"],
    tanim: {
      tr: "Piyasa yapısı, tepe ve diplerin sırasına bakar: art arda yükselen tepe ve dipler yükseliş, alçalan tepe ve dipler düşüş trendidir. Kırılım ise fiyatın önemli bir tepe ya da dip seviyesini geçmesidir; hacimle gelirse daha anlamlıdır.",
      en: "Market structure looks at the sequence of highs and lows: higher highs and higher lows mean an uptrend, lower highs and lower lows a downtrend. A breakout is price clearing an important high or low; it means more when it comes with volume.",
    },
    kontroller: ["structure", "breakout"],
  },
  {
    id: "ust-periyot",
    anahtar: ["ust periyot", "ust zaman", "buyuk periyot", "higher timeframe", "higher time frame"],
    tanim: {
      tr: "Üst periyot göstergesi, aynı varlığın bir büyük zaman dilimindeki (ör. 4 saatlikte günlük) trendine bakar. Alt periyottaki sinyal üst periyotla aynı yöndeyse daha güvenilir sayılır.",
      en: "The higher-timeframe check looks at the trend on the next larger timeframe (e.g. daily when viewing 4-hour). A signal that agrees with the higher timeframe is considered more reliable.",
    },
    kontroller: ["higher-tf"],
  },
  {
    id: "goreceli",
    anahtar: ["goreceli guc", "endekse gore", "piyasaya gore", "relative strength", "benchmark", "outperform"],
    tanim: {
      tr: "Göreceli güç, varlığın bağlı olduğu piyasaya (endekse ya da Bitcoin'e) göre daha iyi mi kötü mü gittiğini gösterir. Piyasadan güçlü olan varlıklar yükselişlerde öne çıkma eğilimindedir.",
      en: "Relative strength shows whether the asset is doing better or worse than its market (an index or Bitcoin). Assets stronger than their market tend to lead in rallies.",
    },
    kontroller: ["rel-strength"],
  },
  {
    id: "formasyon",
    anahtar: [
      "formasyon", "mum formasyonu", "pattern", "yutan", "engulfing", "cekic", "hammer", "doji", "kayan yildiz",
      "shooting star", "sabah yildizi", "aksam yildizi", "uyumsuzluk", "divergence",
    ],
    tanim: {
      tr: "Mum formasyonları, bir ya da birkaç mumun şeklinden çıkarılan kısa vadeli işaretlerdir (yutan mum, çekiç, doji gibi). Uyumsuzluk ise fiyat yeni tepe ya da dip yaparken göstergenin (ör. RSI) bunu doğrulamamasıdır; trendin yorulduğuna işaret edebilir. Formasyonlar tek başına değil, seviyeler ve trendle birlikte okunmalıdır.",
      en: "Candlestick patterns are short-term signs read from the shape of one or a few candles (engulfing, hammer, doji…). A divergence is when price makes a new high or low but an indicator (e.g. RSI) doesn't confirm it, which can mean the trend is tiring. Read patterns together with levels and trend, not alone.",
    },
    kontroller: ["patterns"],
    ek: (b) => {
      const p = b.data.analysis.patterns;
      if (!p.length) return [m(b, { tr: "Son mumlarda belirgin bir formasyon yok.", en: "No notable pattern on the latest candles." })];
      return [
        m(b, { tr: "Bu varlıkta görülen formasyonlar:", en: "Patterns seen on this asset:" }),
        ...p.slice(0, 4).map((x) => `• ${patternName(b.t, x.id)}: ${patternNote(b.t, x.id)}`),
      ];
    },
  },
  {
    id: "uzama",
    anahtar: ["asiri uzama", "uzama", "kopma", "extension", "stretched", "overextended"],
    tanim: {
      tr: "Aşırı uzama, fiyatın ortalamasından oynaklığına göre çok uzaklaştığını gösterir. Çok uzamış fiyatlar ortalamaya geri dönme (düzeltme) eğilimindedir; bu bir dönüş garantisi değil, kovalamanın riskli olduğuna dair bir uyarıdır.",
      en: "Extension shows price has moved far from its average relative to its volatility. Stretched prices tend to pull back toward the average; it is a warning that chasing is risky, not a guaranteed reversal.",
    },
    kontroller: ["extension"],
  },
  {
    id: "hacim",
    anahtar: ["hacim", "hacm", "volume", "obv", "mfi", "para akisi", "money flow"],
    tanim: {
      tr: "Hacim, hareketin arkasında ne kadar işlem olduğunu gösterir; yüksek hacimli hareketler daha anlamlıdır. OBV (denge hacmi), yükselen günlerin hacmini ekleyip düşen günlerinkini çıkarır; fiyatla aynı yönde gidiyorsa trend hacimle destekleniyor demektir. MFI (para akışı endeksi), hacimle ağırlıklı bir RSI gibidir: 80 üstü aşırı alım, 20 altı aşırı satım.",
      en: "Volume shows how much trading is behind a move; high-volume moves mean more. OBV (on-balance volume) adds volume on up days and subtracts it on down days; if it moves with price, the trend is backed by volume. MFI (money flow index) is like a volume-weighted RSI: above 80 overbought, below 20 oversold.",
    },
    kontroller: ["volume", "obv", "mfi"],
  },
  {
    id: "golge",
    anahtar: ["golge", "golge piyasa", "shadow", "adr", "acilis boslugu", "opening gap", "coinbase"],
    tanim: {
      tr: "Gölge Piyasa, borsa kapalıyken o varlığın başka bir yerde bıraktığı izdir. Tokyo, Londra ya da İstanbul kapandıktan sonra şirketin ABD'deki ikizi (ADR), ülke fonu (ETF) ya da endeks vadelisi işlem görmeye devam eder; gece gelen haber önce orada fiyatlanır. Kapanıştan bu yana gölgenin hareketi, geçmişteki ilişkiyle (beta) çarpılarak ertesi açılışın boşluğu tahmin edilir. Kriptoda karşılığı Coinbase–Binance fiyat farkıdır (ABD tarafındaki talep). İlişki her varlıkta ileriye dönük sınanır; yalnızca yeterli örnekle ve belirgin isabetle doğrulanırsa skora girer.",
      en: "The Shadow Market is the trace an asset leaves elsewhere while its exchange is closed. After Tokyo, London or Istanbul close, the company's US twin (ADR), country ETF or index futures keep trading, and overnight news is priced there first. The shadow's move since the close, multiplied by the historical relationship (beta), forecasts the next opening gap. For crypto the equivalent is the Coinbase–Binance price gap (US-side demand). The relationship is tested walk-forward for each asset and only enters the score once verified with enough cases and a clear hit rate.",
    },
    kontroller: ["shadow"],
    ek: (b) => {
      const g = b.data.analysis.golge;
      if (!g) return [m(b, { tr: "Bu varlık için bir gölge bulunamadı.", en: "No shadow was found for this asset." })];
      const isabet = Math.round(g.isabet * 100);
      return [
        m(b, {
          tr: `Bu varlığın gölgesi ${g.golgeTicker}. İleriye dönük sınamada yön isabeti %${isabet} (${g.isabetOrnegi} örnek); ${g.dogrulandi ? "doğrulandı ve skora dahil." : "henüz doğrulanmadı, skora dahil değil."}`,
          en: `This asset's shadow is ${g.golgeTicker}. In the walk-forward test its direction hit rate is ${isabet}% (${g.isabetOrnegi} cases); ${g.dogrulandi ? "it is verified and included in the score." : "it is not verified yet and not in the score."}`,
        }),
      ];
    },
  },
  {
    id: "balina",
    anahtar: ["balina", "whale", "buyuk islem", "buyuk oyuncu", "buyuk emir", "big trade", "large trade"],
    tanim: {
      tr: "Balina hareketi, büyük oyuncuların piyasada bıraktığı izdir. Burada hacmi son 20 mumun ortalamasının en az 2,2 katı olan mumlar \"balina mumu\" sayılır. Kriptoda Binance'in verdiği \"piyasa emriyle alan\" hacmi sayesinde bu büyük hacmi alıcıların mı satıcıların mı sürüklediği ölçülür; hisse, emtia ve dövizde mumun yönü kullanılır. Son 30 mumdaki balina mumları büyüklük ve yakınlığa göre tartılıp -%100 (balinalar satıyor) ile +%100 (alıyor) arası tek bir \"balina akışı\" değerine çevrilir ve skora bir gösterge olarak katılır.",
      en: "Whale activity is the footprint large players leave. Here a candle with volume at least 2.2× the 20-candle average counts as a \"whale candle\". In crypto, Binance's taker-buy volume tells whether buyers or sellers drove that volume; for stocks, commodities and FX the candle direction is used. Whale candles in the last 30 bars are weighted by size and recency into a single \"whale flow\" from -100% (whales selling) to +100% (buying), which feeds the score as an indicator.",
    },
    kontroller: ["whale"],
    ek: (b) => {
      const out: string[] = [];
      const akis = b.data.analysis.balina?.akis;
      if (akis && akis.adet === 0) {
        out.push(
          m(b, {
            tr: `Bu varlıkta son ${akis.pencere} mumda balina mumu yok; balina akışı nötr, skora etkisi yok.`,
            en: `No whale candles in the last ${akis.pencere} on this asset; whale flow is neutral and doesn't affect the score.`,
          }),
        );
      } else if (akis) {
        out.push(
          m(b, {
            tr: `Bu varlıkta balina akışı ${yuzde(b, akis.akis * 100, 0)}: son ${akis.pencere} mumda ${akis.adet} balina mumu var; ${akis.alici} tanesi alım, ${akis.satici} tanesi satım yönlü.`,
            en: `Whale flow here is ${yuzde(b, akis.akis * 100, 0)}: ${akis.adet} whale candles in the last ${akis.pencere}; ${akis.alici} buy-side, ${akis.satici} sell-side.`,
          }),
        );
      } else {
        out.push(m(b, { tr: "Bu varlık için hacim verisi olmadığından balina akışı hesaplanamadı.", en: "No volume data for this asset, so whale flow could not be computed." }));
      }
      const bi = b.data.buyukIslemler;
      if (bi && bi.alimTutari + bi.satimTutari > 0) {
        out.push(
          m(b, {
            tr: `Binance'teki son büyük işlemlerde (${formatCompact(bi.esik, b.intl)} USDT ve üstü) ${formatCompact(bi.alimTutari, b.intl)} USDT alım, ${formatCompact(bi.satimTutari, b.intl)} USDT satım görüldü.`,
            en: `Recent large trades on Binance (${formatCompact(bi.esik, b.intl)} USDT and above): ${formatCompact(bi.alimTutari, b.intl)} USDT bought, ${formatCompact(bi.satimTutari, b.intl)} USDT sold.`,
          }),
        );
      }
      out.push(m(b, { tr: "Ayrıntılar grafiklerin altındaki balina hareketleri kartında.", en: "Details are in the whale activity card below the charts." }));
      return out;
    },
  },
  {
    id: "olay",
    anahtar: ["buyuk olay", "olay", "bosluk", "gap", "sert hareket", "sert dusus", "sert yukselis", "event", "spike"],
    tanim: {
      tr: "Büyük olaylar, son dönemde öne çıkan mumlardır: oynaklığa göre çok sert yükseliş ya da düşüş (son 60 mumun sapmasının 3 katı), fiyat boşluğu (açılışın önceki kapanıştan belirgin uzak olması) ve ortalamanın 3 katını aşan hacim patlaması. Skoru doğrudan değiştirmez; piyasada neler olduğunu görmek için bağlam sağlar.",
      en: "Big events are standout candles: unusually sharp rises or drops (3× the recent 60-candle deviation), price gaps (an open far from the previous close) and volume spikes above 3× average. They don't change the score directly; they give context on what happened.",
    },
    ek: (b) => {
      const ol = b.data.analysis.balina?.olaylar ?? [];
      if (!ol.length) return [m(b, { tr: "Son dönemde büyük bir olay görülmedi.", en: "No big events in the recent period." })];
      const ad: Record<string, Metin> = {
        hacim: { tr: "hacim patlaması", en: "volume spike" },
        "sert-yukselis": { tr: "sert yükseliş", en: "sharp rise" },
        "sert-dusus": { tr: "sert düşüş", en: "sharp drop" },
        "bosluk-yukari": { tr: "yukarı boşluk", en: "gap up" },
        "bosluk-asagi": { tr: "aşağı boşluk", en: "gap down" },
      };
      return [
        m(b, { tr: `Bu varlıkta son ${ol.length} olay:`, en: `Latest ${ol.length} events on this asset:` }),
        ...ol.slice(0, 5).map(
          (o) => `• ${new Date(o.zaman).toLocaleDateString(b.intl, { day: "numeric", month: "short" })}: ${ad[o.tur]?.[b.dil] ?? o.tur} ${yuzde(b, o.degisim)}`,
        ),
      ];
    },
  },
  {
    id: "seviye",
    anahtar: ["destek", "desteg", "direnc", "seviye", "support", "resistance", "level"],
    tanim: {
      tr: "Destek, fiyatın daha önce düşüşü durdurduğu (alıcıların girdiği) bölgedir; direnç ise yükselişin durduğu (satıcıların girdiği) bölgedir. Seviyeye ne kadar çok dokunulmuşsa o kadar güçlü kabul edilir. Bir direnç kırılınca çoğu zaman desteğe, bir destek kırılınca dirence dönüşür. Yüzde, seviyenin şu anki fiyata uzaklığıdır.",
      en: "Support is a zone where falls have stopped before (buyers stepped in); resistance is where rises have stopped (sellers stepped in). The more touches, the stronger the level. A broken resistance often becomes support and vice versa. The percentage is the distance from the current price.",
    },
    ek: (b) => {
      const { supports, resistances } = b.data.analysis.levels;
      const satir = (l: { price: number; distancePercent: number; strength: number }) =>
        `${fiyat(b, l.price)} (${yuzde(b, l.distancePercent)}, ${m(b, { tr: "güç", en: "strength" })} ${l.strength}/5)`;
      const out: string[] = [];
      if (supports.length) out.push(m(b, { tr: "Destekler: ", en: "Supports: " }) + supports.slice(0, 3).map(satir).join("; "));
      if (resistances.length) out.push(m(b, { tr: "Dirençler: ", en: "Resistances: " }) + resistances.slice(0, 3).map(satir).join("; "));
      if (!out.length) out.push(m(b, { tr: "Bu varlıkta belirgin bir seviye bulunamadı.", en: "No clear levels were found for this asset." }));
      return out;
    },
  },
  {
    id: "plan",
    anahtar: ["stop", "zarar kes", "hedef", "giris", "risk odul", "islem plani", "target", "entry", "take profit", "risk reward"],
    tanim: {
      tr: "Sayfadaki işlem planı bir senaryodur, öneri değildir. Zarar kes (stop) seviyesi, fiyattan 1,5 ATR uzakta ya da son 12 mumun dibinin/tepesinin hemen ötesinde, hangisi daha uzaksa oraya konur. İlk hedef en yakın uygun direnç/destek, sonrakiler riskin 1,618 ve 2,618 katıdır. Risk/ödül oranı, ilk hedefe olan mesafenin stop mesafesine oranıdır; 1'in altı, olası kazancın olası kayıptan küçük olduğu anlamına gelir.",
      en: "The trade plan on the page is a scenario, not a recommendation. The stop sits 1.5 ATR from price or just beyond the last 12 candles' low/high, whichever is farther. The first target is the nearest suitable resistance/support; the others are 1.618× and 2.618× the risk. Risk/reward is the distance to the first target divided by the stop distance; below 1 means the potential gain is smaller than the potential loss.",
    },
    ek: (b) => {
      const p = b.data.analysis.trade;
      const yon = p.side === "LONG" ? m(b, { tr: "yükseliş", en: "long" }) : m(b, { tr: "düşüş", en: "short" });
      const out = [
        m(b, {
          tr: `Bu varlıkta senaryo ${yon} yönlü: giriş ${fiyat(b, p.entry)}, stop ${fiyat(b, p.stopLoss)} (risk %${formatNumber(p.riskPercent, b.intl, 1)}), hedefler ${p.targets.map((x) => fiyat(b, x)).join(" / ")}, risk/ödül ${formatNumber(p.riskReward, b.intl, 2)}.`,
          en: `The scenario here is ${yon}: entry ${fiyat(b, p.entry)}, stop ${fiyat(b, p.stopLoss)} (risk ${formatNumber(p.riskPercent, b.intl, 1)}%), targets ${p.targets.map((x) => fiyat(b, x)).join(" / ")}, risk/reward ${formatNumber(p.riskReward, b.intl, 2)}.`,
        }),
      ];
      if (p.advisory) {
        out.push(m(b, { tr: "Sinyal zayıf olduğu için plan yalnızca bir senaryo olarak gösteriliyor.", en: "Because the signal is weak, the plan is shown only as a scenario." }));
      }
      return out;
    },
  },
  {
    id: "oynaklik",
    anahtar: ["atr", "oynakl", "volatil", "dalgalanma", "volatility"],
    tanim: {
      tr: "Oynaklık, fiyatın ne kadar sert dalgalandığıdır. ATR (Ortalama Gerçek Aralık), bir mumda fiyatın ortalama ne kadar hareket ettiğini gösterir; stop mesafesi ve pozisyon büyüklüğü ayarlamak için kullanılır. Yüksek oynaklık hem fırsat hem risk demektir.",
      en: "Volatility is how sharply price swings. ATR (Average True Range) shows how much price moves per candle on average; it is used to size stops and positions. High volatility means both opportunity and risk.",
    },
    ek: (b) => {
      const v = b.data.analysis.volatility;
      return [
        m(b, {
          tr: `Bu varlıkta ATR fiyatın %${formatNumber(v.atrPercent, b.intl, 2)}'i kadar; oynaklık: ${b.t(v.regimeKey as DictionaryKey)}.`,
          en: `ATR here is ${formatNumber(v.atrPercent, b.intl, 2)}% of price; volatility: ${b.t(v.regimeKey as DictionaryKey)}.`,
        }),
      ];
    },
  },
  {
    id: "risk",
    anahtar: ["risk", "tehlike", "dikkat", "danger", "warning"],
    tanim: {
      tr: "Sayfadaki riskler, analizin bozulabileceği durumları ve dikkat edilmesi gereken noktaları özetler.",
      en: "The risks on the page summarise what could invalidate the analysis and what to watch out for.",
    },
    ek: (b) => {
      const r = b.data.commentary.risks;
      if (!r.length) return [m(b, { tr: "Bu analizde ayrıca belirtilmiş bir risk yok.", en: "No specific risks are listed for this analysis." })];
      return r.slice(0, 4).map((x) => `• ${x}`);
    },
  },
  {
    id: "rejim",
    anahtar: ["rejim", "trend", "yatay", "piyasa durumu", "regime", "ranging", "sideways"],
    tanim: {
      tr: "Piyasa rejimi, fiyatın şu an trendli mi yoksa yatay mı hareket ettiğini söyler. Bu önemlidir çünkü göstergeler rejime göre farklı okunur: trendde ortalamalar ve kırılımlar, yatay piyasada RSI ve Bollinger gibi aşırı alım/satım göstergeleri daha iyi çalışır.",
      en: "The market regime says whether price is trending or ranging right now. It matters because indicators are read differently: in a trend, averages and breakouts work better; in a range, overbought/oversold tools like RSI and Bollinger do.",
    },
    ek: (b) => {
      const a = b.data.analysis;
      return [
        m(b, {
          tr: `Bu varlıkta rejim: ${b.t(a.regime.key as DictionaryKey)}; trend gücü: ${b.t(a.trendStrength.labelKey as DictionaryKey)}.`,
          en: `Regime here: ${b.t(a.regime.key as DictionaryKey)}; trend strength: ${b.t(a.trendStrength.labelKey as DictionaryKey)}.`,
        }),
      ];
    },
  },
  {
    id: "gecmis",
    anahtar: ["gecmis", "backtest", "isabet", "basari orani", "dogruluk", "hit rate", "accuracy", "track record"],
    tanim: {
      tr: "Geçmiş sınaması, aynı yöntemin bu varlığın geçmiş verisinde verdiği sinyallerden sonra fiyatın gerçekten o yöne gidip gitmediğini ölçer. İsabet oranı, sinyalsiz rastgele bir anın taban oranıyla kıyaslanır; ancak taban oranın üstündeyse sinyalin bir üstünlüğü var demektir. Geçmiş başarı geleceği garanti etmez.",
      en: "The backtest checks whether, after past signals from the same method on this asset, price actually moved that way. The hit rate is compared with the base rate of a random moment; only above that does the signal have an edge. Past success does not guarantee the future.",
    },
    ek: (b) => {
      const bt = b.data.analysis.backtest;
      if (!bt) return [m(b, { tr: "Bu varlık için geçmiş sınamasına yetecek veri yok.", en: "Not enough data to backtest this asset." })];
      const out: string[] = [];
      const yaz = (ad: Metin, s: NonNullable<typeof bt.buy>) =>
        out.push(
          m(b, {
            tr: `• ${ad.tr}: ${s.signals} sinyal, ${bt.horizon} mum sonra isabet %${Math.round(s.hitRate * 100)} (taban oran %${Math.round(s.baseRate * 100)})${s.reliable ? "" : ", örnek az"}.`,
            en: `• ${ad.en}: ${s.signals} signals, hit rate ${Math.round(s.hitRate * 100)}% after ${bt.horizon} candles (base rate ${Math.round(s.baseRate * 100)}%)${s.reliable ? "" : ", small sample"}.`,
          }),
        );
      if (bt.buy) yaz({ tr: "Yükseliş sinyalleri", en: "Bullish signals" }, bt.buy);
      if (bt.sell) yaz({ tr: "Düşüş sinyalleri", en: "Bearish signals" }, bt.sell);
      return out;
    },
  },
  {
    id: "fibonacci",
    anahtar: ["fibonacci", "fibo", "1 618", "0 618", "altin oran", "golden ratio"],
    tanim: {
      tr: "Fibonacci oranları (0,382, 0,618, 1,618, 2,618…) teknik analizde düzeltme ve hedef seviyelerini tahmin etmek için kullanılır. Bu sayfada işlem planındaki ikinci ve üçüncü hedefler, riskin 1,618 ve 2,618 katı olarak bu oranlarla hesaplanır.",
      en: "Fibonacci ratios (0.382, 0.618, 1.618, 2.618…) are used in technical analysis to estimate pullback and target levels. On this page the second and third targets in the trade plan are 1.618× and 2.618× the risk.",
    },
  },
  {
    id: "haber",
    anahtar: ["haber", "gelisme", "aciklama", "bilanco", "news", "headline", "earnings"],
    tanim: {
      tr: "Bu varlıkla ilgili güncel haberler, sayfanın üstündeki Haberler sekmesinde. Teknik analiz haberleri hesaba katmaz; önemli bir haber sonrası fiyat göstergelerden bağımsız sert hareket edebilir.",
      en: "Recent news about this asset is in the News tab at the top of the page. Technical analysis doesn't account for news; after major news price can move sharply regardless of the indicators.",
    },
  },
  {
    id: "demo",
    anahtar: ["demo", "sanal", "deneme", "paper", "practice"],
    tanim: {
      tr: "Demo işlem sekmesinde her hesaba 100.000 $ sanal bakiye verilir; gerçek fiyatlarla alım satım yapıp stratejinizi para riske atmadan deneyebilirsiniz. Bu sayfadaki \"Demo işlemde dene\" bağlantısı sizi doğrudan bu varlıkla oraya götürür.",
      en: "The Demo trading tab gives every account $100,000 in virtual balance; you can trade at real prices and test your strategy without risking money. The \"Try in demo trading\" link on this page takes you there with this asset selected.",
    },
  },
  {
    id: "grafik",
    anahtar: ["grafik", "yakinlas", "uzaklas", "zoom", "kaydir", "mum grafik", "chart", "candle", "candlestick", "pan"],
    tanim: {
      tr: "Grafikte fare tekerleğiyle yakınlaşıp uzaklaşabilir, sürükleyerek sağa sola kaydırabilirsiniz; alttaki gezinme çubuğunu da sürükleyebilirsiniz. Fare imlecinin bulunduğu noktadaki fiyat ve zaman, kenarlardaki etiketlerde görünür. Telefonda iki parmakla yakınlaşıp tek parmakla kaydırabilirsiniz. Her mum bir dönemi gösterir: gövde açılış ile kapanış, fitiller o dönemin en yüksek ve en düşük fiyatıdır; yeşil mum yükselişle, kırmızı mum düşüşle kapanmıştır.",
      en: "On the chart, scroll to zoom and drag to pan; you can also drag the navigator bar below. The price and time at the cursor appear in the edge labels. On a phone, pinch to zoom and swipe to pan. Each candle is one period: the body spans open to close, the wicks show the high and low; green closed up, red closed down.",
    },
  },
  {
    id: "periyot",
    anahtar: ["periyot", "zaman dilimi", "gunluk", "haftalik", "saatlik", "interval", "timeframe", "time frame"],
    tanim: {
      tr: "Periyot, her mumun kapsadığı süredir (ör. 1 saat, 4 saat, günlük). Kısa periyotlar daha hızlı ama daha gürültülü, uzun periyotlar daha yavaş ama daha güvenilir sinyal verir. Periyodu değiştirince bütün analiz o zaman dilimine göre yeniden hesaplanır.",
      en: "The timeframe is how long each candle covers (e.g. 1 hour, 4 hours, daily). Shorter timeframes give faster but noisier signals; longer ones slower but more reliable. Changing the timeframe recalculates the whole analysis for it.",
    },
    ek: (b) => [m(b, { tr: `Şu an seçili periyot: ${b.data.analysis.interval}.`, en: `Current timeframe: ${b.data.analysis.interval}.` })],
  },
];

const SELAM = ["merhaba", "selam", "selamlar", "hey", "hello", "hi", "gunaydin", "iyi aksamlar"];
const TESEKKUR = ["tesekkur", "sagol", "sagolun", "eyvallah", "thanks", "thank you", "thx"];

/* ────────────────────────── Eşleştirme ────────────────────────── */

/** Kelimenin soru içinde geçip geçmediği (Türkçe eklere izin verilir). */
function geciyor(soru: string, kelimeler: string[], anahtar: string): boolean {
  if (anahtar.includes(" ")) return ` ${soru} `.includes(` ${anahtar}`);
  // Kısa kısaltmalar (RSI, ATR, EMA…) tam kelime olmalı; "emanet" EMA değildir.
  if (anahtar.length <= 3) return kelimeler.includes(anahtar);
  return kelimeler.some((k) => k.startsWith(anahtar));
}

/** Soruyla eşleşen konular, en güçlü eşleşme başta. */
export function konulariBul(soru: string): string[] {
  const s = sadelestir(soru);
  const kelimeler = s.split(" ").filter(Boolean);
  const puanlar: { id: string; puan: number; sira: number }[] = [];
  KONULAR.forEach((k, sira) => {
    let puan = 0;
    for (const a of k.anahtar) if (geciyor(s, kelimeler, a)) puan += a.includes(" ") ? 2 : 1;
    if (puan > 0) puanlar.push({ id: k.id, puan, sira });
  });
  // Tavsiye sorusu her zaman önce yanıtlanır (sınır açıkça söylenmeli).
  puanlar.sort((x, y) => (x.id === "tavsiye" ? -1 : y.id === "tavsiye" ? 1 : y.puan - x.puan || x.sira - y.sira));
  return puanlar.slice(0, 3).map((p) => p.id);
}

function konuYaniti(b: Baglam, konu: Konu, kisa: boolean): string {
  const parcalar: string[] = [m(b, konu.tanim)];
  const satirlar: string[] = [];
  for (const id of konu.kontroller ?? []) {
    const c = kontrol(b, id);
    if (c) satirlar.push(kontrolSatiri(b, c));
  }
  if (satirlar.length) {
    parcalar.push(m(b, { tr: `${b.data.analysis.instrument.ticker} için sayfada:`, en: `On the page for ${b.data.analysis.instrument.ticker}:` }) + "\n" + satirlar.join("\n"));
  }
  const ek = konu.ek?.(b) ?? [];
  if (ek.length) parcalar.push(ek.join("\n"));
  // Birden çok konu birlikte yanıtlanırken tanım kısa tutulur.
  if (kisa && parcalar[0].length > 420) parcalar[0] = parcalar[0].slice(0, parcalar[0].indexOf(". ", 200) + 1) || parcalar[0];
  return parcalar.join("\n\n");
}

function genelYanit(b: Baglam): string {
  const a = b.data.analysis;
  const ozet = b.data.plain?.baslik
    ? `${b.data.plain.baslik}`
    : m(b, {
        tr: `${a.instrument.ticker} için teknik görünüm ${sinyalAdi(b)} (skor ${Math.round(a.score)}, güven %${a.confidence}).`,
        en: `The technical view for ${a.instrument.ticker} is ${sinyalAdi(b)} (score ${Math.round(a.score)}, confidence ${a.confidence}%).`,
      });
  return [
    m(b, {
      tr: "Bu soruyu tam anlayamadım. Kısaca bu sayfadaki durum:",
      en: "I couldn't quite match that question. Here is the short version of this page:",
    }),
    ozet,
    m(b, {
      tr: "Şunları sorabilirsiniz: skor ve güven, RSI, MACD, Bollinger, hareketli ortalamalar, ADX, hacim, balina akışı, büyük olaylar, destek ve direnç, stop ve hedefler, oynaklık, geçmiş sınaması, formasyonlar, grafiği kullanma, Haberler ve Demo işlem.",
      en: "You can ask about: score and confidence, RSI, MACD, Bollinger, moving averages, ADX, volume, whale flow, big events, support and resistance, stop and targets, volatility, the backtest, patterns, using the chart, News and Demo trading.",
    }),
  ].join("\n\n");
}

/**
 * Soruya yerel (ücretsiz) yanıt üretir. `onceki`, bir önceki sorunun
 * konularıdır: "peki neden?" gibi devam sorularında o konuya dönülür.
 */
export function yerelYanit(
  soru: string,
  data: AnalyzeResponse,
  t: Translator,
  intl: string,
  dil: AsistanDili,
  onceki: string[] = [],
): { metin: string; konular: string[] } {
  const b: Baglam = { data, t, intl, dil };
  const s = sadelestir(soru);
  const kelimeler = s.split(" ");
  let konular = konulariBul(soru);

  if (!konular.length) {
    if (TESEKKUR.some((x) => geciyor(s, kelimeler, x))) {
      return { metin: m(b, { tr: "Rica ederim. Başka merak ettiğiniz bir şey olursa sorabilirsiniz.", en: "You're welcome. Ask anytime if something else is unclear." }), konular: onceki };
    }
    if (SELAM.some((x) => geciyor(s, kelimeler, x)) && kelimeler.length <= 4) {
      return {
        metin: m(b, {
          tr: "Merhaba! Bu sayfadaki analizle ilgili anlamadığınız bir terim ya da sayı varsa sorun; sade bir dille açıklayayım.",
          en: "Hi! If any term or number in this analysis is unclear, just ask and I'll explain it in plain language.",
        }),
        konular: onceki,
      };
    }
    // Kısa devam sorusu ("neden?", "bu ne demek?") → önceki konu.
    if (onceki.length && kelimeler.length <= 6) konular = onceki.slice(0, 1);
  }

  if (!konular.length) return { metin: genelYanit(b), konular: [] };

  const kisa = konular.length > 1;
  const metin = konular
    .map((id) => KONULAR.find((k) => k.id === id))
    .filter((k): k is Konu => !!k)
    .map((k) => konuYaniti(b, k, kisa))
    .join("\n\n―――\n\n");
  return { metin, konular };
}
