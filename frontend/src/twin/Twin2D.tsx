import { useEffect, useMemo, useRef, useState } from 'react';
import { SEVERITY } from '../severity';
import type { Junction, SegmentEval } from '../types';
import {
  BLOCKS,
  crewProgress,
  DEPOT,
  DEPOT_ROAD,
  digFraction,
  digPoint,
  JUNCTION_POS,
  labelAt,
  LEAKING,
  PIPES,
  pointAt,
  polyLength,
  RESERVOIR,
  truckRoute,
  valvePoint,
  WORLD,
  ZONE_TINT,
  type Crew,
  type Pt,
} from './geometry';

export interface TwinViewProps {
  segments: SegmentEval[];
  junctions: Junction[];
  selectedId: string;
  onSelect: (id: string) => void;
  onToggleValve: (id: string) => void;
  focusId: string | null;
  crews: Crew[];
  playing: boolean;
  speed: number;
}

const toPath = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ');
const HOME = { x: WORLD.x, y: WORLD.y, w: WORLD.w };
const ASPECT = WORLD.h / WORLD.w;
const FOCUS_W = 540;

interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  r: number;
}

export default function Twin2D(props: TwinViewProps) {
  const { segments, junctions, selectedId, onSelect, onToggleValve, playing } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  live.current = props;
  const [hover, setHover] = useState<string | null>(null);
  const byId = useMemo(() => new Map(segments.map((s) => [s.id, s])), [segments]);
  const hovered = hover ? byId.get(hover) : null;

  /* ------------------------------ animation loop ------------------------------ */
  useEffect(() => {
    const view = { ...HOME };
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

      // Camera: glide to the focused alarm, otherwise back to the full network.
      const f = p.focusId ? segs.get(p.focusId) : undefined;
      let target = HOME;
      if (f) {
        const c = LEAKING.has(f.severity) ? digPoint(f) : pointAt(PIPES[f.id], 0.5);
        const w = FOCUS_W;
        const h = w * ASPECT;
        target = {
          x: Math.max(WORLD.x, Math.min(WORLD.x + WORLD.w - w, c.x - w / 2)),
          y: Math.max(WORLD.y, Math.min(WORLD.y + WORLD.h - h, c.y - h / 2)),
          w,
        };
      }
      const k = 1 - Math.exp(-dt * 2.6);
      view.x += (target.x - view.x) * k;
      view.y += (target.y - view.y) * k;
      view.w += (target.w - view.w) * k;
      const vh = view.w * ASPECT;
      svgRef.current?.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${vh}`);

      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      if (!canvas || !wrap) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = Math.round(wrap.clientWidth * dpr);
      const ch = Math.round(wrap.clientHeight * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      const scale = cw / view.w;
      ctx.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale);

      const simRate = p.playing ? 1 + Math.log10(Math.max(1, p.speed)) * 0.9 : 0;
      flowT += dt * simRate;

      // 1. Water particles flowing through every open pipe.
      for (const [id, pts] of Object.entries(PIPES)) {
        const s = segs.get(id);
        if (!s || s.isolated) continue;
        const len = polyLength(pts);
        const n = Math.floor(len / 10);
        const flowFactor = s.smoothed ? Math.max(0.4, Math.min(1.8, s.smoothed.flow_out / s.baseline_flow)) : 1;
        const v = (38 * flowFactor) / len; // world units per second → fraction per second
        const leak = LEAKING.has(s.severity);
        const dig = leak ? digFraction(s) : 2;
        const keep = 1 - Math.min(0.8, s.features.flowMismatchPct * 2.4);
        for (let i = 0; i < n; i++) {
          const t = (i / n + flowT * v) % 1;
          if (t > dig && ((i * 9301 + 49297) % 233) / 233 > keep) continue; // water lost at the leak
          const pt = pointAt(pts, t);
          ctx.fillStyle = 'rgba(56,189,248,0.18)';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(224,242,254,0.95)';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 2. Spray (bursts) and drips (gradual / critical leaks) at the acoustic dig point.
      for (const s of segs.values()) {
        if (!LEAKING.has(s.severity) || s.isolated) {
          emitAcc[s.id] = 0;
          continue;
        }
        const burst = s.severity === 'SUDDEN_BURST';
        const rate = burst ? 260 : s.severity === 'CRITICAL_LEAK' ? 70 : 28;
        const power = burst ? 125 : s.severity === 'CRITICAL_LEAK' ? 55 : 32;
        const at = digPoint(s);
        emitAcc[s.id] = (emitAcc[s.id] ?? 0) + rate * dt * (p.playing ? 1 : 0.35);
        while (emitAcc[s.id] >= 1 && drops.length < 1400) {
          emitAcc[s.id] -= 1;
          const spread = burst ? 0.55 : 0.9;
          const a = -Math.PI / 2 + (Math.random() - 0.5) * spread;
          const sp = power * (0.55 + Math.random() * 0.6);
          const life = burst ? 0.9 + Math.random() * 0.6 : 0.5 + Math.random() * 0.4;
          drops.push({ x: at.x, y: at.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life, r: burst ? 1.1 + Math.random() * 1.3 : 0.8 + Math.random() * 0.7 });
        }
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.life -= dt;
        if (d.life <= 0) {
          drops.splice(i, 1);
          continue;
        }
        d.vy += 190 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        const a = Math.min(1, d.life / d.max) * 0.85;
        ctx.fillStyle = `rgba(125,211,252,${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Crew trucks driving from the yard, then repairing on site.
      for (const c of p.crews) {
        const s = segs.get(c.id);
        if (!s) continue;
        const route = truckRoute(s);
        const prog = crewProgress(c, now);
        const pos = pointAt(route, prog);
        const onSite = prog >= 1;
        const flash = Math.floor(now / 220) % 2 === 0;
        if (onSite) {
          const dp = digPoint(s);
          const nx = -Math.sin(dp.angle);
          const ny = Math.cos(dp.angle);
          drawTruck(ctx, dp.x + nx * 13, dp.y + ny * 13, dp.angle, flash, true);
          // repair progress ring
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = 'rgba(148,163,184,0.35)';
          ctx.beginPath();
          ctx.arc(dp.x, dp.y, 15, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(dp.x, dp.y, 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * c.repair);
          ctx.stroke();
          ctx.font = '600 7px Inter, system-ui, sans-serif';
          ctx.fillStyle = '#fde68a';
          ctx.textAlign = 'center';
          ctx.fillText(`Repairing ${Math.round(c.repair * 100)}%`, dp.x, dp.y - 20);
        } else {
          // headlight cone
          ctx.save();
          ctx.translate(pos.x, pos.y);
          ctx.rotate(pos.angle);
          const g = ctx.createLinearGradient(8, 0, 40, 0);
          g.addColorStop(0, 'rgba(254,249,195,0.35)');
          g.addColorStop(1, 'rgba(254,249,195,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(8, -3);
          ctx.lineTo(40, -11);
          ctx.lineTo(40, 11);
          ctx.lineTo(8, 3);
          ctx.fill();
          ctx.restore();
          drawTruck(ctx, pos.x, pos.y, pos.angle, flash, false);
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  /* ------------------------------ static scene ------------------------------ */
  const closedCount = segments.filter((s) => !s.valveOpen).length;

  return (
    <div ref={wrapRef} className="relative w-full overflow-hidden rounded-xl bg-[#070d1a]" style={{ aspectRatio: `${WORLD.w} / ${WORLD.h}` }}>
      <svg ref={svgRef} viewBox={`${HOME.x} ${HOME.y} ${HOME.w} ${HOME.w * ASPECT}`} className="absolute inset-0 h-full w-full" role="img" aria-label="Digital twin of the pipeline network">
        <defs>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
          <radialGradient id="puddle">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.55" />
            <stop offset="70%" stopColor="#0ea5e9" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
          </radialGradient>
          <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M20 0H0V20" fill="none" stroke="#14203a" strokeWidth="0.5" />
          </pattern>
          <linearGradient id="water" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#38bdf8" />
            <stop offset="1" stopColor="#0369a1" />
          </linearGradient>
        </defs>

        <rect x={-200} y={-200} width={1200} height={800} fill="#070d1a" />
        <rect x={WORLD.x} y={WORLD.y} width={WORLD.w} height={WORLD.h} fill="url(#grid)" />

        {/* City blocks, tinted by the zone of the nearest main */}
        {BLOCKS.map((b, i) => {
          const zone = byId.get(b.pipe)?.zone ?? 'Zone A';
          const tint = ZONE_TINT[zone];
          return (
            <g key={i}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={2} fill={tint} fillOpacity={0.05 + b.height * 0.012} stroke={tint} strokeOpacity={0.22} strokeWidth={0.6} />
              <rect x={b.x + 3} y={b.y + 3} width={b.w - 6} height={b.h - 6} rx={1.5} fill="#0b1324" fillOpacity={0.55} />
              {b.height > 4 && <rect x={b.x + b.w / 2 - 1.5} y={b.y + b.h / 2 - 1.5} width={3} height={3} fill={tint} fillOpacity={0.5} />}
            </g>
          );
        })}

        {/* Roads (pipes run underneath) */}
        {[...Object.values(PIPES), DEPOT_ROAD].map((pts, i) => (
          <path key={`rb-${i}`} d={toPath(pts)} stroke="#25324a" strokeWidth={26} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {[...Object.values(PIPES), DEPOT_ROAD].map((pts, i) => (
          <path key={`r-${i}`} d={toPath(pts)} stroke="#131c2e" strokeWidth={23} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {Object.entries(PIPES).map(([id, pts]) => {
          const s = byId.get(id);
          return s ? <path key={`zh-${id}`} d={toPath(pts)} stroke={ZONE_TINT[s.zone]} strokeOpacity={0.07} strokeWidth={46} fill="none" strokeLinecap="round" strokeLinejoin="round" /> : null;
        })}
        {[...Object.values(PIPES), DEPOT_ROAD].map((pts, i) => (
          <path key={`rc-${i}`} d={toPath(pts)} stroke="#3b4a63" strokeWidth={0.8} strokeDasharray="7 7" fill="none" transform="translate(0,-8)" />
        ))}

        {/* Reservoir with a gently moving water line */}
        <g transform={`translate(${RESERVOIR[0]},${RESERVOIR[1]})`}>
          <circle r={34} fill="#0c1f3a" stroke="#38bdf8" strokeWidth={1.5} />
          <clipPath id="tank">
            <circle r={32} />
          </clipPath>
          <g clipPath="url(#tank)">
            <path className="tank-wave" d="M-70,-2 Q-52,-8 -35,-2 T0,-2 T35,-2 T70,-2 V40 H-70 Z" fill="url(#water)" opacity={0.85} />
          </g>
          <text y={-38} textAnchor="middle" fontSize={8} fill="#7dd3fc" letterSpacing={1}>
            RESERVOIR
          </text>
        </g>

        {/* Crew yard */}
        <g transform={`translate(${DEPOT[0]},${DEPOT[1]})`}>
          <rect x={-30} y={-2} width={60} height={30} rx={4} fill="#1c1917" stroke="#f59e0b" strokeOpacity={0.6} strokeDasharray="3 3" />
          <text x={0} y={38} textAnchor="middle" fontSize={7} fill="#fbbf24" letterSpacing={1}>
            CREW YARD
          </text>
          {[-16, 0, 16].map((dx) => (
            <rect key={dx} x={dx - 4} y={8} width={8} height={14} rx={1.5} fill="#f97316" opacity={0.75} />
          ))}
        </g>

        {/* Pipes */}
        {Object.entries(PIPES).map(([id, pts]) => {
          const s = byId.get(id);
          if (!s) return null;
          const sev = SEVERITY[s.severity];
          const d = toPath(pts);
          const color = s.isolated ? '#475569' : sev.color;
          return (
            <g
              key={id}
              className="cursor-pointer"
              onClick={() => onSelect(id)}
              onMouseEnter={() => setHover(id)}
              onMouseLeave={() => setHover(null)}
              role="button"
              tabIndex={0}
              aria-label={`${id} ${s.name}: ${sev.label}, score ${s.leakScore}`}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(id)}
            >
              <path d={d} stroke="transparent" strokeWidth={28} fill="none" />
              {!s.isolated && (
                <path d={d} stroke={color} strokeWidth={14} strokeOpacity={0.55} fill="none" filter="url(#glow)" strokeLinecap="round" strokeLinejoin="round" className={s.severity === 'SUDDEN_BURST' ? 'pulse-burst' : undefined} />
              )}
              {id === selectedId && <path d={d} stroke="#f8fafc" strokeWidth={11} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={0.85} />}
              <path d={d} stroke="#0b1220" strokeWidth={8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <path d={d} stroke={color} strokeWidth={5.5} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={s.severity === 'SENSOR_FAULT' || s.isolated ? '8 6' : undefined} opacity={s.isolated ? 0.6 : 1} />
            </g>
          );
        })}

        {/* Puddles at leaks: size grows with the water lost */}
        {segments
          .filter((s) => LEAKING.has(s.severity) && s.estimatedLossLph > 0)
          .map((s) => {
            const p = digPoint(s);
            const r = Math.max(9, Math.min(44, 6 + Math.sqrt(s.estimatedLossLph) / 9));
            return (
              <g key={`pd-${s.id}`} transform={`translate(${p.x},${p.y})`} opacity={s.isolated ? 0.45 : 1} pointerEvents="none">
                <ellipse rx={r} ry={r * 0.62} fill="url(#puddle)" style={{ transition: 'rx 1.2s, ry 1.2s' }} />
                {!s.isolated && <ellipse rx={r * 0.6} ry={r * 0.36} fill="none" stroke="#7dd3fc" strokeOpacity={0.6} strokeWidth={0.8} className="ripple" />}
              </g>
            );
          })}

        {/* Dig markers + sonar rings on bursts */}
        {segments
          .filter((s) => s.digDistanceMeters !== null && LEAKING.has(s.severity))
          .map((s) => {
            const p = digPoint(s);
            return (
              <g key={`dig-${s.id}`} transform={`translate(${p.x},${p.y})`} pointerEvents="none">
                {s.severity === 'SUDDEN_BURST' && !s.isolated && (
                  <>
                    <circle r={8} fill="none" stroke="#dc3c3d" strokeWidth={1.6} className="sonar-ring" />
                    <circle r={8} fill="none" stroke="#dc3c3d" strokeWidth={1.6} className="sonar-ring delay" />
                  </>
                )}
                <circle r={6.5} fill="#0f172a" stroke="#f8fafc" strokeWidth={1.2} />
                <path d="M-3,-3 L3,3 M3,-3 L-3,3" stroke="#f8fafc" strokeWidth={1.6} />
              </g>
            );
          })}

        {/* Junctions */}
        {junctions.map((j) => {
          const [x, y] = JUNCTION_POS[j.id];
          return (
            <g key={j.id} transform={`translate(${x},${y})`} pointerEvents="none">
              <circle r={6} fill="#0f172a" stroke={j.balanced ? '#94a3b8' : '#dc3c3d'} strokeWidth={1.6} />
              <text x={-10} y={20} textAnchor="end" fontSize={7.5} fill={j.balanced ? '#64748b' : '#fca5a5'}>
                {j.id} Δ {j.residualLps > 0 ? '+' : ''}
                {j.residualLps.toFixed(1)} L/s
              </text>
            </g>
          );
        })}

        {/* Labels + live pressure dials */}
        {Object.entries(PIPES).map(([id, pts]) => {
          const s = byId.get(id);
          if (!s) return null;
          const sev = SEVERITY[s.severity];
          const [lx, ly] = labelAt(pts);
          return (
            <g key={`lab-${id}`} transform={`translate(${lx},${ly - 24})`} pointerEvents="none" opacity={s.isolated ? 0.55 : 1}>
              <rect x={-30} y={-9} width={60} height={17} rx={8.5} fill="#0b1220" stroke={sev.color} strokeWidth={1.1} />
              <text x={0} y={3} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#f1f5f9">
                {id} · {s.leakScore}
              </text>
              <Dial x={-46} y={0} pressure={s.smoothed?.pressure ?? s.baseline_pressure} baseline={s.baseline_pressure} live={playing && !s.isolated} color={sev.color} />
            </g>
          );
        })}

        {/* Valves */}
        {Object.keys(PIPES).map((id) => {
          const s = byId.get(id);
          if (!s) return null;
          const v = valvePoint(id);
          const open = s.valveOpen;
          return (
            <g
              key={`v-${id}`}
              transform={`translate(${v.x},${v.y}) rotate(${(v.angle * 180) / Math.PI})`}
              className="cursor-pointer"
              role="button"
              tabIndex={0}
              data-tour={`valve-${s.upstream_valve}`}
              aria-label={`Valve ${s.upstream_valve} ${open ? 'open' : 'closed'}: click to ${open ? 'close' : 'open'} (feeds ${id})`}
              aria-pressed={!open}
              onClick={(e) => {
                e.stopPropagation();
                onToggleValve(id);
              }}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onToggleValve(id)}
            >
              <title>{`${s.upstream_valve} ${open ? 'OPEN' : 'CLOSED'}: click to ${open ? 'close' : 'reopen'}`}</title>
              <circle r={11} fill={open ? '#0f172a' : '#7f1d1d'} stroke={open ? '#64748b' : '#f87171'} strokeWidth={1.2} />
              <path d="M-6,-5 L6,5 L6,-5 L-6,5 Z" fill={open ? '#e2e8f0' : '#fecaca'} />
              <g transform={`rotate(${(-v.angle * 180) / Math.PI})`}>
                <text y={-15} textAnchor="middle" fontSize={7.5} fontWeight={700} fill={open ? '#94a3b8' : '#fca5a5'}>
                  {s.upstream_valve}
                  {open ? '' : ' CLOSED'}
                </text>
              </g>
            </g>
          );
        })}

        {closedCount === 0 && (
          <text x={WORLD.x + WORLD.w - 8} y={WORLD.y + WORLD.h - 8} textAnchor="end" fontSize={8} fill="#475569">
            Tip: click a valve to shut it
          </text>
        )}
      </svg>

      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

      {hovered && (
        <div className="pointer-events-none absolute bottom-3 left-3 w-64 rounded-lg border border-slate-600 bg-slate-900/95 p-3 text-xs shadow-xl">
          <div className="font-semibold text-slate-100">
            {hovered.id} · {hovered.name}
          </div>
          <div className="text-slate-400">
            {hovered.zone} · {hovered.length_meters} m · valve {hovered.upstream_valve}
          </div>
          <div className="mt-1 text-slate-200">
            Score <b>{hovered.leakScore}</b>: {SEVERITY[hovered.severity].label}
          </div>
          {hovered.isolated && <div className="mt-1 font-medium text-red-300">Isolated: supply valve closed</div>}
          {hovered.digHint && <div className="mt-1 font-medium text-sky-300">📍 {hovered.digHint}</div>}
          <ul className="mt-1 list-disc pl-4 text-slate-400">
            {hovered.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function drawTruck(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, flash: boolean, parked: boolean) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(-10, -4, 21, 10);
  ctx.fillStyle = '#f97316';
  ctx.fillRect(-11, -5, 13, 10);
  ctx.fillStyle = '#fff7ed';
  ctx.fillRect(-9, -1, 9, 2);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(2.5, -4.5, 7, 9);
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(6.5, -3.5, 2.2, 7);
  ctx.fillStyle = flash ? '#ef4444' : '#3b82f6';
  ctx.fillRect(2.5, -6.5, 3, 2);
  ctx.fillStyle = flash ? '#3b82f6' : '#ef4444';
  ctx.fillRect(2.5, 4.5, 3, 2);
  if (parked && flash) {
    ctx.fillStyle = 'rgba(251,191,36,0.35)';
    ctx.beginPath();
    ctx.arc(-4, 0, 11, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Round pressure dial (0–6 bar) with a needle that eases to the live smoothed pressure. */
function Dial({ x, y, pressure, baseline, live, color }: { x: number; y: number; pressure: number; baseline: number; live: boolean; color: string }) {
  const [wobble, setWobble] = useState(0);
  useEffect(() => {
    if (!live) {
      setWobble(0);
      return;
    }
    let i = 0;
    const t = setInterval(() => {
      i += 1;
      setWobble(0.02 * (0.65 * Math.sin(i * 0.9) + 0.35 * Math.sin(i * 2.3)));
    }, 180);
    return () => clearInterval(t);
  }, [live]);
  const max = 6;
  const angleFor = (p: number) => -135 + 270 * Math.max(0, Math.min(1, p / max));
  const r = 10.5;
  const arc = (a0: number, a1: number) => {
    const p0 = [Math.sin((a0 * Math.PI) / 180) * r, -Math.cos((a0 * Math.PI) / 180) * r];
    const p1 = [Math.sin((a1 * Math.PI) / 180) * r, -Math.cos((a1 * Math.PI) / 180) * r];
    return `M${p0[0]},${p0[1]} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${p1[0]},${p1[1]}`;
  };
  const shown = pressure + wobble;
  return (
    <g transform={`translate(${x},${y})`}>
      <circle r={13.5} fill="#0b1220" stroke="#334155" strokeWidth={1} />
      <path d={arc(-135, 135)} stroke="#1e293b" strokeWidth={2.4} fill="none" strokeLinecap="round" />
      <path d={arc(angleFor(baseline * 0.95), angleFor(baseline * 1.05))} stroke="#0aac23" strokeWidth={2.4} fill="none" />
      <g style={{ transform: `rotate(${angleFor(shown)}deg)`, transition: 'transform 0.5s ease-out' }}>
        <line x1={0} y1={2} x2={0} y2={-9} stroke={color} strokeWidth={1.6} strokeLinecap="round" />
      </g>
      <circle r={1.8} fill="#e2e8f0" />
      <text y={9.5} textAnchor="middle" fontSize={5.2} fill="#cbd5e1" className="tabular-nums">
        {shown.toFixed(2)}
      </text>
    </g>
  );
}
