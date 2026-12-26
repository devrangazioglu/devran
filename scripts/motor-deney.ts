/**
 * Motor ayar denemesi: yalnızca güncel motoru, kaydedilmiş gerçek mumlarla
 * ölçer ve sonucu piyasa ve dönem (ilk yarı / ikinci yarı / tümü) bazında
 * tek tabloda verir.
 *
 * `motor-karsilastir` eski ve yeni motoru yarıştırır ve ağdan veri çeker;
 * bu betik ise ayar yaparken her değişikliği saniyeler içinde sınamak için:
 * bir değişiklik ancak iki yarıda da üstünlüğü artırıyorsa alınır.
 *
 * Mumlar `Motor ölçümü` iş akışının kütüğündeki dökümden çıkarılır:
 *   MUM_DOSYASI=mumlar.json npm run motor-deney
 */

import { readFileSync } from "node:fs";

import { analyze, isBuySignal, isSellSignal } from "../lib/analysis";
import type { Candle, Instrument, MarketId } from "../lib/markets/types";

const ISINMA = 210;
const ESIK = Number(process.env.ESIK ?? 18);
const UFUKLAR = [5, 10, 20];

type Hedef = { market: MarketId; symbol: string; endeks: string | null };

const BIST = ["THYAO", "GARAN", "ASELS", "BIMAS", "EREGL", "KCHOL", "SISE", "TUPRS", "AKBNK", "FROTO", "TCELL", "SAHOL"];
const ABD = ["AAPL", "MSFT", "NVDA", "AMZN", "JPM", "XOM", "KO", "TSLA", "META", "WMT", "JNJ", "BA"];
const HEDEFLER: Hedef[] = [
  ...BIST.map((s): Hedef => ({ market: "bist", symbol: `${s}.IS`, endeks: "XU100.IS" })),
  ...ABD.map((symbol): Hedef => ({ market: "abd", symbol, endeks: "^GSPC" })),
  ...["GC=F", "SI=F", "CL=F", "USDTRY=X", "EURUSD=X", "GBPUSD=X"].map(
    (symbol): Hedef => ({ market: "emtia", symbol, endeks: null }),
  ),
  ...["BTC-USD", "ETH-USD", "SOL-USD", "BNB-USD"].map(
    (symbol): Hedef => ({ market: "kripto", symbol, endeks: symbol === "BTC-USD" ? null : "BTC-USD" }),
  ),
];

type Hucre = { n: number; yukari: number; asagi: number; alN: number; alT: number; satN: number; satT: number; alG: number; satG: number };
const bos = (): Hucre => ({ n: 0, yukari: 0, asagi: 0, alN: 0, alT: 0, satN: 0, satT: 0, alG: 0, satG: 0 });

/** piyasa → dönem → ufuk → sayaç */
const tablo = new Map<string, Map<string, Map<number, Hucre>>>();
function hucre(piyasa: string, donem: string, ufuk: number): Hucre {
  let p = tablo.get(piyasa);
  if (!p) tablo.set(piyasa, (p = new Map()));
  let d = p.get(donem);
  if (!d) p.set(donem, (d = new Map()));
  let h = d.get(ufuk);
  if (!h) d.set(ufuk, (h = bos()));
  return h;
}

/** sınıf → gösterge → dönem → [oy>0 z toplamı, n, oy<0 z toplamı, n] */
const bilesen = new Map<string, Map<string, Record<string, [number, number, number, number]>>>();
function bilesenEkle(sinif: string, id: string, donem: string, oy: number, z: number): void {
  if (Math.abs(oy) < 0.15) return;
  let s = bilesen.get(sinif);
  if (!s) bilesen.set(sinif, (s = new Map()));
  let g = s.get(id);
  if (!g) s.set(id, (g = { ilk: [0, 0, 0, 0], son: [0, 0, 0, 0] }));
  const r = g[donem];
  if (oy > 0) {
    r[0] += z;
    r[1]++;
  } else {
    r[2] += z;
    r[3]++;
  }
}

function tur(h: Hedef): Instrument["kind"] {
  if (h.market === "kripto") return "kripto";
  if (h.market === "emtia") return h.symbol.endsWith("=X") ? "doviz" : "emtia";
  return "hisse";
}

function main(): void {
  const dosya = process.env.MUM_DOSYASI;
  if (!dosya) throw new Error("MUM_DOSYASI gerekli");
  const veri = JSON.parse(readFileSync(dosya, "utf8")) as Record<string, Candle[]>;

  for (const hedef of HEDEFLER) {
    const mumlar = veri[hedef.symbol];
    if (!mumlar || mumlar.length < ISINMA + 60) continue;
    const endeks = hedef.endeks ? veri[hedef.endeks] : undefined;
    const instrument: Instrument = {
      id: `${hedef.market}:${hedef.symbol}`,
      market: hedef.market,
      symbol: hedef.symbol,
      name: hedef.symbol,
      ticker: hedef.symbol,
      currency: "USD",
      kind: tur(hedef),
    };
    const orta = ISINMA + Math.floor((mumlar.length - ISINMA) / 2);
    // Endeksin yönü (gün → +1/−1): kapanış EMA'nın üstünde mi.
    let endeksYon: Map<number, number> | null = null;
    if (endeks && (hedef.market === "bist" || hedef.market === "abd")) {
      endeksYon = new Map();
      const per = Number(process.env.ENDEKS_EMA ?? 50);
      const k = 2 / (per + 1);
      let e = endeks[0].close;
      for (const m of endeks) {
        e = m.close * k + e * (1 - k);
        endeksYon.set(Math.floor(m.openTime / 86_400_000), m.close >= e ? 1 : -1);
      }
    }
    for (let i = ISINMA; i < mumlar.length; i++) {
      const dilim = mumlar.slice(Math.max(0, i + 1 - Number(process.env.PENCERE ?? 300)), i + 1);
      const sonuc = analyze(instrument, "1d", dilim, "canli", {
        backtest: process.env.SINYAL === "1",
        benchmark: endeks ? { ticker: hedef.endeks as string, candles: endeks } : null,
      });
      const skor = sonuc.score;
      const esikSat = Number(process.env.ESIK_SAT ?? ESIK);
      let c = skor >= ESIK ? 1 : skor <= -esikSat ? -1 : 0;
      // SINYAL=1: eşik yerine motorun verdiği görünüm (histerezis ve kendi
      // geçmişine göre bastırma dahil) ölçülür.
      if (process.env.SINYAL === "1") c = isBuySignal(sonuc.signal) ? 1 : isSellSignal(sonuc.signal) ? -1 : 0;
      // Deneme: hisselerde sinyali endeksin yönüyle süz.
      if (endeksYon && (process.env.SAT_FILTRE || process.env.AL_FILTRE)) {
        const yon = endeksYon.get(Math.floor(mumlar[i].openTime / 86_400_000));
        if (yon !== undefined) {
          if (c < 0 && process.env.SAT_FILTRE && yon > 0) c = 0;
          if (c > 0 && process.env.AL_FILTRE && yon < 0) c = 0;
        }
      }
      const donem = i < orta ? "ilk" : "son";
      if (process.env.BILESEN === "1" && i + 10 < mumlar.length) {
        const g10 = (mumlar[i + 10].close / mumlar[i].close - 1) * 100;
        const z = g10 / (Math.max(sonuc.volatility.atrPercent, 0.05) * Math.sqrt(10));
        const sinif = hedef.market === "bist" || hedef.market === "abd" ? "hisse" : hedef.market;
        for (const ch of sonuc.checks) bilesenEkle(sinif, ch.id, donem, ch.direction, z);
        bilesenEkle(sinif, "~SKOR", donem, skor >= ESIK ? 1 : skor <= -ESIK ? -1 : 0, z);
      }
      for (const ufuk of UFUKLAR) {
        if (i + ufuk >= mumlar.length) continue;
        const getiri = (mumlar[i + ufuk].close / mumlar[i].close - 1) * 100;
        for (const [piyasa, d] of [
          [hedef.market, donem],
          [hedef.market, "tum"],
          ["TOPLAM", donem],
          ["TOPLAM", "tum"],
        ] as const) {
          const h = hucre(piyasa, d, ufuk);
          h.n++;
          if (getiri > 0) h.yukari++;
          if (getiri < 0) h.asagi++;
          if (c > 0) {
            h.alN++;
            h.alG += getiri;
            if (getiri > 0) h.alT++;
          } else if (c < 0) {
            h.satN++;
            h.satG -= getiri;
            if (getiri < 0) h.satT++;
          }
        }
      }
    }
  }

  for (const [sinif, s] of bilesen) {
    console.log(`\n── ${sinif}: oy yönündeki fark (AL ort z − SAT ort z), ilk / son yarı ──`);
    const satir = [...s.entries()].map(([id, g]) => {
      const f = (r: [number, number, number, number]) => (r[1] && r[3] ? r[0] / r[1] - r[2] / r[3] : NaN);
      return { id, ilk: f(g.ilk), son: f(g.son), n: g.ilk[1] + g.ilk[3] + g.son[1] + g.son[3] };
    });
    satir.sort((a, b) => Math.min(b.ilk, b.son) - Math.min(a.ilk, a.son));
    for (const r of satir) {
      const tutarli = r.ilk > 0 && r.son > 0 ? "+" : r.ilk < 0 && r.son < 0 ? "−" : " ";
      console.log(`${r.id.padEnd(22)} ${r.ilk.toFixed(3).padStart(7)} ${r.son.toFixed(3).padStart(7)}  ${tutarli}  n=${r.n}`);
    }
  }

  const y = (a: number, b: number) => (b === 0 ? "   —" : `${((a / b) * 100).toFixed(1)}`);
  const ufukSec = Number(process.env.UFUK ?? 10);
  console.log(`ufuk ${ufukSec} mum — üstünlük: sinyal isabeti − taban oran (puan, sinyal sayısıyla ağırlıklı)`);
  console.log("piyasa   dönem  kapsam  AL isb/taban (n)        SAT isb/taban (n)       üstünlük  AL ort  SAT ort");
  for (const piyasa of ["bist", "abd", "emtia", "kripto", "TOPLAM"]) {
    for (const donem of ["ilk", "son", "tum"]) {
      const h = tablo.get(piyasa)?.get(donem)?.get(ufukSec);
      if (!h) continue;
      const alTaban = h.yukari / Math.max(h.n, 1);
      const satTaban = h.asagi / Math.max(h.n, 1);
      const alI = h.alT / Math.max(h.alN, 1);
      const satI = h.satT / Math.max(h.satN, 1);
      const ust = ((alI - alTaban) * h.alN + (satI - satTaban) * h.satN) / Math.max(h.alN + h.satN, 1);
      console.log(
        `${piyasa.padEnd(8)} ${donem.padEnd(5)} ${y(h.alN + h.satN, h.n).padStart(6)}  ` +
          `${y(h.alT, h.alN).padStart(5)}/${(alTaban * 100).toFixed(1)} (${h.alN})`.padEnd(24) +
          `${y(h.satT, h.satN).padStart(5)}/${(satTaban * 100).toFixed(1)} (${h.satN})`.padEnd(24) +
          `${(ust * 100).toFixed(2).padStart(7)}  ${(h.alG / Math.max(h.alN, 1)).toFixed(2).padStart(6)}  ${(h.satG / Math.max(h.satN, 1)).toFixed(2).padStart(6)}`,
      );
    }
  }
}

main();
