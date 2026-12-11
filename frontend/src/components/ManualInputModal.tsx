import { CheckCircle2, X, XCircle } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { SeverityPill } from '../severity';
import type { SegmentEval } from '../types';

type Field = 'pressure' | 'flow_in' | 'flow_out' | 'vibration' | 'acoustic_delay_ms';
type Form = { segment_id: string } & Record<Field, string>;

const PRESETS: { label: string; tone: string; form: Form }[] = [
  {
    label: 'Valid Normal Reading',
    tone: 'ring-emerald-600/60 text-emerald-300',
    form: { segment_id: 'S1', pressure: '4.19', flow_in: '300.4', flow_out: '298.6', vibration: '18.3', acoustic_delay_ms: '0' },
  },
  {
    label: 'Valid Burst Reading',
    tone: 'ring-red-600/60 text-red-300',
    form: { segment_id: 'S1', pressure: '3.02', flow_in: '342', flow_out: '298', vibration: '58', acoustic_delay_ms: '320' },
  },
  {
    label: 'Invalid Negative Pressure (-2 bar)',
    tone: 'ring-amber-600/60 text-amber-300',
    form: { segment_id: 'S1', pressure: '-2', flow_in: '300', flow_out: '298', vibration: '18', acoustic_delay_ms: '0' },
  },
];

const FIELDS: { key: Field; label: string; unit: string; optional?: boolean }[] = [
  { key: 'pressure', label: 'Pressure', unit: 'bar' },
  { key: 'flow_in', label: 'Flow in (upstream)', unit: 'L/s' },
  { key: 'flow_out', label: 'Flow out (downstream)', unit: 'L/s' },
  { key: 'vibration', label: 'Acoustic vibration', unit: 'dB' },
  { key: 'acoustic_delay_ms', label: 'Acoustic delay', unit: 'ms', optional: true },
];

/** Send what the user typed: numbers as numbers, blanks as missing, anything else verbatim — the backend validates. */
const parse = (v: string): number | string | undefined => {
  if (v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isNaN(n) ? v : n;
};

interface Props {
  segments: SegmentEval[];
  onClose: () => void;
  onSubmitted: () => void;
}

export default function ManualInputModal({ segments, onClose, onSubmitted }: Props) {
  const [form, setForm] = useState<Form>(PRESETS[0].form);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: true; seg: SegmentEval } | { ok: false; error: string; status: number } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const body = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, k === 'segment_id' ? v : parse(v)]));
      const seg = await api.addReading(body as never);
      setResult({ ok: true, seg });
      onSubmitted();
    } catch (err) {
      const e2 = err as { message: string; status?: number };
      setResult({ ok: false, error: e2.message, status: e2.status ?? 0 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="card w-full max-w-lg p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="manual-title">
        <div className="flex items-center justify-between">
          <h2 id="manual-title" className="text-base font-semibold text-slate-100">Submit a manual sensor reading</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-100" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Posted to <code>POST /api/readings</code> and validated by the server. Scores use a 5-point moving average, so one
          abnormal reading moves the score by about a fifth: submit the burst preset 2–3 times to watch the segment escalate.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setForm(p.form);
                setResult(null);
              }}
              className={`rounded-md px-2 py-1 text-xs font-medium ring-1 hover:bg-slate-700 ${p.tone}`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="mt-4 grid grid-cols-2 gap-3">
          <label className="col-span-2 text-xs text-slate-300">
            Segment
            <select
              value={form.segment_id}
              onChange={(e) => setForm({ ...form, segment_id: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-600 bg-slate-900 px-2 py-1.5 text-sm text-slate-100"
            >
              {[...segments].sort((a, b) => a.id.localeCompare(b.id)).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} — {s.name}
                </option>
              ))}
            </select>
          </label>
          {FIELDS.map((f) => (
            <label key={f.key} className="text-xs text-slate-300">
              {f.label} <span className="text-slate-500">({f.unit}{f.optional ? ', optional' : ''})</span>
              <input
                value={form[f.key]}
                onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                inputMode="decimal"
                className="mt-1 w-full rounded-md border border-slate-600 bg-slate-900 px-2 py-1.5 text-sm tabular-nums text-slate-100"
              />
            </label>
          ))}
          <div className="col-span-2 flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-slate-300 ring-1 ring-slate-600 hover:bg-slate-700">
              Close
            </button>
            <button disabled={busy} className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50">
              {busy ? 'Submitting…' : 'Submit reading'}
            </button>
          </div>
        </form>

        {result && (
          <div
            className={`mt-3 rounded-lg border p-3 text-sm ${result.ok ? 'border-emerald-700 bg-emerald-500/10' : 'border-red-700 bg-red-500/10'}`}
            role="status"
          >
            {result.ok ? (
              <div className="flex flex-wrap items-center gap-2 text-emerald-200">
                <CheckCircle2 size={16} /> 201 Created — {result.seg.id} re-evaluated: score <b>{result.seg.leakScore}</b>
                <SeverityPill severity={result.seg.severity} />
              </div>
            ) : (
              <div className="flex items-start gap-2 text-red-200">
                <XCircle size={16} className="mt-0.5 shrink-0" />
                <span>
                  <b>HTTP {result.status}</b> — {result.error}. Nothing was stored.
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
