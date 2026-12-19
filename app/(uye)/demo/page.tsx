import { auth } from "@/auth";
import { getWatchlist } from "@/lib/users";
import DemoClient from "./DemoClient";

// Üye alanı: içerik kişiye özel, arama sonuçlarında yeri yok.
export const metadata = {
  title: "Demo işlem",
  robots: { index: false, follow: false },
};

export default async function DemoPage({
  searchParams,
}: {
  searchParams: Promise<{ varlik?: string }>;
}) {
  const [{ varlik }, session] = await Promise.all([searchParams, auth()]);
  const takip = session?.user?.email ? await getWatchlist(session.user.email).catch(() => []) : [];
  return (
    <DemoClient
      baslangicVarligi={typeof varlik === "string" ? varlik.slice(0, 40) : null}
      takip={takip}
    />
  );
}
