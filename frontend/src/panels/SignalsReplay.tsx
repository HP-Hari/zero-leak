import { Activity, Pause, Play, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { HistoryPoint, SegmentState } from '../../../shared/network.ts';

const CHARTS = [
  { key: 'p', title: 'Pressure', unit: 'bar', raw: 'pRaw', sma: 'pSma', digits: 2 },
  { key: 'q', title: 'Water lost between meters', unit: 'L/s', raw: 'qRaw', sma: 'qSma', digits: 1 },
  { key: 'v', title: 'Pipe vibration', unit: 'dB', raw: 'vRaw', sma: 'vSma', digits: 1 },
  { key: 's', title: 'Leak score', unit: '/100', raw: null, sma: 'score', digits: 0 },
] as const;

const fmtT = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export default function SignalsReplay({ seg }: { seg: SegmentState }) {
  const hist = seg.history;
  const [cursor, setCursor] = useState<number | null>(null); // index into hist; null = live
  const [playing, setPlaying] = useState(false);
  const last = hist.length - 1;
  const at = cursor === null ? last : Math.min(cursor, last);

  useEffect(() => {
    setCursor(null);
    setPlaying(false);
  }, [seg.meta.id]);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      setCursor((c) => {
        const next = (c ?? 0) + 2;
        if (next >= last) {
          setPlaying(false);
          return null;
        }
        return next;
      });
    }, 60);
    return () => clearInterval(t);
  }, [playing, last]);

  // Downsample long histories for drawing; hide samples after the replay cursor.
  // (computed every render: the history array is mutated in place by the simulator)
  const data = (() => {
    const stride = Math.max(1, Math.ceil(hist.length / 300));
    const out: (Partial<HistoryPoint> & { t: number })[] = [];
    for (let i = 0; i < hist.length; i += stride) out.push(i <= at ? hist[i] : { t: hist[i].t });
    if (hist.length && out[out.length - 1].t !== hist[last].t) out.push(last <= at ? hist[last] : { t: hist[last].t });
    return out;
  })();

  const domains = (() => {
    const d: Record<string, [number, number]> = {};
    for (const c of CHARTS) {
      if (c.key === 's') {
        d.s = [0, 100];
        continue;
      }
      const vals = hist.flatMap((h) => [h[c.raw as keyof HistoryPoint] as number, h[c.sma as keyof HistoryPoint] as number]);
      if (!vals.length) continue;
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      const pad = Math.max((hi - lo) * 0.1, 0.05);
      d[c.key] = [lo - pad, hi + pad];
    }
    return d;
  })();

  const cur = hist[at];
  const t0 = hist[0]?.t ?? 0;

  return (
    <section className="card flex h-full flex-col overflow-hidden" aria-label="Signals and replay">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Activity size={16} className="text-blue-600" /> Signals &amp; Replay · {seg.meta.id} {seg.meta.name}
        </h2>
        <div className="flex items-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-blue-600" /> smoothed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dotted border-slate-400" /> raw sensor
          </span>
        </div>
      </header>
      <div className="flex items-center gap-3 px-4 pt-3">
        <button
          onClick={() => {
            if (playing) setPlaying(false);
            else {
              setCursor(cursor === null || cursor >= last ? 0 : cursor);
              setPlaying(true);
            }
          }}
          disabled={hist.length < 5}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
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
          className="flex-1"
          aria-label="Replay position"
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
        <span className="w-28 text-right text-xs text-slate-600 tabular-nums">{cur ? `${cursor === null ? 'live' : 'replay'} · ${fmtT(cur.t - t0)}` : '—'}</span>
      </div>
      <div className="grid flex-1 grid-cols-1 gap-2 overflow-auto p-3 sm:grid-cols-2">
        {CHARTS.map((c) => (
          <div key={c.key} className="rounded-lg ring-1 ring-slate-200">
            <div className="flex justify-between px-2 pt-1 text-[11px]">
              <span className="font-medium text-slate-600">
                {c.title} <span className="text-slate-400">({c.unit})</span>
              </span>
              <span className="font-semibold text-slate-900 tabular-nums">{cur ? (cur[c.sma as keyof HistoryPoint] as number).toFixed(c.digits) : '—'}</span>
            </div>
            <div className="h-28">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -18 }} syncId="replay">
                  <CartesianGrid stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(v) => fmtT(v - t0)} tick={{ fontSize: 9, fill: '#94a3b8' }} stroke="#e2e8f0" tickCount={5} />
                  <YAxis domain={domains[c.key] ?? ['auto', 'auto']} allowDataOverflow tick={{ fontSize: 9, fill: '#94a3b8' }} stroke="#e2e8f0" width={42} tickFormatter={(v: number) => v.toFixed(c.digits === 2 ? 1 : 0)} />
                  <Tooltip labelFormatter={(v) => fmtT(Number(v) - t0)} formatter={(v: number, n) => [`${Number(v).toFixed(c.digits)} ${c.unit}`, n]} contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                  {c.raw && <Line dataKey={c.raw} name="raw" stroke="#94a3b8" strokeDasharray="2 3" strokeWidth={1.2} dot={false} isAnimationActive={false} />}
                  <Line dataKey={c.sma} name={c.key === 's' ? 'score' : 'smoothed'} stroke={c.key === 's' ? '#7c3aed' : '#2563eb'} strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
