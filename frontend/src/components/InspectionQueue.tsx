import { CheckCircle2, ChevronDown, ChevronRight, Clock, Droplets, MapPin, ShieldOff, Truck } from 'lucide-react';
import { useState } from 'react';
import { fmt, SEVERITY, SeverityPill } from '../severity';
import type { SegmentEval } from '../types';
import ValveIsolationDrawer from './ValveIsolationDrawer';

interface Props {
  segments: SegmentEval[];
  selectedId: string;
  version: number;
  onSelect: (id: string) => void;
  onToggleInspect: (id: string) => void;
  /** Live crew status per segment, e.g. "🚚 Crew en route". */
  crewStatus?: Record<string, string>;
}

const reasonTone = (r: string) =>
  r.startsWith('Hydraulic-acoustic')
    ? 'border-slate-500 bg-slate-500/15 text-slate-200'
    : r.startsWith('All ')
      ? 'border-emerald-700/60 bg-emerald-500/10 text-emerald-200'
      : 'border-amber-600/50 bg-amber-500/10 text-amber-100';

export default function InspectionQueue({ segments, selectedId, version, onSelect, onToggleInspect, crewStatus = {} }: Props) {
  const [open, setOpen] = useState<string | null>(null);

  return (
    <section className="card flex flex-col p-4">
      <header className="mb-3">
        <h2 className="text-sm font-semibold text-slate-100">Ranked field inspection queue</h2>
        <p className="text-xs text-slate-400">Ordered by leak-likelihood score (0–100). #1 = dispatch first.</p>
      </header>
      <ol className="flex flex-col gap-3">
        {segments.map((s, i) => {
          const sev = SEVERITY[s.severity];
          const flagged = s.severity !== 'NORMAL';
          return (
            <li
              key={s.id}
              data-tour={`queue-${s.id}`}
              className={`rounded-lg border p-3 transition ${s.id === selectedId ? 'border-sky-400 bg-slate-800' : 'border-slate-700 bg-slate-800/50 hover:border-slate-500'}`}
            >
              <div className="flex items-start gap-3">
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold"
                  style={{ background: `${sev.color}26`, color: sev.color, border: `1px solid ${sev.color}66` }}
                  aria-label={`Rank ${i + 1}`}
                >
                  #{i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <button className="text-left" onClick={() => onSelect(s.id)}>
                    <div className="truncate text-sm font-semibold text-slate-100 hover:underline">
                      {s.id} · {s.name}
                    </div>
                    <div className="text-xs text-slate-400">
                      {s.zone} · {s.length_meters} m · valve {s.upstream_valve}
                    </div>
                  </button>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-700" role="meter" aria-valuenow={s.leakScore} aria-valuemin={0} aria-valuemax={100} aria-label="Leak score">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(2, s.leakScore)}%`, background: sev.color }} />
                    </div>
                    <span className="w-8 text-right text-sm font-bold tabular-nums text-slate-100">{s.leakScore}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <SeverityPill severity={s.severity} />
                    {s.isolated && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-red-500/60 bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold text-red-200">
                        <ShieldOff size={12} /> Isolated: valve closed
                      </span>
                    )}
                    {s.hoursToCritical !== null && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/60 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                        <Clock size={12} /> Est. {s.hoursToCritical} hrs to critical burst
                      </span>
                    )}
                  </div>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {s.reasons.map((r) => (
                      <li key={r} className={`rounded border px-1.5 py-0.5 text-[11px] ${reasonTone(r)}`}>
                        {r}
                      </li>
                    ))}
                  </ul>
                  {(s.digHint || s.estimatedLossLph > 0) && (
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                      {s.estimatedLossLph > 0 && (
                        <span className="inline-flex items-center gap-1 text-sky-200">
                          <Droplets size={13} /> {fmt(s.estimatedLossLph)} L/hr lost
                        </span>
                      )}
                      {s.digHint && (
                        <span className="inline-flex items-center gap-1 font-semibold text-sky-300">
                          <MapPin size={13} /> {s.digHint}
                        </span>
                      )}
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => onToggleInspect(s.id)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                        s.inspected
                          ? 'bg-emerald-600/20 text-emerald-300 ring-1 ring-emerald-600/60 hover:bg-emerald-600/30'
                          : flagged
                            ? 'bg-sky-600 text-white hover:bg-sky-500'
                            : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                      }`}
                    >
                      {s.inspected ? <CheckCircle2 size={13} /> : <Truck size={13} />}
                      {s.inspected ? 'Inspected ✓' : 'Dispatch Crew'}
                    </button>
                    {crewStatus[s.id] && <span className="rounded-md bg-orange-500/15 px-2 py-1 text-xs font-semibold text-orange-200 ring-1 ring-orange-500/50">{crewStatus[s.id]}</span>}
                    {flagged && s.severity !== 'SENSOR_FAULT' && (
                      <button
                        onClick={() => setOpen(open === s.id ? null : s.id)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-300 ring-1 ring-slate-600 hover:bg-slate-700"
                        aria-expanded={open === s.id}
                      >
                        {open === s.id ? <ChevronDown size={13} /> : <ChevronRight size={13} />} Preview Valve Isolation
                      </button>
                    )}
                  </div>
                  {open === s.id && <ValveIsolationDrawer segmentId={s.id} version={version} />}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
