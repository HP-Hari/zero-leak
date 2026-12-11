import { CheckCircle2, X, XCircle } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { STREET_OF } from '../map/city';
import { SeverityBadge } from '../severity';
import type { SegmentEval } from '../types';

type Field = 'pressure' | 'flow_in' | 'flow_out' | 'vibration' | 'acoustic_delay_ms';
type Form = { segment_id: string } & Record<Field, string>;

/** Presets on S1 North Trunk Ave (baseline 4.2 bar · 300 L/s · 18 dB). */
const PRESETS: { label: string; tone: string; form: Form }[] = [
  {
    label: 'Valid Normal',
    tone: 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100',
    form: { segment_id: 'S1', pressure: '4.19', flow_in: '300.4', flow_out: '298.6', vibration: '18.3', acoustic_delay_ms: '0' },
  },
  {
    label: 'Gradual Leak',
    tone: 'bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100',
    form: { segment_id: 'S1', pressure: '3.72', flow_in: '312', flow_out: '284', vibration: '27', acoustic_delay_ms: '160' },
  },
  {
    label: 'Sensor Drift',
    tone: 'bg-violet-50 text-violet-700 ring-violet-200 hover:bg-violet-100',
    form: { segment_id: 'S1', pressure: '3.30', flow_in: '300.2', flow_out: '298.4', vibration: '18.1', acoustic_delay_ms: '0' },
  },
  {
    label: 'Invalid Negative Input (Test HTTP 400)',
    tone: 'bg-red-50 text-red-700 ring-red-200 hover:bg-red-100',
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

/** Send exactly what was typed (numbers as numbers, blanks as missing): the server is the validator. */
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/20 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="glass w-full max-w-lg rounded-2xl p-6" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="manual-title">
        <div className="flex items-start justify-between">
          <div>
            <h2 id="manual-title" className="text-lg font-semibold text-slate-900">
              Inject Sensor Reading
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Sent to <code className="rounded bg-slate-100 px-1">POST /api/readings</code> and validated by the server. Scores use a 5-point moving
              average, so one abnormal reading moves a score by about a fifth.
            </p>
          </div>
          <button onClick={onClose} className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setForm(p.form);
                setResult(null);
              }}
              className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 transition ${p.tone}`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="mt-4 grid grid-cols-2 gap-3">
          <label className="col-span-2 text-xs font-medium text-slate-600">
            Segment
            <select
              value={form.segment_id}
              onChange={(e) => setForm({ ...form, segment_id: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 focus:outline-none"
            >
              {[...segments]
                .sort((a, b) => a.id.localeCompare(b.id))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} · {s.name} ({STREET_OF[s.id]})
                  </option>
                ))}
            </select>
          </label>
          {FIELDS.map((f) => (
            <label key={f.key} className="text-xs font-medium text-slate-600">
              {f.label}{' '}
              <span className="font-normal text-slate-400">
                ({f.unit}
                {f.optional ? ', optional' : ''})
              </span>
              <input
                value={form[f.key]}
                onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                inputMode="decimal"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-blue-500 focus:ring-2 focus:ring-blue-100 focus:outline-none"
              />
            </label>
          ))}
          <div className="col-span-2 flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="rounded-full px-4 py-2 text-sm font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">
              Close
            </button>
            <button disabled={busy} className="rounded-full bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-500 disabled:opacity-50">
              {busy ? 'Submitting…' : 'Submit reading'}
            </button>
          </div>
        </form>

        {result && (
          <div className={`mt-4 rounded-xl p-3 text-sm ring-1 ${result.ok ? 'bg-emerald-50 ring-emerald-200' : 'bg-red-50 ring-red-200'}`} role="status">
            {result.ok ? (
              <div className="flex flex-wrap items-center gap-2 text-emerald-800">
                <CheckCircle2 size={16} /> <b>201 Created</b>: {result.seg.id} re-evaluated, score <b>{result.seg.leakScore}</b>
                <SeverityBadge severity={result.seg.severity} />
              </div>
            ) : (
              <div className="flex items-start gap-2 text-red-800">
                <XCircle size={16} className="mt-0.5 shrink-0" />
                <span>
                  <b>HTTP {result.status}</b>: {result.error}. Nothing was stored.
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
