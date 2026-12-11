import { LayoutGrid } from 'lucide-react';
import type { SegmentState } from '../../../shared/network.ts';
import type { MlVerdict } from '../lab/useNetwork';
import { BAR_COLOR, LabelBadge } from '../labels';

interface Props {
  segments: SegmentState[];
  verdicts: Record<string, MlVerdict>;
  selectedId: string;
  inspected: Record<string, boolean>;
  lastAlertAt: Record<string, number>;
  onSelect: (id: string) => void;
}

const ZONES = ['Zone A', 'Zone B', 'Zone C'] as const;
const ZONE_NOTE: Record<string, string> = { 'Zone A': 'North district', 'Zone B': 'Central & south', 'Zone C': 'West & old town' };

function Sparkline({ values, color }: { values: number[]; color: string }) {
  const v = values.slice(-80);
  if (v.length < 2) return <svg className="h-7 w-full" />;
  const pts = v.map((y, i) => `${(i / (v.length - 1)) * 100},${28 - (Math.min(100, y) / 100) * 26}`).join(' ');
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="h-7 w-full" aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={1.8} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export default function ZoneView({ segments, verdicts, selectedId, inspected, lastAlertAt, onSelect }: Props) {
  const now = Date.now();
  return (
    <section className="card flex h-full flex-col p-4" aria-label="Zone view">
      <header className="mb-3 flex items-center justify-between">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
          <LayoutGrid size={16} className="text-blue-600" /> Network · Zone View
        </h2>
        <span className="text-[11px] text-slate-500">6 segments · live every 250 ms · click a segment to open it</span>
      </header>
      <div className="grid flex-1 grid-cols-1 gap-3 md:grid-cols-3">
        {ZONES.map((z) => (
          <div key={z} className="rounded-xl bg-slate-50 p-2.5 ring-1 ring-slate-200">
            <div className="mb-2 flex items-baseline justify-between px-1">
              <span className="text-xs font-bold tracking-wide text-slate-700 uppercase">{z}</span>
              <span className="text-[11px] text-slate-400">{ZONE_NOTE[z]}</span>
            </div>
            <div className="space-y-3">
              {segments
                .filter((s) => s.meta.zone === z)
                .map((s) => {
                  const v = verdicts[s.meta.id];
                  const label = v?.label ?? 'NORMAL';
                  const color = BAR_COLOR[label];
                  const fresh = now - (lastAlertAt[s.meta.id] ?? 0) < 4000;
                  return (
                    <button
                      key={s.meta.id}
                      onClick={() => onSelect(s.meta.id)}
                      className={`w-full rounded-lg bg-white p-2.5 text-left ring-1 transition hover:shadow-md ${s.meta.id === selectedId ? 'ring-2 ring-blue-500' : 'ring-slate-200'} ${fresh ? 'animate-pulse' : ''}`}
                      style={{ borderLeft: `4px solid ${color}` }}
                      aria-pressed={s.meta.id === selectedId}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900">
                            {s.meta.id} · {s.meta.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {s.params.length} m · {s.params.inletPressure.toFixed(1)} bar{inspected[s.meta.id] ? ' · inspected ✓' : ''}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-lg leading-none font-bold text-slate-900 tabular-nums">{s.ev?.score ?? 0}</div>
                          <div className="text-[10px] text-slate-400">leak score</div>
                        </div>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <LabelBadge label={label} />
                        {v && <span className="text-[11px] text-slate-500 tabular-nums">{Math.round(v.confidence * 100)}% sure</span>}
                      </div>
                      <Sparkline values={s.history.map((h) => h.score)} color={color} />
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
