import { CheckCircle2, ClipboardList, ShieldCheck, Wrench } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { recommendedAction, signalChips } from '../../../shared/insights.ts';
import type { SegmentState } from '../../../shared/network.ts';
import { alertOrder } from '../../../shared/stabilizer.ts';
import type { MlVerdict } from '../lab/useNetwork';
import { BAR_COLOR, CHIP_TONE, LabelBadge } from '../labels';

interface Props {
  segments: SegmentState[];
  verdicts: Record<string, MlVerdict>;
  selectedId: string;
  inspected: Record<string, boolean>;
  onSelect: (id: string) => void;
  onInspect: (id: string) => void;
}

const EXIT_MS = 450;

/**
 * Only abnormal segments are listed. Order is by urgency tier, then by when the alert started,
 * so live noise never reshuffles it. New alerts pop in; resolved ones slide out.
 */
export default function InspectionQueue({ segments, verdicts, selectedId, inspected, onSelect, onInspect }: Props) {
  const byId = new Map(segments.map((s) => [s.meta.id, s]));
  const active = alertOrder(
    segments.filter((s) => verdicts[s.meta.id]).map((s) => ({ id: s.meta.id, label: verdicts[s.meta.id].label, since: verdicts[s.meta.id].since })),
  );
  const healthy = segments.filter((s) => (verdicts[s.meta.id]?.label ?? 'NORMAL') === 'NORMAL');

  // Keep a just-resolved alert on screen briefly so it can animate out.
  const prevActive = useRef<string[]>([]);
  const [leaving, setLeaving] = useState<string[]>([]);
  const activeIds = active.map((a) => a.id);
  useEffect(() => {
    const gone = prevActive.current.filter((id) => !activeIds.includes(id));
    prevActive.current = activeIds;
    if (!gone.length) return;
    setLeaving((l) => [...l, ...gone]);
    const t = setTimeout(() => setLeaving((l) => l.filter((id) => !gone.includes(id))), EXIT_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIds.join(',')]);

  const rows = [...activeIds.map((id) => ({ id, leaving: false })), ...leaving.filter((id) => !activeIds.includes(id)).map((id) => ({ id, leaving: true }))];

  return (
    <section className="card flex h-full flex-col overflow-hidden" aria-label="Ranked inspection queue">
      <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
          <ClipboardList size={16} className="text-blue-600" /> Ranked Inspection Queue
          {activeIds.length > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">{activeIds.length}</span>}
        </h2>
        <span className="text-[11px] text-slate-500">Only segments that need attention · most urgent first</span>
      </header>

      <ol className="flex-1 space-y-2 overflow-auto p-3" aria-live="polite">
        {rows.length === 0 && (
          <li className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center">
            <ShieldCheck size={36} className="text-emerald-500" />
            <div className="text-sm font-semibold text-slate-800">All clear: no segment needs inspection</div>
            <div className="text-xs text-slate-500">New alerts will pop in here the moment the model is sure.</div>
          </li>
        )}
        {rows.map(({ id, leaving: out }, i) => {
          const s = byId.get(id)!;
          const v = verdicts[id];
          const label = out ? 'NORMAL' : (v?.label ?? 'NORMAL');
          const chips = signalChips(s.ev);
          const score = s.ev?.score ?? 0;
          return (
            <li
              key={id}
              onClick={() => onSelect(id)}
              className={`cursor-pointer rounded-xl bg-white p-3 ring-1 transition-shadow hover:shadow-md ${id === selectedId ? 'ring-2 ring-blue-500' : 'ring-slate-200'} ${out ? 'queue-out' : 'queue-in'}`}
              style={{ ['--pop' as string]: BAR_COLOR[v?.label ?? 'NORMAL'] }}
            >
              <div className="flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: BAR_COLOR[label] }}>
                  {out ? '✓' : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="truncate text-sm font-semibold text-slate-900">
                      {s.meta.id} · {s.meta.name} <span className="font-normal text-slate-400">· {s.meta.zone}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <LabelBadge label={label} />
                      {v && !out && <span className="text-xs text-slate-500 tabular-nums">{Math.round(v.confidence * 100)}%</span>}
                    </div>
                  </div>
                  {out ? (
                    <div className="mt-1 text-xs font-semibold text-emerald-700">Back to normal: leaving the queue</div>
                  ) : (
                    <>
                      <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-800">
                        <Wrench size={12} /> {recommendedAction(label, s.ev)}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100" role="meter" aria-valuenow={score} aria-valuemin={0} aria-valuemax={100} aria-label="Leak score">
                          <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(2, score)}%`, background: BAR_COLOR[label] }} />
                        </div>
                        <span className="w-16 text-right text-[11px] text-slate-500 tabular-nums">score {score}</span>
                      </div>
                      {chips.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {chips.map((c) => (
                            <span key={c.text.replace(/[\d.]+/g, '')} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${CHIP_TONE[c.tone]}`}>
                              {c.text}
                            </span>
                          ))}
                        </div>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onInspect(id);
                        }}
                        className={`mt-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold ring-1 ${inspected[id] ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'}`}
                      >
                        <CheckCircle2 size={12} /> {inspected[id] ? 'Inspected ✓' : 'Mark inspected'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {healthy.length > 0 && (
        <footer className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">
          <CheckCircle2 size={13} className="text-emerald-500" /> All clear:
          {healthy.map((s) => (
            <button key={s.meta.id} onClick={() => onSelect(s.meta.id)} className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100">
              {s.meta.id}
            </button>
          ))}
        </footer>
      )}
    </section>
  );
}
