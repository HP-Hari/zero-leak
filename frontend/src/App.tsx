import { BookOpen, Droplets, FlaskConical, Loader2, Pause, Play, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, type ModelInfo } from './api';
import ControlBar from './lab/ControlBar';
import PipeCanvas from './lab/PipeCanvas';
import { CHAPTERS, useLab } from './lab/useLab';
import MathCard from './panels/MathCard';
import MlCard from './panels/MlCard';

export default function App() {
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [training, setTraining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const lab = useLab(model);

  useEffect(() => {
    api
      .model()
      .then(setModel)
      .catch((e) => setError(`Cannot reach the Zero Leak Lab API (${e.message}). Start it with "npm run dev".`));
    api
      .runs()
      .then((r) => setSavedCount(r.length))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const retrain = useCallback(async () => {
    setTraining(true);
    try {
      const m = await api.retrain();
      setModel(m);
      setToast(`Retrained on ${m.samples.total.toLocaleString()} fresh samples (seed ${m.seed}): ${(m.metrics.accuracy * 100).toFixed(1)}% test accuracy`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setTraining(false);
    }
  }, []);

  const saveRun = useCallback(async () => {
    if (!lab.ev || !lab.ml) return;
    try {
      const r = await api.saveRun({
        chapter: lab.chapter,
        params: lab.params,
        physics: { label: lab.ev.label, score: lab.ev.score, pinpoint: lab.ev.pinpoint },
        ml: { label: lab.ml.label, confidence: Math.min(1, Math.max(...lab.ml.probabilities)) }, // averaging 25 trees can round to 1.0000000000000002
      });
      setSavedCount((c) => c + 1);
      setToast(`Run #${r.id} saved`);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [lab.ev, lab.ml, lab.chapter, lab.params]);

  const chapter = CHAPTERS.find((c) => c.n === lab.chapter);

  return (
    <div className="flex h-screen min-h-[820px] flex-col gap-3 p-3">
      {/* Header */}
      <header className="card flex flex-wrap items-center gap-3 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
            <Droplets size={19} />
          </span>
          <div>
            <h1 className="text-base leading-tight font-bold tracking-tight">Zero Leak Lab</h1>
            <p className="text-[11px] leading-tight text-slate-500">Pipeline leak physics &amp; machine learning</p>
          </div>
        </div>
        <button
          onClick={() => lab.setPlaying(!lab.playing)}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold ${lab.playing ? 'bg-slate-900 text-white hover:bg-slate-700' : 'bg-emerald-600 text-white hover:bg-emerald-500'}`}
        >
          {lab.playing ? <Pause size={14} /> : <Play size={14} />} {lab.playing ? 'Pause' : 'Play'}
        </button>

        <nav className="flex flex-1 flex-wrap items-center justify-center gap-1.5" aria-label="Storyboard chapters">
          {CHAPTERS.map((c) => (
            <button
              key={c.n}
              onClick={() => lab.startChapter(c.n)}
              aria-current={lab.chapter === c.n ? 'step' : undefined}
              className={`inline-flex items-center gap-2 rounded-full py-1.5 pr-3.5 pl-1.5 text-xs font-semibold ring-1 transition ${lab.chapter === c.n ? 'bg-blue-600 text-white ring-blue-600 shadow-sm' : 'bg-white text-slate-700 ring-slate-200 hover:ring-blue-300'}`}
            >
              <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${lab.chapter === c.n ? 'bg-white text-blue-700' : 'bg-slate-100 text-slate-600'}`}>{c.n}</span>
              {c.title}
            </button>
          ))}
          {lab.chapter === null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
              <FlaskConical size={13} /> Sandbox
            </span>
          )}
        </nav>

        <button onClick={retrain} disabled={training} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-violet-500 disabled:opacity-60">
          {training ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Retrain ML Model
          <span className="rounded-md bg-white/20 px-1.5 py-0.5 tabular-nums">{model ? `RF Model · ${(model.metrics.accuracy * 100).toFixed(1)}% Acc` : '…'}</span>
        </button>
      </header>

      {/* Story caption */}
      <div className="flex items-start gap-2 px-1 text-sm text-slate-600">
        <BookOpen size={16} className="mt-0.5 shrink-0 text-blue-600" />
        {chapter ? (
          <p>
            <b className="text-slate-900">
              Chapter {chapter.n} · {chapter.title}.
            </b>{' '}
            {chapter.blurb}
          </p>
        ) : (
          <p>
            <b className="text-slate-900">Sandbox.</b> Click anywhere on the pipe to move the breach, drag the sliders, or inject sensor drift. The formula engine and the Random Forest re-evaluate every 250 ms.
          </p>
        )}
      </div>

      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</div>}

      {/* Main stage */}
      <main className="flex min-h-[340px] flex-[58] flex-col gap-2">
        <div className="min-h-0 flex-1">
          <PipeCanvas params={lab.params} reading={lab.reading} ev={lab.ev} playing={lab.playing} resetToken={lab.resetToken} onPlace={lab.placeBreach} />
        </div>
        <ControlBar params={lab.params} playing={lab.playing} onChange={lab.updateParams} onStep={lab.step} onSave={saveRun} savedCount={savedCount} />
      </main>

      {/* Bottom workspace */}
      <section className="grid min-h-[300px] flex-[42] grid-cols-1 gap-3 lg:grid-cols-2">
        <MathCard ev={lab.ev} params={lab.params} window={lab.window} />
        <MlCard model={model} ml={lab.ml} ev={lab.ev} series={lab.series} />
      </section>

      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-slate-900 px-4 py-2 text-sm text-white shadow-xl" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
