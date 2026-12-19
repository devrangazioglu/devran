/**
 * Sosyal medya hesapları.
 *
 * Adresler ortam değişkeninden okunur; tanımlı olmayan hesap hiçbir yerde
 * gösterilmez. Boş bir "bizi takip edin" satırı ya da var olmayan bir hesaba
 * bağlantı, hiç olmamasından kötü görünür.
 *
 *   NEXT_PUBLIC_SOSYAL_X, NEXT_PUBLIC_SOSYAL_INSTAGRAM, NEXT_PUBLIC_SOSYAL_TELEGRAM,
 *   NEXT_PUBLIC_SOSYAL_YOUTUBE, NEXT_PUBLIC_SOSYAL_TIKTOK, NEXT_PUBLIC_SOSYAL_LINKEDIN
 *
 * NEXT_PUBLIC_ önekli değişkenler derleme anında koda gömülür; bu yüzden her
 * biri ayrı ayrı ve açıkça okunuyor (dinamik anahtarla okunamaz).
 */

export type SosyalHesap = { ad: string; url: string };

export function sosyalHesaplar(): SosyalHesap[] {
  const adaylar: [string, string | undefined][] = [
    ["X", process.env.NEXT_PUBLIC_SOSYAL_X],
    ["Instagram", process.env.NEXT_PUBLIC_SOSYAL_INSTAGRAM],
    ["Telegram", process.env.NEXT_PUBLIC_SOSYAL_TELEGRAM],
    ["YouTube", process.env.NEXT_PUBLIC_SOSYAL_YOUTUBE],
    ["TikTok", process.env.NEXT_PUBLIC_SOSYAL_TIKTOK],
    ["LinkedIn", process.env.NEXT_PUBLIC_SOSYAL_LINKEDIN],
  ];
  return adaylar
    .map(([ad, url]) => ({ ad, url: url?.trim() ?? "" }))
    .filter((h) => /^https:\/\/[^\s]+$/.test(h.url));
}
