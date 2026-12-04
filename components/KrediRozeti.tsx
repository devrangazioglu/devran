"use client";

/**
 * Menüdeki kalan kredi rozeti.
 *
 * Menü sunucuda bir kez çizilir ve sayfalar arasında geçerken yeniden
 * çizilmez; rozet bu yüzden analizden sonra eski sayıyı gösteriyordu.
 * Kredi harcayan her yanıt (`kredi` alanı) bir olay yayınlar (bkz.
 * `lib/api-types.ts`), rozet de onu dinleyerek güncellenir.
 */

import Link from "next/link";
import { useEffect, useState } from "react";

import Ikon from "./Ikon";
import { KREDI_OLAYI, type KrediOlayi } from "@/lib/api-types";

export default function KrediRozeti({
  ilk,
  yonetici,
  baslik,
}: {
  ilk: number;
  yonetici: boolean;
  baslik: string;
}) {
  const [kalan, setKalan] = useState(ilk);

  useEffect(() => setKalan(ilk), [ilk]);

  useEffect(() => {
    const dinle = (olay: Event) => {
      const detay = (olay as CustomEvent<KrediOlayi>).detail;
      if (detay && typeof detay.kalan === "number") setKalan(detay.kalan);
    };
    window.addEventListener(KREDI_OLAYI, dinle);
    return () => window.removeEventListener(KREDI_OLAYI, dinle);
  }, []);

  return (
    <Link href="/abonelik" className={`credit-chip${!yonetici && kalan === 0 ? " credit-chip-empty" : ""}`} title={baslik}>
      <Ikon ad="elmas" boyut={11} dolu />
      {yonetici ? "∞" : kalan}
    </Link>
  );
}
