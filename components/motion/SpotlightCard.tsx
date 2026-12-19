/**
 * Kart sarmalayıcısı. Eskiden imlecin altında bir parlaklık çiziyor ve kartı
 * fareye göre eğiyordu; bu efekt kaldırıldı, bileşen düz bir kap olarak kaldı.
 */

export default function SpotlightCard({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
  /** Eski çağrılarla uyum için; artık etkisi yok. */
  tilt?: boolean;
}) {
  return <div className={`spotlight ${className}`.trim()}>{children}</div>;
}
