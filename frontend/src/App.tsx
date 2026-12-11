import { BookOpen, Droplets, FlaskConical, Loader2, Pause, Play, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { LABEL_TEXT } from '../../shared/insights.ts';
import { api, type ModelInfo } from './api';
import ControlBar from './lab/ControlBar';
import NetworkCanvas from './lab/NetworkCanvas';
import { SCENARIOS, useNetwork } from './lab/useNetwork';
import { BAR_COLOR } from './labels';
import DiagnosisCard from './panels/DiagnosisCard';
import InspectionQueue from './panels/InspectionQueue';
import ModelQuality from './panels/ModelQuality';
import SignalsReplay from './panels/SignalsReplay';

export default function App() {
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [training, setTraining] = useState(false);
  const [showQuality, setShowQuality] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const [inspected, setInspected] = useState<Record<string, boolean>>({});
  const net = useNetwork(model);
  const seg = net.selected;
  const v = net.verdicts[seg.meta.id];

  useEffect(() => {
    api
      .model()
      .then(setModel)
      .catch((e) => setError(`Cannot reach the Zero Leak API (${e.message}). Start it with "npm run dev".`));
    api
      .runs()
      .then((r) => setSavedCount(r.length))
      .catch(() => {});
    api
      .segments()
      .then((list) => setInspected(Object.fromEntries(list.map((s) => [s.id, s.inspected]))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const retrain = useCallback(async () => {
    setTraining(true);
    try {
      const m = await api.retrain();
      setModel(m);
      setToast(`Model retrained on fresh data: ${(m.metrics.accuracy * 100).toFixed(1)}% accurate on unseen cases`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setTraining(false);
    }
  }, []);

  const inspect = useCallback(async (id: string) => {
    try {
      const r = await api.inspect(id);
      setInspected((m) => ({ ...m, [id]: r.inspected }));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  // When a segment is back to normal, its inspection is done: clear the flag so a new incident needs a fresh one.
  useEffect(() => {
    for (const [id, verdict] of Object.entries(net.verdicts)) {
      if (verdict.label === 'NORMAL' && inspected[id]) {
        setInspected((m) => ({ ...m, [id]: false }));
        api.inspect(id, false).catch(() => {});
      }
    }
  }, [net.verdicts, inspected]);

  const saveRun = useCallback(async () => {
    if (!seg.ev || !v) return;
    try {
      const r = await api.saveRun({
        chapter: null,
        segmentId: seg.meta.id,
        params: seg.params,
        physics: { label: seg.ev.label, score: seg.ev.score, pinpoint: seg.ev.pinpoint },
        ml: { label: v.label, confidence: v.confidence },
        network: net.segments.filter((s) => s.ev).map((s) => ({ id: s.meta.id, score: s.ev!.score, label: s.ev!.label })),
      });
      setSavedCount((c) => c + 1);
      setToast(`Snapshot #${r.id} saved`);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [seg, v, net.segments]);

  const sc = SCENARIOS.find((s) => s.id === net.scenario);

  return (
    <div className="mx-auto flex min-h-screen max-w-[1680px] flex-col gap-3 p-3">
      {/* Header */}
      <header className="card flex flex-wrap items-center gap-3 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
            <Droplets size={19} />
          </span>
          <div>
            <h1 className="text-base leading-tight font-bold tracking-tight">Zero Leak</h1>
            <p className="text-[11px] leading-tight text-slate-500">Pipeline leak monitoring · acoustic &amp; flow signals · ML</p>
          </div>
        </div>
        <button
          onClick={() => net.setPlaying(!net.playing)}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold ${net.playing ? 'bg-slate-900 text-white hover:bg-slate-700' : 'bg-emerald-600 text-white hover:bg-emerald-500'}`}
        >
          {net.playing ? <Pause size={14} /> : <Play size={14} />} {net.playing ? 'Pause' : 'Play'}
        </button>
        <nav className="flex flex-1 flex-wrap items-center justify-center gap-1.5" aria-label="Demo scenarios">
          <span className="mr-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Demo</span>
          {SCENARIOS.map((s) => (
            <button
              key={s.id}
              onClick={() => net.runScenario(s.id)}
              aria-pressed={net.scenario === s.id}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ring-1 transition ${net.scenario === s.id ? 'bg-blue-600 text-white ring-blue-600 shadow-sm' : 'bg-white text-slate-700 ring-slate-200 hover:ring-blue-300'}`}
            >
              {s.title}
            </button>
          ))}
        </nav>
        <button onClick={() => model && setShowQuality(true)} className="rounded-lg px-3 py-2 text-xs font-semibold text-violet-700 ring-1 ring-violet-200 hover:bg-violet-50" title="How accurate is the model?">
          {model ? `RF Model · ${(model.metrics.accuracy * 100).toFixed(1)}% accurate` : 'Loading model…'}
        </button>
        <button onClick={retrain} disabled={training} className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-violet-500 disabled:opacity-60">
          {training ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Retrain ML Model
        </button>
      </header>

      <div className="flex items-start gap-2 px-1 text-sm text-slate-600">
        <BookOpen size={16} className="mt-0.5 shrink-0 text-blue-600" />
        {sc ? (
          <p>
            <b className="text-slate-900">{sc.title}.</b> {sc.caption}
          </p>
        ) : (
          <p>
            <b className="text-slate-900">
              <FlaskConical size={14} className="mr-1 inline" />
              Sandbox on {seg.meta.id}.
            </b>{' '}
            Click the pipe to move the breach or use the sliders. The model re-checks all six segments every 250 ms.
          </p>
        )}
      </div>

      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</div>}

      {/* Row 1: the connected network (all six full-size pipes) + ranked queue */}
      <section className="grid gap-3 xl:grid-cols-12">
        <div className="card p-3 xl:col-span-8">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <h2 className="text-sm font-semibold text-slate-900">Network · pump → distribution header → 3 zone mains (6 segments)</h2>
            <span className="text-[11px] text-slate-500">Click a segment to select it · click the selected segment again to place a breach</span>
          </div>
          <NetworkCanvas
            segments={net.segments}
            verdicts={net.verdicts}
            selectedId={net.selectedId}
            playing={net.playing}
            resetToken={net.resetToken}
            onSelect={net.select}
            onPlace={(_id, m) => net.placeBreach(m)}
          />
        </div>
        <div className="h-[560px] xl:col-span-4 xl:h-auto">
          <InspectionQueue segments={net.segments} verdicts={net.verdicts} selectedId={net.selectedId} inspected={inspected} onSelect={net.select} onInspect={inspect} />
        </div>
      </section>

      {/* Controls for the selected segment */}
      <section className="flex flex-col gap-1">
        <div className="px-1 text-xs font-semibold text-slate-600">
          Controls for {seg.meta.id} {seg.meta.name} ({seg.meta.zone})
        </div>
        <ControlBar params={seg.params} playing={net.playing} onChange={net.updateSelected} onStep={net.step} onSave={saveRun} onRepair={net.repairSelected} savedCount={savedCount} />
      </section>

      {/* Row 3: ML diagnosis + signals replay */}
      <section className="grid gap-3 lg:grid-cols-2">
        <div className="min-h-[420px]">
          <DiagnosisCard seg={seg} v={v} />
        </div>
        <div className="min-h-[420px]">
          <SignalsReplay seg={seg} />
        </div>
      </section>

      {/* New-alert toasts */}
      <div className="pointer-events-none fixed right-4 bottom-4 z-40 flex w-80 flex-col-reverse gap-2">
        {net.alerts.map((a) => (
          <button
            key={a.key}
            onClick={() => net.select(a.id)}
            className="pointer-events-auto rounded-xl bg-white px-3 py-2 text-left text-sm shadow-lg ring-1 ring-slate-200"
            style={{ borderLeft: `4px solid ${BAR_COLOR[a.label]}` }}
          >
            <div className="font-semibold text-slate-900">
              {a.id} {a.name}
            </div>
            <div className="text-slate-600">
              ML says <b>{LABEL_TEXT[a.label]}</b> ({Math.round(a.confidence * 100)}% sure)
            </div>
          </button>
        ))}
      </div>
      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-slate-900 px-4 py-2 text-sm text-white shadow-xl" role="status">
          {toast}
        </div>
      )}
      {showQuality && model && <ModelQuality model={model} onClose={() => setShowQuality(false)} />}
    </div>
  );
}
