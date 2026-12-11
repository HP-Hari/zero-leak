import { BrainCircuit, MapPin, Wrench } from 'lucide-react';
import { explain, LABEL_TEXT, leakLocation, recommendedAction, signalChips } from '../../../shared/insights.ts';
import type { SegmentState } from '../../../shared/network.ts';
import { CLASSES } from '../../../shared/physics.ts';
import type { MlVerdict } from '../lab/useNetwork';
import { BAR_COLOR, CHIP_TONE, LabelBadge } from '../labels';

export default function DiagnosisCard({ seg, v }: { seg: SegmentState; v: MlVerdict | undefined }) {
  const chips = signalChips(seg.ev);
  const loc = leakLocation(seg.ev);
  const leaking = v && (v.label === 'GRADUAL_LEAK' || v.label === 'SUDDEN_BURST');
  return (
    <section className="card flex h-full flex-col overflow-hidden" aria-label="ML diagnosis">
      <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
          <BrainCircuit size={16} className="text-violet-600" /> ML Diagnosis · {seg.meta.id} {seg.meta.name}
        </h2>
        <span className="text-[11px] text-slate-500">Random Forest · updated every 250 ms</span>
      </header>
      {!v ? (
        <p className="p-4 text-sm text-slate-500">Loading the trained model…</p>
      ) : (
        <div className="grid flex-1 gap-4 overflow-auto p-4 md:grid-cols-2">
          <div>
            <div className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">The model says</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <LabelBadge label={v.label} size="lg" />
              <span className="text-sm font-medium text-slate-600 tabular-nums">{(v.confidence * 100).toFixed(0)}% confident</span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-700">{explain(v.label, seg.ev)}</p>
            <div className={`mt-3 flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold ring-1 ${v.label === 'NORMAL' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : v.label === 'SENSOR_FAULT' ? 'bg-violet-50 text-violet-800 ring-violet-200' : 'bg-red-50 text-red-800 ring-red-200'}`}>
              <Wrench size={16} className="mt-0.5 shrink-0" /> {recommendedAction(v.label, seg.ev)}
            </div>
            {leaking && loc !== null && (
              <div className="mt-2 inline-flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                <MapPin size={13} className="text-blue-600" /> Estimated leak ≈ <b className="text-slate-900">{Math.round(loc)} m</b> from sensor A
                <span className="text-slate-400">(simulated actual: {Math.round(seg.params.breachPos)} m)</span>
              </div>
            )}
            {chips.length > 0 && (
              <div className="mt-3">
                <div className="mb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Signals behind this alert</div>
                <div className="flex flex-wrap gap-1.5">
                  {chips.map((c) => (
                    <span key={c.text} className={`rounded-full px-2.5 py-1 text-xs font-medium ring-1 ${CHIP_TONE[c.tone]}`}>
                      {c.text}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div>
            <div className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">How sure the model is about each outcome</div>
            <div className="mt-2 space-y-2.5">
              {CLASSES.map((c, i) => (
                <div key={c}>
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-700">{LABEL_TEXT[c]}</span>
                    <span className="text-slate-600 tabular-nums">{(v.probabilities[i] * 100).toFixed(0)}%</span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${v.probabilities[i] * 100}%`, background: BAR_COLOR[c] }} />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 ring-1 ring-slate-200">
              Leak score <b className="text-slate-900 tabular-nums">{seg.ev?.score ?? 0}/100</b>
              {seg.ev && (
                <span>
                  {' '}
                  · rule-based check: <b className="text-slate-900">{LABEL_TEXT[seg.ev.label]}</b>
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
