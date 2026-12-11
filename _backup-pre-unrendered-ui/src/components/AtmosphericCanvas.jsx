import { useEffect, useRef } from 'react';

export function AtmosphericCanvas({
  primaryRgb = '96, 165, 250',
  secondaryRgb = '167, 139, 250',
  paused = false,
  className = '',
}) {
  const canvasRef = useRef(null);
  const colorsRef = useRef({ primaryRgb, secondaryRgb });
  colorsRef.current = { primaryRgb, secondaryRgb };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || paused) return undefined;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return undefined;

    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let width = 0;
    let height = 0;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const COUNT = 34;
    const particles = Array.from({ length: COUNT }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 1.2 + Math.random() * 2.8,
      vy: 0.14 + Math.random() * 0.34,
      phase: Math.random() * Math.PI * 2,
      amp: 0.25 + Math.random() * 0.45,
      alpha: 0.14 + Math.random() * 0.34,
      useSecondary: i % 3 === 0,
    }));

    let rafId = 0;
    let t = 0;

    const tick = () => {
      if (!document.hidden) {
        t += 0.015;
        ctx.clearRect(0, 0, width, height);
        const { primaryRgb: pRgb, secondaryRgb: sRgb } = colorsRef.current;

        for (const p of particles) {
          p.y -= p.vy;
          p.x += Math.sin(t + p.phase) * p.amp * 0.35;

          if (p.y < -12) {
            p.y = height + 12;
            p.x = Math.random() * width;
          }
          if (p.x < -12) p.x = width + 12;
          if (p.x > width + 12) p.x = -12;

          const rgb = p.useSecondary ? sRgb : pRgb;
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3.2);
          grad.addColorStop(0, `rgba(${rgb}, ${p.alpha})`);
          grad.addColorStop(1, `rgba(${rgb}, 0)`);

          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [paused]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none w-full h-full ${className}`}
    />
  );
}
