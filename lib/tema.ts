"use client";

/**
 * Gece / gündüz teması.
 *
 * Tema `<html data-theme>` özniteliğindedir; seçim `tema` çerezinde saklanır
 * ki sunucu ilk çizimde doğru temayı versin (beyaz-siyah yanıp sönme olmasın).
 * Canvas grafikleri CSS değişkenlerini çizim anında okur ve tema değişince
 * yeniden çizer (bkz. `useTema`).
 */

import { useEffect, useState } from "react";

export type Tema = "dark" | "light";
export const TEMA_CEREZI = "tema";

export function gecerliTema(): Tema {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

export function temaUygula(tema: Tema): void {
  document.documentElement.dataset.theme = tema;
  document.cookie = `${TEMA_CEREZI}=${tema}; path=/; max-age=31536000; samesite=lax`;
  try {
    localStorage.setItem(TEMA_CEREZI, tema);
  } catch {
    // Gizli sekmede depolama kapalı olabilir; çerez yeterli.
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute("content", tema === "light" ? "#f4f6fa" : "#05070c");
}

/** Geçerli tema; değişince bileşeni yeniden çizer. */
export function useTema(): Tema {
  const [tema, setTema] = useState<Tema>("dark");
  useEffect(() => {
    setTema(gecerliTema());
    const gozlemci = new MutationObserver(() => setTema(gecerliTema()));
    gozlemci.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => gozlemci.disconnect();
  }, []);
  return tema;
}

/** CSS değişkeninin değeri (canvas çizimi için). */
export function cssRenk(ad: string, yedek: string): string {
  if (typeof window === "undefined") return yedek;
  const deger = getComputedStyle(document.documentElement).getPropertyValue(ad).trim();
  return deger || yedek;
}
