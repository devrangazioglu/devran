"use client";

/** Görünür alana girince yumuşakça belirip yukarı kayan sarmalayıcı. */

import { useEffect, useRef, useState } from "react";

export default function Reveal({
  children,
  delay = 0,
  as: Tag = "div",
  className = "",
}: {
  children: React.ReactNode;
  /** Gecikme (ms) — sıralı görünmesi istenen kartlar için. */
  delay?: number;
  as?: "div" | "section" | "li";
  className?: string;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const node = element.current;
    if (!node) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShown(true);
            observer.disconnect();
          }
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.05 },
    );
    observer.observe(node);
    // Güvenlik ağı: gözlemci bazı düzenlerde (çok sütun, iç içe kaydırma)
    // hiç tetiklenmeyebiliyor; içerik sonsuza dek saydam kalmasın.
    const yedek = window.setTimeout(() => setShown(true), 1500);
    return () => {
      observer.disconnect();
      window.clearTimeout(yedek);
    };
  }, []);

  return (
    <Tag
      ref={element as never}
      className={`reveal ${shown ? "shown" : ""} ${className}`.trim()}
      style={{ transitionDelay: `${delay}ms` }}
    >
      {children}
    </Tag>
  );
}
