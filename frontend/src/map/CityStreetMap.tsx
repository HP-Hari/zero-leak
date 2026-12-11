import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { SEVERITY } from '../severity';
import type { SegmentEval } from '../types';
import {
  BLOCKS,
  crewProgress,
  DEPOT,
  digFraction,
  digPoint,
  FOOTPRINTS,
  LEAKING,
  longestLeg,
  MAP_H,
  MAP_W,
  PIPES,
  pointAt,
  polyLength,
  RESERVOIR,
  SPRAYING,
  STREET_OF,
  STREETS,
  TREES,
  truckRoute,
  valvePoint,
  ZONES,
  type Crew,
  type Pt,
} from './city';

export interface MapHandle {
  zoomBy: (factor: number) => void;
  recenter: () => void;
  /** Glide so world point p sits in the visible area (optionally at a given screen y). Keeps zoom unless width is given. */
  flyTo: (p: Pt, width?: number, screenY?: number) => void;
}

interface Props {
  segments: SegmentEval[];
  selectedId: string | null;
  crews: Crew[];
  playing: boolean;
  speed: number;
  /** Screen space covered by floating UI, so fly-to centres the target in the visible area. */
  insets: { top: number; right: number; bottom: number };
  onPipeClick: (id: string, world: Pt) => void;
  onValveClick: (id: string) => void;
  onBackgroundClick: () => void;
  /** World point the floating popover (children) is pinned to. */
  anchor: Pt | null;
  children?: React.ReactNode;
}

const toPath = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ');

interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  r: number;
}

const CityStreetMap = forwardRef<MapHandle, Props>(function CityStreetMap(props, ref) {
  const { segments, selectedId, onPipeClick, onValveClick, onBackgroundClick, children } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;
  const byId = useMemo(() => new Map(segments.map((s) => [s.id, s])), [segments]);

  // Camera (world units). Kept in refs and applied in the animation loop, so panning never re-renders React.
  const view = useRef({ x: 0, y: 0, w: MAP_W });
  const target = useRef<{ x: number; y: number; w: number } | null>(null);
  const drag = useRef<{ sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const screen = () => ({ W: wrapRef.current?.clientWidth || window.innerWidth, H: wrapRef.current?.clientHeight || window.innerHeight });

  /** View that puts world point p at the centre of the unobstructed screen area, at world width w. */
  const viewFor = (p: Pt, w: number, screenY?: number) => {
    const { W, H } = screen();
    const ins = live.current.insets;
    const k = W / w;
    const cx = (W - ins.right) / 2;
    const cy = screenY ?? ins.top + (H - ins.top - ins.bottom) / 2;
    return { x: p[0] - cx / k, y: p[1] - cy / k, w };
  };
  const homeView = () => {
    const { W, H } = screen();
    const ins = live.current.insets;
    const s = Math.min((W - ins.right - 40) / MAP_W, (H - ins.top - ins.bottom - 24) / MAP_H);
    return viewFor([MAP_W / 2, MAP_H / 2], W / s);
  };

  useImperativeHandle(ref, () => ({
    zoomBy: (f) => {
      const v = target.current ?? view.current;
      const { W, H } = screen();
      const c: Pt = [v.x + v.w / 2, v.y + (v.w * H) / W / 2];
      const w = Math.max(320, Math.min(3200, v.w / f));
      target.current = { x: c[0] - w / 2, y: c[1] - (w * H) / W / 2, w };
    },
    recenter: () => {
      target.current = homeView();
    },
    flyTo: (p, w, screenY) => {
      target.current = viewFor(p, w ?? (target.current ?? view.current).w, screenY);
    },
  }));

  // Initial fit + keep the fit sensible on resize.
  useEffect(() => {
    view.current = homeView();
    const onResize = () => (target.current = homeView());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Wheel zoom around the cursor (non-passive so the page doesn't scroll).
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      target.current = null;
      const rect = el.getBoundingClientRect();
      const v = view.current;
      const k = rect.width / v.w;
      const wx = v.x + (e.clientX - rect.left) / k;
      const wy = v.y + (e.clientY - rect.top) / k;
      const w = Math.max(320, Math.min(3200, v.w * Math.exp(e.deltaY * 0.0015)));
      const k2 = rect.width / w;
      view.current = { x: wx - (e.clientX - rect.left) / k2, y: wy - (e.clientY - rect.top) / k2, w };
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  /* ------------------------------------------------------------ animation loop */
  useEffect(() => {
    const drops: Drop[] = [];
    const emitAcc: Record<string, number> = {};
    let flowT = 0;
    let last = performance.now();
    let raf = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const p = live.current;
      const segs = new Map(p.segments.map((s) => [s.id, s]));
      const { W, H } = screen();

      if (target.current) {
        const t = target.current;
        const v = view.current;
        const k = 1 - Math.exp(-dt * 3.2);
        v.x += (t.x - v.x) * k;
        v.y += (t.y - v.y) * k;
        v.w += (t.w - v.w) * k;
        if (Math.abs(t.w - v.w) < 0.5 && Math.abs(t.x - v.x) < 0.5 && Math.abs(t.y - v.y) < 0.5) target.current = null;
      }
      const v = view.current;
      const vh = (v.w * H) / W;
      svgRef.current?.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${vh}`);
      const scale = W / v.w;

      // Pin the popover to its world anchor.
      if (popRef.current) {
        if (p.anchor) {
          const sx = (p.anchor[0] - v.x) * scale;
          const sy = (p.anchor[1] - v.y) * scale;
          popRef.current.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px)`;
          popRef.current.style.visibility = 'visible';
        } else popRef.current.style.visibility = 'hidden';
      }

      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = Math.round(W * dpr);
      const ch = Math.round(H * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      const s = scale * dpr;
      ctx.setTransform(s, 0, 0, s, -v.x * s, -v.y * s);

      if (p.playing) flowT += dt * (1 + Math.log10(Math.max(1, p.speed)) * 0.9);

      // Water droplets flowing through each main (stopped when the main is valved off).
      for (const [id, pts] of Object.entries(PIPES)) {
        const sg = segs.get(id);
        if (!sg || sg.isolated) continue;
        const len = polyLength(pts);
        const n = Math.floor(len / 16);
        const ff = sg.smoothed ? Math.max(0.4, Math.min(1.8, sg.smoothed.flow_out / sg.baseline_flow)) : 1;
        const vel = (55 * ff) / len;
        const dig = LEAKING.has(sg.severity) ? digFraction(sg) : 2;
        const keep = 1 - Math.min(0.8, sg.features.flowMismatchPct * 2.4);
        for (let i = 0; i < n; i++) {
          const t = (i / n + flowT * vel) % 1;
          if (t > dig && ((i * 9301 + 49297) % 233) / 233 > keep) continue;
          const pt = pointAt(pts, t);
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0ea5e9';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Spray jets at bursts / critical leaks; light seepage at gradual leaks.
      for (const sg of segs.values()) {
        if (!LEAKING.has(sg.severity) || sg.isolated) continue;
        const spray = SPRAYING.has(sg.severity);
        const burst = sg.severity === 'SUDDEN_BURST';
        const rate = burst ? 240 : spray ? 120 : 18;
        const power = burst ? 150 : spray ? 95 : 30;
        const at = digPoint(sg);
        emitAcc[sg.id] = (emitAcc[sg.id] ?? 0) + rate * dt * (p.playing ? 1 : 0.35);
        while (emitAcc[sg.id] >= 1 && drops.length < 1600) {
          emitAcc[sg.id] -= 1;
          const a = -Math.PI / 2 + (Math.random() - 0.5) * (spray ? 0.6 : 1.6);
          const sp = power * (0.55 + Math.random() * 0.6);
          const life = spray ? 0.9 + Math.random() * 0.5 : 0.5 + Math.random() * 0.3;
          drops.push({ x: at.x, y: at.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life, r: spray ? 1.3 + Math.random() * 1.5 : 1 + Math.random() });
        }
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.life -= dt;
        if (d.life <= 0) {
          drops.splice(i, 1);
          continue;
        }
        d.vy += 210 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        ctx.fillStyle = `rgba(14,165,233,${(Math.min(1, d.life / d.max) * 0.75).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Repair crews.
      for (const c of p.crews) {
        const sg = segs.get(c.id);
        if (!sg) continue;
        const prog = crewProgress(c, now);
        const flash = Math.floor(now / 230) % 2 === 0;
        if (prog >= 1) {
          const dp = digPoint(sg);
          const off = 26;
          drawTruck(ctx, dp.x - Math.sin(dp.angle) * off, dp.y + Math.cos(dp.angle) * off, dp.angle, flash);
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(148,163,184,0.45)';
          ctx.beginPath();
          ctx.arc(dp.x, dp.y, 20, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#f59e0b';
          ctx.beginPath();
          ctx.arc(dp.x, dp.y, 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * c.repair);
          ctx.stroke();
        } else {
          const pt = pointAt(truckRoute(sg), prog);
          drawTruck(ctx, pt.x, pt.y, pt.angle, flash);
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------------------------------------ pointer: pan vs click */
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    drag.current = { sx: e.clientX, sy: e.clientY, vx: view.current.x, vy: view.current.y, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    if (!d.moved) {
      d.moved = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    target.current = null;
    const k = screen().W / view.current.w;
    view.current.x = d.vx - dx / k;
    view.current.y = d.vy - dy / k;
  };
  const onPointerUp = () => {
    if (drag.current?.moved) suppressClick.current = true;
    drag.current = null;
  };
  const guard = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    fn();
  };
  const toWorld = (e: React.MouseEvent): Pt => {
    const rect = wrapRef.current!.getBoundingClientRect();
    const v = view.current;
    const k = rect.width / v.w;
    return [v.x + (e.clientX - rect.left) / k, v.y + (e.clientY - rect.top) / k];
  };

  /* ------------------------------------------------------------ static map */
  const scenery = useMemo(() => <Scenery />, []);

  return (
    <div
      ref={wrapRef}
      className="fixed inset-0 cursor-grab touch-none overflow-hidden bg-[#F8FAFC] select-none active:cursor-grabbing"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={guard(onBackgroundClick)}
    >
      <svg ref={svgRef} className="absolute inset-0 h-full w-full" role="img" aria-label="City street map with underground water mains">
        <defs>
          <radialGradient id="puddle">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.55" />
            <stop offset="65%" stopColor="#7dd3fc" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#bae6fd" stopOpacity="0" />
          </radialGradient>
          <filter id="soft" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
          <filter id="shadow" x="-20%" y="-20%" width="140%" height="160%">
            <feDropShadow dx="0" dy="1.5" stdDeviation="1.5" floodColor="#0f172a" floodOpacity="0.15" />
          </filter>
        </defs>

        {scenery}

        {/* Puddles spread under the street where water is escaping */}
        {segments
          .filter((s) => LEAKING.has(s.severity) && s.estimatedLossLph > 0)
          .map((s) => {
            const p = digPoint(s);
            const r = Math.max(14, Math.min(70, 10 + Math.sqrt(s.estimatedLossLph) / 6));
            return (
              <g key={`pd-${s.id}`} transform={`translate(${p.x},${p.y})`} pointerEvents="none" opacity={s.isolated ? 0.5 : 1}>
                <ellipse rx={r} ry={r * 0.7} fill="url(#puddle)" />
                {!s.isolated && <ellipse rx={r * 0.55} ry={r * 0.38} fill="none" stroke="#38bdf8" strokeOpacity={0.7} strokeWidth={1} className="ripple" />}
              </g>
            );
          })}

        {/* Water mains */}
        {Object.entries(PIPES).map(([id, pts]) => {
          const s = byId.get(id);
          if (!s) return null;
          const sev = SEVERITY[s.severity];
          const d = toPath(pts);
          const color = s.isolated ? '#94a3b8' : sev.color;
          const selected = id === selectedId;
          return (
            <g
              key={id}
              className="cursor-pointer"
              role="button"
              tabIndex={0}
              aria-label={`${id} ${STREET_OF[id]}: ${sev.label}, score ${s.leakScore}`}
              onClick={(e) => {
                const w = toWorld(e);
                guard(() => onPipeClick(id, w))(e);
              }}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPipeClick(id, longestLeg(pts).mid)}
            >
              <path d={d} stroke="transparent" strokeWidth={40} fill="none" />
              {!s.isolated && <path d={d} stroke={color} strokeOpacity={0.35} strokeWidth={22} fill="none" filter="url(#soft)" strokeLinecap="round" strokeLinejoin="round" className={s.severity === 'SUDDEN_BURST' ? 'pulse-burst' : undefined} />}
              {selected && <path d={d} stroke="#2563eb" strokeOpacity={0.35} strokeWidth={20} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
              <path d={d} stroke="#ffffff" strokeWidth={11} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <path
                d={d}
                stroke={color}
                strokeWidth={6.5}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={s.severity === 'SENSOR_FAULT' ? '10 7' : s.isolated ? '4 6' : undefined}
              />
            </g>
          );
        })}

        {/* Acoustic pinpoint + sonar rings */}
        {segments
          .filter((s) => LEAKING.has(s.severity) && s.digDistanceMeters !== null)
          .map((s) => {
            const p = digPoint(s);
            const ring = SPRAYING.has(s.severity) && !s.isolated;
            return (
              <g key={`dig-${s.id}`} transform={`translate(${p.x},${p.y})`} pointerEvents="none">
                {ring && (
                  <>
                    <circle r={10} fill="none" stroke={SEVERITY[s.severity].color} strokeWidth={2} className="sonar-ring" />
                    <circle r={10} fill="none" stroke={SEVERITY[s.severity].color} strokeWidth={2} className="sonar-ring delay" />
                  </>
                )}
                <circle r={8} fill="#ffffff" stroke={SEVERITY[s.severity].color} strokeWidth={2} filter="url(#shadow)" />
                <path d="M-3.5,-3.5 L3.5,3.5 M3.5,-3.5 L-3.5,3.5" stroke={SEVERITY[s.severity].color} strokeWidth={2} strokeLinecap="round" />
              </g>
            );
          })}

        {/* Segment badges */}
        {Object.entries(PIPES).map(([id, pts]) => {
          const s = byId.get(id);
          if (!s) return null;
          const sev = SEVERITY[s.severity];
          const leg = longestLeg(pts);
          const [x, y] = leg.vertical ? [leg.mid[0] + 58, leg.mid[1]] : [leg.mid[0], leg.mid[1] - 36];
          return (
            <g key={`b-${id}`} transform={`translate(${x},${y})`} pointerEvents="none" filter="url(#shadow)" opacity={s.isolated ? 0.6 : 1}>
              <rect x={-38} y={-12} width={76} height={24} rx={12} fill="#ffffff" stroke={sev.color} strokeWidth={1.5} />
              <circle cx={-25} cy={0} r={4.5} fill={sev.color} />
              <text x={4} y={4.5} textAnchor="middle" fontSize={12.5} fontWeight={700} fill="#0f172a">
                {id} · {s.leakScore}
              </text>
            </g>
          );
        })}

        {/* Street valves */}
        {Object.keys(PIPES).map((id) => {
          const s = byId.get(id);
          if (!s) return null;
          const v = valvePoint(id);
          const open = s.valveOpen;
          return (
            <g
              key={`v-${id}`}
              transform={`translate(${v.x},${v.y})`}
              className="cursor-pointer"
              role="button"
              tabIndex={0}
              aria-label={`Valve ${s.upstream_valve} ${open ? 'open' : 'closed'}: click to ${open ? 'close' : 'open'}`}
              aria-pressed={!open}
              data-valve={s.upstream_valve}
              onClick={guard(() => onValveClick(id))}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onValveClick(id)}
            >
              <title>{`Valve ${s.upstream_valve}: ${open ? 'OPEN, click to close' : 'CLOSED, click to reopen'}`}</title>
              <circle r={13} fill={open ? '#ffffff' : '#dc2626'} stroke={open ? '#64748b' : '#991b1b'} strokeWidth={1.6} filter="url(#shadow)" />
              <g transform={`rotate(${(v.angle * 180) / Math.PI})`}>
                <path d="M-6.5,-5 L6.5,5 L6.5,-5 L-6.5,5 Z" fill={open ? '#334155' : '#ffffff'} />
              </g>
              <rect x={-16} y={-31} width={32} height={14} rx={7} fill={open ? '#f1f5f9' : '#fee2e2'} stroke={open ? '#cbd5e1' : '#fca5a5'} />
              <text y={-21} textAnchor="middle" fontSize={9} fontWeight={700} fill={open ? '#334155' : '#b91c1c'}>
                {s.upstream_valve}
              </text>
            </g>
          );
        })}
      </svg>

      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

      <div ref={popRef} className="pointer-events-none absolute top-0 left-0" style={{ visibility: 'hidden' }}>
        <div className="pointer-events-auto cursor-default" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
          {children}
        </div>
      </div>
    </div>
  );
});

export default CityStreetMap;

/* ------------------------------------------------------------------ static scenery (memoised) */

function Scenery() {
  return (
    <g pointerEvents="none">
      <rect x={-2000} y={-2000} width={MAP_W + 4000} height={MAP_H + 4000} fill="#F8FAFC" />
      {ZONES.map((z) => (
        <rect key={z.name} x={z.x} y={z.y} width={z.w} height={z.h} fill={z.tint} fillOpacity={0.45} />
      ))}

      {/* Blocks */}
      {BLOCKS.map((b, i) => {
        if (b.kind === 'park') return <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={10} fill="#DCFCE7" stroke="#bbf7d0" />;
        if (b.kind === 'hospital')
          return (
            <g key={i}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={10} fill="#ffffff" stroke="#e2e8f0" />
              <rect x={b.x + 18} y={b.y + 22} width={b.w - 36} height={b.h - 70} rx={6} fill="#fff1f2" stroke="#fecdd3" />
              <g transform={`translate(${b.x + b.w / 2},${b.y + 22 + (b.h - 70) / 2})`}>
                <rect x={-7} y={-20} width={14} height={40} rx={2} fill="#ef4444" />
                <rect x={-20} y={-7} width={40} height={14} rx={2} fill="#ef4444" />
              </g>
            </g>
          );
        if (b.kind === 'market')
          return (
            <g key={i}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={10} fill="#fffbeb" stroke="#fde68a" />
              {Array.from({ length: 4 }, (_, r) =>
                Array.from({ length: 5 }, (_, c) => (
                  <rect key={`${r}-${c}`} x={b.x + 16 + c * ((b.w - 32) / 5)} y={b.y + 18 + r * ((b.h - 70) / 4)} width={(b.w - 32) / 5 - 8} height={(b.h - 70) / 4 - 10} rx={3} fill={(r + c) % 2 ? '#fde68a' : '#fed7aa'} />
                )),
              )}
            </g>
          );
        return <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={10} fill="#ffffff" fillOpacity={0.6} stroke="#e2e8f0" />;
      })}
      {FOOTPRINTS.map((f, i) => (
        <rect key={i} x={f.x} y={f.y} width={f.w} height={Math.max(10, f.h)} rx={3} fill="#F1F5F9" stroke="#cbd5e1" strokeWidth={0.8} />
      ))}

      {/* Streets */}
      {STREETS.map((st, i) => (
        <path key={`sc-${i}`} d={toPath(st.pts)} stroke="#cbd5e1" strokeWidth={st.width + 3} fill="none" strokeLinecap="square" />
      ))}
      {STREETS.map((st, i) => (
        <path key={`s-${i}`} d={toPath(st.pts)} stroke="#E2E8F0" strokeWidth={st.width} fill="none" strokeLinecap="square" />
      ))}
      {STREETS.filter((st) => st.width >= 26).map((st, i) => (
        <path key={`lm-${i}`} d={toPath(st.pts)} stroke="#ffffff" strokeWidth={1.4} strokeDasharray="12 12" fill="none" />
      ))}

      {/* Trees */}
      {TREES.map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y + 1.5} r={7} fill="#0f172a" opacity={0.06} />
          <circle cx={x} cy={y} r={7} fill={i % 3 ? '#86efac' : '#4ade80'} stroke="#22c55e" strokeOpacity={0.5} />
        </g>
      ))}

      {/* Reservoir */}
      <g>
        <rect x={RESERVOIR.x} y={RESERVOIR.y} width={RESERVOIR.w} height={RESERVOIR.h} rx={22} fill="#bfdbfe" stroke="#60a5fa" strokeWidth={2} />
        {[0, 1, 2].map((r) => (
          <path key={r} d={`M${RESERVOIR.x + 30},${RESERVOIR.y + 34 + r * 20} q15,-7 30,0 t30,0 t30,0 t30,0 t30,0 t30,0 t30,0`} stroke="#93c5fd" strokeWidth={2} fill="none" className="tank-wave" />
        ))}
        <path d={`M200,${RESERVOIR.y + RESERVOIR.h} V150`} stroke="#60a5fa" strokeWidth={10} />
      </g>

      {/* Public Works Depot */}
      <g>
        <rect x={DEPOT.x} y={DEPOT.y} width={DEPOT.w} height={DEPOT.h} rx={10} fill="#fef3c7" stroke="#fcd34d" />
        {[0, 1, 2].map((i) => (
          <g key={i} transform={`translate(${DEPOT.x + 34 + i * 46},${DEPOT.y + 50})`}>
            <rect x={-9} y={-16} width={18} height={30} rx={3} fill="#f97316" />
            <rect x={-8} y={-16} width={16} height={9} rx={2} fill="#e2e8f0" />
          </g>
        ))}
      </g>

      {/* Labels */}
      <MapLabel x={RESERVOIR.x + RESERVOIR.w / 2} y={RESERVOIR.y + RESERVOIR.h - 12} text="City Reservoir" color="#1d4ed8" />
      <MapLabel x={DEPOT.x + DEPOT.w / 2} y={DEPOT.y + 20} text="Public Works Depot" color="#b45309" />
      {BLOCKS.filter((b) => b.label).map((b) => (
        <MapLabel key={b.label} x={b.x + b.w / 2} y={b.kind === 'park' ? b.y + 20 : b.y + b.h - 18} text={b.label!} color={b.kind === 'hospital' ? '#b91c1c' : b.kind === 'market' ? '#b45309' : '#15803d'} />
      ))}
      {ZONES.map((z) => (
        <text key={z.name} x={z.label[0]} y={z.label[1]} textAnchor="middle" fontSize={22} fontWeight={800} fill="#94a3b8" fillOpacity={0.35} letterSpacing={6}>
          {z.name.toUpperCase()}
        </text>
      ))}

      {/* Street names (on the carriageway, clear of the badges) */}
      {Object.entries(PIPES).map(([id, pts]) => {
        const leg = longestLeg(pts);
        const t = 0.22;
        const x = leg.a[0] + (leg.b[0] - leg.a[0]) * t;
        const y = leg.a[1] + (leg.b[1] - leg.a[1]) * t;
        return (
          <text
            key={`sn-${id}`}
            x={x}
            y={y}
            dy={-12}
            transform={leg.vertical ? `rotate(-90 ${x} ${y})` : undefined}
            textAnchor="middle"
            fontSize={10.5}
            fontWeight={600}
            fill="#64748b"
            letterSpacing={1.2}
          >
            {STREET_OF[id].toUpperCase()}
          </text>
        );
      })}
      {STREETS.filter((s) => s.name).map((s) => {
        const [a, b] = s.pts;
        const x = a[0];
        const y = a[1] + (b[1] - a[1]) * 0.62;
        return (
          <text key={s.name} x={x} y={y} dy={4} transform={`rotate(-90 ${x} ${y})`} textAnchor="middle" fontSize={9.5} fill="#94a3b8" letterSpacing={1}>
            {s.name!.toUpperCase()}
          </text>
        );
      })}
    </g>
  );
}

function MapLabel({ x, y, text, color }: { x: number; y: number; text: string; color: string }) {
  const w = text.length * 6.6 + 18;
  return (
    <g transform={`translate(${x},${y})`}>
      <rect x={-w / 2} y={-10} width={w} height={20} rx={10} fill="#ffffff" fillOpacity={0.92} stroke="#e2e8f0" />
      <text y={4} textAnchor="middle" fontSize={11} fontWeight={600} fill={color}>
        {text}
      </text>
    </g>
  );
}

function drawTruck(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, flash: boolean) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = 'rgba(15,23,42,0.18)';
  ctx.fillRect(-14, -6, 30, 15);
  ctx.fillStyle = '#f97316';
  ctx.fillRect(-15, -7.5, 19, 15);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-13, -1, 15, 2);
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 0.8;
  ctx.fillRect(4, -7, 10, 14);
  ctx.strokeRect(4, -7, 10, 14);
  ctx.fillStyle = '#1e40af';
  ctx.fillRect(10, -5.5, 3, 11);
  ctx.fillStyle = flash ? '#ef4444' : '#3b82f6';
  ctx.fillRect(4, -9.5, 4, 2.5);
  ctx.fillStyle = flash ? '#3b82f6' : '#ef4444';
  ctx.fillRect(4, 7, 4, 2.5);
  ctx.restore();
}
