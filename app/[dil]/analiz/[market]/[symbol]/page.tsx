import type { Metadata } from "next";
import { notFound } from "next/navigation";

import KamuVarlik, { kamuMetadata } from "@/components/pages/KamuVarlik";
import { isLocale, type Locale } from "@/lib/i18n";
import { PREFIXED_LOCALES } from "@/lib/i18n/routing";

export const revalidate = 3600;

type Params = Promise<{ dil: string; market: string; symbol: string }>;

function coz(dil: string): Locale {
  if (!isLocale(dil) || !PREFIXED_LOCALES.includes(dil)) notFound();
  return dil;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { dil, market, symbol } = await params;
  return kamuMetadata(coz(dil), market, symbol);
}

export default async function DilliKamuVarlikSayfasi({ params }: { params: Params }) {
  const { dil, market, symbol } = await params;
  return <KamuVarlik locale={coz(dil)} market={market} symbol={symbol} />;
}
