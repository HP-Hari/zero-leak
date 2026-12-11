import { CheckCircle2, ClipboardList, Wrench } from 'lucide-react';
import { recommendedAction, signalChips } from '../../../shared/insights.ts';
import { rankQueue, type SegmentState } from '../../../shared/network.ts';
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

export default function InspectionQueue({ segments, verdicts, selectedId, inspected, onSelect, onInspect }: Props) {
  const rows = rankQueue(segments.map((s) => ({ s, v: verdicts[s.meta.id], score: s.ev?.score ?? 0, risk: verdicts[s.meta.id]?.risk })));
  return (
    <section className="card flex h-full flex-col overflow-hidden" aria-label="Ranked inspection queue">
      <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
          <ClipboardList size={16} className="text-blue-600" /> Ranked Inspection Queue
        </h2>
        <span className="text-[11px] text-slate-500">Most urgent first, ranked by ML risk</span>
      </header>
      <ol className="flex-1 space-y-2 overflow-auto p-3">
        {rows.map(({ s, v, score }, i) => {
          const label = v?.label ?? 'NORMAL';
          const chips = signalChips(s.ev);
          const flagged = label !== 'NORMAL';
          return (
            <li
              key={s.meta.id}
              onClick={() => onSelect(s.meta.id)}
              className={`cursor-pointer rounded-xl bg-white p-3 ring-1 transition hover:shadow-md ${s.meta.id === selectedId ? 'ring-2 ring-blue-500' : 'ring-slate-200'} ${flagged ? '' : 'opacity-75'}`}
            >
              <div className="flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: BAR_COLOR[label] }}>
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="truncate text-sm font-semibold text-slate-900">
                      {s.meta.id} · {s.meta.name} <span className="font-normal text-slate-400">· {s.meta.zone}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <LabelBadge label={label} />
                      {v && <span className="text-xs text-slate-500 tabular-nums">{Math.round(v.confidence * 100)}%</span>}
                    </div>
                  </div>
                  <div className={`mt-1 inline-flex items-center gap-1 text-xs font-semibold ${flagged ? 'text-slate-800' : 'text-slate-500'}`}>
                    <Wrench size={12} /> {recommendedAction(label, s.ev)}
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100" role="meter" aria-valuenow={score} aria-valuemin={0} aria-valuemax={100} aria-label="Leak score">
                      <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.max(2, score)}%`, background: BAR_COLOR[label] }} />
                    </div>
                    <span className="w-16 text-right text-[11px] text-slate-500 tabular-nums">score {score}</span>
                  </div>
                  {chips.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {chips.map((c) => (
                        <span key={c.text} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${CHIP_TONE[c.tone]}`}>
                          {c.text}
                        </span>
                      ))}
                    </div>
                  )}
                  {flagged && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspect(s.meta.id);
                      }}
                      className={`mt-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold ring-1 ${inspected[s.meta.id] ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'}`}
                    >
                      <CheckCircle2 size={12} /> {inspected[s.meta.id] ? 'Inspected ✓' : 'Mark inspected'}
                    </button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
