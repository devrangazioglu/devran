"use client";

/** Gece / gündüz teması arasında geçiş düğmesi (bkz. lib/tema.ts). */

import { useI18n } from "./I18nProvider";
import Ikon from "./Ikon";
import { temaUygula, useTema } from "@/lib/tema";

export default function TemaDugmesi() {
  const { t } = useI18n();
  const tema = useTema();
  const sonraki = tema === "light" ? "dark" : "light";
  const etiket = sonraki === "light" ? t("theme.toLight") : t("theme.toDark");
  return (
    <button
      type="button"
      className="tema-dugmesi"
      onClick={() => temaUygula(sonraki)}
      aria-label={etiket}
      title={etiket}
    >
      <Ikon ad={tema === "light" ? "ay" : "gunes"} boyut={17} />
    </button>
  );
}
