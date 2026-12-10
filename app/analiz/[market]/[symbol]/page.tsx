import type { Metadata } from "next";

import KamuVarlik, { kamuMetadata } from "@/components/pages/KamuVarlik";
import { DEFAULT_LOCALE } from "@/lib/i18n";

export const revalidate = 3600;

type Params = Promise<{ market: string; symbol: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { market, symbol } = await params;
  return kamuMetadata(DEFAULT_LOCALE, market, symbol);
}

export default async function KamuVarlikSayfasi({ params }: { params: Params }) {
  const { market, symbol } = await params;
  return <KamuVarlik locale={DEFAULT_LOCALE} market={market} symbol={symbol} />;
}
