import { useEffect, useRef, useState } from 'react';

interface PulseDotFieldProps {
  className?: string;
}

export function PulseDotField({ className = '' }: PulseDotFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? document.documentElement.getAttribute('data-theme') === 'dark'
      : false,
  );
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;
  const redrawRef = useRef<(() => void) | null>(null);

  const pointerRef = useRef<{
    x: number;
    y: number;
    active: boolean;
    smoothX: number;
    smoothY: number;
  }>({
    x: 0.65,
    y: 0.45,
    active: false,
    smoothX: 0.65,
    smoothY: 0.45,
  });

  // Live sync with light / dark theme toggle on <html data-theme="dark">
  useEffect(() => {
    const syncTheme = () => {
      const dark = document.documentElement.getAttribute('data-theme') === 'dark';
      isDarkRef.current = dark;
      setIsDark(dark);
      redrawRef.current?.();
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    const startTime = performance.now();

    const resize = () => {
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (timeMs: number) => {
      const t = (timeMs - startTime) * 0.00072;
      const p = pointerRef.current;
      const dark = isDarkRef.current;

      const targetX = p.active ? p.x : 0.68 + Math.sin(t * 0.65) * 0.16;
      const targetY = p.active ? p.y : 0.48 + Math.cos(t * 0.52) * 0.14;
      p.smoothX += (targetX - p.smoothX) * 0.075;
      p.smoothY += (targetY - p.smoothY) * 0.075;

      ctx.clearRect(0, 0, width, height);

      const spacingX = width < 640 ? 22 : 26;
      const spacingY = width < 640 ? 22 : 26;
      const cols = Math.max(14, Math.ceil(width / spacingX) + 1);
      const rows = Math.max(12, Math.ceil(height / spacingY) + 1);
      const offsetX = (width - (cols - 1) * spacingX) / 2;
      const offsetY = (height - (rows - 1) * spacingY) / 2;

      const cursorPx = p.smoothX * width;
      const cursorPy = p.smoothY * height;
      const influenceRadius = Math.max(180, Math.min(width, height) * 0.36);

      // Tuned subtle dot colors & transparency for crisp readability in both themes
      const baseRgb = dark ? '224, 232, 228' : '28, 25, 23';
      const baseAlphaMin = dark ? 0.055 : 0.045;
      const waveAlphaBoost = dark ? 0.09 : 0.065;
      const cursorAlphaBoost = dark ? 0.29 : 0.22;

      for (let r = 0; r < rows; r++) {
        const ny = r / Math.max(1, rows - 1);
        for (let c = 0; c < cols; c++) {
          const nx = c / Math.max(1, cols - 1);

          const w1 = Math.sin(nx * 5.8 + t * 1.7 + ny * 2.2);
          const w2 = Math.cos(nx * 3.6 - t * 1.2 + Math.sin(ny * 3.8 + t * 0.7) * 1.3);
          const wave = w1 * 0.58 + w2 * 0.42;

          const baseX = offsetX + c * spacingX;
          const baseY = offsetY + r * spacingY;

          const x0 = baseX + wave * 3.8;
          const y0 = baseY + wave * 8.5;

          const vx = x0 - cursorPx;
          const vy = y0 - cursorPy;
          const dist = Math.hypot(vx, vy);
          const focus = Math.max(0, 1 - dist / influenceRadius);
          const smoothFocus = focus * focus * (3 - 2 * focus);

          const pushX = dist > 0.001 ? (vx / dist) * smoothFocus * -9 : 0;
          const pushY =
            (dist > 0.001 ? (vy / dist) * smoothFocus * -7 : 0) +
            Math.sin(dist * 0.038 - t * 4.2) * smoothFocus * 6;

          const x = x0 + pushX;
          const y = y0 + pushY;

          const crest = (wave + 1) * 0.5;
          const radius =
            Math.max(0.8, 1.05 + crest * 0.85 + smoothFocus * 2.15) *
            (width < 640 ? 0.86 : 1);
          const alpha = Math.min(
            0.46,
            baseAlphaMin + crest * waveAlphaBoost + smoothFocus * cursorAlphaBoost,
          );

          ctx.fillStyle = `rgba(${baseRgb}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (window.innerWidth <= 0 || window.innerHeight <= 0) return;
      pointerRef.current.x = e.clientX / window.innerWidth;
      pointerRef.current.y = e.clientY / window.innerHeight;
      pointerRef.current.active = true;
    };

    const handlePointerLeave = () => {
      pointerRef.current.active = false;
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('mouseleave', handlePointerLeave);

    if (prefersReduced) {
      redrawRef.current = () => drawFrame(startTime);
      drawFrame(startTime);
    } else {
      redrawRef.current = null;
      rafId = window.requestAnimationFrame(drawFrame);
    }

    return () => {
      redrawRef.current = null;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('mouseleave', handlePointerLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`fixed inset-0 w-screen h-screen pointer-events-none z-[1] select-none ${className}`}
    />
  );
}
