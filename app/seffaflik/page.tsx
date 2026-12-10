import type { Metadata } from "next";

import Seffaflik, { seffaflikMetadata } from "@/components/pages/Seffaflik";
import { DEFAULT_LOCALE } from "@/lib/i18n";

export const revalidate = 3600;

export function generateMetadata(): Metadata {
  return seffaflikMetadata(DEFAULT_LOCALE);
}

export default function SeffaflikSayfasi() {
  return <Seffaflik locale={DEFAULT_LOCALE} />;
}
