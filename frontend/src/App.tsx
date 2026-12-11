import { Activity, AlertTriangle, Droplets, Flame, Gauge, IndianRupee, PlayCircle, Plus, RefreshCw, Volume2, VolumeX, Waves, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type SimAction } from './api';
import DemoTour, { type TourActions, type TourStep } from './components/DemoTour';
import InspectionQueue from './components/InspectionQueue';
import ManualInputModal from './components/ManualInputModal';
import ReplayChart from './components/ReplayChart';
import { fmt } from './severity';
import { playBurstChime, unlockAudio } from './sound';
import { crewProgress, LEAKING, type Crew } from './twin/geometry';
import TwinPanel, { type Speed, type TwinEvent, type ViewMode } from './twin/TwinPanel';
import type { NetworkInfo, SegmentEval, Severity } from './types';

const STEP_MS = 5 * 60 * 1000; // one reading = 5 simulated minutes
const LOOP_MS = 400;
const REPAIR_STEPS = 6; // 30 simulated minutes on site
const DRIVE_MS = 6500; // real-time drive from the crew yard
const FOCUS_MS = 6000;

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

/** "Dig at 186m from V6" → "dig at 186m from V6" for use mid-sentence. */
const midSentence = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

const latestTs = (segs: SegmentEval[]) => Math.max(0, ...segs.map((s) => (s.latestRaw ? Date.parse(s.latestRaw.timestamp) : 0)));

export default function App() {
  const verifyMode = new URLSearchParams(window.location.search).get('tour') === 'verify';
  const [segments, setSegments] = useState<SegmentEval[]>([]);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [selectedId, setSelectedId] = useState('S6');
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [replayToken, setReplayToken] = useState(0);
  const [tourStep, setTourStep] = useState<TourStep | null>(verifyMode ? 5 : null);
  const [playing, setPlaying] = useState(!verifyMode);
  const [speed, setSpeed] = useState<Speed>(1);
  const [view, setView] = useState<ViewMode>('2d');
  const [autoZoom, setAutoZoom] = useState(true);
  const [autoIncidents, setAutoIncidents] = useState(true);
  const [crews, setCrews] = useState<Crew[]>([]);
  const [events, setEvents] = useState<TwinEvent[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [clockFrac, setClockFrac] = useState(0);

  const segRef = useRef<SegmentEval[]>([]);
  const crewsRef = useRef<Crew[]>([]);
  const inFlight = useRef(false);
  const acc = useRef(0);
  const incidentIn = useRef(6);
  const prevSev = useRef<Map<string, Severity> | null>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout>>();
  const eventKey = useRef(0);
  const opts = useRef({ soundOn, autoZoom, autoIncidents });
  opts.current = { soundOn, autoZoom, autoIncidents };
  const crewsInit = useRef(false);

  /* ---------------------------------------------------------------- data */

  const applyData = useCallback((segs: SegmentEval[], net: NetworkInfo) => {
    segRef.current = segs;
    setSegments(segs);
    setNetwork(net);
    setVersion((v) => v + 1);
    setError(null);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [segs, net] = await Promise.all([api.segments(), api.network()]);
      applyData(segs, net);
    } catch (e) {
      setError(`Cannot reach the Zero Leak API: ${(e as Error).message}. Is the backend running on port 4000?`);
    }
  }, [applyData]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const logEvent = useCallback((text: string, tone: TwinEvent['tone']) => {
    const t = new Date(latestTs(segRef.current) || Date.now());
    const time = t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setEvents((prev) => [{ key: ++eventKey.current, time, text, tone }, ...prev].slice(0, 12));
  }, []);

  const updateCrews = useCallback((fn: (c: Crew[]) => Crew[]) => {
    crewsRef.current = fn(crewsRef.current);
    setCrews(crewsRef.current);
  }, []);

  const focusOn = useCallback((id: string) => {
    setFocusId(id);
    setSelectedId(id);
    clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => setFocusId(null), FOCUS_MS);
  }, []);

  // Crews already dispatched (persisted) are shown on site after a reload.
  useEffect(() => {
    if (crewsInit.current || !segments.length) return;
    crewsInit.current = true;
    updateCrews(() => segments.filter((s) => s.inspected).map((s) => ({ id: s.id, departedAt: -1e9, driveMs: DRIVE_MS, repair: 0 })));
  }, [segments, updateCrews]);

  /* ---------------------------------------------------------------- alarms → events, chime, camera */

  useEffect(() => {
    if (!segments.length) return;
    const prev = prevSev.current;
    prevSev.current = new Map(segments.map((s) => [s.id, s.severity]));
    if (!prev) {
      const alerts = segments.filter((s) => LEAKING.has(s.severity)).length;
      logEvent(`Monitoring ${segments.length} segments · ${alerts} active leak alert${alerts === 1 ? '' : 's'}`, 'info');
      return;
    }
    let focus: string | null = null;
    let burst = false;
    for (const s of segments) {
      const was = prev.get(s.id);
      if (!was || was === s.severity) continue;
      const name = `${s.id} ${s.name}`;
      if (s.severity === 'GRADUAL_LEAK' && !LEAKING.has(was)) {
        logEvent(`⚠️ ${name}: gradual leak detected (score ${s.leakScore})`, 'warn');
        focus ??= s.id;
      } else if (s.severity === 'CRITICAL_LEAK') {
        logEvent(`🚨 ${name}: escalated to CRITICAL (score ${s.leakScore})`, 'alarm');
        focus = s.id;
      } else if (s.severity === 'SUDDEN_BURST') {
        logEvent(`💥 ${name}: SUDDEN BURST${s.digHint ? `: ${s.digHint}` : ''}`, 'alarm');
        focus = s.id;
        burst = !s.isolated;
      } else if (s.severity === 'SENSOR_FAULT') {
        logEvent(`🛠️ ${name}: pressure sensor drift suspected, no dispatch`, 'info');
      } else if (s.severity === 'NORMAL' && LEAKING.has(was)) {
        logEvent(`✅ ${name}: back to normal`, 'good');
      }
    }
    if (burst && opts.current.soundOn) playBurstChime();
    if (focus && opts.current.autoZoom) focusOn(focus);
  }, [segments, logEvent, focusOn]);

  /* ---------------------------------------------------------------- the live clock */

  const afterSteps = useCallback(
    async (steps: number, segs: SegmentEval[]) => {
      // Crews on site make repair progress in simulated time.
      const now = performance.now();
      const done: string[] = [];
      updateCrews((list) =>
        list.map((c) => {
          if (crewProgress(c, now) < 1) return c;
          const repair = Math.min(1, c.repair + steps / REPAIR_STEPS);
          if (repair >= 1) done.push(c.id);
          return { ...c, repair };
        }),
      );
      for (const id of done) {
        await api.repair(id);
        updateCrews((list) => list.filter((c) => c.id !== id));
        const s = segs.find((x) => x.id === id);
        logEvent(`🔧 Crew finished repairing ${id}${s ? ` ${s.name}` : ''}: valve reopened, back in service`, 'good');
      }

      // Random incidents keep the network eventful.
      let started = false;
      if (opts.current.autoIncidents) {
        incidentIn.current -= steps;
        if (incidentIn.current <= 0) {
          incidentIn.current = 6 + Math.floor(Math.random() * 9);
          const active = segs.filter((s) => s.scenario !== 'normal').length;
          const pool = segs.filter((s) => s.scenario === 'normal' && s.valveOpen && !s.isolated && !s.inspected);
          if (active < 3 && pool.length) {
            const target = pool[Math.floor(Math.random() * pool.length)];
            const r = Math.random();
            await api.startScenario(target.id, r < 0.6 ? 'gradual' : r < 0.85 ? 'burst' : 'sensor_fault');
            started = true;
          }
        }
      }
      if (done.length || started) await refresh();
    },
    [updateCrews, logEvent, refresh],
  );

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(async () => {
      acc.current += (speed * LOOP_MS) / 5000; // 1× → one 5-minute reading every 5 s
      setClockFrac(Math.min(0.999, acc.current));
      if (acc.current < 1 || inFlight.current) return;
      const steps = Math.min(50, Math.floor(acc.current));
      acc.current -= steps;
      inFlight.current = true;
      try {
        const r = await api.tick(steps);
        applyData(r.segments, r.network);
        await afterSteps(steps, r.segments);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        inFlight.current = false;
      }
    }, LOOP_MS);
    return () => clearInterval(t);
  }, [playing, speed, applyData, afterSteps]);

  // Announce trucks arriving on site.
  useEffect(() => {
    const t = setInterval(() => {
      const now = performance.now();
      const arrived = crewsRef.current.filter((c) => !c.announced && crewProgress(c, now) >= 1);
      if (!arrived.length) return;
      updateCrews((list) => list.map((c) => (arrived.some((a) => a.id === c.id) ? { ...c, announced: true } : c)));
      for (const c of arrived) {
        if (c.departedAt < 0) continue; // restored after reload
        const s = segRef.current.find((x) => x.id === c.id);
        logEvent(`🚧 Crew on site at ${c.id}${s?.digHint ? `: ${midSentence(s.digHint)}` : ''}`, 'crew');
      }
    }, 300);
    return () => clearInterval(t);
  }, [updateCrews, logEvent]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  /* ---------------------------------------------------------------- actions */

  const simulate = useCallback(
    async (action: SimAction, target: string | null, scenario: 'gradual' | 'burst' | 'sensor_fault' | null, note: string) => {
      if (inFlight.current) return;
      setBusy(action);
      try {
        if (playing && target && scenario) {
          // Live: start the incident and let the clock develop it reading by reading.
          await api.startScenario(target, scenario);
          await refresh();
          setSelectedId(target);
          setToast(`${note}: watch it develop live`);
        } else {
          inFlight.current = true;
          const r = await api.simulate(action);
          applyData(r.segments, r.network);
          if (action === 'reset') {
            updateCrews(() => []);
            prevSev.current = null;
            setEvents([]);
            acc.current = 0;
          }
          if (target) setSelectedId(target);
          setToast(note);
        }
      } catch (e) {
        setError((e as Error).message);
      } finally {
        inFlight.current = false;
        setBusy(null);
      }
    },
    [playing, refresh, applyData, updateCrews],
  );

  const toggleInspect = async (id: string) => {
    try {
      const s = await api.toggleInspect(id);
      if (s.inspected) {
        updateCrews((list) => [...list.filter((c) => c.id !== id), { id, departedAt: performance.now(), driveMs: DRIVE_MS, repair: 0 }]);
        logEvent(`🚚 Crew dispatched to ${id} ${s.name}${s.digHint ? `: ${midSentence(s.digHint)}` : ''}`, 'crew');
      } else {
        updateCrews((list) => list.filter((c) => c.id !== id));
        logEvent(`Crew stood down from ${id}`, 'info');
      }
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const toggleValve = async (id: string, open?: boolean) => {
    try {
      const r = await api.setValve(id, open);
      const seg = r.segment;
      if (!seg.valveOpen) logEvent(`⛔ ${seg.upstream_valve} closed: ${id} isolated, network saving ${fmt(r.kpis.waterSavedLph)} L/hr`, 'good');
      else logEvent(`${seg.upstream_valve} reopened: ${id} back in supply`, 'info');
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const toggleSound = () => {
    if (!soundOn) {
      unlockAudio();
      setTimeout(playBurstChime, 60);
    }
    setSoundOn((v) => !v);
  };

  const tourActions: TourActions = {
    reset: async () => {
      setPlaying(false);
      await simulate('reset', 'S6', null, 'Baseline restored');
    },
    select: (id) => {
      setSelectedId(id);
      focusOn(id);
    },
    replay: async (id) => {
      setSelectedId(id);
      setReplayToken((t) => t + 1);
      await refresh();
    },
    setValve: async (id, open) => {
      setSelectedId(id);
      focusOn(id);
      const s = segRef.current.find((x) => x.id === id);
      if (s && s.valveOpen !== open) await toggleValve(id, open);
    },
    ensureInspected: async (id) => {
      const s = segRef.current.find((x) => x.id === id);
      if (s && !s.inspected) await toggleInspect(id);
    },
  };

  /* ---------------------------------------------------------------- render */

  const selected = segments.find((s) => s.id === selectedId);
  const k = network?.kpis;
  const ts = latestTs(segments);
  const clock = ts ? new Date(ts + clockFrac * STEP_MS) : null;
  const crewStatus: Record<string, string> = {};
  for (const c of crews) crewStatus[c.id] = crewProgress(c, performance.now()) >= 1 ? `🔧 Repairing ${Math.round(c.repair * 100)}%` : '🚚 Crew en route';

  const btn = 'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50';

  return (
    <div className="mx-auto max-w-[1600px] px-4 py-5 text-slate-200">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-600/20 ring-1 ring-sky-500/50">
            <Droplets className="text-sky-300" size={22} />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-50">Zero Leak</h1>
            <p className="text-xs text-slate-400">Acoustic &amp; Hydraulic Pipeline Digital Twin · SDG 6 &amp; 9</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={`${btn} bg-amber-500/90 text-slate-900 hover:bg-amber-400`} disabled={!!busy} onClick={() => simulate('gradual-leak', 'S2', 'gradual', 'S2 East Feeder: leak starting')}>
            <AlertTriangle size={14} /> Simulate Gradual Leak (S2)
          </button>
          <button className={`${btn} bg-red-600 text-white hover:bg-red-500`} disabled={!!busy} onClick={() => simulate('sudden-burst', 'S3', 'burst', 'S3 South Loop: burst injected')}>
            <Flame size={14} /> Simulate Sudden Burst (S3)
          </button>
          <button className={`${btn} bg-slate-600 text-white hover:bg-slate-500`} disabled={!!busy} onClick={() => simulate('sensor-fault', 'S5', 'sensor_fault', 'S5 West Connector: pressure transducer drifting')}>
            <Gauge size={14} /> Simulate Sensor Fault (S5)
          </button>
          <button className={`${btn} text-slate-200 ring-1 ring-slate-600 hover:bg-slate-700`} disabled={!!busy} onClick={() => simulate('reset', 'S6', null, 'Baseline restored (6 segments × 30 readings)')}>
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

      <div className="mt-4">
        <TwinPanel
          segments={segments}
          junctions={network?.junctions ?? []}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onToggleValve={(id) => toggleValve(id)}
          focusId={focusId}
          crews={crews}
          playing={playing}
          speed={speed}
          view={view}
          setView={setView}
          clock={clock}
          setPlaying={setPlaying}
          setSpeed={setSpeed}
          autoZoom={autoZoom}
          setAutoZoom={setAutoZoom}
          autoIncidents={autoIncidents}
          setAutoIncidents={setAutoIncidents}
          events={events}
          waterSavedLph={k?.waterSavedLph ?? 0}
        />
      </div>

      <main className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <ReplayChart segment={selected} version={version} live={playing} replayToken={replayToken} />
        </div>
        <div className="lg:col-span-5">
          <InspectionQueue segments={segments} selectedId={selectedId} version={version} onSelect={setSelectedId} onToggleInspect={toggleInspect} crewStatus={crewStatus} />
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
