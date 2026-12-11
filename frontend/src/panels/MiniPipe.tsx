import { useEffect, useRef } from 'react';
import { trueState, type PipeParams } from '../../../shared/physics.ts';

interface Props {
  params: PipeParams;
  color: string; // verdict colour for the sensor LEDs and outline
  playing: boolean;
}

/** A small live pipeline: soil, iron pipe, flowing water, breach jet / seepage, sensors A and B. */
export default function MiniPipe({ params, color, playing }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef({ params, color, playing });
  live.current = { params, color, playing };

  useEffect(() => {
    const canvas = ref.current!;
    let raf = 0;
    let t = 0;
    let last = performance.now();
    let wet = 0;
    const streaks = Array.from({ length: 26 }, () => ({ x: Math.random(), r: Math.random() * 1.6 - 0.8 }));
    const drops: { x: number; y: number; vx: number; vy: number; life: number }[] = [];

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const { params: p, color, playing: run } = live.current;
      const dt = run ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      t += dt;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = canvas.clientWidth;
      const H = canvas.clientHeight;
      if (canvas.width !== Math.round(W * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const st = trueState(p);
      const s = p.breachSize;
      const leaking = s > 0.02;
      const x0 = 14;
      const x1 = W - 14;
      const cy = H * 0.62;
      const R = Math.min(11, H * 0.17);
      const xb = x0 + (p.breachPos / p.length) * (x1 - x0);

      // road + soil
      ctx.fillStyle = '#4b5563';
      ctx.fillRect(0, 0, W, H * 0.16);
      ctx.fillStyle = '#e5e7eb';
      for (let x = 6; x < W; x += 26) ctx.fillRect(x, H * 0.07, 12, 1.5);
      const soil = ctx.createLinearGradient(0, H * 0.16, 0, H);
      soil.addColorStop(0, '#c49a6c');
      soil.addColorStop(1, '#8b6440');
      ctx.fillStyle = soil;
      ctx.fillRect(0, H * 0.16, W, H);

      // wet soil around a leak
      wet = leaking ? Math.min(R * (s >= 0.55 ? 4 : 3), wet + dt * (6 + 30 * s)) : Math.max(0, wet - dt * 6);
      if (wet > 1) {
        const g = ctx.createRadialGradient(xb, cy - R, 2, xb, cy - R, wet * 1.4);
        g.addColorStop(0, 'rgba(60,40,22,0.6)');
        g.addColorStop(1, 'rgba(60,40,22,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }

      // pipe: iron walls + water bore
      const wall = ctx.createLinearGradient(0, cy - R, 0, cy + R);
      wall.addColorStop(0, '#1f2937');
      wall.addColorStop(0.15, '#d1d5db');
      wall.addColorStop(0.5, '#6b7280');
      wall.addColorStop(0.85, '#d1d5db');
      wall.addColorStop(1, '#1f2937');
      ctx.fillStyle = wall;
      ctx.fillRect(x0, cy - R, x1 - x0, 2 * R);
      const wt = 2.5;
      const water = ctx.createLinearGradient(0, cy - R + wt, 0, cy + R - wt);
      water.addColorStop(0, '#0369a1');
      water.addColorStop(0.5, '#38bdf8');
      water.addColorStop(1, '#0369a1');
      ctx.fillStyle = water;
      ctx.fillRect(x0, cy - R + wt, x1 - x0, 2 * (R - wt));
      if (leaking) {
        ctx.fillStyle = `rgba(224,242,254,${Math.min(0.45, (1 - st.pressureB / (p.inletPressure * 0.94)) * 1.1).toFixed(3)})`;
        ctx.fillRect(xb, cy - R + wt, x1 - xb, 2 * (R - wt));
      }
      // flowing water streaks (slower after the leak)
      const qIn = st.flowIn / (st.flowIn + 1e-9);
      const qOutF = st.flowOut / Math.max(1, st.flowIn);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.2;
      for (const k of streaks) {
        const f = leaking && x0 + k.x * (x1 - x0) > xb ? qOutF : qIn;
        k.x = (k.x + dt * 0.22 * f * (1 - 0.6 * k.r * k.r)) % 1;
        const x = x0 + k.x * (x1 - x0);
        const y = cy + k.r * (R - wt - 1);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 6, y);
        ctx.stroke();
      }
      // flanges
      ctx.fillStyle = '#9ca3af';
      for (let m = 100; m < p.length; m += 100) {
        const x = x0 + (m / p.length) * (x1 - x0);
        ctx.fillRect(x - 1.5, cy - R - 2, 3, 2 * R + 4);
      }

      // breach: crack or blow-out + jet
      if (leaking) {
        const burst = s >= 0.55;
        ctx.fillStyle = burst ? '#38bdf8' : '#0b1220';
        ctx.fillRect(xb - (burst ? 6 : 1.5), cy - R, burst ? 12 : 3, wt + 1);
        const rate = burst ? 90 : 18;
        for (let i = 0; i < rate * dt; i++) {
          const a = -Math.PI / 2 + (Math.random() - 0.5) * (burst ? 0.35 : 1);
          const sp = burst ? 120 + Math.random() * 60 : 25 + Math.random() * 25;
          drops.push({ x: xb, y: cy - R, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: burst ? 0.6 : 0.35 });
        }
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.life -= dt;
        if (d.life <= 0 || drops.length > 400) {
          drops.splice(i, 1);
          continue;
        }
        d.vy += 260 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        ctx.fillStyle = 'rgba(56,189,248,0.85)';
        ctx.beginPath();
        ctx.arc(d.x, d.y, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // sensors A and B (LED = verdict colour; B turns amber when its gauge drifts)
      for (const [x, name] of [
        [x0 + 4, 'A'],
        [x1 - 4, 'B'],
      ] as const) {
        ctx.fillStyle = '#334155';
        ctx.fillRect(x - 1, cy - R - 9, 2, 9);
        ctx.fillStyle = name === 'B' && p.drift > 0 ? '#f59e0b' : '#ffffff';
        ctx.beginPath();
        ctx.arc(x, cy - R - 11, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, cy + R + 4, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={ref} className="h-24 w-full rounded-md" aria-hidden />;
}
