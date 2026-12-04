/**
 * "Skor neden değişti?" — iki analiz arasındaki farkın gerekçesi.
 *
 * Skor, göstergelerin ağırlıklı ortalamasıdır:
 *     skor = Σ (ağırlık × yön) / Σ ağırlık × 100
 * Bu yüzden her göstergenin skora **puan olarak katkısı** tam hesaplanabilir
 * ve iki an arasındaki katkı farklarının toplamı, skor farkına birebir eşittir.
 * Kullanıcıya "MACD 14 puan düşürdü, hacim 9 puan" diye söylenen şey bir
 * yorum değil, aritmetiktir.
 *
 * Bir göstergenin ağırlığı piyasa durumuna göre değişir (trendde trend
 * takipçileri öne çıkar); bu yüzden yönü hiç değişmeyen bir gösterge de
 * katkısını değiştirebilir. Bu da gerçek bir sebeptir ve öyle gösterilir.
 */

import type { Analysis, SignalLabel } from "./analysis";
import { intervalMinutes, type Interval } from "./markets/types";

export type Katki = {
  id: string;
  labelKey: string;
  /** Önceki andaki katkı (puan); o an yoksa null. */
  onceki: number | null;
  /** Şimdiki katkı (puan); şimdi yoksa null. */
  simdi: number | null;
  /** Fark (puan). */
  fark: number;
};

export type SkorDegisimi = {
  onceki: { skor: number; sinyal: SignalLabel; zaman: number };
  simdi: { skor: number; sinyal: SignalLabel };
  /** Kaç mum geriye bakıldı. */
  mum: number;
  /** Mutlak farka göre sıralı, en çok etkileyen önce. */
  katkilar: Katki[];
};

/** Her göstergenin skora katkısı (puan). Toplamı skora eşittir. */
export function katkiHaritasi(analysis: Analysis): Map<string, { labelKey: string; puan: number }> {
  const toplam = analysis.checks.reduce((s, c) => s + c.weight, 0);
  const harita = new Map<string, { labelKey: string; puan: number }>();
  for (const c of analysis.checks) {
    harita.set(c.id, { labelKey: c.labelKey, puan: toplam === 0 ? 0 : ((c.weight * c.direction) / toplam) * 100 });
  }
  return harita;
}

/**
 * Karşılaştırma için kaç mum geriye gidilir: yaklaşık bir günlük süre,
 * en az 1, en çok 48 mum (gün içi kısa periyotta bir gün 300 mumun büyük
 * bölümünü yer, geriye analiz edecek veri kalmaz).
 */
export function karsilastirmaMumu(interval: Interval): number {
  const dk = intervalMinutes(interval);
  return Math.max(1, Math.min(48, Math.round(1440 / dk)));
}

export function skorDegisimi(simdi: Analysis, onceki: Analysis, mum: number, oncekiZaman: number): SkorDegisimi {
  const a = katkiHaritasi(onceki);
  const b = katkiHaritasi(simdi);
  const idler = new Set([...a.keys(), ...b.keys()]);
  const katkilar: Katki[] = [];
  for (const id of idler) {
    const x = a.get(id);
    const y = b.get(id);
    const fark = (y?.puan ?? 0) - (x?.puan ?? 0);
    katkilar.push({
      id,
      labelKey: (y ?? x)!.labelKey,
      onceki: x ? Number(x.puan.toFixed(1)) : null,
      simdi: y ? Number(y.puan.toFixed(1)) : null,
      fark: Number(fark.toFixed(1)),
    });
  }
  katkilar.sort((p, q) => Math.abs(q.fark) - Math.abs(p.fark));
  return {
    onceki: { skor: onceki.score, sinyal: onceki.signal, zaman: oncekiZaman },
    simdi: { skor: simdi.score, sinyal: simdi.signal },
    mum,
    katkilar,
  };
}
