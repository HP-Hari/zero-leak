import { Activity, AlertTriangle, Droplets, Flame, Gauge, IndianRupee, PlayCircle, Plus, Radio, RefreshCw, Volume2, VolumeX, Waves, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type SimAction } from './api';
import DemoTour, { type TourActions, type TourStep } from './components/DemoTour';
import InspectionQueue from './components/InspectionQueue';
import ManualInputModal from './components/ManualInputModal';
import ReplayChart from './components/ReplayChart';
import ZoneMap from './components/ZoneMap';
import { fmt } from './severity';
import { playBurstChime, unlockAudio } from './sound';
import type { NetworkInfo, SegmentEval } from './types';

const LIVE_INTERVAL_MS = 3000;

function Kpi({ icon: Icon, label, value, tone = 'text-slate-100' }: { icon: typeof Activity; label: string; value: string; tone?: string }) {
  return (
    <div className="card flex items-center gap-3 px-4 py-3">
      <Icon size={18} className="shrink-0 text-slate-400" aria-hidden />
      <div className="min-w-0">
        <div className={`text-lg leading-tight font-semibold tabular-nums ${tone}`}>{value}</div>
        <div className="truncate text-[11px] text-slate-400">{label}</div>
      </div>
    </div>
  );
}

export default function App() {
  const [segments, setSegments] = useState<SegmentEval[]>([]);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [selectedId, setSelectedId] = useState('S6');
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [replayToken, setReplayToken] = useState(0);
  const [tourStep, setTourStep] = useState<TourStep | null>(() =>
    new URLSearchParams(window.location.search).get('tour') === 'verify' ? 5 : null,
  );
  const inFlight = useRef(false);
  const knownBursts = useRef<Set<string> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [segs, net] = await Promise.all([api.segments(), api.network()]);
      setSegments(segs);
      setNetwork(net);
      setVersion((v) => v + 1);
      setError(null);
    } catch (e) {
      setError(`Cannot reach the Zero Leak API: ${(e as Error).message}. Is the backend running on port 4000?`);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const simulate = useCallback(
    async (action: SimAction, note?: string, select?: string) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(action);
      try {
        await api.simulate(action);
        if (select) setSelectedId(select);
        await refresh();
        if (note) setToast(note);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        inFlight.current = false;
        setBusy(null);
      }
    },
    [refresh],
  );

  // Live auto-feed: advance the network one 5-minute step every few seconds.
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => simulate('tick'), LIVE_INTERVAL_MS);
    return () => clearInterval(t);
  }, [live, simulate]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Sonar chime when a segment newly enters SUDDEN_BURST (muted by default; browsers need a click to allow audio).
  useEffect(() => {
    if (!segments.length) return;
    const bursts = new Set(segments.filter((s) => s.severity === 'SUDDEN_BURST' && !s.isolated).map((s) => s.id));
    const prev = knownBursts.current;
    knownBursts.current = bursts;
    if (prev && soundOn && [...bursts].some((id) => !prev.has(id))) playBurstChime();
  }, [segments, soundOn]);

  const toggleSound = () => {
    if (!soundOn) {
      unlockAudio();
      setTimeout(playBurstChime, 60); // preview so the presenter knows it works
    }
    setSoundOn((v) => !v);
  };

  const toggleValve = async (id: string, open?: boolean) => {
    try {
      await api.setValve(id, open);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const tourActions: TourActions = {
    reset: async () => {
      setLive(false);
      await api.simulate('reset');
      await refresh();
    },
    select: (id) => setSelectedId(id),
    replay: async (id) => {
      setSelectedId(id);
      setReplayToken((t) => t + 1);
      await refresh(); // bumps version → the chart refetches and starts the replay
    },
    setValve: async (id, open) => {
      setSelectedId(id);
      await toggleValve(id, open);
    },
    ensureInspected: async (id) => {
      const s = segments.find((x) => x.id === id);
      if (s && !s.inspected) await toggleInspect(id);
    },
  };

  const toggleInspect = async (id: string) => {
    try {
      await api.toggleInspect(id);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const selected = segments.find((s) => s.id === selectedId);
  const k = network?.kpis;

  const btn = 'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50';

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-5 text-slate-200">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-600/20 ring-1 ring-sky-500/50">
            <Droplets className="text-sky-300" size={22} />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-50">Zero Leak</h1>
            <p className="text-xs text-slate-400">Acoustic &amp; Hydraulic Pipeline Telemetry · SDG 6 &amp; 9</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={`${btn} bg-amber-500/90 text-slate-900 hover:bg-amber-400`} disabled={!!busy} onClick={() => simulate('gradual-leak', 'S2 East Feeder: +5 readings of a developing leak', 'S2')}>
            <AlertTriangle size={14} /> Simulate Gradual Leak (S2)
          </button>
          <button className={`${btn} bg-red-600 text-white hover:bg-red-500`} disabled={!!busy} onClick={() => simulate('sudden-burst', 'S3 South Loop: burst injected', 'S3')}>
            <Flame size={14} /> Simulate Sudden Burst (S3)
          </button>
          <button className={`${btn} bg-slate-600 text-white hover:bg-slate-500`} disabled={!!busy} onClick={() => simulate('sensor-fault', 'S5 West Connector: pressure transducer drifting', 'S5')}>
            <Gauge size={14} /> Simulate Sensor Fault (S5)
          </button>
          <button
            className={`${btn} ${live ? 'bg-emerald-600 text-white hover:bg-emerald-500' : 'text-slate-200 ring-1 ring-slate-600 hover:bg-slate-700'}`}
            onClick={() => setLive((v) => !v)}
            aria-pressed={live}
          >
            <Radio size={14} className={live ? 'animate-pulse' : ''} /> Live Feed {live ? 'ON' : 'OFF'}
          </button>
          <button className={`${btn} text-slate-200 ring-1 ring-slate-600 hover:bg-slate-700`} disabled={!!busy} onClick={() => simulate('reset', 'Baseline restored (6 segments × 30 readings)', 'S6')}>
            <RefreshCw size={14} className={busy === 'reset' ? 'animate-spin' : ''} /> Reset Baseline
          </button>
          <button className={`${btn} bg-sky-600 text-white hover:bg-sky-500`} onClick={() => setShowModal(true)}>
            <Plus size={14} /> Manual Reading
          </button>
          <button
            className={`${btn} ${soundOn ? 'text-sky-200 ring-1 ring-sky-500/60' : 'text-slate-400 ring-1 ring-slate-700 hover:text-slate-200'}`}
            onClick={toggleSound}
            aria-pressed={soundOn}
            title={soundOn ? 'Burst alert sound on: click to mute' : 'Burst alert sound muted: click to unmute'}
          >
            {soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
            <span className="sr-only">Burst alert sound</span>
          </button>
          <button
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-sky-200 ring-1 ring-sky-500/50 transition hover:bg-sky-500/15"
            onClick={() => setTourStep(0)}
          >
            <PlayCircle size={14} /> Demo Tour
          </button>
        </div>
      </header>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-tour="kpis">
        <Kpi icon={Activity} label="Monitored segments" value={k ? String(k.monitoredSegments) : '—'} />
        <Kpi icon={AlertTriangle} label="Active leak alerts" value={k ? String(k.activeLeakAlerts) : '—'} tone={k && k.activeLeakAlerts ? 'text-amber-300' : 'text-emerald-300'} />
        <Kpi icon={Gauge} label="Sensor faults (no dispatch)" value={k ? String(k.sensorFaults) : '—'} tone={k && k.sensorFaults ? 'text-slate-300' : 'text-slate-100'} />
        <Kpi icon={Waves} label="Total est. water loss (L/hr)" value={k ? fmt(k.totalLossLph) : '—'} tone="text-sky-300" />
        <Kpi icon={IndianRupee} label="Non-revenue water cost (₹/day)" value={k ? `₹${fmt(k.nrwCostInrPerDay)}` : '—'} />
        <Kpi icon={Zap} label="Wasted pumping energy (kWh/day)" value={k ? fmt(k.wastedEnergyKwhPerDay, 1) : '—'} />
      </div>

      {error && <div className="mt-3 rounded-lg border border-red-700 bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</div>}

      <main className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-7">
          <ZoneMap
            segments={segments}
            junctions={network?.junctions ?? []}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onToggleValve={(id) => toggleValve(id)}
            waterSavedLph={k?.waterSavedLph ?? 0}
          />
          <ReplayChart segment={selected} version={version} live={live} replayToken={replayToken} />
        </div>
        <div className="lg:col-span-5">
          <InspectionQueue segments={segments} selectedId={selectedId} version={version} onSelect={setSelectedId} onToggleInspect={toggleInspect} />
        </div>
      </main>

      <footer className="mt-6 text-center text-[11px] text-slate-500">
        Simulated telemetry · 5-point moving average · weighted rule-based score (0.35 pressure, 0.40 flow mismatch, 0.25 vibration) · runs fully offline
      </footer>

      {toast && (
        <div className="fixed right-4 bottom-4 z-40 rounded-lg border border-slate-600 bg-slate-800 px-4 py-2 text-sm text-slate-100 shadow-xl" role="status">
          {toast}
        </div>
      )}
      {tourStep !== null && segments.length > 0 && (
        <DemoTour step={tourStep} setStep={setTourStep} segments={segments} network={network} actions={tourActions} />
      )}
      {showModal && <ManualInputModal segments={segments} onClose={() => setShowModal(false)} onSubmitted={refresh} />}
    </div>
  );
}
