import { Activity, AlertTriangle, Flame, Gauge, LineChart, MapPin, X } from 'lucide-react';
import { fmtDig, STREET_OF } from '../map/city';
import { SEVERITY, SeverityBadge } from '../severity';
import type { SegmentEval } from '../types';

export type PipeAction = 'gradual' | 'burst' | 'sensor_fault';

interface Props {
  segment: SegmentEval;
  busy: boolean;
  onAction: (a: PipeAction) => void;
  onChart: () => void;
  onClose: () => void;
}

/** Street-level inspection card pinned to the clicked point on a main. */
export default function PipePopover({ segment: s, busy, onAction, onChart, onClose }: Props) {
  const sev = SEVERITY[s.severity];
  const dig = fmtDig(s);
  const actions: { a: PipeAction; label: string; Icon: typeof Flame; cls: string }[] = [
    { a: 'gradual', label: 'Simulate Gradual Leak', Icon: AlertTriangle, cls: 'text-amber-700 hover:bg-amber-50' },
    { a: 'burst', label: 'Trigger Burst', Icon: Flame, cls: 'text-red-700 hover:bg-red-50' },
    { a: 'sensor_fault', label: 'Simulate Sensor Drift', Icon: Gauge, cls: 'text-violet-700 hover:bg-violet-50' },
  ];
  return (
    <div className="glass relative w-[300px] -translate-x-1/2 translate-y-[-100%] rounded-2xl p-4 text-sm" style={{ marginTop: -14 }} role="dialog" aria-label={`${s.id} ${s.name}`}>
      <span className="absolute -bottom-2 left-1/2 h-4 w-4 -translate-x-1/2 rotate-45 border-r border-b border-slate-200 bg-white" aria-hidden />
      <button onClick={onClose} className="absolute top-3 right-3 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
        <X size={15} />
      </button>
      <div className="pr-6">
        <div className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{STREET_OF[s.id]}</div>
        <div className="font-semibold text-slate-900">
          {s.id} · {s.name}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <SeverityBadge severity={s.severity} />
        <span className="text-xs text-slate-500">
          Score <b className="text-slate-900 tabular-nums">{s.leakScore}</b>
        </span>
        <span className="text-xs text-slate-500">
          {s.zone} · {s.length_meters} m
        </span>
      </div>
      {dig && s.severity !== 'NORMAL' && (
        <div className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-700">
          <MapPin size={12} /> {dig}
        </div>
      )}
      <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
        {s.reasons.map((r) => (
          <li key={r} className="flex gap-1.5">
            <Activity size={12} className="mt-0.5 shrink-0" style={{ color: sev.color }} /> {r}
          </li>
        ))}
      </ul>
      <div className="mt-3 grid grid-cols-1 gap-1 border-t border-slate-100 pt-2">
        {actions.map(({ a, label, Icon, cls }) => (
          <button key={a} disabled={busy} onClick={() => onAction(a)} className={`inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-semibold transition disabled:opacity-50 ${cls}`}>
            <Icon size={14} /> {label}
          </button>
        ))}
        <button onClick={onChart} className="mt-1 inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-2 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-500">
          <LineChart size={14} /> View Signal Chart
        </button>
      </div>
    </div>
  );
}
