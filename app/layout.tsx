import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";

import Aurora from "@/components/motion/Aurora";
import { DEFAULT_LOCALE, localeMeta } from "@/lib/i18n";
import { splitLocale } from "@/lib/i18n/routing";
import { getLocale } from "@/lib/i18n/server";
import { siteUrl, SITE_NAME } from "@/lib/seo";
import { uygulamaUa } from "@/lib/uygulama";
import Providers from "./providers";
import "./globals.css";

export const metadata: Metadata = {
  // Kanonik ve paylaşım adresleri mutlak olmak zorunda; taban burada tanımlanır.
  metadataBase: new URL(siteUrl()),
  title: {
    default: `${SITE_NAME} — teknik analiz ve piyasa görünümü`,
    // Alt sayfalar kendi başlığını verir, site adı sonuna eklenir.
    template: `%s | ${SITE_NAME}`,
  },
  description:
    "Kripto, Borsa İstanbul, ABD hisseleri, döviz ve emtia için 20'den fazla teknik gösterge ve temel analizi birleştiren ve sonucu sade bir dille yorumlayan teknik analiz platformu.",
  applicationName: SITE_NAME,
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      // Arama sonucunda uzun açıklama ve büyük görsel önizleme serbest olsun.
      "max-snippet": -1,
      "max-image-preview": "large",
      "max-video-preview": -1,
    },
  },
  twitter: { card: "summary_large_image" },
  formatDetection: { telephone: false },
};

/** Gece/gündüz teması: seçim `tema` çerezinde (bkz. lib/tema.ts). */
async function temaOku(): Promise<"dark" | "light"> {
  return (await cookies()).get("tema")?.value === "light" ? "light" : "dark";
}

export async function generateViewport(): Promise<Viewport> {
  const tema = await temaOku();
  return {
    themeColor: tema === "light" ? "#f4f6fa" : "#05070c",
    colorScheme: tema,
    // Çentikli telefonlarda ve uygulama kabuğunda içerik ekranın kenarına kadar
    // uzanır; boşluklar CSS'te safe-area-inset ile verilir.
    viewportFit: "cover",
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // `<html lang>` sayfanın gerçekten yazıldığı dili söylemeli; yanlışsa arama
  // motoru sayfayı yanlış dilde sınıflandırır ve ekran okuyucu yanlış telaffuz
  // eder. Kural sayfanın türüne göre değişir:
  //   • adreste dil öneki varsa (/en/…) o dil,
  //   • önek yoksa ve sayfa herkese açıksa varsayılan dil (Türkçe),
  //   • üye alanı gibi dilsiz adreslerde kullanıcının çerezdeki tercihi.
  const basliklar = await headers();
  const yol = (basliklar.get("x-yol") ?? "/").split("?")[0];
  // Uygulama kabuğu: sınıf sunucuda eklenir ki ücretli plan içeriği ilk
  // karede bile görünmesin (App Store 3.1.1, bkz. lib/uygulama.ts).
  const uygulama = uygulamaUa(basliklar.get("user-agent"));
  const { locale: adrestekiDil } = splitLocale(yol);
  const herkeseAcik = yol === "/" || yol.startsWith("/piyasa");

  const locale =
    adrestekiDil !== DEFAULT_LOCALE
      ? adrestekiDil
      : herkeseAcik
        ? DEFAULT_LOCALE
        : await getLocale();
  const meta = localeMeta(locale);
  const tema = await temaOku();

  return (
    <html
      lang={locale}
      dir={meta.dir}
      data-theme={tema}
      className={uygulama ? "uygulama" : undefined}
      // Statik üretilen sayfalarda tema aşağıdaki betikle değişebilir.
      suppressHydrationWarning
    >
      <head>
        {/* Statik sayfalar çerezi göremez: tema, sayfa boyanmadan çerezden uygulanır. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              'try{var m=document.cookie.match(/(?:^|; )tema=(light|dark)/);if(m)document.documentElement.dataset.theme=m[1]}catch(e){}',
          }}
        />
      </head>
      <body>
        <Providers locale={locale}>
          <Aurora />
          {children}
        </Providers>
      </body>
    </html>
  );
}
