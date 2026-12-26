"use client";

import HataEkrani from "@/components/HataEkrani";

export default function Hata({ error }: { error: Error & { digest?: string } }) {
  return <HataEkrani kod={error.digest} />;
}
