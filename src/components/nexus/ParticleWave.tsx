import { useEffect, useRef } from "react";

/** Monochrome particle field: amplitude = latency, turbulence = jitter, gaps = failures. */
export function ParticleWave({ latencies, failures }: { latencies: number[]; failures: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dataRef = useRef({ latencies, failures });
  dataRef.current = { latencies, failures };

  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let fg = getComputedStyle(document.documentElement).getPropertyValue("--foreground").trim();
    let bad = getComputedStyle(document.documentElement).getPropertyValue("--status-offline").trim();
    let raf = 0;
    let t = 0;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== w * dpr) { c.width = w * dpr; c.height = h * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const { latencies: L, failures: F } = dataRef.current;
      const vals = L.length ? L : [0];
      const max = Math.max(50, ...vals);
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const jitter = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length) / max;
      const rows = 26, cols = Math.floor(w / 5);
      for (let r = 0; r < rows; r++) {
        const depth = r / rows;
        for (let i = 0; i < cols; i++) {
          const x = (i / cols) * w;
          const v = vals[Math.floor((i / cols) * vals.length)] ?? 0;
          const amp = (v / max) * h * 0.32 * (1 - depth * 0.6);
          const y = h * (0.2 + depth * 0.65) - amp * Math.sin(i * 0.05 + t + r * 0.35) - Math.sin(i * 0.31 + t * 2.3) * jitter * 14;
          const gap = F > 0 && (i * 7 + r * 13) % 100 < Math.min(40, F * 4);
          ctx.fillStyle = gap ? bad : fg;
          ctx.globalAlpha = (gap ? 0.5 : 0.12 + (1 - depth) * 0.6);
          ctx.fillRect(x, y, 1.2, 1.2);
        }
      }
      ctx.globalAlpha = 1;
      if (!reduce) { t += 0.012; raf = requestAnimationFrame(draw); }
    };
    draw();
    const themeObserver = new MutationObserver(() => {
      fg = getComputedStyle(document.documentElement).getPropertyValue("--foreground").trim();
      bad = getComputedStyle(document.documentElement).getPropertyValue("--status-offline").trim();
      if (reduce) draw();
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      themeObserver.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);

  return <canvas ref={ref} className="h-full w-full" aria-label="Particle wave of recent probe latency and jitter" role="img" />;
}
