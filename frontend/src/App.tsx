import { Droplets, IndianRupee, Locate, Minus, Pause, Play, Plus, RotateCcw, Shuffle, Siren, Waves, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import DispatchPanel, { PANEL_W } from './components/DispatchPanel';
import ManualInputModal from './components/ManualInputModal';
import PipePopover, { type PipeAction } from './components/PipePopover';
import SignalDrawer from './components/SignalDrawer';
import { crewProgress, digPoint, LEAKING, longestLeg, PARENT, PIPES, STREET_OF, type Crew, type Pt } from './map/city';
import CityStreetMap, { type MapHandle } from './map/CityStreetMap';
import { fmt, SEVERITY } from './severity';
import type { NetworkInfo, SegmentEval, Severity } from './types';

type Speed = 1 | 5 | 20;
interface Toast {
  key: number;
  text: string;
  tone: 'info' | 'warn' | 'alarm' | 'good' | 'crew';
  segment?: string;
}

const STEP_MS = 5 * 60 * 1000; // one reading = 5 simulated minutes
const LOOP_MS = 400;
const REPAIR_STEPS = 6; // 30 simulated minutes on site
const DRIVE_MS = 6500; // real-time drive from the depot
const HEADER_H = 88;
const DRAWER_H = 420;
const TICKS: Record<PipeAction, number> = { gradual: 5, burst: 3, sensor_fault: 5 };

const TOAST_TONE: Record<Toast['tone'], string> = {
  info: 'border-l-slate-400',
  warn: 'border-l-amber-500',
  alarm: 'border-l-red-600',
  good: 'border-l-emerald-500',
  crew: 'border-l-orange-500',
};

const latestTs = (segs: SegmentEval[]) => Math.max(0, ...segs.map((s) => (s.latestRaw ? Date.parse(s.latestRaw.timestamp) : 0)));
const midSentence = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

function subtree(id: string): string[] {
  const out = [id];
  for (const [child, parent] of Object.entries(PARENT)) if (parent === id) out.push(...subtree(child));
  return out;
}

export default function App() {
  const [segments, setSegments] = useState<SegmentEval[]>([]);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [version, setVersion] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [popover, setPopover] = useState<{ id: string; anchor: Pt } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>(1);
  const [autoIncidents, setAutoIncidents] = useState(true);
  const [clockFrac, setClockFrac] = useState(0);
  const [crews, setCrews] = useState<Crew[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mapRef = useRef<MapHandle>(null);
  const segRef = useRef<SegmentEval[]>([]);
  const crewsRef = useRef<Crew[]>([]);
  const inFlight = useRef(false);
  const acc = useRef(0);
  const incidentIn = useRef(6);
  const prevSev = useRef<Map<string, Severity> | null>(null);
  const toastKey = useRef(0);
  const crewsInit = useRef(false);
  const opts = useRef({ autoIncidents, popoverOpen: false });
  opts.current = { autoIncidents, popoverOpen: popover !== null };

  const insets = { top: HEADER_H, right: panelOpen ? PANEL_W + 32 : 16, bottom: drawerOpen ? DRAWER_H + 32 : 16 };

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
      setError(`Cannot reach the Zero Leak API (${(e as Error).message}). Is the backend running on port 4000?`);
    }
  }, [applyData]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const toast = useCallback((text: string, tone: Toast['tone'], segment?: string) => {
    const key = ++toastKey.current;
    setToasts((t) => [{ key, text, tone, segment }, ...t].slice(0, 3));
    setTimeout(() => setToasts((t) => t.filter((x) => x.key !== key)), 6500);
  }, []);

  const updateCrews = useCallback((fn: (c: Crew[]) => Crew[]) => {
    crewsRef.current = fn(crewsRef.current);
    setCrews(crewsRef.current);
  }, []);

  // Crews dispatched before a reload are shown on site.
  useEffect(() => {
    if (crewsInit.current || !segments.length) return;
    crewsInit.current = true;
    updateCrews(() => segments.filter((s) => s.inspected).map((s) => ({ id: s.id, departedAt: -1e9, driveMs: DRIVE_MS, repair: 0, announced: true })));
  }, [segments, updateCrews]);

  /* ---------------------------------------------------------------- alarms → toasts + camera */

  useEffect(() => {
    if (!segments.length) return;
    const prev = prevSev.current;
    prevSev.current = new Map(segments.map((s) => [s.id, s.severity]));
    if (!prev) return;
    let focus: SegmentEval | null = null;
    for (const s of segments) {
      const was = prev.get(s.id);
      if (!was || was === s.severity) continue;
      const where = `${STREET_OF[s.id]} (${s.id})`;
      if (s.severity === 'GRADUAL_LEAK' && !LEAKING.has(was)) {
        toast(`Gradual leak detected on ${where}: score ${s.leakScore}`, 'warn', s.id);
        focus ??= s;
      } else if (s.severity === 'CRITICAL_LEAK') {
        toast(`${where} escalated to critical (score ${s.leakScore})`, 'alarm', s.id);
        focus = s;
      } else if (s.severity === 'SUDDEN_BURST') {
        toast(`Burst on ${where}${s.digHint ? `: ${midSentence(s.digHint)}` : ''}`, 'alarm', s.id);
        focus = s;
      } else if (s.severity === 'SENSOR_FAULT') {
        toast(`Pressure sensor drift suspected on ${where}: no excavation needed`, 'info', s.id);
      } else if (s.severity === 'NORMAL' && LEAKING.has(was)) {
        toast(`${where} is back to normal`, 'good', s.id);
      }
    }
    if (focus && !opts.current.popoverOpen) {
      const p = LEAKING.has(focus.severity) ? digPoint(focus) : null;
      if (p) mapRef.current?.flyTo([p.x, p.y]);
    }
  }, [segments, toast]);

  /* ---------------------------------------------------------------- live clock */

  const afterSteps = useCallback(
    async (steps: number, segs: SegmentEval[]) => {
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
        toast(`Repair complete on ${STREET_OF[id]}: valve reopened, main back in service`, 'good', id);
      }
      let started = false;
      if (opts.current.autoIncidents) {
        incidentIn.current -= steps;
        if (incidentIn.current <= 0) {
          incidentIn.current = 6 + Math.floor(Math.random() * 9);
          const active = segs.filter((s) => s.scenario !== 'normal').length;
          const pool = segs.filter((s) => s.scenario === 'normal' && s.valveOpen && !s.isolated && !s.inspected);
          if (active < 3 && pool.length) {
            const t = pool[Math.floor(Math.random() * pool.length)];
            const r = Math.random();
            await api.startScenario(t.id, r < 0.6 ? 'gradual' : r < 0.85 ? 'burst' : 'sensor_fault');
            started = true;
          }
        }
      }
      if (done.length || started) await refresh();
    },
    [updateCrews, toast, refresh],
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
      for (const c of arrived) toast(`Crew on site at ${STREET_OF[c.id]}: excavation started`, 'crew', c.id);
    }, 300);
    return () => clearInterval(t);
  }, [updateCrews, toast]);

  /* ---------------------------------------------------------------- actions */

  const openSegment = (id: string, fly = true) => {
    setSelectedId(id);
    setDrawerOpen(true);
    setPopover(null);
    const s = segRef.current.find((x) => x.id === id);
    if (fly && s) {
      const p = LEAKING.has(s.severity) ? digPoint(s) : null;
      const target: Pt = p ? [p.x, p.y] : longestLeg(PIPES[id]).mid;
      setTimeout(() => mapRef.current?.flyTo(target, 900), 0);
    }
  };

  const onPipeClick = (id: string, anchor: Pt) => {
    setSelectedId(id);
    setDrawerOpen(true);
    setPopover({ id, anchor });
    const H = window.innerHeight;
    setTimeout(() => mapRef.current?.flyTo(anchor, undefined, Math.min(H - DRAWER_H - 56, HEADER_H + 380)), 0);
  };

  const pipeAction = async (id: string, a: PipeAction) => {
    if (inFlight.current) return;
    setBusy(true);
    inFlight.current = true;
    try {
      await api.startScenario(id, a);
      if (!playing) {
        const r = await api.tick(TICKS[a]);
        applyData(r.segments, r.network);
      } else await refresh();
      const label = a === 'gradual' ? 'Gradual leak' : a === 'burst' ? 'Burst' : 'Sensor drift';
      toast(`${label} injected on ${STREET_OF[id]}${playing ? ': watch it develop' : ''}`, 'info', id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const toggleValve = async (id: string) => {
    try {
      const r = await api.setValve(id);
      const s = r.segment;
      toast(s.valveOpen ? `Valve ${s.upstream_valve} reopened: ${STREET_OF[id]} back in supply` : `Valve ${s.upstream_valve} closed: ${subtree(id).length} main(s) isolated`, s.valveOpen ? 'info' : 'good', id);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const dispatch = async (id: string) => {
    try {
      const s = await api.toggleInspect(id);
      if (s.inspected) {
        updateCrews((list) => [...list.filter((c) => c.id !== id), { id, departedAt: performance.now(), driveMs: DRIVE_MS, repair: 0 }]);
        toast(`Repair crew dispatched to ${STREET_OF[id]}${s.digHint ? `: ${midSentence(s.digHint)}` : ''}`, 'crew', id);
        const p = digPoint(s);
        mapRef.current?.flyTo([p.x, p.y]);
      } else {
        updateCrews((list) => list.filter((c) => c.id !== id));
        toast(`Crew recalled from ${STREET_OF[id]}`, 'info', id);
      }
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const resetCity = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const r = await api.simulate('reset');
      prevSev.current = null;
      acc.current = 0;
      updateCrews(() => []);
      setPopover(null);
      setToasts([]);
      applyData(r.segments, r.network);
      mapRef.current?.recenter();
      toast('City grid reset to the seeded baseline', 'info');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  /* ---------------------------------------------------------------- render */

  const k = network?.kpis;
  const ts = latestTs(segments);
  const clock = ts ? new Date(ts + clockFrac * STEP_MS) : null;
  const selected = segments.find((s) => s.id === selectedId) ?? null;
  const popSeg = popover ? segments.find((s) => s.id === popover.id) : null;
  const closed = segments.filter((s) => !s.valveOpen);
  const crewStatus: Record<string, { label: string; onSite: boolean }> = {};
  for (const c of crews) {
    const onSite = crewProgress(c, performance.now()) >= 1;
    crewStatus[c.id] = { onSite, label: onSite ? `Repairing ${Math.round(c.repair * 100)}%` : 'Crew en route' };
  }
  const byId = new Map(segments.map((s) => [s.id, s]));
  const savingFor = (id: string) => subtree(id).reduce((sum, sid) => sum + (byId.get(sid)?.estimatedLossLph ?? 0), 0);
  const activeLeaks = k?.activeLeakAlerts ?? 0;

  return (
    <div className="h-screen w-screen overflow-hidden text-slate-900">
      <CityStreetMap
        ref={mapRef}
        segments={segments}
        selectedId={selectedId}
        crews={crews}
        playing={playing}
        speed={speed}
        insets={insets}
        onPipeClick={onPipeClick}
        onValveClick={toggleValve}
        onBackgroundClick={() => setPopover(null)}
        anchor={popover?.anchor ?? null}
      >
        {popSeg && <PipePopover segment={popSeg} busy={busy} onAction={(a) => pipeAction(popSeg.id, a)} onChart={() => openSegment(popSeg.id, false)} onClose={() => setPopover(null)} />}
      </CityStreetMap>

      {/* Floating header */}
      <header className="pointer-events-none fixed inset-x-4 top-4 z-30 flex flex-wrap items-start justify-between gap-3">
        <div className="glass pointer-events-auto flex items-center gap-3 rounded-full py-1.5 pr-2 pl-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-white shadow-sm">
              <Droplets size={17} />
            </span>
            <span className="text-[15px] font-bold tracking-tight">Zero Leak</span>
          </div>
          <span className="h-6 w-px bg-slate-200" aria-hidden />
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${playing ? 'animate-pulse bg-emerald-500' : 'bg-slate-300'}`} aria-hidden />
            <span className="font-mono text-sm font-semibold text-slate-800 tabular-nums" aria-label="Simulation clock">
              {clock ? clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '--:--:--'}
            </span>
          </div>
          <div className="flex items-center rounded-full bg-slate-100 p-0.5">
            <button
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-white"
              aria-label={playing ? 'Pause simulation' : 'Play simulation'}
            >
              {playing ? <Pause size={13} /> : <Play size={13} />} {playing ? 'Pause' : 'Play'}
            </button>
            {([1, 5, 20] as Speed[]).map((s) => (
              <button
                key={s}
                onClick={() => setSpeed(s)}
                aria-pressed={speed === s}
                className={`rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${speed === s ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {s}x
              </button>
            ))}
          </div>
          <button
            onClick={() => setAutoIncidents((v) => !v)}
            aria-pressed={autoIncidents}
            title={autoIncidents ? 'Random incidents ON: leaks, bursts and sensor faults appear while the clock runs' : 'Random incidents OFF'}
            className={`rounded-full p-1.5 ${autoIncidents ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200' : 'text-slate-400 hover:text-slate-700'}`}
          >
            <Shuffle size={14} />
            <span className="sr-only">Random incidents</span>
          </button>
        </div>

        <div className="glass pointer-events-auto flex items-center divide-x divide-slate-200 rounded-full py-1.5">
          <Metric icon={<Siren size={15} />} label="Active Leaks" value={k ? String(activeLeaks) : '—'} tone={activeLeaks ? 'text-red-600' : 'text-emerald-600'} />
          <Metric icon={<Waves size={15} />} label="Total Water Loss" value={k ? `${fmt(k.totalLossLph)} L/hr` : '—'} tone="text-sky-700" />
          <Metric
            icon={<IndianRupee size={15} />}
            label="NRW Impact"
            value={k ? `${inr(k.nrwCostInrPerDay)}/day · ${fmt(k.wastedEnergyKwhPerDay, 0)} kWh/day` : '—'}
            title={k ? `₹${fmt(k.nrwCostInrPerDay)} per day of non-revenue water · ${fmt(k.wastedEnergyKwhPerDay, 1)} kWh/day pumping energy wasted` : undefined}
            tone="text-slate-900"
          />
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button onClick={() => setShowModal(true)} className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-blue-600/20 hover:bg-blue-500">
            <Plus size={15} /> <span className="hidden lg:inline">Inject Sensor Reading</span><span className="lg:hidden">Inject</span>
          </button>
          <button onClick={resetCity} disabled={busy} className="glass inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold text-slate-700 hover:text-slate-900 disabled:opacity-50">
            <RotateCcw size={15} /> <span className="hidden lg:inline">Reset City Grid</span><span className="lg:hidden">Reset</span>
          </button>
        </div>
      </header>

      {/* Valve pills + alerts */}
      <div className="pointer-events-none fixed top-[84px] left-1/2 z-20 max-[1580px]:top-[132px] flex -translate-x-1/2 flex-col items-center gap-2" style={{ marginLeft: -(insets.right - 16) / 2 }}>
        {closed.map((s) => (
          <div key={s.id} className="pointer-events-auto flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white shadow-lg shadow-emerald-600/20">
            <Droplets size={15} /> Valve {s.upstream_valve} Closed · Saving {fmt(savingFor(s.id))} L/hr
            <button onClick={() => toggleValve(s.id)} className="ml-1 rounded-full bg-white/20 px-2 py-0.5 text-xs hover:bg-white/30">
              Reopen
            </button>
          </div>
        ))}
        {toasts.map((t) => (
          <div key={t.key} className={`glass toast-in pointer-events-auto flex max-w-md items-center gap-2 rounded-xl border-l-4 py-2 pr-2 pl-3 text-sm text-slate-800 ${TOAST_TONE[t.tone]}`} role="status">
            {t.segment && byId.get(t.segment) && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: SEVERITY[byId.get(t.segment)!.severity].color }} aria-hidden />}
            <span>{t.text}</span>
            {t.segment && (
              <button onClick={() => openSegment(t.segment!)} className="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold text-blue-700 hover:bg-blue-50">
                View
              </button>
            )}
            <button onClick={() => setToasts((x) => x.filter((y) => y.key !== t.key))} className="shrink-0 rounded-full p-0.5 text-slate-400 hover:text-slate-700" aria-label="Dismiss">
              <X size={13} />
            </button>
          </div>
        ))}
        {error && <div className="pointer-events-auto rounded-xl bg-red-50 px-4 py-2 text-sm text-red-700 shadow ring-1 ring-red-200">{error}</div>}
      </div>

      <DispatchPanel open={panelOpen} setOpen={setPanelOpen} segments={segments} selectedId={selectedId} crewStatus={crewStatus} onSelect={(id) => openSegment(id)} onDispatch={dispatch} />

      {/* Zoom controls + legend */}
      <div className="fixed left-4 z-20 flex items-end gap-2 transition-all" style={{ bottom: insets.bottom }}>
        <div className="glass flex flex-col overflow-hidden rounded-xl">
          <button onClick={() => mapRef.current?.zoomBy(1.4)} className="p-2 text-slate-600 hover:bg-slate-50" aria-label="Zoom in">
            <Plus size={16} />
          </button>
          <button onClick={() => mapRef.current?.zoomBy(1 / 1.4)} className="border-t border-slate-200 p-2 text-slate-600 hover:bg-slate-50" aria-label="Zoom out">
            <Minus size={16} />
          </button>
          <button onClick={() => mapRef.current?.recenter()} className="border-t border-slate-200 p-2 text-slate-600 hover:bg-slate-50" aria-label="Recenter map">
            <Locate size={16} />
          </button>
        </div>
        {!drawerOpen && (
          <div className="glass rounded-xl px-3 py-2 text-[11px] text-slate-600">
            <div className="mb-1 font-semibold text-slate-800">Water mains</div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1">
              {Object.entries(SEVERITY).map(([key, s]) => (
                <span key={key} className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-4 rounded-full" style={{ background: s.color, opacity: key === 'SENSOR_FAULT' ? 0.8 : 1 }} />
                  <s.Icon size={11} style={{ color: s.color }} /> {s.label}
                </span>
              ))}
            </div>
            <div className="mt-1.5 text-slate-500">Drag to pan · scroll to zoom · click a pipe or valve</div>
          </div>
        )}
      </div>

      {drawerOpen && selected && <SignalDrawer segment={selected} version={version} rightInset={insets.right} onClose={() => setDrawerOpen(false)} />}
      {showModal && <ManualInputModal segments={segments} onClose={() => setShowModal(false)} onSubmitted={refresh} />}
    </div>
  );
}

/** ₹ in Indian short form: ₹2.02 L (lakh) / ₹1.10 Cr (crore). */
const inr = (v: number) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(2)} L` : `₹${fmt(v)}`);

function Metric({ icon, label, value, tone, title }: { icon: React.ReactNode; label: string; value: string; tone: string; title?: string }) {
  return (
    <div className="flex items-center gap-1.5 px-3.5" title={title ?? label}>
      <span className="text-slate-400">{icon}</span>
      <span className="hidden text-xs text-slate-500 min-[1700px]:inline">{label}</span>
      <span className={`text-sm font-bold tabular-nums ${tone}`}>{value}</span>
    </div>
  );
}
