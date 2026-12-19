import DogrulukIcerik from "@/components/pages/Dogruluk";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Analiz doğruluğu",
  robots: { index: false, follow: false },
};

/** Üye alanındaki doğruluk sayfası; içerik herkese açık /seffaflik ile ortak. */
export default async function DogrulukSayfasi() {
  return <DogrulukIcerik />;
}
