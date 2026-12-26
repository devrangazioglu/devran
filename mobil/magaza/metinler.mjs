/**
 * App Store sayfasının metinleri — tek kaynak.
 *
 * `magaza-sayfasi.mjs` bunları App Store Connect'e yazar. Bir metni
 * değiştirmek için burayı düzenleyip "Mağaza sayfası" iş akışını yeniden
 * çalıştırmak yeterli. Sınırlar: ad ve alt başlık 30, promosyon metni 170,
 * anahtar kelimeler 100, açıklama 4000 karakter.
 */

export const SITE = "https://www.fibonex360.com";

/** Ad alınmışsa sıradaki denenir. */
export const AD_ADAYLARI = ["Fibonex360", "Fibonex360: Teknik Analiz", "Fibonex360 Borsa Analiz"];

export const ADRESLER = {
  gizlilik: `${SITE}/gizlilik`,
  destek: `${SITE}/destek`,
  pazarlama: SITE,
};

export const TELIF = "2026 Fibonex360";

/** Mağaza metinleri 8 dilde: bkz. `diller.mjs`. */
export { DILLER } from "./diller.mjs";

/** App Review ekibine not (İngilizce). Demo hesap bilgisi ayrı alanlara yazılır. */
export const INCELEME_NOTU = `Fibonex360 is a technical analysis app for stocks, crypto, FX and commodities. It does not provide personalised investment advice, does not connect to brokerage accounts and does not execute trades. Technical outlooks (bullish / bearish / neutral) are calculated algorithmically from public market data, are identical for all users and are shown with a standard investment-advice disclaimer (Turkish Capital Markets Board wording).

The demo account in the Sign-In Information fields is a regular member account with enough analysis credits to review every feature.

How to test:
1. Sign in with the demo account (email + password; the Google button is hidden inside the app).
2. Panel: market overview. Tap any asset (or use the search icon at the top) for the full analysis: score, 360° View, indicators, support/resistance levels.
3. Bottom tab "Scanner" scans a whole market; "Watchlist" analyses saved assets in one tap.
4. Settings → Account → "Delete account" permanently deletes the account (guideline 5.1.1(v)).
5. Bottom tab "Demo": paper trading with a $100,000 virtual balance at real market prices. It uses virtual money only; no real money, deposits or brokerage connection are involved, and the virtual balance cannot be bought or withdrawn.
6. Analysis assistant: on any asset page tap "Asistana sor" (Ask the assistant). Before the first question the app asks for explicit permission, because questions and a summary of the on-screen analysis are sent to a third-party AI service (Google Gemini) to generate answers (guideline 5.1.2(i)). Name and email are never sent. If the user declines, the assistant still works with on-device, pre-written explanations and nothing is sent. This is disclosed in the Privacy Policy.

7. Subscriptions (In-App Purchase): bottom tab "Abonelik" (Subscription) → "Subscription plans". Basic, Premium and Ultimate are offered monthly and yearly as auto-renewable subscriptions in one subscription group. Prices come from the App Store; "Restore purchases" and "Manage subscription" are on the same screen, together with the renewal terms and links to the Terms of Use (EULA) and Privacy Policy.

Paid plans are sold in the iOS app only through In-App Purchase. Customers who later subscribe on our website can use the same plan in the app (guideline 3.1.3(b)); the same plans are always available for purchase in the app. Purchases are verified on our server using the App Store signed transaction (StoreKit 2) and App Store Server Notifications V2.

Support: ${SITE}/destek`;

/** Ekran görüntüleri: sayfa, başlık ve kısa açıklama. */
export const EKRANLAR = [
  {
    ad: "01-analiz",
    yol: "/varlik/abd/AAPL?interval=1d",
    baslik: "Tek skorda\nteknik görünüm",
    alt: "20+ gösterge, −100…+100 arası tek skor ve sade bir özet",
  },
  {
    ad: "02-360",
    yol: "/varlik/abd/NVDA?interval=1d",
    kaydir: ".b360-kart",
    baslik: "360° Bakış",
    alt: "Trend, momentum, hacim, oynaklık ve temel analiz tek halkada",
  },
  {
    ad: "03-panel",
    yol: "/panel",
    baslik: "Bütün piyasalar\ntek ekranda",
    alt: "Kripto, ABD, Borsa İstanbul, 11 dünya borsası, döviz ve emtia",
  },
  {
    ad: "04-kripto",
    yol: "/varlik/kripto/BTCUSDT?interval=4h",
    baslik: "Canlı fiyat,\n8 zaman dilimi",
    alt: "1 dakikadan haftalığa; destek ve direnç seviyeleriyle",
  },
  {
    ad: "05-tarayici",
    yol: "/tarayici",
    baslik: "Teknik tarayıcı",
    alt: "Bir piyasanın tamamını saniyeler içinde tarayın",
  },
  {
    ad: "06-dogruluk",
    yol: "/dogruluk",
    baslik: "Sonuçlar\nherkese açık",
    alt: "Geçmiş analizlerin gerçekte ne olduğunu kendiniz görün",
  },
];
