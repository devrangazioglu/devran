import { NextResponse, type NextRequest } from "next/server";

import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE } from "@/lib/i18n/config";
import { localeHref, tercihEdilenDil } from "@/lib/i18n/routing";
import { uygulamaUa } from "@/lib/uygulama";

/**
 * Dilsiz sayfalar: yalnızca öneksiz adreste var, dili çerezden okur.
 *
 * Herkese açık sayfalardaki bağlantılar dilin önekini taşıyor (`/en/kayit`,
 * `/en/varlik/kripto/BTCUSDT`); bu sayfaların ve üye alanının dilli kopyası
 * olmadığı için o adres 404 veriyordu. Önekli
 * istek öneksiz adrese yönlendirilir ve dil çereze yazılır, böylece sayfa
 * kullanıcının geldiği dilde açılır.
 */
const DILSIZ =
  /^\/([a-z]{2})(\/(?:giris|kayit|gizlilik|kosullar|destek|varlik|panel|tarayici|takip|demo|ayarlar|dogruluk|abonelik|ara|tani)(?:\/.*)?)$/;

/** Dili adresten seçilebilen herkese açık sayfalar (öneksiz, varsayılan dilde). */
const KAMU_YOL = /^\/(?:piyasa\/[^/]+|planlar|analiz\/[^/]+\/[^/]+|seffaflik)?\/?$/;
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|lighthouse|headless/i;

/**
 * İstenen yolu bir istek başlığına yazar.
 *
 * Next.js sunucu bileşenlerine (layout dahil) geçerli yolu vermediği için üye
 * alanı düzeni, oturum yoksa kullanıcıyı nereye geri götüreceğini buradan
 * öğrenir: `/giris?devam=/varlik/abd/AAPL`.
 *
 * Oturum denetimi burada değil, `app/(uye)/layout.tsx` içinde yapılır; böylece
 * kullanıcı deposu (pg, scrypt) kenar (edge) çalışma zamanına taşınmaz.
 */
export function middleware(request: NextRequest) {
  // Uygulama kabuğunda planlar sayfası yok (App Store 3.1.1): kredi sayfasına gider.
  if (uygulamaUa(request.headers.get("user-agent")) && /^(\/[a-z]{2})?\/planlar\/?$/.test(request.nextUrl.pathname)) {
    const hedef = request.nextUrl.clone();
    hedef.pathname = "/abonelik";
    hedef.search = "";
    return NextResponse.redirect(hedef);
  }

  const eslesme = DILSIZ.exec(request.nextUrl.pathname);
  if (eslesme && isLocale(eslesme[1])) {
    const hedef = request.nextUrl.clone();
    hedef.pathname = eslesme[2];
    const yanit = NextResponse.redirect(hedef);
    yanit.cookies.set(LOCALE_COOKIE, eslesme[1], { path: "/", maxAge: 31_536_000, sameSite: "lax" });
    return yanit;
  }

  // Site küresel: dil çerezi olmayan ilk ziyarette tarayıcının dili seçilir.
  // Varsayılan dil (Türkçe) öneksiz adreste kalır; başka dilde gezen biri
  // kendi dilinin adresine yönlendirilir. Arama motoru botları yönlendirilmez:
  // her dilin adresi zaten ayrı ve hreflang ile bağlı.
  const yol = request.nextUrl.pathname;
  // Dil çerezi varsa (kullanıcı dil seçmiş) öneksiz herkese açık adres de o
  // dile gider; dilsiz bağlantılar (alt bilgi, e-posta) böylece doğru dilde açılır.
  if (request.method === "GET" && KAMU_YOL.test(yol) && !BOT.test(request.headers.get("user-agent") ?? "")) {
    const cerez = request.cookies.get(LOCALE_COOKIE)?.value;
    const dil = cerez ? (isLocale(cerez) ? cerez : null) : tercihEdilenDil(request.headers.get("accept-language"));
    if (dil && dil !== DEFAULT_LOCALE) {
      const hedef = request.nextUrl.clone();
      hedef.pathname = localeHref(dil, yol);
      const yanit = NextResponse.redirect(hedef, 307);
      yanit.cookies.set(LOCALE_COOKIE, dil, { path: "/", maxAge: 31_536_000, sameSite: "lax" });
      return yanit;
    }
  }

  const headers = new Headers(request.headers);
  headers.set("x-yol", request.nextUrl.pathname + request.nextUrl.search);
  const yanit = NextResponse.next({ request: { headers } });

  // Davet bağlantısı (?davet=kod): kod, kayıt anına kadar çerezde taşınır;
  // ziyaretçi önce siteyi gezip sonra kaydolsa da ödül kaybolmaz.
  const davet = request.nextUrl.searchParams.get("davet");
  if (davet && /^[0-9a-f]{10}$/.test(davet)) {
    yanit.cookies.set("davet", davet, { path: "/", maxAge: 30 * 86_400, sameSite: "lax" });
  }
  return yanit;
}

/**
 * Tüm sayfalar eşlenir: üye alanı geri dönüş adresini, kök düzen ise
 * `<html lang>` için adresteki dili buradan öğrenir. Statik dosyalar ve API
 * uçları dışarıda bırakılır.
 */
export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|icon.svg|robots.txt|sitemap.xml|sw.js|manifest.webmanifest|ikon/|apple-icon.png|cevrimdisi.html).*)",
  ],
};
