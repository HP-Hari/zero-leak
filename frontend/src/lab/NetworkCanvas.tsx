import { useEffect, useRef } from 'react';
import { LABEL_TEXT } from '../../../shared/insights.ts';
import type { SegmentState } from '../../../shared/network.ts';
import { baseline, mulberry32, trueState } from '../../../shared/physics.ts';
import type { MlVerdict } from './useNetwork';
import { BAR_COLOR } from '../labels';

/**
 * One connected cutaway of the whole network: pump → vertical distribution header →
 * three zone mains, each two full-size segments in series. Every segment is drawn with
 * the same big pipe detail (walls, water, flanges, gauges, flowmeters, hydrophones, breach, waves).
 */

export const ROWS: { zone: string; note: string; ids: [string, string] }[] = [
  { zone: 'Zone A', note: 'North district', ids: ['S1', 'S2'] },
  { zone: 'Zone B', note: 'Central & south', ids: ['S4', 'S3'] },
  { zone: 'Zone C', note: 'West & old town', ids: ['S5', 'S6'] },
];

const TOP = 70; // sky + road
const ROW_H = 262;
export const NETWORK_HEIGHT = TOP + ROW_H * 3 + 6;
const R = 44; // pipe radius: same size as the single-pipe cutaway
const T = R * 0.22;
const G = R * 0.72; // gauge radius
const XH = 150; // distribution header x
const PAD = 34; // sensor inset from segment ends

interface SegGeo {
  id: string;
  row: number;
  rowTop: number;
  cy: number;
  x0: number;
  x1: number;
  xA: number;
  xB: number;
  gaugeY: number;
}

function layout(W: number, segs: Map<string, SegmentState>): SegGeo[] {
  const out: SegGeo[] = [];
  ROWS.forEach((row, r) => {
    const rowTop = TOP + r * ROW_H;
    const cy = rowTop + 160;
    const start = XH + R;
    const end = W - 18;
    const gap = 26;
    const [a, b] = row.ids.map((id) => segs.get(id)?.params.length ?? 500);
    const w1 = ((end - start - gap) * a) / (a + b);
    const spans: [number, number][] = [
      [start, start + w1],
      [start + w1 + gap, end],
    ];
    row.ids.forEach((id, k) => {
      const [x0, x1] = spans[k];
      out.push({ id, row: r, rowTop, cy, x0, x1, xA: x0 + PAD, xB: x1 - PAD, gaugeY: cy - R - G - R * 0.75 });
    });
  });
  return out;
}

/* ------------------------------------------------------------------ static scenery */

function paintBackground(ctx: CanvasRenderingContext2D, W: number, H: number, geos: SegGeo[]) {
  const rnd = mulberry32(42);
  const sky = ctx.createLinearGradient(0, 0, 0, 26);
  sky.addColorStop(0, '#dbeafe');
  sky.addColorStop(1, '#f0f9ff');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, 26);
  const soil = ctx.createLinearGradient(0, TOP, 0, H);
  soil.addColorStop(0, '#b98d5f');
  soil.addColorStop(0.5, '#a17650');
  soil.addColorStop(1, '#7a5636');
  ctx.fillStyle = soil;
  ctx.fillRect(0, TOP, W, H - TOP);
  for (let i = 0; i < (W * H) / 240; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(70,45,25,0.3)' : 'rgba(225,200,160,0.3)';
    ctx.beginPath();
    ctx.arc(rnd() * W, TOP + rnd() * (H - TOP), 0.6 + rnd() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  // road
  const road = ctx.createLinearGradient(0, 26, 0, TOP);
  road.addColorStop(0, '#525866');
  road.addColorStop(1, '#3a3f4a');
  ctx.fillStyle = road;
  ctx.fillRect(60, 26, W - 60, TOP - 30);
  ctx.fillStyle = '#e5e7eb';
  for (let x = 90; x < W; x += 70) ctx.fillRect(x, 44, 36, 3);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(66, 28, W, 2);
  ctx.fillStyle = '#8b7d6b';
  ctx.fillRect(60, TOP - 5, W - 60, 5);
  ctx.fillStyle = '#9ca3af';
  ctx.fillRect(52, 20, 9, TOP - 22); // kerb
  ctx.fillStyle = '#65a30d';
  ctx.fillRect(0, 24, 52, TOP - 24); // verge
  ctx.fillStyle = '#84cc16';
  ctx.fillRect(0, 24, 52, 5);

  // gravel trenches along every main and down the header
  const gravel = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = '#cdb68f';
    ctx.fillRect(x, y, w, h);
    for (let i = 0; i < (w * h) / 30; i++) {
      const shades = ['#a8a29e', '#d6d3d1', '#78716c', '#e7e5e4', '#b6a585'];
      ctx.fillStyle = shades[Math.floor(rnd() * shades.length)];
      const rr = 1.2 + rnd() * 3;
      ctx.beginPath();
      ctx.ellipse(x + rnd() * w, y + rnd() * h, rr, rr * 0.7, rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  for (let r = 0; r < 3; r++) {
    const cy = TOP + r * ROW_H + 160;
    gravel(XH - R * 1.6, cy - R * 1.8, W - XH + R * 1.6, R * 3.6);
  }
  gravel(XH - R * 1.6, TOP + 160, R * 3.2, ROW_H * 2);

  // pump chamber
  ctx.fillStyle = '#9aa1ab';
  ctx.fillRect(6, TOP + 70, XH - R * 1.7, 180);
  ctx.fillStyle = '#e8ebef';
  ctx.fillRect(14, TOP + 78, XH - R * 1.7 - 16, 164);
  void geos;
}

/* ------------------------------------------------------------------ actors */

interface Actor {
  streaks: { x: number; r: number }[];
  drops: { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number }[];
  pulses: number[];
  flashA: number;
  flashB: number;
  needleA: number;
  needleB: number;
  emitAcc: number;
  lastPulse: number;
  wet: number;
}

const newActor = (): Actor => ({
  streaks: Array.from({ length: 70 }, () => ({ x: Math.random(), r: Math.random() * 2 - 1 })),
  drops: [],
  pulses: [],
  flashA: -1e9,
  flashB: -1e9,
  needleA: 0,
  needleB: 0,
  emitAcc: 0,
  lastPulse: 0,
  wet: 0,
});

interface Props {
  segments: SegmentState[];
  verdicts: Record<string, MlVerdict>;
  selectedId: string;
  playing: boolean;
  resetToken: number;
  onSelect: (id: string) => void;
  onPlace: (id: string, meters: number) => void;
}

export default function NetworkCanvas({ segments, verdicts, selectedId, playing, resetToken, onSelect, onPlace }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef({ segments, verdicts, selectedId, playing });
  live.current = { segments, verdicts, selectedId, playing };
  const geosRef = useRef<SegGeo[]>([]);
  const hover = useRef<{ id: string; m: number } | null>(null);
  const actors = useRef(new Map<string, Actor>());

  useEffect(() => {
    for (const a of actors.current.values()) if (a.wet > 0) a.wet = Math.min(a.wet, 4);
  }, [resetToken]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const bg = document.createElement('canvas');
    let dpr = 1;
    let W = 800;
    const H = NETWORK_HEIGHT;
    let sizeKey = '';

    const ensureSize = () => {
      const segs = new Map(live.current.segments.map((s) => [s.meta.id, s]));
      const geos = layout(wrap.clientWidth, segs);
      const key = `${wrap.clientWidth}|${geos.map((g) => Math.round(g.x0)).join(',')}`;
      if (key === sizeKey) return;
      sizeKey = key;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = wrap.clientWidth;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      bg.width = canvas.width;
      bg.height = canvas.height;
      geosRef.current = geos;
      const b = bg.getContext('2d')!;
      b.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintBackground(b, W, H, geos);
    };

    let impeller = 0;
    let headerPhase = 0;
    let simTime = 0;
    let last = performance.now();
    let raf = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      ensureSize();
      const realDt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { segments: segList, verdicts: vs, selectedId: sel, playing: run } = live.current;
      const dt = run ? realDt : 0;
      simTime += dt;
      const segs = new Map(segList.map((s) => [s.meta.id, s]));
      const geos = geosRef.current;
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bg, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      /* ---- wet soil (behind) ---- */
      for (const g of geos) {
        const s = segs.get(g.id)!;
        const a = actors.current.get(g.id) ?? actors.current.set(g.id, newActor()).get(g.id)!;
        const p = s.params;
        const leaking = p.breachSize > 0.02;
        a.wet = leaking ? Math.min(R * (p.breachSize >= 0.55 ? 3.6 : 2.8), a.wet + dt * (6 + 40 * p.breachSize)) : Math.max(0, a.wet - dt * 6);
        if (a.wet > 1) {
          const xb = g.xA + (p.breachPos / p.length) * (g.xB - g.xA);
          const wg = ctx.createRadialGradient(xb, g.cy - R * 0.6, R * 0.2, xb, g.cy - R * 0.6, a.wet * 1.35);
          wg.addColorStop(0, 'rgba(58,38,22,0.62)');
          wg.addColorStop(1, 'rgba(70,48,28,0)');
          ctx.fillStyle = wg;
          ctx.beginPath();
          ctx.ellipse(xb, g.cy - R * 0.6, a.wet * 1.35, a.wet * 1.05, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      /* ---- pump + distribution header ---- */
      const cy0 = TOP + 160;
      const cy2 = TOP + 2 * ROW_H + 160;
      headerPhase += dt;
      // vertical header: walls + water + downward streaks
      const hx0 = XH - R;
      ctx.fillStyle = metal(ctx, hx0, 0, hx0 + 2 * R, 0);
      ctx.fillRect(hx0, cy0 - R, 2 * R, cy2 - cy0 + 2 * R);
      ctx.fillStyle = waterGrad(ctx, hx0 + T, 0, hx0 + 2 * R - T, 0);
      ctx.fillRect(hx0 + T, cy0 - R + T, 2 * R - 2 * T, cy2 - cy0 + 2 * R - 2 * T);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.setLineDash([16, 20]);
      ctx.lineWidth = 1.3;
      for (let k = -2; k <= 2; k++) {
        ctx.lineDashOffset = -headerPhase * 90 * (1 - 0.15 * k * k);
        ctx.beginPath();
        ctx.moveTo(XH + k * (R - T) * 0.35, cy0);
        ctx.lineTo(XH + k * (R - T) * 0.35, cy2 + R - T);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(hx0, cy0 - R, 2 * R, cy2 - cy0 + 2 * R);
      label(ctx, XH, cy2 + R + 18, 'DISTRIBUTION HEADER', '#334155');

      // pump feeding the header
      const px = 62;
      const pr = R * 0.95;
      ctx.fillStyle = '#64748b';
      ctx.fillRect(px, cy0 - R + T * 0.3, hx0 - px + 1, 2 * R - T * 0.6);
      ctx.fillStyle = 'rgba(56,189,248,0.92)';
      ctx.fillRect(px, cy0 - R + T, hx0 - px + T + 1, 2 * (R - T));
      const vg = ctx.createRadialGradient(px - pr * 0.3, cy0 + 60 - pr * 0.3, pr * 0.2, px, cy0 + 60, pr);
      vg.addColorStop(0, '#cbd5e1');
      vg.addColorStop(1, '#334155');
      ctx.fillStyle = '#64748b';
      ctx.fillRect(px - 8, cy0, 16, 60);
      ctx.fillStyle = vg;
      ctx.beginPath();
      ctx.arc(px, cy0 + 60, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(56,189,248,0.9)';
      ctx.beginPath();
      ctx.arc(px, cy0 + 60, pr * 0.78, 0, Math.PI * 2);
      ctx.fill();
      impeller += dt * 5;
      ctx.save();
      ctx.translate(px, cy0 + 60);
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
      label(ctx, px, cy0 + 60 + pr + 14, 'PUMP', '#334155');

      /* ---- every segment, full size ---- */
      for (const g of geos) {
        const s = segs.get(g.id)!;
        drawSegment(ctx, g, s, vs[g.id], actors.current.get(g.id)!, dt, realDt, now, simTime, run, g.id === sel, hover.current?.id === g.id ? hover.current.m : null);
      }

      /* ---- tees into the header, junctions between segments, outlets ---- */
      for (let r = 0; r < 3; r++) {
        const cy = TOP + r * ROW_H + 160;
        const row = geos.filter((g) => g.row === r);
        coupling(ctx, XH + R, cy, 'TEE');
        if (row.length === 2) {
          const xj = (row[0].x1 + row[1].x0) / 2;
          ctx.fillStyle = 'rgba(56,189,248,0.92)';
          ctx.fillRect(row[0].x1 - 1, cy - R + T, row[1].x0 - row[0].x1 + 2, 2 * (R - T));
          ctx.fillStyle = metal(ctx, 0, cy - R, 0, cy + R);
          ctx.fillRect(row[0].x1 - 1, cy - R, row[1].x0 - row[0].x1 + 2, T);
          ctx.fillRect(row[0].x1 - 1, cy + R - T, row[1].x0 - row[0].x1 + 2, T);
          coupling(ctx, xj, cy, `J${r + 1}`);
        }
        const zone = ROWS[r];
        label(ctx, XH + R + 150, cy + R * 1.95, `${zone.zone.toUpperCase()} · ${zone.note}`, '#1e293b', '#ffffffee');
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const hit = (e: React.MouseEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    for (const g of geosRef.current) {
      if (Math.abs(y - g.cy) <= R * 1.3 && x >= g.x0 && x <= g.x1) {
        const s = live.current.segments.find((q) => q.meta.id === g.id)!;
        const m = Math.max(0, Math.min(s.params.length, ((x - g.xA) / (g.xB - g.xA)) * s.params.length));
        return { id: g.id, m };
      }
    }
    return null;
  };

  return (
    <div ref={wrapRef} className="relative w-full overflow-hidden rounded-xl border border-slate-200" style={{ height: NETWORK_HEIGHT }}>
      <canvas
        ref={canvasRef}
        className="h-full w-full"
        style={{ cursor: 'pointer' }}
        aria-label="Connected cutaway of all six pipeline segments. Click a segment to select it; click the selected one to place a breach."
        onMouseMove={(e) => (hover.current = hit(e))}
        onMouseLeave={() => (hover.current = null)}
        onClick={(e) => {
          const h = hit(e);
          if (!h) return;
          if (h.id !== live.current.selectedId) onSelect(h.id);
          else onPlace(h.id, h.m);
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ one segment */

function drawSegment(
  ctx: CanvasRenderingContext2D,
  g: SegGeo,
  seg: SegmentState,
  v: MlVerdict | undefined,
  a: Actor,
  dt: number,
  realDt: number,
  now: number,
  simTime: number,
  run: boolean,
  selected: boolean,
  hoverM: number | null,
) {
  const p = seg.params;
  const rd = seg.reading;
  const ev = seg.ev;
  const { cy, x0, x1, xA, xB, gaugeY } = g;
  const base = baseline(p);
  const st = trueState(p);
  const s = p.breachSize;
  const leaking = s > 0.02;
  const rupture = s >= 0.55;
  const m2x = (m: number) => xA + (m / p.length) * (xB - xA);
  const xb = m2x(p.breachPos);
  const qInF = st.flowIn / base.flow;
  const qOutF = st.flowOut / base.flow;
  const boreTop = cy - R + T;
  const boreH = 2 * (R - T);
  const label3 = v?.label ?? 'NORMAL';
  const vColor = BAR_COLOR[label3];

  // selection glow
  if (selected) {
    ctx.save();
    ctx.shadowColor = 'rgba(37,99,235,0.7)';
    ctx.shadowBlur = 18;
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x0 - 4, cy - R * 1.32, x1 - x0 + 8, R * 2.64, 10);
    ctx.stroke();
    ctx.restore();
  }

  // water column
  ctx.fillStyle = waterGrad(ctx, 0, boreTop, 0, boreTop + boreH);
  ctx.fillRect(x0, boreTop, x1 - x0, boreH);
  if (leaking) {
    const drop = 1 - st.pressureB / base.pressureB;
    ctx.fillStyle = `rgba(224,242,254,${Math.min(0.42, drop * 0.9).toFixed(3)})`;
    ctx.fillRect(xb, boreTop, x1 - xb, boreH);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, boreTop, x1 - x0, boreH);
  ctx.clip();
  const span = x1 - x0;
  for (const k of a.streaks) {
    const prof = 1 - 0.85 * k.r * k.r;
    const x = x0 + k.x * span;
    const f = leaking && x > xb ? qOutF : qInF;
    k.x = (k.x + (dt * 130 * prof * f) / span) % 1;
    const y = cy + k.r * (R - T) * 0.92;
    ctx.strokeStyle = `rgba(240,249,255,${(0.25 + 0.45 * prof).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 4 - 6 * prof, y);
    ctx.stroke();
  }
  if (leaking) {
    for (let k = 0; k < 4; k++) {
      const ex = xb + (k - 1.5) * R * 0.45;
      const ey = cy - R * 0.25 + (k % 2) * R * 0.3;
      const a0 = simTime * (4 + k) + k;
      ctx.strokeStyle = `rgba(255,255,255,${(0.25 + 0.4 * s).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(ex, ey, R * (0.16 + 0.05 * k) * (0.6 + s), a0, a0 + Math.PI * 1.4);
      ctx.stroke();
    }
  }
  ctx.restore();

  // iron walls
  for (const [y0, top] of [
    [cy - R, true],
    [cy + R - T, false],
  ] as const) {
    const gr = ctx.createLinearGradient(0, y0, 0, y0 + T);
    const stops = ['#1f2937', '#6b7280', '#e5e7eb', '#9ca3af', '#374151'];
    (top ? stops : [...stops].reverse()).forEach((c, i) => gr.addColorStop(i / 4, c));
    ctx.fillStyle = gr;
    ctx.fillRect(x0, y0, x1 - x0, T);
  }
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(x0, cy - R, x1 - x0, 2 * R);

  // flanges every 100 m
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
    }
  }

  // breach
  if (leaking) {
    const wTop = cy - R;
    if (!rupture) {
      const w = 5 + 22 * s;
      ctx.fillStyle = '#0b1220';
      ctx.beginPath();
      ctx.moveTo(xb - w / 2, wTop + T);
      for (let i = 1; i <= 5; i++) ctx.lineTo(xb - w / 2 + (w * i) / 5 + (i % 2 ? 3 : -3), wTop + T - (T * i) / 5);
      for (let i = 5; i >= 0; i--) ctx.lineTo(xb - w / 2 + (w * i) / 5 + (i % 2 ? 6 : 0) + 2, wTop + T - (T * i) / 5);
      ctx.closePath();
      ctx.fill();
    } else {
      const w = R * (0.9 + 1.5 * s);
      ctx.fillStyle = 'rgba(56,189,248,0.95)';
      ctx.fillRect(xb - w / 2, wTop - 1, w, T + 2);
      ctx.fillStyle = '#1f2937';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(xb + (side * w) / 2, wTop + T);
        ctx.lineTo(xb + (side * w) / 2, wTop);
        ctx.lineTo(xb + side * (w / 2 - 8), wTop - R * 0.45);
        ctx.lineTo(xb + side * (w / 2 - 14), wTop - R * 0.2);
        ctx.lineTo(xb + side * (w / 2 - 18), wTop + T * 0.5);
        ctx.closePath();
        ctx.fill();
      }
    }
    a.emitAcc += (rupture ? 420 : 50 + 160 * s) * dt;
    while (a.emitAcc >= 1 && a.drops.length < 900) {
      a.emitAcc -= 1;
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * (rupture ? 0.22 : 0.9);
      const sp = rupture ? 380 + Math.random() * 200 : 50 + Math.random() * 90 * (0.5 + s);
      const life = rupture ? 0.7 + Math.random() * 0.35 : 0.45 + Math.random() * 0.4;
      a.drops.push({ x: xb + (Math.random() - 0.5) * (rupture ? R * 0.5 : 6), y: cy - R, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life, max: life, size: rupture ? 1.5 + Math.random() * 2 : 1 + Math.random() * 1.3 });
    }
  } else a.emitAcc = 0;
  const ceiling = g.row === 0 ? 0 : g.rowTop + 4; // deeper mains: the jet spreads into the soil above
  for (let i = a.drops.length - 1; i >= 0; i--) {
    const d = a.drops[i];
    d.life -= dt;
    if (d.life <= 0 || (!rupture && d.y < cy - R * 1.8) || d.y < ceiling || (d.y > cy - R && d.vy > 0)) {
      a.drops.splice(i, 1);
      continue;
    }
    d.vy += 520 * dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    const al = Math.min(1, d.life / d.max);
    ctx.fillStyle = `rgba(56,189,248,${(0.85 * al).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
    ctx.fill();
  }

  // acoustic pulses (slow motion)
  const vVis = (xB - xA) / 1.5;
  if (leaking && run && simTime - a.lastPulse > 1.15) {
    a.pulses.push(simTime);
    a.lastPulse = simTime;
  }
  for (let i = a.pulses.length - 1; i >= 0; i--) {
    const dist = (simTime - a.pulses[i]) * vVis;
    const left = xb - dist;
    const right = xb + dist;
    if (left <= xA && left > xA - vVis * realDt * 1.5) a.flashA = now;
    if (right >= xB && right < xB + vVis * realDt * 1.5) a.flashB = now;
    if (left < xA && right > xB) {
      a.pulses.splice(i, 1);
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
  if (!leaking) a.pulses.length = 0;

  // sensor stations
  for (const name of ['A', 'B'] as const) {
    const isB = name === 'B';
    const x = isB ? xB : xA;
    const pr = rd ? (isB ? rd.pressureB : rd.pressureA) : isB ? base.pressureB : p.inletPressure * 0.985;
    const key = isB ? 'needleB' : 'needleA';
    a[key] = a[key] === 0 ? pr : a[key] + (pr - a[key]) * 0.12;
    const drifting = isB && p.drift > 0;
    ctx.fillStyle = '#6b7280';
    ctx.fillRect(x - 3, gaugeY + G, 6, cy - R - gaugeY - G);
    ctx.fillStyle = drifting ? '#f59e0b' : '#94a3b8';
    ctx.beginPath();
    ctx.arc(x, gaugeY, G + 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, gaugeY, G, 0, Math.PI * 2);
    ctx.fill();
    const ang = (bar: number) => ((135 + 270 * Math.max(0, Math.min(1, bar / 10))) * Math.PI) / 180;
    const bp = isB ? base.pressureB : p.inletPressure * 0.985;
    ctx.strokeStyle = 'rgba(16,185,129,0.6)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, gaugeY, G * 0.78, ang(bp * 0.95), ang(bp * 1.05));
    ctx.stroke();
    ctx.strokeStyle = '#334155';
    for (let k = 0; k <= 10; k++) {
      const an = ang(k);
      ctx.lineWidth = k % 2 ? 0.8 : 1.4;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(an) * G * 0.86, gaugeY + Math.sin(an) * G * 0.86);
      ctx.lineTo(x + Math.cos(an) * G * (k % 2 ? 0.76 : 0.7), gaugeY + Math.sin(an) * G * (k % 2 ? 0.76 : 0.7));
      ctx.stroke();
    }
    const na = ang(a[key]);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(na) * G * 0.15, gaugeY - Math.sin(na) * G * 0.15);
    ctx.lineTo(x + Math.cos(na) * G * 0.8, gaugeY + Math.sin(na) * G * 0.8);
    ctx.stroke();
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(x, gaugeY, 3, 0, Math.PI * 2);
    ctx.fill();
    label(ctx, x, gaugeY + G + 14, `${a[key].toFixed(2)} bar`, drifting ? '#b45309' : '#0f172a', drifting ? '#fef3c7' : '#ffffff');
    if (drifting) label(ctx, x, gaugeY + G + 32, 'SENSOR DRIFT', '#b45309', '#fef3c7');

    // flowmeter collar + readout
    const fx = isB ? x - R * 0.95 : x + R * 0.95;
    const cg = ctx.createLinearGradient(fx - R * 0.3, 0, fx + R * 0.3, 0);
    cg.addColorStop(0, '#334155');
    cg.addColorStop(0.5, '#94a3b8');
    cg.addColorStop(1, '#334155');
    ctx.fillStyle = cg;
    ctx.fillRect(fx - R * 0.3, cy - R * 1.12, R * 0.6, R * 2.24);
    const q = rd ? (isB ? rd.flowOut : rd.flowIn) : base.flow;
    ctx.font = '600 10px ui-monospace, monospace';
    const lcd = `Q ${q.toFixed(1)} L/s`;
    const lw = ctx.measureText(lcd).width + 8;
    const lx = isB ? fx + R * 0.3 - lw : fx - R * 0.3;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(lx, cy + R * 1.18, lw, 15);
    ctx.fillStyle = '#4ade80';
    ctx.textAlign = 'left';
    ctx.fillText(lcd, lx + 4, cy + R * 1.18 + 11);

    // hydrophone + LED
    const hy = cy + R;
    ctx.fillStyle = '#9ca3af';
    ctx.fillRect(x - R * 0.24, hy - 3, R * 0.48, 5);
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(x - R * 0.13, hy + 2, R * 0.26, R * 0.42);
    const lit = now - (isB ? a.flashB : a.flashA) < 380;
    ctx.save();
    if (lit) {
      ctx.shadowColor = '#a78bfa';
      ctx.shadowBlur = 16;
    }
    ctx.fillStyle = lit ? '#a78bfa' : vColor;
    ctx.beginPath();
    ctx.arc(x, hy + 2 + R * 0.42 + 5, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // actual vs estimated leak position
  if (leaking) {
    const y1 = cy - R * 1.45;
    dimension(ctx, xA, xb, y1, `Actual ${p.breachPos.toFixed(0)} m`, '#047857');
    if (ev?.pinpoint != null) dimension(ctx, xA, m2x(ev.pinpoint), y1 - 24, `Estimated ≈ ${ev.pinpoint.toFixed(0)} m`, '#1d4ed8', true);
  }

  // segment title with the ML verdict
  const title = `${seg.meta.id} ${seg.meta.name} · ${LABEL_TEXT[label3]}${v ? ` ${Math.round(v.confidence * 100)}%` : ''} · score ${ev?.score ?? 0}`;
  ctx.font = '700 12px Inter, sans-serif';
  const tw = ctx.measureText(title).width + 26;
  const tx = (xA + xB) / 2;
  const ty = gaugeY - G - 14; // above the gauges, clear of the leak markers
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(tx - tw / 2, ty - 12, tw, 24, 12);
  ctx.fill();
  ctx.strokeStyle = vColor;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = vColor;
  ctx.beginPath();
  ctx.arc(tx - tw / 2 + 12, ty, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.fillText(title, tx - tw / 2 + 21, ty + 4.5);

  // hover hint
  if (hoverM !== null) {
    const x = m2x(hoverM);
    ctx.strokeStyle = 'rgba(37,99,235,0.8)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x, cy - R * 1.3);
    ctx.lineTo(x, cy + R * 1.3);
    ctx.stroke();
    ctx.setLineDash([]);
    label(ctx, x, cy + R * 1.58, selected ? `Click to place breach · ${hoverM.toFixed(0)} m` : `Click to select ${seg.meta.id}`, '#1d4ed8', '#eff6ff');
  }
}

/* ------------------------------------------------------------------ helpers */

function metal(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#1f2937');
  g.addColorStop(0.15, '#9ca3af');
  g.addColorStop(0.5, '#e5e7eb');
  g.addColorStop(0.85, '#6b7280');
  g.addColorStop(1, '#1f2937');
  return g;
}

function waterGrad(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, 'rgba(3,105,161,0.95)');
  g.addColorStop(0.5, 'rgba(56,189,248,0.92)');
  g.addColorStop(1, 'rgba(3,105,161,0.95)');
  return g;
}

function coupling(ctx: CanvasRenderingContext2D, x: number, cy: number, name: string) {
  const fg = ctx.createLinearGradient(x - 9, 0, x + 9, 0);
  fg.addColorStop(0, '#374151');
  fg.addColorStop(0.5, '#e5e7eb');
  fg.addColorStop(1, '#374151');
  ctx.fillStyle = fg;
  ctx.fillRect(x - 9, cy - R * 1.25, 18, R * 2.5);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(x - 9, cy - R * 1.25, 18, R * 2.5);
  for (const by of [cy - R * 1.12, cy + R * 1.12]) {
    ctx.fillStyle = '#4b5563';
    ctx.beginPath();
    ctx.arc(x, by, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (name !== 'TEE') label(ctx, x, cy + R * 1.55, name, '#334155');
}

function label(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string, bgc = 'rgba(255,255,255,0.9)') {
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
  label(ctx, (x1 + x2) / 2, y - 11, text, color);
}
