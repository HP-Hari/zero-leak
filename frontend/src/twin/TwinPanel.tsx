import { Box, Droplets, Focus, Map as MapIcon, Pause, Play, Shuffle } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { fmt } from '../severity';
import Twin2D, { type TwinViewProps } from './Twin2D';

const Twin3D = lazy(() => import('./Twin3D'));

export type ViewMode = '2d' | '3d';
export type Speed = 1 | 5 | 20;

export interface TwinEvent {
  key: number;
  time: string;
  text: string;
  tone: 'info' | 'warn' | 'alarm' | 'good' | 'crew';
}

const TONE: Record<TwinEvent['tone'], string> = {
  info: 'border-slate-500 text-slate-200',
  warn: 'border-amber-400 text-amber-100',
  alarm: 'border-red-500 text-red-100',
  good: 'border-emerald-500 text-emerald-100',
  crew: 'border-orange-400 text-orange-100',
};

interface Props extends TwinViewProps {
  view: ViewMode;
  setView: (v: ViewMode) => void;
  clock: Date | null;
  setPlaying: (p: boolean) => void;
  setSpeed: (s: Speed) => void;
  autoZoom: boolean;
  setAutoZoom: (v: boolean) => void;
  autoIncidents: boolean;
  setAutoIncidents: (v: boolean) => void;
  events: TwinEvent[];
  waterSavedLph: number;
}

const toggleCls = (on: boolean) =>
  `inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${on ? 'bg-sky-600/25 text-sky-100 ring-1 ring-sky-500/70' : 'text-slate-400 ring-1 ring-slate-600 hover:text-slate-200'}`;

export default function TwinPanel(props: Props) {
  const { view, setView, clock, playing, setPlaying, speed, setSpeed, autoZoom, setAutoZoom, autoIncidents, setAutoIncidents, events, waterSavedLph, segments } = props;
  const closed = segments.filter((s) => !s.valveOpen);
  const day = clock ? Math.floor((clock.getTime() - startOfSim(clock)) / 86_400_000) + 1 : 1;

  return (
    <section className="card relative overflow-hidden p-3" data-tour="map">
      {/* Control strip */}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 rounded-lg bg-slate-900/70 px-3 py-1.5 ring-1 ring-slate-700">
          <span className={`h-2 w-2 rounded-full ${playing ? 'animate-pulse bg-emerald-400' : 'bg-slate-500'}`} aria-hidden />
          <span className="text-[11px] font-semibold tracking-widest text-slate-400">{playing ? 'LIVE' : 'PAUSED'}</span>
          <span className="font-mono text-lg font-bold tabular-nums text-slate-50" aria-label="Simulation clock">
            {clock ? clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '--:--'}
          </span>
          <span className="text-[11px] text-slate-500">Day {day}</span>
        </div>
        <button
          onClick={() => setPlaying(!playing)}
          className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
          aria-label={playing ? 'Pause simulation' : 'Play simulation'}
        >
          {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? 'Pause' : 'Play'}
        </button>
        <div className="flex overflow-hidden rounded-md ring-1 ring-slate-600" role="group" aria-label="Simulation speed">
          {([1, 5, 20] as Speed[]).map((s) => (
            <button
              key={s}
              onClick={() => setSpeed(s)}
              aria-pressed={speed === s}
              className={`px-2.5 py-1.5 text-xs font-bold tabular-nums ${speed === s ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}
            >
              {s}×
            </button>
          ))}
        </div>
        <span className="hidden text-[11px] text-slate-500 xl:inline">1× = 1 sim-minute per second</span>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button className={toggleCls(autoIncidents)} onClick={() => setAutoIncidents(!autoIncidents)} aria-pressed={autoIncidents} title="Random leaks, bursts and sensor faults appear while the clock runs">
            <Shuffle size={13} /> Auto incidents
          </button>
          <button className={toggleCls(autoZoom)} onClick={() => setAutoZoom(!autoZoom)} aria-pressed={autoZoom} title="Camera flies to each new alarm">
            <Focus size={13} /> Auto-zoom
          </button>
          <div className="flex overflow-hidden rounded-md ring-1 ring-slate-600" role="group" aria-label="View">
            <button onClick={() => setView('2d')} aria-pressed={view === '2d'} className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold ${view === '2d' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}>
              <MapIcon size={13} /> 2D Twin
            </button>
            <button onClick={() => setView('3d')} aria-pressed={view === '3d'} className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold ${view === '3d' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}>
              <Box size={13} /> 3D City
            </button>
          </div>
        </div>
      </div>

      {/* The twin */}
      <div className="relative">
        {view === '2d' ? (
          <Twin2D {...props} />
        ) : (
          <Suspense
            fallback={
              <div className="flex w-full items-center justify-center rounded-xl bg-[#050b16] text-sm text-slate-400" style={{ aspectRatio: '760 / 330' }}>
                Loading 3D city…
              </div>
            }
          >
            <Twin3D {...props} />
          </Suspense>
        )}

        {/* Water-saved banner */}
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2" data-tour="valve-banner">
          {closed.length > 0 && (
            <div className="flex items-center gap-2 rounded-full border border-emerald-500/70 bg-emerald-950/85 px-4 py-1.5 text-sm text-emerald-100 shadow-lg" role="status">
              <Droplets size={16} className="text-emerald-300" />
              Simulated Water Saved: <b className="tabular-nums">{fmt(waterSavedLph)} L/hr</b>
              <span className="text-xs text-emerald-300/80">· closed {closed.map((c) => c.upstream_valve).join(', ')}</span>
            </div>
          )}
        </div>

        {/* Event log */}
        <ol className="pointer-events-none absolute top-3 left-3 flex w-72 flex-col gap-1.5" aria-label="Event log" aria-live="polite">
          {events.slice(0, 4).map((e, i) => (
            <li key={e.key} className={`ticker-in rounded-md border-l-2 bg-slate-950/85 px-2.5 py-1.5 text-[11px] leading-snug shadow ${TONE[e.tone]}`} style={{ opacity: 1 - i * 0.2 }}>
              <span className="mr-1.5 font-mono text-slate-500">{e.time}</span>
              {e.text}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Day counter starts at the first simulated midnight we saw. */
let simEpoch: number | null = null;
function startOfSim(d: Date) {
  if (simEpoch === null) {
    const m = new Date(d);
    m.setHours(0, 0, 0, 0);
    simEpoch = m.getTime();
  }
  return simEpoch;
}
