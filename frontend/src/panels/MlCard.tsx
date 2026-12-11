import { BrainCircuit, CheckCircle2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { agreesWith, CLASSES, FEATURE_NAMES, type Evaluation, type MlClass } from '../../../shared/physics.ts';
import type { ModelInfo } from '../api';
import { BAR_COLOR, LabelBadge } from '../labels';
import type { MlVerdict, SeriesPoint } from '../lab/useLab';

type Tab = 'verdict' | 'metrics' | 'waves';

interface Props {
  model: ModelInfo | null;
  ml: MlVerdict | null;
  ev: Evaluation | null;
  series: SeriesPoint[];
}

const SHORT: Record<string, string> = { NORMAL: 'NORMAL', GRADUAL_LEAK: 'GRADUAL', SUDDEN_BURST: 'BURST', SENSOR_FAULT: 'SENSOR' };

export default function MlCard({ model, ml, ev, series }: Props) {
  const [tab, setTab] = useState<Tab>('verdict');
  const tabs: { id: Tab; label: string }[] = [
    { id: 'verdict', label: 'Live ML Verdict' },
    { id: 'metrics', label: 'Model Metrics' },
    { id: 'waves', label: 'Sensor Waveforms' },
  ];
  return (
    <div className="card flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
          <BrainCircuit size={16} className="text-violet-600" /> Trained ML Model &amp; Signals
        </h2>
        <div className="flex rounded-lg bg-slate-100 p-0.5" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>
      <div className="flex-1 overflow-auto px-4 py-3">
        {!model ? <p className="text-sm text-slate-500">Loading the trained Random Forest…</p> : tab === 'verdict' ? <Verdict ml={ml} ev={ev} /> : tab === 'metrics' ? <Metrics model={model} /> : <Waves series={series} />}
      </div>
    </div>
  );
}

function Verdict({ ml, ev }: { ml: MlVerdict | null; ev: Evaluation | null }) {
  if (!ml || !ev) return <p className="text-sm text-slate-500">Waiting for the first feature vector…</p>;
  const agree = agreesWith(ev.label, ml.label);
  const conf = Math.max(...ml.probabilities);
  return (
    <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
      <div>
        <div className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Random Forest prediction</div>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <LabelBadge label={ml.label} size="lg" />
          <span className="text-sm text-slate-600 tabular-nums">{(conf * 100).toFixed(1)}% confidence</span>
        </div>
        <div className="mt-3 space-y-2">
          {CLASSES.map((c, i) => (
            <div key={c}>
              <div className="flex justify-between text-xs">
                <span className="font-medium text-slate-700">{c}</span>
                <span className="text-slate-600 tabular-nums">{(ml.probabilities[i] * 100).toFixed(1)}%</span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${ml.probabilities[i] * 100}%`, background: BAR_COLOR[c] }} />
              </div>
            </div>
          ))}
        </div>
        <div className={`mt-3 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ring-1 ${agree ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}>
          {agree ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
          {agree ? 'Physics & ML agree ✓' : `Disagree: physics says ${ev.label}`}
        </div>
        {ev.label === 'CRITICAL_LEAK' && <p className="mt-1 text-[11px] text-slate-500">The ML model has no CRITICAL class; a critical leak agrees with either leak class.</p>}
      </div>
      <div>
        <div className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Live 6-feature input vector</div>
        <table className="formula mt-1 w-full text-xs">
          <tbody>
            {FEATURE_NAMES.map((f, i) => (
              <tr key={f} className="border-b border-slate-100">
                <td className="py-1 text-slate-500">{f}</td>
                <td className="py-1 text-right font-semibold text-slate-900 tabular-nums">{fmtFeature(f, ev.features[i])}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] leading-snug text-slate-500">The vector is recomputed by the formula engine every 250 ms and scored in the browser by all trees of the forest. The prediction is the class with the highest average leaf probability.</p>
      </div>
    </div>
  );
}

function fmtFeature(name: string, v: number) {
  if (name.endsWith('Pct')) return `${(v * 100).toFixed(2)}%`;
  if (name === 'acousticDelayMs') return `${v.toFixed(1)} ms`;
  return v.toFixed(2);
}

function Metrics({ model }: { model: ModelInfo }) {
  const m = model.metrics;
  const tiles = [
    ['Accuracy', m.accuracy],
    ['Precision (macro)', m.precision],
    ['Recall (macro)', m.recall],
    ['F1-score (macro)', m.f1],
  ] as const;
  const maxCell = Math.max(...m.confusion.flat());
  const imp = model.features.map((f, i) => ({ f, v: model.forest.importances[i] })).sort((a, b) => b.v - a.v);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map(([k, v]) => (
          <div key={k} className="rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
            <div className="text-[11px] text-slate-500">{k}</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums">{(v * 100).toFixed(1)}%</div>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-slate-500">
        {model.samples.total.toLocaleString()} physics-generated samples · {model.samples.train.toLocaleString()} train / {model.samples.test.toLocaleString()} held-out test · {model.nTrees} trees · seed {model.seed} · trained in {model.trainMs} ms
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <div className="mb-1 text-xs font-semibold text-slate-700">Confusion matrix (test set, rows = actual)</div>
          <table className="w-full text-center text-xs tabular-nums">
            <thead>
              <tr className="text-slate-500">
                <th className="p-1 text-left font-medium">actual ↓ / predicted →</th>
                {CLASSES.map((c) => (
                  <th key={c} className="p-1 font-medium">
                    {SHORT[c]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {m.confusion.map((row, r) => (
                <tr key={r}>
                  <td className="p-1 text-left font-medium text-slate-600">{SHORT[CLASSES[r]]}</td>
                  {row.map((v, c) => {
                    const a = v / maxCell;
                    return (
                      <td key={c} className="p-0.5">
                        <div className={`rounded-md py-1.5 font-semibold ${r === c ? '' : v ? 'text-red-700' : 'text-slate-300'}`} style={{ background: r === c ? `rgba(37,99,235,${0.12 + 0.6 * a})` : v ? 'rgba(254,202,202,0.6)' : '#f8fafc', color: r === c && a > 0.5 ? '#fff' : undefined }}>
                          {v}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <table className="mt-2 w-full text-xs tabular-nums">
            <thead>
              <tr className="text-slate-500">
                <th className="text-left font-medium">class</th>
                <th className="font-medium">precision</th>
                <th className="font-medium">recall</th>
                <th className="font-medium">F1</th>
              </tr>
            </thead>
            <tbody>
              {m.perClass.map((c, i) => (
                <tr key={i} className="text-center">
                  <td className="text-left text-slate-600">{SHORT[CLASSES[i]]}</td>
                  <td>{(c.precision * 100).toFixed(1)}%</td>
                  <td>{(c.recall * 100).toFixed(1)}%</td>
                  <td>{(c.f1 * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <div className="mb-1 text-xs font-semibold text-slate-700">Feature importance (mean decrease in Gini impurity)</div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={imp} layout="vertical" margin={{ left: 8, right: 24, top: 4, bottom: 4 }}>
                <CartesianGrid horizontal={false} stroke="#e2e8f0" />
                <XAxis type="number" tickFormatter={(v) => `${Math.round(v * 100)}%`} tick={{ fontSize: 10, fill: '#64748b' }} stroke="#e2e8f0" />
                <YAxis type="category" dataKey="f" width={118} tick={{ fontSize: 10.5, fill: '#334155' }} stroke="#e2e8f0" />
                <Tooltip formatter={(v: number) => `${(v * 100).toFixed(1)}%`} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Bar dataKey="v" name="importance" fill="#7c3aed" radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}

const WAVES = [
  { key: 'p', title: 'Pressure at sensor B', unit: 'bar', raw: 'pRaw', sma: 'pSma', digits: 2 },
  { key: 'q', title: 'Flow mismatch Q_in − Q_out', unit: 'L/s', raw: 'qRaw', sma: 'qSma', digits: 1 },
  { key: 'v', title: 'Acoustic vibration', unit: 'dB', raw: 'vRaw', sma: 'vSma', digits: 1 },
] as const;

function Waves({ series }: { series: SeriesPoint[] }) {
  if (series.length < 2) return <p className="text-sm text-slate-500">Collecting samples…</p>;
  return (
    <div className="space-y-1">
      <div className="flex gap-4 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-5 border-t-2 border-blue-600" /> 5-point SMA
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-5 border-t-2 border-dotted border-slate-400" /> Raw noisy reading
        </span>
        <span>last {Math.round((series.length * 250) / 1000)} s · 4 samples/s</span>
      </div>
      <div className="grid gap-2 xl:grid-cols-3">
        {WAVES.map((w) => (
          <div key={w.key} className="rounded-lg ring-1 ring-slate-200">
            <div className="flex justify-between px-2 pt-1 text-[11px]">
              <span className="font-medium text-slate-600">
                {w.title} <span className="text-slate-400">({w.unit})</span>
              </span>
              <span className="font-semibold text-slate-900 tabular-nums">{(series[series.length - 1][w.sma] as number).toFixed(w.digits)}</span>
            </div>
            <div className="h-32">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series} margin={{ top: 4, right: 8, bottom: 0, left: -18 }} syncId="waves">
                  <CartesianGrid stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(v) => `${Math.round(v)}s`} tick={{ fontSize: 9, fill: '#94a3b8' }} stroke="#e2e8f0" tickCount={5} />
                  <YAxis domain={['auto', 'auto']} tick={{ fontSize: 9, fill: '#94a3b8' }} stroke="#e2e8f0" width={42} tickFormatter={(v: number) => v.toFixed(w.digits === 2 ? 1 : 0)} />
                  <Tooltip labelFormatter={(v) => `t = ${Number(v).toFixed(2)} s`} formatter={(v: number, n) => [`${v.toFixed(w.digits)} ${w.unit}`, n]} contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                  <Line dataKey={w.raw} name="raw" stroke="#94a3b8" strokeDasharray="2 3" strokeWidth={1.3} dot={false} isAnimationActive={false} />
                  <Line dataKey={w.sma} name="SMA" stroke="#2563eb" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export type { MlClass };
