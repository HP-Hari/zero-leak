import { X } from 'lucide-react';
import { FEATURE_LABEL, LABEL_TEXT } from '../../../shared/insights.ts';
import { CLASSES } from '../../../shared/physics.ts';
import type { ModelInfo } from '../api';

/** How good the trained model is, in results only (held-out test set). */
export default function ModelQuality({ model, onClose }: { model: ModelInfo; onClose: () => void }) {
  const m = model.metrics;
  const tiles = [
    ['Accuracy', m.accuracy],
    ['Precision', m.precision],
    ['Recall', m.recall],
    ['F1-score', m.f1],
  ] as const;
  const maxCell = Math.max(...m.confusion.flat());
  const imp = model.features.map((f, i) => ({ f: FEATURE_LABEL[f] ?? f, v: model.forest.importances[i] })).sort((a, b) => b.v - a.v);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="card w-full max-w-2xl p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Model quality">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Model quality</h2>
            <p className="text-xs text-slate-500">
              Random Forest · tested on {model.samples.test.toLocaleString()} simulated cases it never saw during training ({model.samples.total.toLocaleString()} total)
            </p>
          </div>
          <button onClick={onClose} className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {tiles.map(([k, v]) => (
            <div key={k} className="rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
              <div className="text-[11px] text-slate-500">{k}</div>
              <div className="text-xl font-bold text-slate-900 tabular-nums">{(v * 100).toFixed(1)}%</div>
            </div>
          ))}
        </div>
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          <div>
            <div className="mb-1 text-xs font-semibold text-slate-700">What it got right and wrong</div>
            <table className="w-full text-center text-xs tabular-nums">
              <thead>
                <tr className="text-slate-500">
                  <th className="p-1 text-left font-medium">actual ↓ · predicted →</th>
                  {CLASSES.map((c) => (
                    <th key={c} className="p-1 font-medium">
                      {LABEL_TEXT[c].split(' ')[0]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {m.confusion.map((row, r) => (
                  <tr key={r}>
                    <td className="p-1 text-left font-medium text-slate-600">{LABEL_TEXT[CLASSES[r]]}</td>
                    {row.map((v, c) => (
                      <td key={c} className="p-0.5">
                        <div
                          className={`rounded-md py-1.5 font-semibold ${r === c ? '' : v ? 'text-red-700' : 'text-slate-300'}`}
                          style={{ background: r === c ? `rgba(37,99,235,${0.15 + (0.6 * v) / maxCell})` : v ? '#fee2e2' : '#f8fafc', color: r === c && v / maxCell > 0.5 ? '#fff' : undefined }}
                        >
                          {v}
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold text-slate-700">What the model pays most attention to</div>
            <div className="space-y-1.5">
              {imp.map((x) => (
                <div key={x.f}>
                  <div className="flex justify-between text-[11px] text-slate-600">
                    <span>{x.f}</span>
                    <span className="tabular-nums">{(x.v * 100).toFixed(0)}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-violet-500" style={{ width: `${x.v * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
