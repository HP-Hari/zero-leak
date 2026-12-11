import { Pause, Play, RotateCcw, Table2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import type { ChartReading, SegmentEval } from '../types';

const SERIES = '#338ced'; // categorical slot 1 (dark)
const RAW_UNDER = '#64748b';
const GRID = '#334155';
const AXIS = '#94a3b8';

type Mode = 'raw' | 'sma';

interface Metric {
  key: string;
  title: string;
  unit: string;
  raw: keyof ChartReading;
  sma: keyof ChartReading;
  baseline?: (s: SegmentEval) => number;
  thresholds?: { y: number; label: string; color: string }[];
  domain?: [number, number];
}

const METRICS: Metric[] = [
  {
    key: 'score',
    title: 'Leak-likelihood score',
    unit: '',
    raw: 'leak_score',
    sma: 'leak_score',
    domain: [0, 100],
    thresholds: [
      { y: 35, label: 'Gradual 35', color: '#fbb315' },
      { y: 70, label: 'Critical 70', color: '#dc3c3d' },
    ],
  },
  { key: 'p', title: 'Pressure', unit: 'bar', raw: 'pressure', sma: 'sma_pressure', baseline: (s) => s.baseline_pressure },
  { key: 'q', title: 'Flow mismatch (in − out)', unit: 'L/s', raw: 'flow_mismatch', sma: 'sma_flow_mismatch' },
  { key: 'v', title: 'Acoustic vibration', unit: 'dB', raw: 'vibration', sma: 'sma_vibration', baseline: (s) => s.baseline_vibration },
];

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

interface Props {
  segment: SegmentEval | undefined;
  version: number;
}

export default function ReplayChart({ segment, version }: Props) {
  const [rows, setRows] = useState<ChartReading[]>([]);
  const [mode, setMode] = useState<Mode>('sma');
  const [cursor, setCursor] = useState<number | null>(null); // null = live (latest)
  const [playing, setPlaying] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!segment) return;
    api
      .readings(segment.id)
      .then((r) => {
        setRows(r.readings);
        setError(null);
      })
      .catch((e) => setError(e.message));
  }, [segment?.id, version]);

  // New segment → leave replay mode.
  useEffect(() => {
    setCursor(null);
    setPlaying(false);
  }, [segment?.id]);

  const last = rows.length - 1;
  const at = cursor === null ? last : Math.min(cursor, last);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      setCursor((c) => {
        const next = (c ?? 0) + 1;
        if (next >= last) {
          setPlaying(false);
          return null;
        }
        return next;
      });
    }, 350);
    return () => clearInterval(t);
  }, [playing, last]);

  const data = useMemo(
    () => rows.map((r, i) => ({ ...r, i, ...(i > at ? Object.fromEntries(METRICS.flatMap((m) => [[m.raw, null], [m.sma, null]])) : {}) })),
    [rows, at],
  );

  if (!segment) return null;
  const current = rows[at];

  const startReplay = () => {
    setCursor(cursor === null || cursor >= last ? 0 : cursor);
    setPlaying(true);
  };

  return (
    <section className="card p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Telemetry replay · {segment.id} {segment.name}
          </h2>
          <p className="text-xs text-slate-400">
            {rows.length} readings at 5-min intervals · {mode === 'sma' ? '5-point moving average (raw shown faint)' : 'raw sensor signal'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex overflow-hidden rounded-md ring-1 ring-slate-600" role="group" aria-label="Signal mode">
            {(['raw', 'sma'] as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`px-2.5 py-1 text-xs font-medium ${mode === m ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}
                aria-pressed={mode === m}
              >
                {m === 'raw' ? 'Raw Sensor Signal' : '5-Point SMA'}
              </button>
            ))}
          </div>
          <button
            onClick={() => setShowTable((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-300 ring-1 ring-slate-600 hover:bg-slate-700"
            aria-pressed={showTable}
          >
            <Table2 size={13} /> {showTable ? 'Charts' : 'Table'}
          </button>
        </div>
      </header>

      {/* Replay controls */}
      <div className="mt-3 flex items-center gap-3 rounded-lg bg-slate-900/60 px-3 py-2">
        <button
          onClick={() => (playing ? setPlaying(false) : startReplay())}
          className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-500"
        >
          {playing ? <Pause size={13} /> : <Play size={13} />} {playing ? 'Pause' : 'Replay'}
        </button>
        <input
          type="range"
          min={0}
          max={Math.max(0, last)}
          value={at}
          onChange={(e) => {
            setPlaying(false);
            const v = Number(e.target.value);
            setCursor(v >= last ? null : v);
          }}
          className="flex-1 accent-sky-500"
          aria-label="Replay timeline"
        />
        <button
          onClick={() => {
            setPlaying(false);
            setCursor(null);
          }}
          className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
          title="Jump to live"
        >
          <RotateCcw size={12} /> Live
        </button>
        <span className="w-32 text-right text-xs tabular-nums text-slate-300">
          {current ? `${hhmm(current.timestamp)} · score ${current.leak_score}` : '—'}
        </span>
      </div>

      {error && <p className="mt-2 text-xs text-red-300">{error}</p>}

      {showTable ? (
        <div className="mt-3 max-h-[420px] overflow-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="sticky top-0 bg-slate-800 text-slate-400">
              <tr>
                {['Time', 'Pressure', 'SMA P', 'Flow in', 'Flow out', 'Mismatch', 'SMA ΔQ', 'Vib dB', 'SMA V', 'Delay ms', 'Score'].map((h) => (
                  <th key={h} className="px-2 py-1 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, at + 1).reverse().map((r) => (
                <tr key={r.id} className="border-t border-slate-700 text-slate-200">
                  <td className="px-2 py-1">{hhmm(r.timestamp)}</td>
                  <td className="px-2 py-1">{r.pressure.toFixed(2)}</td>
                  <td className="px-2 py-1">{r.sma_pressure.toFixed(2)}</td>
                  <td className="px-2 py-1">{r.flow_in.toFixed(1)}</td>
                  <td className="px-2 py-1">{r.flow_out.toFixed(1)}</td>
                  <td className="px-2 py-1">{r.flow_mismatch.toFixed(1)}</td>
                  <td className="px-2 py-1">{r.sma_flow_mismatch.toFixed(1)}</td>
                  <td className="px-2 py-1">{r.vibration.toFixed(1)}</td>
                  <td className="px-2 py-1">{r.sma_vibration.toFixed(1)}</td>
                  <td className="px-2 py-1">{r.acoustic_delay_ms.toFixed(0)}</td>
                  <td className="px-2 py-1 font-semibold">{r.leak_score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {METRICS.map((m) => {
            const isScore = m.key === 'score';
            const showSma = mode === 'sma' && !isScore;
            const val = current ? (current[mode === 'sma' ? m.sma : m.raw] as number) : null;
            return (
              <div key={m.key} className="rounded-lg bg-slate-900/50 p-2">
                <div className="flex items-baseline justify-between px-1">
                  <span className="text-xs font-medium text-slate-300">
                    {m.title} {m.unit && <span className="text-slate-500">({m.unit})</span>}
                  </span>
                  <span className="text-sm font-semibold tabular-nums text-slate-100">
                    {val === null ? '—' : isScore ? val : val.toFixed(m.unit === 'bar' ? 2 : 1)}
                  </span>
                </div>
                <div className="h-36">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data} syncId="telemetry" margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                      <CartesianGrid stroke={GRID} strokeDasharray="2 4" vertical={false} />
                      <XAxis
                        dataKey="i"
                        type="number"
                        domain={[0, Math.max(1, last)]}
                        tickFormatter={(i) => (rows[i] ? hhmm(rows[i].timestamp) : '')}
                        tick={{ fill: AXIS, fontSize: 10 }}
                        stroke={GRID}
                        tickCount={6}
                        allowDecimals={false}
                      />
                      <YAxis
                        domain={m.domain ?? ['auto', 'auto']}
                        tick={{ fill: AXIS, fontSize: 10 }}
                        stroke={GRID}
                        width={44}
                        tickFormatter={(v: number) => (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1))}
                      />
                      <Tooltip
                        cursor={{ stroke: '#cbd5e1', strokeWidth: 1 }}
                        contentStyle={{ background: '#0f172a', border: '1px solid #475569', borderRadius: 8, fontSize: 12 }}
                        labelStyle={{ color: '#e2e8f0' }}
                        labelFormatter={(i) => (rows[i as number] ? hhmm(rows[i as number].timestamp) : '')}
                        formatter={(v: number, name: string) => [`${typeof v === 'number' ? v.toFixed(isScore ? 0 : 2) : v} ${m.unit}`, name]}
                      />
                      {m.baseline && (
                        <ReferenceLine y={m.baseline(segment)} stroke="#64748b" strokeDasharray="4 4" label={{ value: 'baseline', fill: '#64748b', fontSize: 9, position: 'insideTopLeft' }} />
                      )}
                      {m.thresholds?.map((t) => (
                        <ReferenceLine key={t.y} y={t.y} stroke={t.color} strokeOpacity={0.7} strokeDasharray="4 4" label={{ value: t.label, fill: t.color, fontSize: 9, position: 'insideTopLeft' }} />
                      ))}
                      {showSma && (
                        <Line type="monotone" dataKey={m.raw as string} name="Raw" stroke={RAW_UNDER} strokeWidth={1} dot={false} isAnimationActive={false} />
                      )}
                      <Line
                        type="monotone"
                        dataKey={(showSma ? m.sma : m.raw) as string}
                        name={isScore ? 'Score' : showSma ? '5-pt SMA' : 'Raw'}
                        stroke={SERIES}
                        strokeWidth={2}
                        dot={false}
                        activeDot={{ r: 4, stroke: '#1e293b', strokeWidth: 2 }}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {!showTable && mode === 'sma' && (
        <div className="mt-2 flex gap-4 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4" style={{ background: SERIES }} /> 5-pt SMA</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-px w-4" style={{ background: RAW_UNDER }} /> Raw</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-4 border-t border-dashed border-slate-500" /> Baseline</span>
        </div>
      )}
    </section>
  );
}
