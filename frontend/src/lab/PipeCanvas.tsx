import { useEffect, useRef } from 'react';
import { baseline, mulberry32, trueState, WAVE_SPEED, type Evaluation, type PipeParams, type Reading } from '../../../shared/physics.ts';

interface Props {
  params: PipeParams;
  reading: Reading | null;
  ev: Evaluation | null;
  playing: boolean;
  resetToken: number;
  onPlace: (meters: number) => void;
}

/* ------------------------------------------------------------------ layout */

interface Geo {
  W: number;
  H: number;
  roadTop: number;
  roadBot: number;
  verge: number;
  cy: number;
  R: number;
  t: number;
  x0: number; // pump outlet / pipe start
  xA: number;
  xB: number;
  g: number; // gauge radius
  gaugeY: number;
}

function layout(W: number, H: number): Geo {
  const R = Math.max(30, Math.min(H * 0.105, 64));
  const cy = H * 0.63;
  const x0 = Math.max(150, W * 0.11);
  const g = R * 0.72;
  return {
    W,
    H,
    roadTop: H * 0.085,
    roadBot: H * 0.165,
    verge: x0 - R * 0.6,
    cy,
    R,
    t: R * 0.22,
    x0,
    xA: x0 + R * 1.5,
    xB: W - R * 1.7,
    g,
    gaugeY: cy - R - g - R * 0.75,
  };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/* ------------------------------------------------------------------ static scenery (pre-rendered) */

function paintBackground(ctx: CanvasRenderingContext2D, G: Geo) {
  const { W, H, roadTop, roadBot, verge, cy, R, x0 } = G;
  const rnd = mulberry32(99);

  // sky
  const sky = ctx.createLinearGradient(0, 0, 0, roadTop);
  sky.addColorStop(0, '#dbeafe');
  sky.addColorStop(1, '#f0f9ff');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, roadTop);

  // soil strata
  const soil = ctx.createLinearGradient(0, roadBot, 0, H);
  soil.addColorStop(0, '#b98d5f');
  soil.addColorStop(0.35, '#a47a4f');
  soil.addColorStop(1, '#7a5636');
  ctx.fillStyle = soil;
  ctx.fillRect(0, roadBot, W, H - roadBot);
  const bands = ['rgba(120,82,48,0.25)', 'rgba(196,160,110,0.22)', 'rgba(92,62,36,0.25)'];
  bands.forEach((c, i) => {
    const y0 = lerp(roadBot, H, 0.22 + i * 0.27);
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= W; x += 40) ctx.lineTo(x, y0 + Math.sin(x / 90 + i) * 6 + Math.sin(x / 23) * 2);
    ctx.lineTo(W, y0 + 26);
    for (let x = W; x >= 0; x -= 40) ctx.lineTo(x, y0 + 26 + Math.sin(x / 70 + i * 2) * 5);
    ctx.closePath();
    ctx.fill();
  });
  for (let i = 0; i < (W * H) / 260; i++) {
    const x = rnd() * W;
    const y = roadBot + rnd() * (H - roadBot);
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(70,45,25,0.35)' : 'rgba(225,200,160,0.35)';
    ctx.beginPath();
    ctx.arc(x, y, 0.6 + rnd() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // gravel bedding trench around the main
  const tTop = cy - R * 1.85;
  const tBot = cy + R * 1.75;
  ctx.fillStyle = '#cdb68f';
  ctx.beginPath();
  ctx.moveTo(x0 - R * 0.2, tTop);
  ctx.lineTo(W, tTop);
  ctx.lineTo(W, tBot);
  ctx.lineTo(x0 + R * 0.2, tBot);
  ctx.closePath();
  ctx.fill();
  for (let i = 0; i < ((W - x0) * (tBot - tTop)) / 32; i++) {
    const x = x0 + rnd() * (W - x0);
    const y = tTop + rnd() * (tBot - tTop);
    const r = 1.2 + rnd() * 3.2;
    const shades = ['#a8a29e', '#d6d3d1', '#78716c', '#e7e5e4', '#b6a585'];
    ctx.fillStyle = shades[Math.floor(rnd() * shades.length)];
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.6 + rnd() * 0.4), rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(80,55,30,0.45)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(x0 - R * 0.2, tTop, W - x0 + R * 0.2, tBot - tTop);
  ctx.setLineDash([]);

  // asphalt road with lane markings
  const road = ctx.createLinearGradient(0, roadTop, 0, roadBot);
  road.addColorStop(0, '#525866');
  road.addColorStop(1, '#3a3f4a');
  ctx.fillStyle = road;
  ctx.fillRect(verge, roadTop, W - verge, roadBot - roadTop);
  for (let i = 0; i < (W * (roadBot - roadTop)) / 18; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(verge + rnd() * (W - verge), roadTop + rnd() * (roadBot - roadTop), 1.4, 1.4);
  }
  ctx.fillStyle = '#e5e7eb';
  for (let x = verge + 30; x < W; x += 70) ctx.fillRect(x, roadTop + 4, 36, 3);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(verge + 6, roadTop + 1, W - verge, 2);
  // base course under asphalt
  ctx.fillStyle = '#8b7d6b';
  ctx.fillRect(verge, roadBot - 4, W - verge, 5);

  // kerb + grass verge
  ctx.fillStyle = '#9ca3af';
  ctx.fillRect(verge - 9, roadTop - 6, 10, roadBot - roadTop + 6);
  ctx.fillStyle = '#d1d5db';
  ctx.fillRect(verge - 9, roadTop - 6, 10, 3);
  ctx.fillStyle = '#65a30d';
  ctx.fillRect(0, roadTop - 2, verge - 9, roadBot - roadTop + 2);
  ctx.fillStyle = '#84cc16';
  ctx.fillRect(0, roadTop - 2, verge - 9, 5);
  ctx.strokeStyle = '#4d7c0f';
  ctx.lineWidth = 1;
  for (let x = 2; x < verge - 10; x += 3) {
    ctx.beginPath();
    ctx.moveTo(x, roadTop + 1);
    ctx.lineTo(x + (rnd() - 0.5) * 3, roadTop - 4 - rnd() * 5);
    ctx.stroke();
  }

  // pump chamber + access shaft
  const cx0 = x0 - R * 3.1;
  const cx1 = x0 + R * 0.05;
  const cTop = cy - R * 2;
  const cBot = cy + R * 1.8;
  ctx.fillStyle = '#9aa1ab';
  ctx.fillRect(cx0 - 8, cTop - 8, cx1 - cx0 + 16, cBot - cTop + 16);
  ctx.fillStyle = '#e8ebef';
  ctx.fillRect(cx0, cTop, cx1 - cx0, cBot - cTop);
  ctx.fillStyle = '#9aa1ab';
  ctx.fillRect(cx0 + R * 0.4, roadTop, R * 1.1, cTop - roadTop);
  ctx.fillStyle = '#d4d8de';
  ctx.fillRect(cx0 + R * 0.4 + 6, roadTop, R * 1.1 - 12, cTop - roadTop);
  ctx.fillStyle = '#6b7280';
  ctx.fillRect(cx0 + R * 0.3, roadTop - 3, R * 1.3, 5); // manhole cover
  ctx.strokeStyle = '#cbd5e1';
  for (let y = roadTop + 8; y < cTop - 4; y += 9) {
    ctx.beginPath();
    ctx.moveTo(cx0 + R * 0.55, y);
    ctx.lineTo(cx0 + R * 0.95, y);
    ctx.stroke(); // ladder rungs
  }
}

/* ------------------------------------------------------------------ dynamic actors */

interface Streak {
  x: number;
  r: number; // −1..1 radial position in the bore
}
interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
}
interface Pulse {
  born: number;
}

export default function PipeCanvas({ params, reading, ev, playing, resetToken, onPlace }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef({ params, reading, ev, playing });
  live.current = { params, reading, ev, playing };
  const hover = useRef<number | null>(null);
  const geo = useRef<Geo | null>(null);
  const wet = useRef(0);

  useEffect(() => {
    wet.current = 0;
  }, [resetToken]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const bg = document.createElement('canvas');
    let G = layout(800, 400);
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = wrap.clientWidth;
      const H = wrap.clientHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      bg.width = canvas.width;
      bg.height = canvas.height;
      G = layout(W, H);
      geo.current = G;
      const b = bg.getContext('2d')!;
      b.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintBackground(b, G);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const rnd = Math.random;
    const streaks: Streak[] = Array.from({ length: 220 }, () => ({ x: rnd() * 2000, r: rnd() * 2 - 1 }));
    const bubbles: Streak[] = Array.from({ length: 38 }, () => ({ x: rnd() * 2000, r: rnd() * 1.6 - 0.8 }));
    const drops: Drop[] = [];
    const pulses: Pulse[] = [];
    const flashA = { at: -1e9 };
    const flashB = { at: -1e9 };
    const needle = { a: 0, b: 0 };
    let impeller = 0;
    let flowPhase = 0;
    let lastPulse = 0;
    let emitAcc = 0;
    let simTime = 0;
    let last = performance.now();
    let raf = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const realDt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { params: p, reading: rd, ev: e, playing: run } = live.current;
      const dt = run ? realDt : 0;
      simTime += dt;
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bg, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { W, cy, R, t, x0, xA, xB, g, gaugeY, roadTop, roadBot } = G;
      const m2x = (m: number) => xA + (m / p.length) * (xB - xA);
      const base = baseline(p);
      const st = trueState(p);
      const s = p.breachSize;
      const leaking = s > 0.02;
      const rupture = s >= 0.55;
      const xb = m2x(p.breachPos);
      const qInF = st.flowIn / base.flow;
      const qOutF = st.flowOut / base.flow;
      const boreTop = cy - R + t;
      const boreH = 2 * (R - t);

      /* ---- wet soil saturation (behind everything) ---- */
      if (leaking) wet.current = Math.min(R * (rupture ? 4.2 : 3.2), wet.current + dt * (6 + 40 * s));
      else wet.current = Math.max(0, wet.current - dt * 4);
      if (wet.current > 1) {
        const wr = wet.current;
        const wg = ctx.createRadialGradient(xb, cy - R * 0.6, R * 0.2, xb, cy - R * 0.6, wr * 1.35);
        wg.addColorStop(0, 'rgba(58,38,22,0.62)');
        wg.addColorStop(0.6, 'rgba(70,48,28,0.35)');
        wg.addColorStop(1, 'rgba(70,48,28,0)');
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.ellipse(xb, cy - R * 0.6, wr * 1.35, wr * 1.05, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      /* ---- water column ---- */
      const water = ctx.createLinearGradient(0, boreTop, 0, boreTop + boreH);
      water.addColorStop(0, 'rgba(3,105,161,0.95)');
      water.addColorStop(0.5, 'rgba(56,189,248,0.92)');
      water.addColorStop(1, 'rgba(3,105,161,0.95)');
      ctx.fillStyle = water;
      ctx.fillRect(x0, boreTop, W - x0, boreH);
      if (leaking) {
        // pressure drop downstream: the column visibly "thins"
        const drop = 1 - st.pressureB / base.pressureB;
        ctx.fillStyle = `rgba(224,242,254,${Math.min(0.42, drop * 0.9).toFixed(3)})`;
        ctx.fillRect(xb, boreTop, W - xb, boreH);
      }

      // laminar streamlines (dashes move faster in the centre)
      flowPhase += dt;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, boreTop, W - x0, boreH);
      ctx.clip();
      for (let k = -3; k <= 3; k++) {
        const r = k / 3.6;
        const y = cy + r * (R - t);
        const prof = 1 - 0.85 * r * r;
        ctx.strokeStyle = `rgba(255,255,255,${(0.12 + 0.22 * prof).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([18, 22]);
        for (const [xs, xe, f] of [
          [x0, leaking ? xb : W, qInF],
          [leaking ? xb : W, W, qOutF],
        ] as const) {
          if (xe <= xs) continue;
          ctx.lineDashOffset = -flowPhase * 95 * prof * f;
          ctx.beginPath();
          ctx.moveTo(xs, y);
          ctx.lineTo(xe, y);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);

      // velocity-profile particles (parabolic: u = u_max(1 − r²))
      for (const sk of streaks) {
        const prof = 1 - 0.85 * sk.r * sk.r;
        const f = leaking && sk.x > xb ? qOutF : qInF;
        const v = 130 * prof * f;
        sk.x += v * dt;
        if (sk.x > W) sk.x = x0 + Math.random() * 40;
        if (sk.x < x0) sk.x = x0;
        const y = cy + sk.r * (R - t) * 0.92;
        ctx.strokeStyle = `rgba(240,249,255,${(0.25 + 0.45 * prof).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(sk.x, y);
        ctx.lineTo(sk.x - 4 - v * 0.05, y);
        ctx.stroke();
      }
      for (const bb of bubbles) {
        const f = leaking && bb.x > xb ? qOutF : qInF;
        bb.x += 90 * (1 - 0.8 * bb.r * bb.r) * f * dt;
        if (bb.x > W) bb.x = x0;
        const y = cy + bb.r * (R - t) + Math.sin(simTime * 3 + bb.x * 0.05) * 1.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(bb.x, y, 1.6, 0, Math.PI * 2);
        ctx.stroke();
      }
      // turbulent eddies around the breach
      if (leaking) {
        for (let k = 0; k < 4; k++) {
          const ex = xb + (k - 1.5) * R * 0.45;
          const ey = cy - R * 0.25 + (k % 2) * R * 0.3;
          const rr = R * (0.16 + 0.05 * k) * (0.6 + s);
          const a0 = simTime * (4 + k) + k;
          ctx.strokeStyle = `rgba(255,255,255,${(0.25 + 0.4 * s).toFixed(3)})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(ex, ey, rr, a0, a0 + Math.PI * 1.4);
          ctx.stroke();
        }
      }
      ctx.restore();

      /* ---- pipe walls (ductile iron) ---- */
      const wall = (y0: number, top: boolean) => {
        const gr = ctx.createLinearGradient(0, y0, 0, y0 + t);
        const stops = ['#1f2937', '#6b7280', '#e5e7eb', '#9ca3af', '#374151'];
        (top ? stops : [...stops].reverse()).forEach((c, i) => gr.addColorStop(i / 4, c));
        ctx.fillStyle = gr;
        ctx.fillRect(x0, y0, W - x0, t);
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 1;
        for (let yy = y0 + 2; yy < y0 + t - 1; yy += 2.5) {
          ctx.beginPath();
          ctx.moveTo(x0, yy);
          ctx.lineTo(W, yy);
          ctx.stroke();
        }
      };
      wall(cy - R, true);
      wall(cy + R - t, false);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x0, cy - R, W - x0 + 2, 2 * R);
      ctx.strokeStyle = 'rgba(15,23,42,0.5)';
      ctx.beginPath();
      ctx.moveTo(x0, boreTop);
      ctx.lineTo(W, boreTop);
      ctx.moveTo(x0, cy + R - t);
      ctx.lineTo(W, cy + R - t);
      ctx.stroke();

      // flanged joints every 100 m
      for (let m = 100; m < p.length; m += 100) {
        const x = m2x(m);
        const fg = ctx.createLinearGradient(x - 6, 0, x + 6, 0);
        fg.addColorStop(0, '#374151');
        fg.addColorStop(0.5, '#d1d5db');
        fg.addColorStop(1, '#374151');
        ctx.fillStyle = fg;
        ctx.fillRect(x - 6, cy - R * 1.17, 12, R * 2.34);
        ctx.strokeStyle = '#111827';
        ctx.strokeRect(x - 6, cy - R * 1.17, 12, R * 2.34);
        for (const by of [cy - R * 1.08, cy + R * 1.08]) {
          ctx.fillStyle = '#4b5563';
          ctx.beginPath();
          ctx.arc(x, by, 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#e5e7eb';
          ctx.beginPath();
          ctx.arc(x - 0.8, by - 0.8, 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      /* ---- breach ---- */
      if (leaking) {
        const wTop = cy - R;
        if (!rupture) {
          // jagged hairline crack through the wall
          const w = 5 + 22 * s;
          ctx.fillStyle = '#0b1220';
          ctx.beginPath();
          ctx.moveTo(xb - w / 2, wTop + t);
          const steps = 5;
          for (let i = 1; i <= steps; i++) ctx.lineTo(xb - w / 2 + (w * i) / steps + (i % 2 ? 3 : -3), wTop + t - (t * i) / steps);
          for (let i = steps; i >= 0; i--) ctx.lineTo(xb - w / 2 + (w * i) / steps + (i % 2 ? 6 : 0) + 2, wTop + t - (t * i) / steps);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(125,211,252,0.9)';
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          // blown-out section: torn petals curling outward
          const w = R * (0.9 + 1.5 * s);
          ctx.fillStyle = 'rgba(56,189,248,0.95)';
          ctx.fillRect(xb - w / 2, wTop - 1, w, t + 2);
          ctx.fillStyle = '#1f2937';
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(xb + (side * w) / 2, wTop + t);
            ctx.lineTo(xb + (side * w) / 2, wTop);
            ctx.lineTo(xb + side * (w / 2 - 8), wTop - R * 0.45);
            ctx.lineTo(xb + side * (w / 2 - 14), wTop - R * 0.2);
            ctx.lineTo(xb + side * (w / 2 - 18), wTop + t * 0.5);
            ctx.closePath();
            ctx.fill();
          }
          // asphalt blown open above
          ctx.fillStyle = '#1f2937';
          ctx.beginPath();
          ctx.moveTo(xb - 26, roadBot);
          ctx.lineTo(xb - 14, roadTop);
          ctx.lineTo(xb - 4, roadTop + 6);
          ctx.lineTo(xb + 8, roadTop);
          ctx.lineTo(xb + 24, roadBot);
          ctx.closePath();
          ctx.fill();
        }
        // seepage mist / pressurised jet
        const rate = rupture ? 520 : 50 + 160 * s;
        emitAcc += rate * dt;
        while (emitAcc >= 1 && drops.length < 2200) {
          emitAcc -= 1;
          const spread = rupture ? 0.22 : 0.9;
          const a = -Math.PI / 2 + (Math.random() - 0.5) * spread;
          const sp = rupture ? 520 + Math.random() * 260 : 50 + Math.random() * 90 * (0.5 + s);
          const life = rupture ? 0.9 + Math.random() * 0.5 : 0.45 + Math.random() * 0.4;
          drops.push({ x: xb + (Math.random() - 0.5) * (rupture ? R * 0.5 : 6), y: cy - R, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life, size: rupture ? 1.5 + Math.random() * 2.2 : 1 + Math.random() * 1.4 });
        }
      } else emitAcc = 0;
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.life -= dt;
        if (d.life <= 0) {
          drops.splice(i, 1);
          continue;
        }
        d.vy += 520 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if (!rupture && d.y < cy - R * 1.8) d.life = 0; // seepage soaks into the gravel
        if (d.y > cy - R && d.vy > 0) d.life = 0;
        const al = Math.min(1, d.life / d.max);
        ctx.fillStyle = `rgba(56,189,248,${(0.85 * al).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255,255,255,${(0.7 * al).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x - d.size * 0.3, d.y - d.size * 0.3, d.size * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }

      /* ---- acoustic wave fronts (slow motion) ---- */
      const vVis = (xB - xA) / 1.5; // px per second on screen
      if (leaking && run && simTime - lastPulse > 1.15) {
        pulses.push({ born: simTime });
        lastPulse = simTime;
      }
      for (let i = pulses.length - 1; i >= 0; i--) {
        const pl = pulses[i];
        const dist = (simTime - pl.born) * vVis;
        const left = xb - dist;
        const right = xb + dist;
        if (left <= xA && left > xA - vVis * realDt * 1.5) flashA.at = now;
        if (right >= xB && right < xB + vVis * realDt * 1.5) flashB.at = now;
        if (left < xA && right > xB) {
          pulses.splice(i, 1);
          continue;
        }
        for (const x of [left, right]) {
          if (x < xA || x > xB) continue;
          const fade = 1 - Math.min(1, dist / (xB - xA));
          ctx.save();
          ctx.shadowColor = 'rgba(167,139,250,0.9)';
          ctx.shadowBlur = 14;
          ctx.strokeStyle = `rgba(139,92,246,${(0.25 + 0.6 * fade).toFixed(3)})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(x, cy, 5, R * 1.04, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
      if (!leaking) pulses.length = 0;

      /* ---- pump & impeller ---- */
      const px = x0 - R * 1.1;
      const pr = R * 1.15;
      ctx.fillStyle = '#475569';
      ctx.fillRect(px - R * 2.25, cy - R * 0.55, R * 1.25, R * 1.1); // motor
      ctx.fillStyle = '#64748b';
      for (let k = 0; k < 6; k++) ctx.fillRect(px - R * 2.2 + k * R * 0.2, cy - R * 0.62, R * 0.08, R * 1.24); // fins
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(px - R * 1.0, cy - R * 0.1, R * 0.2, R * 0.2); // shaft
      const vg = ctx.createRadialGradient(px - pr * 0.3, cy - pr * 0.3, pr * 0.2, px, cy, pr);
      vg.addColorStop(0, '#cbd5e1');
      vg.addColorStop(1, '#334155');
      ctx.fillStyle = vg;
      ctx.beginPath();
      ctx.arc(px, cy, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(56,189,248,0.9)';
      ctx.beginPath();
      ctx.arc(px, cy, pr * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#64748b';
      ctx.fillRect(px, cy - R + t * 0.3, x0 - px + 1, 2 * R - t * 0.6); // volute outlet
      ctx.fillStyle = 'rgba(56,189,248,0.9)';
      ctx.fillRect(px + pr * 0.5, boreTop, x0 - px - pr * 0.5 + 1, boreH);
      impeller += dt * (2 + p.inletPressure * 0.9);
      ctx.save();
      ctx.translate(px, cy);
      ctx.rotate(impeller);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 3;
      for (let k = 0; k < 6; k++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(pr * 0.15, 0);
        ctx.quadraticCurveTo(pr * 0.45, pr * 0.25, pr * 0.72, pr * 0.1);
        ctx.stroke();
      }
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(0, 0, pr * 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      label(ctx, px - R * 0.6, cy - pr - 12, `PUMP · ${p.inletPressure.toFixed(1)} bar`, '#334155');

      /* ---- sensor stations ---- */
      const station = (x: number, name: 'A' | 'B') => {
        const isB = name === 'B';
        const pr2 = rd ? (isB ? rd.pressureB : rd.pressureA) : isB ? base.pressureB : p.inletPressure * 0.985;
        const key = isB ? 'b' : 'a';
        needle[key] = needle[key] === 0 ? pr2 : lerp(needle[key], pr2, 0.12);
        const drifting = isB && p.drift > 0;
        // riser
        ctx.fillStyle = '#6b7280';
        ctx.fillRect(x - 3, gaugeY + g, 6, cy - R - gaugeY - g);
        // Bourdon gauge
        ctx.fillStyle = drifting ? '#f59e0b' : '#94a3b8';
        ctx.beginPath();
        ctx.arc(x, gaugeY, g + 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, gaugeY, g, 0, Math.PI * 2);
        ctx.fill();
        const ang = (bar: number) => ((135 + 270 * Math.max(0, Math.min(1, bar / 10))) * Math.PI) / 180;
        ctx.strokeStyle = 'rgba(16,185,129,0.6)';
        ctx.lineWidth = 4;
        const bp = isB ? base.pressureB : p.inletPressure * 0.985;
        ctx.beginPath();
        ctx.arc(x, gaugeY, g * 0.78, ang(bp * 0.95), ang(bp * 1.05));
        ctx.stroke();
        ctx.strokeStyle = '#334155';
        for (let k = 0; k <= 10; k++) {
          const a = ang(k);
          ctx.lineWidth = k % 2 ? 0.8 : 1.4;
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(a) * g * 0.86, gaugeY + Math.sin(a) * g * 0.86);
          ctx.lineTo(x + Math.cos(a) * g * (k % 2 ? 0.76 : 0.7), gaugeY + Math.sin(a) * g * (k % 2 ? 0.76 : 0.7));
          ctx.stroke();
        }
        ctx.fillStyle = '#475569';
        ctx.font = `${Math.max(7, g * 0.2)}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        for (const k of [0, 5, 10]) ctx.fillText(String(k), x + Math.cos(ang(k)) * g * 0.52, gaugeY + Math.sin(ang(k)) * g * 0.52 + 3);
        const na = ang(needle[key]);
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - Math.cos(na) * g * 0.15, gaugeY - Math.sin(na) * g * 0.15);
        ctx.lineTo(x + Math.cos(na) * g * 0.8, gaugeY + Math.sin(na) * g * 0.8);
        ctx.stroke();
        ctx.fillStyle = '#111827';
        ctx.beginPath();
        ctx.arc(x, gaugeY, 3, 0, Math.PI * 2);
        ctx.fill();
        label(ctx, x, gaugeY + g + 14, `P_${name} ${needle[key].toFixed(2)} bar`, drifting ? '#b45309' : '#0f172a', drifting ? '#fef3c7' : '#ffffff');
        label(ctx, x, gaugeY - g - 12, `SENSOR ${name}`, '#1e293b');
        if (drifting) label(ctx, x, gaugeY - g - 32, `TRANSDUCER DRIFT −${Math.round(p.drift * 100)}%`, '#b45309', '#fef3c7');

        // ultrasonic flowmeter collar
        const fx = isB ? x - R * 1.05 : x + R * 1.05;
        const cg = ctx.createLinearGradient(fx - R * 0.3, 0, fx + R * 0.3, 0);
        cg.addColorStop(0, '#334155');
        cg.addColorStop(0.5, '#94a3b8');
        cg.addColorStop(1, '#334155');
        ctx.fillStyle = cg;
        ctx.fillRect(fx - R * 0.3, cy - R * 1.12, R * 0.6, R * 2.24);
        const q = rd ? (isB ? rd.flowOut : rd.flowIn) : base.flow;
        ctx.font = '600 10px ui-monospace, monospace';
        const lcd = `Q_${isB ? 'out' : 'in'} ${q.toFixed(1)} L/s`;
        const lw = ctx.measureText(lcd).width + 8;
        const lx = isB ? fx + R * 0.3 - lw : fx - R * 0.3; // B's readout opens leftwards, clear of the hydrophone
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(lx, cy + R * 1.18, lw, 15);
        ctx.fillStyle = '#4ade80';
        ctx.textAlign = 'left';
        ctx.fillText(lcd, lx + 4, cy + R * 1.18 + 11);

        // clamped acoustic hydrophone + LED
        const hy = cy + R;
        ctx.fillStyle = '#9ca3af';
        ctx.fillRect(x - R * 0.24, hy - 3, R * 0.48, 5); // clamp band
        ctx.fillStyle = '#1f2937';
        ctx.fillRect(x - R * 0.13, hy + 2, R * 0.26, R * 0.42);
        const flash = (name === 'A' ? flashA : flashB).at;
        const lit = now - flash < 380;
        ctx.fillStyle = lit ? '#a78bfa' : '#22c55e';
        if (lit) {
          ctx.save();
          ctx.shadowColor = '#a78bfa';
          ctx.shadowBlur = 16;
        }
        ctx.beginPath();
        ctx.arc(x, hy + 2 + R * 0.42 + 5, 4, 0, Math.PI * 2);
        ctx.fill();
        if (lit) ctx.restore();
        if (leaking) {
          const tArr = ((name === 'A' ? p.breachPos : p.length - p.breachPos) / WAVE_SPEED) * 1000;
          label(ctx, x, hy + R * 0.42 + 24, `t_${name} = ${tArr.toFixed(1)} ms`, '#5b21b6', '#f5f3ff');
        }
      };
      station(xA, 'A');
      station(xB, 'B');

      /* ---- measuring scale under the pipe ---- */
      const ry = cy + R * 2.55;
      ctx.strokeStyle = '#3f2a18';
      ctx.fillStyle = '#3f2a18';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(xA, ry);
      ctx.lineTo(xB, ry);
      ctx.stroke();
      ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'center';
      for (let m = 0; m <= p.length; m += 50) {
        const x = m2x(m);
        const major = m % 100 === 0;
        ctx.beginPath();
        ctx.moveTo(x, ry);
        ctx.lineTo(x, ry + (major ? 7 : 4));
        ctx.stroke();
        if (major) ctx.fillText(`${m} m`, x, ry + 18);
      }
      if (p.length % 100 !== 0) ctx.fillText(`${p.length} m`, xB, ry + 18);

      /* ---- caliper: true breach vs formula pinpoint ---- */
      if (leaking) {
        const y1 = cy - R * 1.45;
        dimension(ctx, xA, xb, y1, `True breach ${p.breachPos.toFixed(0)} m`, '#047857');
        if (e?.pinpoint != null) {
          const xp = m2x(e.pinpoint);
          dimension(ctx, xA, xp, y1 - 26, `Pinpoint (L − v·Δt)/2 = ${e.pinpoint.toFixed(1)} m · error ${Math.abs(e.pinpoint - p.breachPos).toFixed(1)} m`, '#1d4ed8', true);
        }
      }

      /* ---- hover hint ---- */
      if (hover.current !== null) {
        const x = m2x(hover.current);
        ctx.strokeStyle = 'rgba(37,99,235,0.8)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x, cy - R * 1.3);
        ctx.lineTo(x, cy + R * 1.3);
        ctx.stroke();
        ctx.setLineDash([]);
        label(ctx, x, cy + R * 1.5, `Click to place breach · ${hover.current.toFixed(0)} m`, '#1d4ed8', '#eff6ff');
      }

      // caption
      ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#475569';
      ctx.fillText(`Cutaway: ${p.length} m ductile-iron main · acoustic waves shown in slow motion (real speed ${WAVE_SPEED} m/s)`, 12, roadTop - 8 > 10 ? roadTop - 8 : 12);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  const metersAt = (e: React.MouseEvent) => {
    const G = geo.current;
    if (!G) return null;
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (x < G.xA || x > G.xB || Math.abs(y - G.cy) > G.R * 1.25) return null;
    return ((x - G.xA) / (G.xB - G.xA)) * live.current.params.length;
  };

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden rounded-2xl border border-slate-200 bg-sky-50">
      <canvas
        ref={canvasRef}
        className="h-full w-full"
        style={{ cursor: 'crosshair' }}
        aria-label="Cutaway simulation of a buried water main. Click the pipe to place a breach."
        onMouseMove={(e) => (hover.current = metersAt(e))}
        onMouseLeave={() => (hover.current = null)}
        onClick={(e) => {
          const m = metersAt(e);
          if (m !== null) onPlace(m);
        }}
      />
    </div>
  );
}

function label(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string, bgc = 'rgba(255,255,255,0.88)') {
  ctx.font = '600 10.5px Inter, sans-serif';
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = bgc;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 9, w, 17, 8);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y + 3.5);
}

function dimension(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number, text: string, color: string, dashed = false) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.6;
  if (dashed) ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const x of [x1, x2]) {
    ctx.beginPath();
    ctx.moveTo(x, y - 6);
    ctx.lineTo(x, y + 6);
    ctx.stroke();
  }
  const dir = x2 >= x1 ? 1 : -1;
  ctx.beginPath();
  ctx.moveTo(x2, y);
  ctx.lineTo(x2 - dir * 7, y - 4);
  ctx.lineTo(x2 - dir * 7, y + 4);
  ctx.closePath();
  ctx.fill();
  label(ctx, (x1 + x2) / 2, y - 11, text, color);
}
