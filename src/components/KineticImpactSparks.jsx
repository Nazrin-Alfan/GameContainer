import { useEffect, useState } from 'react';

export function KineticImpactSparks({ fireKey = 0, className = '' }) {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    if (!mq) return undefined;
    setReducedMotion(Boolean(mq.matches));
    const onChange = (e) => setReducedMotion(Boolean(e.matches));
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  if (!fireKey || reducedMotion) return null;

  return (
    <svg
      key={fireKey}
      className={`kinetic-sparks-svg kinetic-sparks-svg--firing ${className}`}
      viewBox="0 0 190 140"
      aria-hidden="true"
    >
      <line
        className="kinetic-spark-line s1"
        x1="24"
        y1="28"
        x2="8"
        y2="12"
        stroke="var(--theme-accent, #D8FF3D)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <line
        className="kinetic-spark-line s2"
        x1="95"
        y1="24"
        x2="95"
        y2="4"
        stroke="var(--theme-accent, #D8FF3D)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <line
        className="kinetic-spark-line s2"
        x1="166"
        y1="28"
        x2="182"
        y2="12"
        stroke="var(--theme-accent-2, #884CFA)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <line
        className="kinetic-spark-line s3"
        x1="12"
        y1="70"
        x2="-8"
        y2="70"
        stroke="var(--theme-accent, #D8FF3D)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <line
        className="kinetic-spark-line s3"
        x1="166"
        y1="112"
        x2="182"
        y2="128"
        stroke="var(--theme-accent-2, #884CFA)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <line
        className="kinetic-spark-line s1"
        x1="24"
        y1="112"
        x2="8"
        y2="128"
        stroke="var(--theme-accent-2, #884CFA)"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}
