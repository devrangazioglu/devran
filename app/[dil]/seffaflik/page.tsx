import type { Metadata } from "next";
import { notFound } from "next/navigation";

import Seffaflik, { seffaflikMetadata } from "@/components/pages/Seffaflik";
import { isLocale, type Locale } from "@/lib/i18n";
import { PREFIXED_LOCALES } from "@/lib/i18n/routing";

export const revalidate = 3600;

function coz(dil: string): Locale {
  if (!isLocale(dil) || !PREFIXED_LOCALES.includes(dil)) notFound();
  return dil;
}

export async function generateMetadata({ params }: { params: Promise<{ dil: string }> }): Promise<Metadata> {
  const { dil } = await params;
  return seffaflikMetadata(coz(dil));
}

export default async function DilliSeffaflikSayfasi({ params }: { params: Promise<{ dil: string }> }) {
  const { dil } = await params;
  return <Seffaflik locale={coz(dil)} />;
}
