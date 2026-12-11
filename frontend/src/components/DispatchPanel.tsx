import { CheckCircle2, ChevronLeft, ChevronRight, Clock, Droplets, MapPin, Truck, Wrench } from 'lucide-react';
import { fmtDig, STREET_OF } from '../map/city';
import { fmt, SEVERITY, SeverityBadge } from '../severity';
import type { SegmentEval } from '../types';

export const PANEL_W = 360;

interface Props {
  open: boolean;
  setOpen: (v: boolean) => void;
  segments: SegmentEval[];
  selectedId: string | null;
  crewStatus: Record<string, { label: string; onSite: boolean }>;
  onSelect: (id: string) => void;
  onDispatch: (id: string) => void;
}

export default function DispatchPanel({ open, setOpen, segments, selectedId, crewStatus, onSelect, onDispatch }: Props) {
  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="glass fixed top-24 right-4 z-20 inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold text-slate-700 hover:text-slate-900"
        aria-label="Open dispatch panel"
      >
        <ChevronLeft size={16} /> Dispatch queue
        <span className="rounded-full bg-red-50 px-1.5 text-xs text-red-700 ring-1 ring-red-200">{segments.filter((s) => s.severity !== 'NORMAL').length}</span>
      </button>
    );
  }

  return (
    <aside className="glass fixed top-24 right-4 bottom-4 z-20 flex flex-col overflow-hidden rounded-2xl" style={{ width: PANEL_W }} aria-label="Ranked field inspection queue">
      <header className="flex items-start justify-between border-b border-slate-200 px-4 pt-3.5 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Field Inspection Queue</h2>
          <p className="text-xs text-slate-500">Ranked by leak score · #1 = dispatch first</p>
        </div>
        <button onClick={() => setOpen(false)} className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Collapse dispatch panel">
          <ChevronRight size={18} />
        </button>
      </header>
      <ol className="flex-1 space-y-2.5 overflow-auto p-3">
        {segments.map((s, i) => {
          const sev = SEVERITY[s.severity];
          const crew = crewStatus[s.id];
          const dig = fmtDig(s);
          const flagged = s.severity !== 'NORMAL';
          return (
            <li
              key={s.id}
              className={`cursor-pointer rounded-xl bg-white p-3 ring-1 transition hover:shadow-md ${s.id === selectedId ? 'ring-2 ring-blue-500' : 'ring-slate-200'}`}
              onClick={() => onSelect(s.id)}
            >
              <div className="flex items-start gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold" style={{ background: sev.soft, color: sev.text, boxShadow: `inset 0 0 0 1px ${sev.color}66` }}>
                  #{i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {s.id} · {s.name}
                      </div>
                      <div className="truncate text-xs text-slate-500">
                        {STREET_OF[s.id]} · {s.zone}
                      </div>
                    </div>
                    <SeverityBadge severity={s.severity} />
                  </div>

                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100" role="meter" aria-valuenow={s.leakScore} aria-valuemin={0} aria-valuemax={100} aria-label="Leak score">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(2, s.leakScore)}%`, background: sev.color }} />
                    </div>
                    <span className="w-7 text-right text-sm font-bold text-slate-900 tabular-nums">{s.leakScore}</span>
                  </div>

                  {(dig || s.hoursToCritical !== null || s.estimatedLossLph > 0 || s.isolated) && (
                    <div className="mt-2 space-y-1 text-xs">
                      {dig && flagged && (
                        <div className="inline-flex items-center gap-1 font-semibold text-blue-700">
                          <MapPin size={12} /> {dig}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {s.hoursToCritical !== null && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200">
                            <Clock size={11} /> {s.hoursToCritical} hrs to critical
                          </span>
                        )}
                        {s.estimatedLossLph > 0 && (
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <Droplets size={12} className="text-sky-500" /> {fmt(s.estimatedLossLph)} L/hr
                          </span>
                        )}
                        {s.isolated && <span className="font-medium text-red-600">Valve closed · isolated</span>}
                      </div>
                    </div>
                  )}

                  {s.severity === 'SENSOR_FAULT' && <p className="mt-2 text-xs text-violet-700">Pressure sensor drift suspected: recalibrate, no excavation.</p>}

                  <div className="mt-2.5 flex items-center gap-2">
                    {crew ? (
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${crew.onSite ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-orange-50 text-orange-700 ring-orange-200'}`}>
                        {crew.onSite ? <Wrench size={12} /> : <Truck size={12} />} {crew.label}
                      </span>
                    ) : s.inspected ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                        <CheckCircle2 size={12} /> Inspected
                      </span>
                    ) : null}
                    {!s.inspected && flagged && s.severity !== 'SENSOR_FAULT' && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDispatch(s.id);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-slate-700"
                      >
                        <Truck size={13} /> Dispatch Repair Crew
                      </button>
                    )}
                    {s.inspected && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDispatch(s.id);
                        }}
                        className="text-xs text-slate-400 hover:text-slate-700"
                      >
                        Recall
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
