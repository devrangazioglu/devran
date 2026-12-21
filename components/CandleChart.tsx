"use client";

/**
 * Bağımlılıksız mum grafiği (canvas).
 *
 * Fiyat paneli + hareketli ortalamalar + Bollinger bantları + hacim şeridi,
 * fare takibiyle (crosshair) OHLC bilgi kutusu.
 *
 * Yakınlaştırma iki eksende ayrı çalışır:
 *   • **Yatay** (zaman) — kaç mumun göründüğünü belirler. Tekerlek ve
 *     dokunmatik yüzeyde iki parmak sıkıştırma imlecin altındaki mumu sabit
 *     tutarak yakınlaştırır; sürükleme, yana kaydırma ve Shift+tekerlek
 *     zamanda kaydırır; telefonda iki parmak sıkıştırma ve tek parmakla yana
 *     sürükleme aynı işi yapar.
 *   • **Dikey** (fiyat) — görünen fiyat aralığını daraltır. Dar aralıklı bir
 *     bölgede mumlar tek çizgiye dönüştüğü için gerekli; sağdaki fiyat
 *     ekseninde yukarı-aşağı sürükleme ve düğmelerle çalışır.
 *
 * Görünen pencere yukarıdan yönetilebilir (`gorunum` + `onGorunum`); böylece
 * RSI ve MACD panelleri aynı zaman aralığını gösterir — grafiklerin farklı
 * aralıklara bakması yorumu tümüyle yanıltır.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { formatPrice, formatShortDate, formatTime } from "@/lib/format";
import { cssRenk, useTema } from "@/lib/tema";

export type ChartCandle = {
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type Overlays = {
  ema21?: (number | null)[];
  ema50?: (number | null)[];
  ema200?: (number | null)[];
  bbUpper?: (number | null)[];
  bbLower?: (number | null)[];
};

/** Görünen mum aralığı: `bas` ilk mumun sırası, `adet` kaç mum görüldüğü. */
export type Gorunum = { bas: number; adet: number };

const COLORS = {
  up: "#4ade80",
  down: "#f87171",
  grid: "#161f2c",
  text: "#5f6a7d",
  ema21: "#8ff0a4",
  ema50: "#60a5fa",
  ema200: "#f59e0b",
  band: "rgba(139,149,169,0.28)",
};

/** Ekranda anlamlı kalan en az mum sayısı. */
const EN_AZ_MUM = 8;
/** Dikey yakınlaştırmanın sınırı; fazlası mumları ekrandan taşırır. */
const EN_FAZLA_DIKEY = 20;

/** Düğmelerin adımı: bir tıkta görünen aralık bu oranda değişir. */
const DUGME_YATAY = 0.8;
const DUGME_DIKEY = 1.25;

const PADDING = { top: 14, right: 66, bottom: 22, left: 8 };

function sinirla(deger: number, alt: number, ust: number): number {
  return Math.max(alt, Math.min(ust, deger));
}

export default function CandleChart({
  candles,
  overlays,
  height = 380,
  showBands = true,
  intl = "tr-TR",
  gorunum = null,
  onGorunum,
  etiketler,
}: {
  candles: ChartCandle[];
  overlays?: Overlays;
  height?: number;
  showBands?: boolean;
  /** Sayı ve tarih biçimlendirmede kullanılacak Intl etiketi. */
  intl?: string;
  /** Görünen zaman aralığı; null ise tamamı. */
  gorunum?: Gorunum | null;
  onGorunum?: (gorunum: Gorunum | null) => void;
  /** Düğme ve ipucu metinleri (çeviri arayüzden gelir). */
  etiketler?: {
    yatay: string;
    dikey: string;
    sifirla: string;
    yakinlastir: string;
    uzaklastir: string;
    ipucu: string;
  };
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  // İmlecin kanvas içindeki dikey konumu (piksel): fiyat etiketi için.
  const [imlecY, setImlecY] = useState<number | null>(null);
  const [width, setWidth] = useState(900);
  const tema = useTema();

  // Dikey yakınlaştırma yalnızca bu grafiği ilgilendirir; yukarı taşınmaz.
  const [dikey, setDikey] = useState({ olcek: 1, kaydir: 0 });

  const toplam = candles.length;
  const bas = gorunum ? sinirla(gorunum.bas, 0, Math.max(toplam - EN_AZ_MUM, 0)) : 0;
  const adet = gorunum ? sinirla(gorunum.adet, EN_AZ_MUM, toplam - bas) : toplam;
  const gorunen = candles.slice(bas, bas + adet);

  /*
   * Görünen pencere bir ref'te ondalıklı tutulur. Eskiden her olay bir önceki
   * çizimin (yuvarlanmış) değerinden hesaplanıyordu: aynı karede gelen tekerlek
   * olayları birbirini eziyor, küçük adımlar yuvarlamada kayboluyordu. Artık
   * her olay bir öncekinin üstüne eklenir, üst bileşene kare başına bir kez
   * (yuvarlanmış olarak) bildirilir.
   */
  const pencereRef = useRef({ bas, adet });
  useEffect(() => {
    const p = pencereRef.current;
    if (Math.round(p.bas) !== bas || Math.round(p.adet) !== adet) pencereRef.current = { bas, adet };
  }, [bas, adet]);

  const kareRef = useRef(0);
  useEffect(() => () => cancelAnimationFrame(kareRef.current), []);

  /** Zaman aralığını değiştirir; sınırları burada tek yerde korunur. */
  const pencereyiAyarla = useCallback(
    (yeniBas: number, yeniAdet: number) => {
      if (!onGorunum || toplam === 0) return;
      const kapsam = sinirla(yeniAdet, Math.min(EN_AZ_MUM, toplam), toplam);
      const baslangic = sinirla(yeniBas, 0, toplam - kapsam);
      pencereRef.current = { bas: baslangic, adet: kapsam };
      if (kareRef.current) return;
      kareRef.current = requestAnimationFrame(() => {
        kareRef.current = 0;
        const p = pencereRef.current;
        const a = sinirla(Math.round(p.adet), Math.min(EN_AZ_MUM, toplam), toplam);
        const b = sinirla(Math.round(p.bas), 0, toplam - a);
        // Tamamı görünüyorsa "yakınlaştırma yok" durumuna dönülür.
        onGorunum(a >= toplam ? null : { bas: b, adet: a });
      });
    },
    [onGorunum, toplam],
  );

  const sifirla = useCallback(() => {
    pencereRef.current = { bas: 0, adet: toplam };
    onGorunum?.(null);
    setDikey({ olcek: 1, kaydir: 0 });
  }, [onGorunum, toplam]);

  /** Yatay yakınlaştırma; `capa` 0–1 arası, sabit kalacak noktanın oranı. */
  const yataySeviye = useCallback(
    (carpan: number, capa = 0.5) => {
      const p = pencereRef.current;
      const yeniAdet = sinirla(p.adet * carpan, Math.min(EN_AZ_MUM, toplam), toplam);
      // İmlecin altındaki mum yerinde kalsın.
      const merkez = p.bas + p.adet * capa;
      pencereyiAyarla(merkez - yeniAdet * capa, yeniAdet);
    },
    [toplam, pencereyiAyarla],
  );

  /** Zamanda kaydırma (mum sayısı; artı = ileri). */
  const yatayKaydir = useCallback(
    (mum: number) => {
      const p = pencereRef.current;
      pencereyiAyarla(p.bas + mum, p.adet);
    },
    [pencereyiAyarla],
  );

  const dikeySeviye = useCallback((carpan: number) => {
    setDikey((onceki) => {
      const olcek = sinirla(onceki.olcek * carpan, 1, EN_FAZLA_DIKEY);
      // Tam görünüme dönünce kaydırma da sıfırlanır; fiyat kenarda kalmasın.
      return { olcek, kaydir: olcek === 1 ? 0 : onceki.kaydir };
    });
  }, []);

  // Kapsayıcı genişliğini izle.
  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) setWidth(Math.max(entry.contentRect.width, 320));
    });
    observer.observe(element);
    setWidth(Math.max(element.clientWidth, 320));
    return () => observer.disconnect();
  }, []);

  /* ────────────────── Fare tekerleği ve dokunma ────────────────── */

  // Dinleyiciler bir kez bağlanır, güncel fonksiyonlara ref üzerinden ulaşır.
  const islevRef = useRef({ yataySeviye, yatayKaydir, dikeySeviye, toplam, gorunenAdet: gorunen.length });
  islevRef.current = { yataySeviye, yatayKaydir, dikeySeviye, toplam, gorunenAdet: gorunen.length };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // React'in onWheel'i edilgen (passive) olduğu için sayfayı kaydırmayı
    // engelleyemiyor; dinleyici elle, passive:false ile bağlanır.
    const tekerlek = (event: WheelEvent) => {
      event.preventDefault();
      const { yataySeviye: yakinlas, yatayKaydir: kaydir } = islevRef.current;

      // Delta piksele çevrilir (satır/sayfa kipi tarayıcıya göre değişir) ve
      // tek olayın etkisi sınırlanır; dokunmatik yüzeyler çok sayıda küçük,
      // fareler az sayıda büyük olay gönderir, ikisi de aynı hızda hissettirir.
      const kip = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const dx = sinirla(event.deltaX * kip, -240, 240);
      const dy = sinirla(event.deltaY * kip, -240, 240);
      const rect = canvas.getBoundingClientRect();
      const plotWidth = rect.width - PADDING.left - PADDING.right;

      // Yana kaydırma: dokunmatik yüzeyde iki parmakla yana, farede Shift+tekerlek.
      const yana = event.shiftKey ? dy || dx : Math.abs(dx) > Math.abs(dy) ? dx : 0;
      if (yana) {
        kaydir((yana / plotWidth) * pencereRef.current.adet);
        return;
      }
      if (!dy) return;

      // Yakınlaştırma üstel: her piksel aynı oranda etki eder. Dokunmatik
      // yüzeyde iki parmak sıkıştırma tarayıcıya Ctrl+tekerlek olarak gelir
      // ve delta değerleri küçüktür; ona daha yüksek hassasiyet verilir.
      const carpan = Math.exp(dy * (event.ctrlKey ? 0.012 : 0.0016));
      const capa = sinirla((event.clientX - rect.left - PADDING.left) / plotWidth, 0, 1);
      yakinlas(carpan, capa);
    };

    // Dokunma: tek parmak yana sürükleme kaydırır (dikey hareket sayfayı
    // kaydırmaya devam eder), iki parmak sıkıştırma zamanı yakınlaştırır.
    let tutam: { mesafe: number; adet: number; merkezMum: number; capa: number } | null = null;
    let tek: { x: number; y: number; bas: number; yon: "yatay" | "dikey" | null } | null = null;

    const oranBul = (clientX: number) => {
      const rect = canvas.getBoundingClientRect();
      const plotWidth = rect.width - PADDING.left - PADDING.right;
      return { oran: sinirla((clientX - rect.left - PADDING.left) / plotWidth, 0, 1), plotWidth };
    };

    const basla = (event: TouchEvent) => {
      if (event.touches.length === 2) {
        event.preventDefault();
        const [a, b] = [event.touches[0], event.touches[1]];
        const { oran } = oranBul((a.clientX + b.clientX) / 2);
        const p = pencereRef.current;
        tutam = {
          mesafe: Math.max(Math.abs(a.clientX - b.clientX), 20),
          adet: p.adet,
          merkezMum: p.bas + p.adet * oran,
          capa: oran,
        };
        tek = null;
      } else if (event.touches.length === 1) {
        tek = { x: event.touches[0].clientX, y: event.touches[0].clientY, bas: pencereRef.current.bas, yon: null };
      }
    };

    const hareket = (event: TouchEvent) => {
      const { toplam: hepsi } = islevRef.current;
      if (event.touches.length === 2 && tutam) {
        event.preventDefault();
        const [a, b] = [event.touches[0], event.touches[1]];
        const mesafe = Math.max(Math.abs(a.clientX - b.clientX), 20);
        // Oran başlangıca göre hesaplanır: parmaklar ne kadar açılırsa
        // pencere o kadar daralır, sapma birikmez.
        const yeniAdet = sinirla((tutam.adet * tutam.mesafe) / mesafe, Math.min(EN_AZ_MUM, hepsi), hepsi);
        pencereyiAyarlaRef.current(tutam.merkezMum - yeniAdet * tutam.capa, yeniAdet);
        return;
      }
      if (event.touches.length === 1 && tek) {
        const t = event.touches[0];
        const dx = t.clientX - tek.x;
        const dy = t.clientY - tek.y;
        if (!tek.yon && Math.hypot(dx, dy) > 8) tek.yon = Math.abs(dx) > Math.abs(dy) ? "yatay" : "dikey";
        if (tek.yon !== "yatay" || pencereRef.current.adet >= hepsi) return;
        event.preventDefault();
        const { plotWidth } = oranBul(t.clientX);
        pencereyiAyarlaRef.current(tek.bas - (dx / plotWidth) * pencereRef.current.adet, pencereRef.current.adet);
      }
    };

    const bitir = (event: TouchEvent) => {
      // Kaydırmadan dokunma: artı imleç o noktada gösterilir (telefonda fiyatı okumak için).
      if (tek && tek.yon === null && event.changedTouches.length === 1 && !tutam) {
        const t = event.changedTouches[0];
        const rect = canvas.getBoundingClientRect();
        const plotWidth = rect.width - PADDING.left - PADDING.right;
        const sayi = islevRef.current.gorunenAdet;
        const i = Math.floor(((t.clientX - rect.left - PADDING.left) / plotWidth) * sayi);
        if (i >= 0 && i < sayi) {
          setHover(i);
          setImlecY(t.clientY - rect.top);
        } else {
          setHover(null);
          setImlecY(null);
        }
      }
      if (event.touches.length < 2) tutam = null;
      if (event.touches.length === 0) tek = null;
    };

    canvas.addEventListener("wheel", tekerlek, { passive: false });
    canvas.addEventListener("touchstart", basla, { passive: false });
    canvas.addEventListener("touchmove", hareket, { passive: false });
    canvas.addEventListener("touchend", bitir);
    canvas.addEventListener("touchcancel", bitir);
    return () => {
      canvas.removeEventListener("wheel", tekerlek);
      canvas.removeEventListener("touchstart", basla);
      canvas.removeEventListener("touchmove", hareket);
      canvas.removeEventListener("touchend", bitir);
      canvas.removeEventListener("touchcancel", bitir);
    };
  }, []);

  const pencereyiAyarlaRef = useRef(pencereyiAyarla);
  pencereyiAyarlaRef.current = pencereyiAyarla;

  // Fare ile sürükleme: grafik alanında zamanı (fiyat yakınsa fiyatı da)
  // kaydırır, sağdaki fiyat ekseninde yukarı-aşağı sürükleme fiyatı ölçekler.
  const surukleRef = useRef<{
    x: number;
    y: number;
    bas: number;
    kaydir: number;
    olcek: number;
    kip: "kaydir" | "fiyat";
  } | null>(null);
  const [imlec, setImlec] = useState<"grafik" | "eksen">("grafik");
  const [surukleniyor, setSurukleniyor] = useState(false);

  /* ────────────────────────── Çizim ────────────────────────── */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || gorunen.length === 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // Tema renkleri çizim anında CSS'ten okunur (gece / gündüz).
    const renk = {
      grid: cssRenk("--chart-grid", COLORS.grid),
      text: cssRenk("--chart-text", COLORS.text),
      up: cssRenk("--up", COLORS.up),
      down: cssRenk("--down", COLORS.down),
      cross: cssRenk("--chart-cross", "rgba(233,237,245,0.25)"),
      dot: cssRenk("--chart-dot", "#e9edf5"),
      etiket: cssRenk("--chart-label", "#2a3649"),
      etiketYazi: cssRenk("--chart-label-text", "#e9edf5"),
    };

    const volumeHeight = Math.round(height * 0.16);
    const plotWidth = width - PADDING.left - PADDING.right;
    const plotHeight = height - PADDING.top - PADDING.bottom - volumeHeight - 8;

    const dilim = <T,>(values: T[] | undefined) => values?.slice(bas, bas + adet);
    const bbUpper = dilim(overlays?.bbUpper);
    const bbLower = dilim(overlays?.bbLower);

    // Fiyat aralığı yalnızca görünen mumlardan hesaplanır: yatay
    // yakınlaştırma böylece dikeyi de kendiliğinden büyütür.
    let min = Infinity;
    let max = -Infinity;
    for (const c of gorunen) {
      if (c.low < min) min = c.low;
      if (c.high > max) max = c.high;
    }
    if (showBands && bbUpper && bbLower) {
      for (let i = 0; i < gorunen.length; i++) {
        const u = bbUpper[i];
        const l = bbLower[i];
        if (u !== null && u !== undefined && u > max) max = u;
        if (l !== null && l !== undefined && l < min) min = l;
      }
    }
    const span = max - min || Math.abs(max) * 0.01 || 1;
    min -= span * 0.04;
    max += span * 0.04;

    // Dikey yakınlaştırma: aralığı merkez etrafında daralt, kaydırmayı uygula.
    const merkez = (min + max) / 2 + dikey.kaydir * (max - min);
    const yari = (max - min) / 2 / dikey.olcek;
    min = merkez - yari;
    max = merkez + yari;

    const x = (i: number) => PADDING.left + (i + 0.5) * (plotWidth / gorunen.length);
    const y = (price: number) =>
      PADDING.top + plotHeight - ((price - min) / (max - min)) * plotHeight;

    // Görünür alanın dışına taşan çizimleri kırp (dikey yakınlaştırmada şart).
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, PADDING.top - 6, width - PADDING.right, plotHeight + 12);
    ctx.clip();

    // Izgara ve fiyat ekseni
    ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
    ctx.textBaseline = "middle";
    const ticks = 5;
    for (let i = 0; i <= ticks; i++) {
      const price = min + ((max - min) * i) / ticks;
      const py = y(price);
      ctx.strokeStyle = renk.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PADDING.left, Math.round(py) + 0.5);
      ctx.lineTo(width - PADDING.right, Math.round(py) + 0.5);
      ctx.stroke();
    }

    // Bollinger bantları (dolgu)
    if (showBands && bbUpper && bbLower) {
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < gorunen.length; i++) {
        const u = bbUpper[i];
        if (u === null || u === undefined) continue;
        if (!started) {
          ctx.moveTo(x(i), y(u));
          started = true;
        } else ctx.lineTo(x(i), y(u));
      }
      for (let i = gorunen.length - 1; i >= 0; i--) {
        const l = bbLower[i];
        if (l === null || l === undefined) continue;
        ctx.lineTo(x(i), y(l));
      }
      ctx.closePath();
      ctx.fillStyle = "rgba(139,149,169,0.06)";
      ctx.fill();
      ctx.strokeStyle = COLORS.band;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Mumlar
    const slot = plotWidth / gorunen.length;
    const bodyWidth = Math.max(Math.min(slot * 0.62, 26), 1);
    for (let i = 0; i < gorunen.length; i++) {
      const c = gorunen[i];
      const up = c.close >= c.open;
      const color = up ? renk.up : renk.down;
      const cx = x(i);

      ctx.strokeStyle = color;
      ctx.lineWidth = slot > 6 ? 1.4 : 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(cx) + 0.5, y(c.high));
      ctx.lineTo(Math.round(cx) + 0.5, y(c.low));
      ctx.stroke();

      const top = y(Math.max(c.open, c.close));
      const bottom = y(Math.min(c.open, c.close));
      ctx.fillStyle = color;
      ctx.fillRect(cx - bodyWidth / 2, top, bodyWidth, Math.max(bottom - top, 1));
    }

    // Hareketli ortalamalar
    const drawLine = (values: (number | null)[] | undefined, color: string) => {
      if (!values) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < gorunen.length; i++) {
        const v = values[i];
        if (v === null || v === undefined) continue;
        if (!started) {
          ctx.moveTo(x(i), y(v));
          started = true;
        } else ctx.lineTo(x(i), y(v));
      }
      ctx.stroke();
    };
    drawLine(dilim(overlays?.ema21), COLORS.ema21);
    drawLine(dilim(overlays?.ema50), COLORS.ema50);
    drawLine(dilim(overlays?.ema200), COLORS.ema200);

    ctx.restore();

    // Fiyat etiketleri kırpma alanının dışında yazılır.
    ctx.fillStyle = renk.text;
    ctx.textAlign = "left";
    for (let i = 0; i <= ticks; i++) {
      const price = min + ((max - min) * i) / ticks;
      ctx.fillText(formatPrice(price, intl), width - PADDING.right + 8, y(price));
    }

    // Hacim şeridi
    const volumeTop = PADDING.top + plotHeight + 8;
    const maxVolume = Math.max(...gorunen.map((c) => c.volume), 1);
    for (let i = 0; i < gorunen.length; i++) {
      const c = gorunen[i];
      const h = (c.volume / maxVolume) * volumeHeight;
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = c.close >= c.open ? renk.up : renk.down;
      ctx.fillRect(x(i) - bodyWidth / 2, volumeTop + volumeHeight - h, bodyWidth, h);
    }
    ctx.globalAlpha = 1;

    // Zaman ekseni
    ctx.fillStyle = renk.text;
    ctx.textAlign = "center";
    // Günlük ve haftalık mumda saat yazmak anlamsız ("00:00") ve etiketi
    // uzatıyordu; dar ekranda etiketler üst üste biniyordu. Etiket sayısı
    // genişliğe göre seçilir, biçim mum aralığına göre.
    const adim = gorunen.length > 1 ? gorunen[1].openTime - gorunen[0].openTime : 0;
    const gunluk = adim >= 20 * 3_600_000;
    const etiketGenisligi = gunluk ? 64 : 104;
    const cizimGenisligi = width - PADDING.left - PADDING.right;
    const labelCount = Math.max(2, Math.min(6, gorunen.length, Math.floor(cizimGenisligi / etiketGenisligi)));
    for (let i = 0; i < labelCount; i++) {
      const index = Math.round((i * (gorunen.length - 1)) / (labelCount - 1 || 1));
      // Etiketler kenarlardan taşmasın diye konum sınırlandırılır.
      const yarim = etiketGenisligi / 2;
      const cx = Math.min(Math.max(x(index), PADDING.left + yarim), width - PADDING.right - yarim);
      const zaman = gorunen[index].openTime;
      ctx.fillText(gunluk ? formatShortDate(zaman, intl) : formatTime(zaman, intl), cx, height - 10);
    }

    // Artı imleç (TradingView gibi): dikey çizgi mumun ortasına oturur,
    // yatay çizgi imlecin olduğu fiyattadır; eksenlerde fiyat ve zaman etiketi.
    const etiketKutusu = (metin: string, kx: number, ky: number, hiza: "left" | "center") => {
      ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
      const g = ctx.measureText(metin).width + 12;
      const solX = hiza === "center" ? kx - g / 2 : kx;
      ctx.fillStyle = renk.etiket;
      // roundRect eski Safari'de (iOS 15) yok: düz dikdörtgene düşülür.
      if (typeof ctx.roundRect === "function") {
        ctx.beginPath();
        ctx.roundRect(solX, ky - 10, g, 20, 4);
        ctx.fill();
      } else ctx.fillRect(solX, ky - 10, g, 20);
      ctx.fillStyle = renk.etiketYazi;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(metin, solX + 6, ky + 0.5);
    };

    if (hover !== null && hover >= 0 && hover < gorunen.length) {
      const cx = x(hover);
      ctx.strokeStyle = renk.cross;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(Math.round(cx) + 0.5, PADDING.top);
      ctx.lineTo(Math.round(cx) + 0.5, volumeTop + volumeHeight);
      ctx.stroke();
      ctx.setLineDash([]);

      const c = gorunen[hover];
      const cy = y(c.close);
      if (cy > PADDING.top && cy < PADDING.top + plotHeight) {
        ctx.fillStyle = renk.dot;
        ctx.beginPath();
        ctx.arc(cx, cy, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Zaman etiketi (alt eksen): gün içi mumda saat de yazılır.
      const zaman = gorunen[hover].openTime;
      const zamanMetni = gunluk ? formatShortDate(zaman, intl) : formatTime(zaman, intl);
      ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
      const yarim = ctx.measureText(zamanMetni).width / 2 + 6;
      const tx = Math.min(Math.max(cx, PADDING.left + yarim), width - PADDING.right - yarim);
      etiketKutusu(zamanMetni, tx, height - 10, "center");
    }

    if (imlecY !== null && imlecY >= PADDING.top && imlecY <= PADDING.top + plotHeight) {
      const yy = Math.round(imlecY) + 0.5;
      ctx.strokeStyle = renk.cross;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(PADDING.left, yy);
      ctx.lineTo(width - PADDING.right, yy);
      ctx.stroke();
      ctx.setLineDash([]);
      const fiyat = min + ((PADDING.top + plotHeight - imlecY) / plotHeight) * (max - min);
      etiketKutusu(formatPrice(fiyat, intl), width - PADDING.right + 2, yy, "left");
    }
  }, [gorunen, overlays, width, height, hover, imlecY, showBands, intl, bas, adet, dikey, tema]);

  /* ─────────────────────── Kaydırma çubuğu ─────────────────────── */

  // Tüm dönemin kapanış çizgisi (önizleme): en çok 240 noktaya indirgenir.
  const onizleme = useMemo(() => {
    if (toplam < 2) return "";
    const adim = Math.max(1, Math.ceil(toplam / 240));
    const noktalar: number[] = [];
    for (let i = 0; i < toplam; i += adim) noktalar.push(candles[i].close);
    noktalar.push(candles[toplam - 1].close);
    const enAz = Math.min(...noktalar);
    const enCok = Math.max(...noktalar);
    const aralik = enCok - enAz || 1;
    return noktalar
      .map((v, i) => `${((i / (noktalar.length - 1)) * 100).toFixed(2)},${(26 - ((v - enAz) / aralik) * 22).toFixed(2)}`)
      .join(" ");
  }, [candles, toplam]);

  const cubukRef = useRef<HTMLDivElement>(null);
  const cubukSurukle = useRef<{ x: number; bas: number; adet: number; kip: "kaydir" | "sol" | "sag" } | null>(null);

  const cubukBasla = (event: React.PointerEvent<HTMLDivElement>) => {
    const iz = cubukRef.current;
    if (!iz || toplam === 0) return;
    event.preventDefault();
    const rect = iz.getBoundingClientRect();
    const p = pencereRef.current;
    const kenar = (event.target as HTMLElement).dataset.kenar;
    const pencereSol = rect.left + (p.bas / toplam) * rect.width;
    const pencereSag = pencereSol + (p.adet / toplam) * rect.width;
    let kip: "kaydir" | "sol" | "sag" = kenar === "sol" ? "sol" : kenar === "sag" ? "sag" : "kaydir";
    let bas = p.bas;
    // Pencerenin dışına tıklanırsa pencere oraya ortalanır, sonra sürüklenebilir.
    if (!kenar && (event.clientX < pencereSol || event.clientX > pencereSag)) {
      const merkez = ((event.clientX - rect.left) / rect.width) * toplam;
      bas = merkez - p.adet / 2;
      pencereyiAyarla(bas, p.adet);
      bas = pencereRef.current.bas;
      kip = "kaydir";
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    cubukSurukle.current = { x: event.clientX, bas, adet: pencereRef.current.adet, kip };
  };

  const cubukHareket = (event: React.PointerEvent<HTMLDivElement>) => {
    const d = cubukSurukle.current;
    const iz = cubukRef.current;
    if (!d || !iz) return;
    const mum = ((event.clientX - d.x) / iz.getBoundingClientRect().width) * toplam;
    const enAz = Math.min(EN_AZ_MUM, toplam);
    if (d.kip === "kaydir") pencereyiAyarla(d.bas + mum, d.adet);
    else if (d.kip === "sol") {
      const yeniBas = Math.min(d.bas + mum, d.bas + d.adet - enAz);
      pencereyiAyarla(yeniBas, d.bas + d.adet - yeniBas);
    } else pencereyiAyarla(d.bas, Math.max(d.adet + mum, enAz));
  };

  const cubukBitir = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    cubukSurukle.current = null;
  };

  /* ────────────────────────── Fare ────────────────────────── */

  const indeksBul = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas || gorunen.length === 0) return null;
    const rect = canvas.getBoundingClientRect();
    const plotWidth = rect.width - PADDING.left - PADDING.right;
    const index = Math.floor(((clientX - rect.left - PADDING.left) / plotWidth) * gorunen.length);
    return index >= 0 && index < gorunen.length ? index : null;
  };

  const eksendeMi = (clientX: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    return rect ? clientX - rect.left > rect.width - PADDING.right : false;
  };

  const handleDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === "touch" || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    surukleRef.current = {
      x: event.clientX,
      y: event.clientY,
      bas: pencereRef.current.bas,
      kaydir: dikey.kaydir,
      olcek: dikey.olcek,
      kip: eksendeMi(event.clientX) ? "fiyat" : "kaydir",
    };
    setSurukleniyor(true);
  };

  const handleMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === "touch") return;
    const surukle = surukleRef.current;
    if (surukle) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const plotWidth = rect.width - PADDING.left - PADDING.right;
      const plotHeight = height - PADDING.top - PADDING.bottom;
      if (surukle.kip === "fiyat") {
        // Yukarı sürükleme yakınlaştırır.
        const olcek = sinirla(surukle.olcek * Math.exp((surukle.y - event.clientY) * 0.006), 1, EN_FAZLA_DIKEY);
        setDikey((onceki) => ({ olcek, kaydir: olcek === 1 ? 0 : onceki.kaydir }));
        return;
      }
      const p = pencereRef.current;
      if (p.adet < toplam) pencereyiAyarla(surukle.bas + ((surukle.x - event.clientX) / plotWidth) * p.adet, p.adet);
      if (dikey.olcek > 1) {
        const oran = (event.clientY - surukle.y) / plotHeight;
        setDikey((onceki) => ({
          ...onceki,
          kaydir: sinirla(surukle.kaydir + oran / onceki.olcek, -0.9, 0.9),
        }));
      }
      return;
    }
    const eksende = eksendeMi(event.clientX);
    setImlec(eksende ? "eksen" : "grafik");
    setHover(eksende ? null : indeksBul(event.clientX));
    const rect = event.currentTarget.getBoundingClientRect();
    setImlecY(eksende ? null : event.clientY - rect.top);
  };

  const handleUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (surukleRef.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    surukleRef.current = null;
    setSurukleniyor(false);
  };

  const active = hover !== null ? gorunen[hover] : gorunen[gorunen.length - 1];
  const yakinlasti = Boolean(gorunum) || dikey.olcek > 1;

  const metin = etiketler ?? {
    yatay: "Zaman",
    dikey: "Fiyat",
    sifirla: "Sıfırla",
    yakinlastir: "Yakınlaştır",
    uzaklastir: "Uzaklaştır",
    ipucu: "Tekerlek: yakınlaştır · sürükle: kaydır · fiyat ekseninde sürükle: fiyatı ölçekle · çift tık: sıfırla",
  };

  return (
    <div className="chart-shell" ref={wrapRef}>
      <div className="chart-legend">
        {/* Çizgisi olmayan ortalamanın etiketi yazılmaz (basit modda yalnızca mumlar). */}
        {overlays?.ema21 && (
          <span>
            <i style={{ background: COLORS.ema21 }} />
            EMA 21
          </span>
        )}
        {overlays?.ema50 && (
          <span>
            <i style={{ background: COLORS.ema50 }} />
            EMA 50
          </span>
        )}
        {overlays?.ema200 && (
          <span>
            <i style={{ background: COLORS.ema200 }} />
            EMA 200
          </span>
        )}
        {showBands && overlays?.bbUpper && (
          <span>
            <i style={{ background: "#8b95a9" }} />
            Bollinger (20, 2)
          </span>
        )}
        {active && (
          <span className="mono" style={{ marginLeft: "auto", color: "var(--text)" }}>
            O {formatPrice(active.open, intl)} · H {formatPrice(active.high, intl)} · L{" "}
            {formatPrice(active.low, intl)} · C {formatPrice(active.close, intl)}
          </span>
        )}
      </div>

      {/* Yakınlaştırma denetimleri: dokunmatik cihazda ve klavyeyle
          gezinenler için tekerlek/parmak hareketlerinin karşılığı. */}
      <div className="chart-zoom">
        <span className="chart-zoom-group" aria-label={metin.yatay}>
          <b>{metin.yatay}</b>
          <button onClick={() => yataySeviye(1 / DUGME_YATAY)} title={`${metin.uzaklastir} · ${metin.yatay}`}>
            −
          </button>
          <button onClick={() => yataySeviye(DUGME_YATAY)} title={`${metin.yakinlastir} · ${metin.yatay}`}>
            +
          </button>
        </span>
        <span className="chart-zoom-group" aria-label={metin.dikey}>
          <b>{metin.dikey}</b>
          <button onClick={() => dikeySeviye(1 / DUGME_DIKEY)} title={`${metin.uzaklastir} · ${metin.dikey}`}>
            −
          </button>
          <button onClick={() => dikeySeviye(DUGME_DIKEY)} title={`${metin.yakinlastir} · ${metin.dikey}`}>
            +
          </button>
        </span>
        {yakinlasti && (
          <button className="chart-zoom-reset" onClick={sifirla}>
            ⟲ {metin.sifirla}
          </button>
        )}
        <span className="chart-zoom-hint">{metin.ipucu}</span>
      </div>

      <canvas
        ref={canvasRef}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        onPointerLeave={() => {
          if (!surukleRef.current) {
            setHover(null);
            setImlecY(null);
          }
        }}
        onDoubleClick={sifirla}
        // pan-y: sayfa dikey kaydırması çalışmaya devam eder, yatay
        // sürükleme ve iki parmak hareketi grafiğe kalır.
        style={{
          display: "block",
          cursor:
            imlec === "eksen" || surukleRef.current?.kip === "fiyat"
              ? "ns-resize"
              : surukleniyor
                ? "grabbing"
                : yakinlasti
                  ? "grab"
                  : "crosshair",
          touchAction: "pan-y",
          userSelect: "none",
        }}
      />

      {/* Kaydırma çubuğu: tüm dönemin önizlemesi ve görünen pencere.
          Pencereyi sürükle → kaydır, kenarlarını çek → yakınlaştır/uzaklaştır. */}
      {toplam > 1 && (
        <div
          className="chart-kaydirma"
          ref={cubukRef}
          onPointerDown={cubukBasla}
          onPointerMove={cubukHareket}
          onPointerUp={cubukBitir}
          onPointerCancel={cubukBitir}
          onDoubleClick={sifirla}
          role="scrollbar"
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={toplam}
          aria-valuenow={bas}
        >
          <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden>
            <polyline points={onizleme} />
          </svg>
          <div
            className="chart-kaydirma-pencere"
            style={{ left: `${(bas / toplam) * 100}%`, width: `${(adet / toplam) * 100}%` }}
          >
            <span className="chart-kaydirma-kenar" data-kenar="sol" />
            <span className="chart-kaydirma-kenar sag" data-kenar="sag" />
          </div>
        </div>
      )}
    </div>
  );
}
