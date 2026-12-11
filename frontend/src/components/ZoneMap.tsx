import { useState } from 'react';
import { SEVERITY } from '../severity';
import type { Junction, SegmentEval } from '../types';

type Pt = [number, number];

/** Schematic geometry: Reservoir → S1 → J1 → {S2 → J2 → S5, S4 → J3 → {S3, S6}}. */
const PIPES: Record<string, Pt[]> = {
  S1: [[96, 190], [250, 190]],
  S2: [[250, 190], [250, 95], [440, 95]],
  S4: [[250, 190], [250, 285], [440, 285]],
  S5: [[440, 95], [700, 95]],
  S3: [[440, 285], [470, 225], [700, 225]],
  S6: [[440, 285], [470, 340], [700, 340]],
};
const JUNCTION_POS: Record<string, Pt> = { J1: [250, 190], J2: [440, 95], J3: [440, 285] };
const ZONE_TINT: Record<string, string> = { 'Zone A': '#38bdf8', 'Zone B': '#a78bfa', 'Zone C': '#2dd4bf' };

const toPath = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ');

/** Point at fraction t (0..1) of the polyline's length. */
function pointAt(pts: Pt[], t: number): Pt {
  const segs = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let d = Math.max(0, Math.min(1, t)) * segs.reduce((a, b) => a + b, 0);
  for (let i = 0; i < segs.length; i++) {
    if (d <= segs[i] || i === segs.length - 1) {
      const f = segs[i] ? d / segs[i] : 0;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
    }
    d -= segs[i];
  }
  return pts[pts.length - 1];
}

/** Label anchor: middle of the longest leg. */
function labelAt(pts: Pt[]): Pt {
  let best = 0;
  let bestLen = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (len > bestLen) [best, bestLen] = [i, len];
  }
  return [(pts[best][0] + pts[best + 1][0]) / 2, (pts[best][1] + pts[best + 1][1]) / 2];
}

interface Props {
  segments: SegmentEval[];
  junctions: Junction[];
  selectedId: string;
  onSelect: (id: string) => void;
}

export default function ZoneMap({ segments, junctions, selectedId, onSelect }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const byId = new Map(segments.map((s) => [s.id, s]));
  const hovered = hover ? byId.get(hover) : null;

  return (
    <section className="card relative p-4">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Distribution network · zone view</h2>
          <p className="text-xs text-slate-400">Click a pipe to load its telemetry. ✕ marks the acoustic dig point.</p>
        </div>
        <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
          {Object.entries(ZONE_TINT).map(([z, c]) => (
            <span key={z} className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: c, opacity: 0.5 }} /> {z}
            </span>
          ))}
          {Object.values(SEVERITY).map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1">
              <s.Icon size={11} style={{ color: s.color }} aria-hidden /> {s.label}
            </span>
          ))}
        </div>
      </header>

      <svg viewBox="0 45 760 330" className="w-full" role="img" aria-label="Pipeline network schematic">
        {/* Reservoir */}
        <g>
          <rect x={20} y={160} width={70} height={60} rx={8} fill="#0c4a6e" stroke="#38bdf8" strokeWidth={1.5} />
          <rect x={24} y={182} width={62} height={34} rx={5} fill="#0284c7" opacity={0.55} />
          <text x={55} y={176} textAnchor="middle" fontSize={10} fill="#bae6fd">Reservoir</text>
          <text x={55} y={236} textAnchor="middle" fontSize={9} fill="#64748b">Intake</text>
        </g>

        {/* Zone halos */}
        {Object.entries(PIPES).map(([id, pts]) => {
          const s = byId.get(id);
          return s ? (
            <path key={`halo-${id}`} d={toPath(pts)} stroke={ZONE_TINT[s.zone]} strokeOpacity={0.13} strokeWidth={34} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          ) : null;
        })}

        {/* Pipes */}
        {Object.entries(PIPES).map(([id, pts]) => {
          const s = byId.get(id);
          if (!s) return null;
          const sev = SEVERITY[s.severity];
          const selected = id === selectedId;
          const d = toPath(pts);
          const [lx, ly] = labelAt(pts);
          const dig = s.digDistanceMeters !== null ? pointAt(pts, s.digDistanceMeters / s.length_meters) : null;
          const total = pts.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0);
          const valve = pointAt(pts, 42 / total);
          const verticalStart = pts[1][0] === pts[0][0];
          const diagonalStart = !verticalStart && pts[1][1] !== pts[0][1];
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
              {/* wide invisible hit target */}
              <path d={d} stroke="transparent" strokeWidth={30} fill="none" />
              {selected && <path d={d} stroke="#f8fafc" strokeWidth={14} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={0.9} />}
              <path
                d={d}
                stroke={sev.color}
                strokeWidth={9}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={s.severity === 'SENSOR_FAULT' ? '10 7' : undefined}
                className={s.severity === 'SUDDEN_BURST' ? 'pulse-burst' : undefined}
              />
              {s.severity === 'NORMAL' && (
                <path d={d} stroke="#ecfdf5" strokeOpacity={0.45} strokeWidth={2} fill="none" strokeDasharray="4 8" className="flow-anim" />
              )}
              {/* Upstream valve (bow-tie symbol just inside the pipe) */}
              <g transform={`translate(${valve[0]},${valve[1]})`}>
                <path d={verticalStart ? 'M-6,-6 L6,-6 L-6,6 L6,6 Z' : 'M-6,-6 L6,6 L6,-6 L-6,6 Z'} fill="#0f172a" stroke="#cbd5e1" strokeWidth={1.4} />
                <text x={verticalStart ? 11 : diagonalStart ? -11 : 0} y={verticalStart || diagonalStart ? 3 : -11} textAnchor={verticalStart ? 'start' : diagonalStart ? 'end' : 'middle'} fontSize={9} fill="#94a3b8">
                  {s.upstream_valve}
                </text>
              </g>
              {/* Dig marker */}
              {dig && (
                <g transform={`translate(${dig[0]},${dig[1]})`}>
                  <circle r={9} fill="#0f172a" stroke="#f8fafc" strokeWidth={1.5} />
                  <path d="M-4,-4 L4,4 M4,-4 L-4,4" stroke="#f8fafc" strokeWidth={2} />
                </g>
              )}
              {/* Label */}
              <g transform={`translate(${lx},${ly - 20})`}>
                <rect x={-44} y={-12} width={88} height={20} rx={10} fill="#0f172a" stroke={sev.color} strokeWidth={1.2} />
                <text x={0} y={2} textAnchor="middle" fontSize={11} fontWeight={600} fill="#f1f5f9">
                  {id} · {s.leakScore}
                </text>
              </g>
            </g>
          );
        })}

        {/* Junctions with mass-balance residuals */}
        {junctions.map((j) => {
          const [x, y] = JUNCTION_POS[j.id];
          return (
            <g key={j.id} transform={`translate(${x},${y})`}>
              <circle r={8} fill="#0f172a" stroke={j.balanced ? '#94a3b8' : '#dc3c3d'} strokeWidth={2} />
              <text x={-14} y={24} textAnchor="end" fontSize={9.5} fill={j.balanced ? '#94a3b8' : '#fca5a5'}>
                {j.id} Δ {j.residualLps > 0 ? '+' : ''}{j.residualLps.toFixed(1)} L/s
              </text>
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div className="pointer-events-none absolute right-4 bottom-4 w-64 rounded-lg border border-slate-600 bg-slate-900/95 p-3 text-xs shadow-xl">
          <div className="font-semibold text-slate-100">
            {hovered.id} · {hovered.name}
          </div>
          <div className="text-slate-400">
            {hovered.zone} · {hovered.length_meters} m · valve {hovered.upstream_valve}
          </div>
          <div className="mt-1 text-slate-200">
            Score <b>{hovered.leakScore}</b> — {SEVERITY[hovered.severity].label}
          </div>
          {hovered.digHint && <div className="mt-1 font-medium text-sky-300">📍 {hovered.digHint}</div>}
          <ul className="mt-1 list-disc pl-4 text-slate-400">
            {hovered.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
