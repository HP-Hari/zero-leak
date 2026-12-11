import { ChevronDown, ChevronRight, MapPin, Pause, Play, RotateCcw, ShieldOff, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import { fmtDig, STREET_OF } from '../map/city';
import { fmt, SEVERITY, SeverityBadge } from '../severity';
import type { ChartReading, Isolation, SegmentEval } from '../types';

const SMA = '#2563eb';
const RAW = '#94a3b8';
const GRID = '#e2e8f0';
const AXIS = '#64748b';

interface Metric {
  key: string;
  title: string;
  unit: string;
  raw: keyof ChartReading;
  sma: keyof ChartReading;
  baseline?: (s: SegmentEval) => number;
  digits: number;
}

const METRICS: Metric[] = [
  { key: 'p', title: 'Pressure', unit: 'bar', raw: 'pressure', sma: 'sma_pressure', baseline: (s) => s.baseline_pressure, digits: 2 },
  { key: 'q', title: 'Flow mismatch (in − out)', unit: 'L/s', raw: 'flow_mismatch', sma: 'sma_flow_mismatch', digits: 1 },
  { key: 'v', title: 'Acoustic vibration', unit: 'dB', raw: 'vibration', sma: 'sma_vibration', baseline: (s) => s.baseline_vibration, digits: 1 },
];

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

interface Props {
  segment: SegmentEval;
  version: number;
  rightInset: number;
  onClose: () => void;
}

export default function SignalDrawer({ segment, version, rightInset, onClose }: Props) {
  const [rows, setRows] = useState<ChartReading[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [showIso, setShowIso] = useState(false);
  const [iso, setIso] = useState<Isolation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastId = useRef(segment.id);

  useEffect(() => {
    api
      .readings(segment.id, 96)
      .then((r) => {
        setRows(r.readings);
        setError(null);
      })
      .catch((e) => setError(e.message));
  }, [segment.id, version]);

  useEffect(() => {
    if (lastId.current !== segment.id) {
      lastId.current = segment.id;
      setCursor(null);
      setPlaying(false);
      setIso(null);
    }
  }, [segment.id]);

  useEffect(() => {
    if (showIso) api.isolation(segment.id).then(setIso).catch(() => setIso(null));
  }, [showIso, segment.id, version]);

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
    }, 260);
    return () => clearInterval(t);
  }, [playing, last]);

  const data = useMemo(
    () => rows.map((r, i) => (i > at ? { i, timestamp: r.timestamp } : { ...r, i })),
    [rows, at],
  );
  const domains = useMemo(() => {
    const out: Record<string, [number, number]> = {};
    for (const m of METRICS) {
      const vals = rows.flatMap((r) => [r[m.raw] as number, r[m.sma] as number]);
      if (m.baseline) vals.push(m.baseline(segment));
      if (!vals.length) continue;
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      const pad = Math.max((hi - lo) * 0.1, Math.abs(hi) * 0.01, 0.05);
      out[m.key] = [lo - pad, hi + pad];
    }
    return out;
  }, [rows, segment]);

  const sev = SEVERITY[segment.severity];
  const f = segment.features;
  const sm = segment.smoothed;
  const current = rows[at];
  const dig = fmtDig(segment);

  const chips = [
    { label: 'ΔP', value: `−${(f.pressureDropPct * 100).toFixed(1)}%`, hot: f.pressureDropPct >= 0.05 },
    { label: 'ΔQ', value: sm ? `${(sm.flow_in - sm.flow_out).toFixed(1)} L/s · ${(f.flowMismatchPct * 100).toFixed(1)}%` : '—', hot: f.flowMismatchPct >= 0.03 },
    { label: 'Vibration', value: `+${(f.vibrationRisePct * 100).toFixed(0)}%`, hot: f.vibrationRisePct >= 0.15 },
  ];

  return (
    <section
      className="glass fixed bottom-4 left-4 z-20 flex h-[420px] flex-col overflow-hidden rounded-2xl"
      style={{ right: rightInset + 16 }}
      aria-label={`Signals for ${segment.id}`}
    >
      <header className="flex flex-wrap items-start gap-x-6 gap-y-2 border-b border-slate-200 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: sev.color }} aria-hidden />
            <h2 className="text-base font-semibold text-slate-900">
              {segment.id} · {segment.name}
            </h2>
            <SeverityBadge severity={segment.severity} />
            <span className="text-sm font-semibold text-slate-700 tabular-nums">Score {segment.leakScore}</span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
            <span>{STREET_OF[segment.id]}</span>
            <span>{segment.zone}</span>
            <span>Upstream valve {segment.upstream_valve}{segment.valveOpen ? '' : ' (closed)'}</span>
            {dig && (
              <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                <MapPin size={12} /> {dig}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((c) => (
            <span
              key={c.label}
              className={`rounded-full px-2.5 py-1 text-xs font-medium tabular-nums ring-1 ${c.hot ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-slate-50 text-slate-600 ring-slate-200'}`}
            >
              <span className="font-semibold">{c.label}</span> {c.value}
            </span>
          ))}
        </div>
        <button onClick={onClose} className="ml-auto rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close signal drawer">
          <X size={18} />
        </button>
      </header>

      <div className="flex-1 overflow-auto px-5 py-3">
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              if (playing) setPlaying(false);
              else {
                setCursor(cursor === null || cursor >= last ? 0 : cursor);
                setPlaying(true);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-500"
          >
            {playing ? <Pause size={13} /> : <Play size={13} />} {playing ? 'Pause' : 'Replay'}
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(0, last)}
            value={Math.max(0, at)}
            onChange={(e) => {
              setPlaying(false);
              const v = Number(e.target.value);
              setCursor(v >= last ? null : v);
            }}
            className="flex-1 accent-blue-600"
            aria-label="Time-series scrubber"
          />
          <button
            onClick={() => {
              setPlaying(false);
              setCursor(null);
            }}
            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
          >
            <RotateCcw size={12} /> Live
          </button>
          <span className="w-36 text-right text-xs text-slate-600 tabular-nums">{current ? `${hhmm(current.timestamp)} · score ${current.leak_score}` : '—'}</span>
          <span className="hidden items-center gap-3 text-[11px] text-slate-500 lg:flex">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t-2" style={{ borderColor: SMA }} /> 5-point SMA
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t-2 border-dotted" style={{ borderColor: RAW }} /> Raw reading
            </span>
          </span>
        </div>
        {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          {METRICS.map((m) => {
            const val = current ? (current[m.sma] as number) : null;
            return (
              <div key={m.key} className="rounded-xl bg-white p-2 ring-1 ring-slate-200">
                <div className="flex items-baseline justify-between px-1">
                  <span className="text-xs font-medium text-slate-600">
                    {m.title} <span className="text-slate-400">({m.unit})</span>
                  </span>
                  <span className="text-sm font-semibold text-slate-900 tabular-nums">{val === null ? '—' : val.toFixed(m.digits)}</span>
                </div>
                <div className="h-[170px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data} syncId="signals" margin={{ top: 8, right: 8, bottom: 0, left: -14 }}>
                      <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="i"
                        type="number"
                        domain={[0, Math.max(1, last)]}
                        tickFormatter={(i) => (rows[i] ? hhmm(rows[i].timestamp) : '')}
                        tick={{ fill: AXIS, fontSize: 10 }}
                        stroke={GRID}
                        tickCount={4}
                        allowDecimals={false}
                      />
                      <YAxis
                        domain={domains[m.key] ?? ['auto', 'auto']}
                        allowDataOverflow
                        tick={{ fill: AXIS, fontSize: 10 }}
                        stroke={GRID}
                        width={44}
                        tickCount={4}
                        tickFormatter={(v: number) => {
                          const d = domains[m.key];
                          const span = d ? d[1] - d[0] : 10;
                          return v.toFixed(span < 1 ? 2 : span < 10 ? 1 : 0);
                        }}
                      />
                      <Tooltip
                        cursor={{ stroke: '#94a3b8' }}
                        contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, fontSize: 12, boxShadow: '0 4px 12px rgba(15,23,42,.08)' }}
                        labelFormatter={(i) => (rows[i as number] ? hhmm(rows[i as number].timestamp) : '')}
                        formatter={(v: number, name: string) => [`${typeof v === 'number' ? v.toFixed(m.digits) : v} ${m.unit}`, name]}
                      />
                      {m.baseline && <ReferenceLine y={m.baseline(segment)} stroke="#94a3b8" strokeDasharray="4 4" label={{ value: 'baseline', fill: '#94a3b8', fontSize: 9, position: 'insideTopLeft' }} />}
                      <Line type="monotone" dataKey={m.raw as string} name="Raw" stroke={RAW} strokeWidth={1.5} strokeDasharray="2 3" dot={false} isAnimationActive={false} />
                      <Line type="monotone" dataKey={m.sma as string} name="5-pt SMA" stroke={SMA} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3 rounded-xl ring-1 ring-slate-200">
          <button onClick={() => setShowIso((v) => !v)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50" aria-expanded={showIso}>
            {showIso ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            <ShieldOff size={15} className="text-slate-500" /> Valve isolation blast radius: close {segment.upstream_valve}
          </button>
          {showIso && iso && (
            <div className="grid gap-3 border-t border-slate-200 px-3 py-3 text-xs md:grid-cols-3">
              <div className="space-y-1">
                <div className="text-slate-500">Water saved</div>
                <div className="text-base font-semibold text-slate-900 tabular-nums">{fmt(iso.waterSavedLitresPerDay)} L/day</div>
                <div className="text-slate-500">
                  NRW avoided ₹{fmt(iso.nrwSavedInrPerDay)}/day · supply interrupted {fmt(iso.interruptedSupplyLps, 1)} L/s
                </div>
              </div>
              <div>
                <div className="mb-1 font-medium text-red-700">Isolated streets</div>
                <div className="flex flex-wrap gap-1">
                  {iso.affectedSegments.map((s) => (
                    <span key={s.id} className="rounded-full bg-red-50 px-2 py-0.5 text-red-700 ring-1 ring-red-200">
                      {STREET_OF[s.id]}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1 font-medium text-emerald-700">Still supplied</div>
                <div className="flex flex-wrap gap-1">
                  {iso.stillActiveSegments.map((s) => (
                    <span key={s.id} className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700 ring-1 ring-emerald-200">
                      {STREET_OF[s.id]}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
