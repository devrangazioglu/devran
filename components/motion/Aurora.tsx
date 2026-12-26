/**
 * Arka plan: yavaşça süzülen ışık lekeleri. Fareyi takip eden parlaklık
 * kaldırıldı; hareket yalnızca CSS animasyonudur (`prefers-reduced-motion`
 * açıkken durur).
 */

export default function Aurora() {
  return (
    <div className="aurora" aria-hidden>
      <span className="aurora-blob aurora-1" />
      <span className="aurora-blob aurora-2" />
      <span className="aurora-blob aurora-3" />
      <span className="aurora-grid" />
    </div>
  );
}
