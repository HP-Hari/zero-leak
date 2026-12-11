import { CheckCircle2, ChevronLeft, ChevronRight, RotateCw, Timer, X, XCircle } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fmt } from '../severity';
import type { NetworkInfo, SegmentEval } from '../types';

/** Step ids: 0 = intro, 1–4 = the walkthrough, 5 = post-reload verification. */
export type TourStep = 0 | 1 | 2 | 3 | 4 | 5;

export interface TourActions {
  reset: () => Promise<void>;
  select: (id: string) => void;
  replay: (id: string) => Promise<void>;
  setValve: (id: string, open: boolean) => Promise<void>;
  ensureInspected: (id: string) => Promise<void>;
}

interface Props {
  step: TourStep;
  setStep: (s: TourStep | null) => void;
  segments: SegmentEval[];
  network: NetworkInfo | null;
  actions: TourActions;
}

interface StepDef {
  target: string | null;
  title: string;
  body: (seg: Map<string, SegmentEval>, net: NetworkInfo | null) => React.ReactNode;
  enter?: (a: TourActions) => Promise<void> | void;
}

const STEPS: Record<TourStep, StepDef> = {
  0: {
    target: null,
    title: '3-Minute Judge Walkthrough',
    body: () => (
      <>
        Four stops: a burst located by acoustics, a gradual leak replayed over time, a valve isolation, and proof that state
        survives a reload. Starting <b>resets the demo to the seeded baseline</b>.
      </>
    ),
  },
  1: {
    target: '[data-tour="queue-S6"]',
    title: '1. Inspecting S6 Sudden Burst & Acoustic Pinpoint',
    enter: (a) => a.select('S6'),
    body: (m) => {
      const s = m.get('S6');
      if (!s) return null;
      return (
        <>
          <b>S6 Old Town Cast-Iron Line</b> jumped to score <b>{s.leakScore}</b> within three 5-minute readings, so it is
          classed as a <b className="text-red-300">sudden burst</b> and ranked #1. The signals behind the alert:
          <ul className="mt-1 list-disc pl-4 text-slate-300">
            {s.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <div className="mt-1">
            Acoustic cross-correlation puts the leak at <b className="text-sky-300">{s.digHint ?? 'n/a'}</b>, so the crew digs one
            hole instead of opening up {s.length_meters} m of street.
          </div>
        </>
      );
    },
  },
  2: {
    target: '[data-tour="chart"]',
    title: '2. Replaying S4 Gradual Leak Curve',
    enter: (a) => a.replay('S4'),
    body: (m) => {
      const s = m.get('S4');
      if (!s) return null;
      return (
        <>
          <b>S4 Central Sub-Main</b> has been creeping for over an hour: pressure sliding, the in/out flow gap widening,
          vibration rising. The 5-point moving average filters out sensor noise. The score is <b>{s.leakScore}</b>
          {s.hoursToCritical !== null && (
            <>
              , with an estimated <b className="text-amber-300">{s.hoursToCritical} hrs to critical</b>
            </>
          )}
          . A slow ramp like this is a <b className="text-amber-300">gradual leak</b>, not a burst.
        </>
      );
    },
  },
  3: {
    target: '[data-tour="map"]',
    title: '3. Isolating Valve V6',
    enter: (a) => a.setValve('S6', false),
    body: (m, net) => {
      const others = [...m.values()].filter((s) => !s.isolated).length;
      return (
        <>
          V6 is now <b className="text-red-300">CLOSED</b>. The flow animation in S6 stops, the pipe dims, and the banner shows{' '}
          <b className="text-emerald-300">{fmt(net?.kpis.waterSavedLph ?? 0)} L/hr</b> of water saved. Only S6 is cut off;
          the other {others} segments stay in supply. Click any valve on the map to try other isolations yourself.
        </>
      );
    },
  },
  4: {
    target: '[data-tour="queue-S6"]',
    title: '4. Verifying SQLite Persistence',
    enter: (a) => a.ensureInspected('S6'),
    body: () => (
      <>
        A crew has been dispatched to S6 (<b>Inspected ✓</b>) and V6 is closed. Both are stored in <code>zeroleak.db</code>,
        not in browser memory. Press <b>Reload &amp; verify</b>: the page fully reloads and reads everything back from the
        database.
      </>
    ),
  },
  5: {
    target: '[data-tour="queue-S6"]',
    title: 'Persistence verified',
    body: (m) => {
      const s = m.get('S6');
      const ok = !!s && s.inspected && !s.valveOpen;
      const Row = ({ pass, children }: { pass: boolean; children: React.ReactNode }) => (
        <li className="flex items-center gap-1.5">
          {pass ? <CheckCircle2 size={14} className="text-emerald-400" /> : <XCircle size={14} className="text-red-400" />}
          {children}
        </li>
      );
      return (
        <>
          After a full page reload, the state came back from SQLite:
          <ul className="mt-1 space-y-0.5">
            <Row pass={!!s?.inspected}>S6 crew status: {s?.inspected ? 'Inspected ✓' : 'not dispatched'}</Row>
            <Row pass={!!s && !s.valveOpen}>Valve V6: {s && !s.valveOpen ? 'CLOSED' : 'open'}</Row>
          </ul>
          <div className="mt-1">{ok ? 'Walkthrough complete.' : 'Something did not persist. Check that the API is running.'}</div>
        </>
      );
    },
  },
};

const CARD_W = 380;

export default function DemoTour({ step, setStep, segments, network, actions }: Props) {
  const def = STEPS[step];
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [busy, setBusy] = useState(false);
  const [startedAt] = useState(() => Number(sessionStorage.getItem('zl-tour-start')) || Date.now());
  const [now, setNow] = useState(Date.now());
  const entered = useRef<TourStep | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(320);
  useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight);
  });
  const byId = new Map(segments.map((s) => [s.id, s]));

  useEffect(() => {
    sessionStorage.setItem('zl-tour-start', String(startedAt));
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);

  // Run the step's action once when the step is entered.
  useEffect(() => {
    if (entered.current === step) return;
    entered.current = step;
    const run = def.enter?.(actions);
    if (run instanceof Promise) {
      setBusy(true);
      run.finally(() => setBusy(false));
    }
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  // Scroll the target into view, then keep the spotlight glued to it.
  useLayoutEffect(() => {
    if (!def.target) {
      setRect(null);
      return;
    }
    // Bring the target into view: centred if it fits, otherwise its top just below the viewport edge.
    // Repeated once because step actions (data refresh) can shift the layout.
    const scrollToTarget = () => {
      const el = document.querySelector(def.target!);
      if (!el) return;
      const r = el.getBoundingClientRect();
      const top = window.scrollY + r.top - (r.height < window.innerHeight - 40 ? (window.innerHeight - r.height) / 2 : 24);
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    };
    scrollToTarget();
    const again = setTimeout(scrollToTarget, 450);
    const measure = () => {
      const el = document.querySelector(def.target!);
      setRect(el ? el.getBoundingClientRect() : null);
    };
    measure();
    const t = setInterval(measure, 120);
    window.addEventListener('resize', measure);
    return () => {
      clearTimeout(again);
      clearInterval(t);
      window.removeEventListener('resize', measure);
    };
  }, [def.target]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const finish = () => {
    sessionStorage.removeItem('zl-tour-start');
    const url = new URL(window.location.href);
    url.searchParams.delete('tour');
    window.history.replaceState(null, '', url);
    setStep(null);
  };

  const start = async () => {
    setBusy(true);
    sessionStorage.setItem('zl-tour-start', String(Date.now()));
    await actions.reset();
    setBusy(false);
    setStep(1);
  };

  const reloadAndVerify = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('tour', 'verify');
    window.location.href = url.toString();
  };

  // Callout placement: below → right → left → above the target, using the card's measured height; else centred.
  const pad = 8;
  const gap = 14;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clampTop = (t: number) => Math.min(Math.max(12, t), Math.max(12, vh - cardH - 12));
  let cardStyle: React.CSSProperties = { left: (vw - CARD_W) / 2, top: clampTop((vh - cardH) / 2) };
  if (rect) {
    const centredLeft = Math.min(Math.max(12, rect.left + rect.width / 2 - CARD_W / 2), vw - CARD_W - 12);
    if (rect.bottom + pad + gap + cardH < vh - 12) cardStyle = { left: centredLeft, top: rect.bottom + pad + gap };
    else if (vw - rect.right - pad - gap >= CARD_W + 12) cardStyle = { left: rect.right + pad + gap, top: clampTop(rect.top) };
    else if (rect.left - pad - gap >= CARD_W + 12) cardStyle = { left: rect.left - pad - gap - CARD_W, top: clampTop(rect.top) };
    else if (rect.top - pad - gap - cardH > 12) cardStyle = { left: centredLeft, top: rect.top - pad - gap - cardH };
    else cardStyle = { left: vw - CARD_W - 16, top: clampTop(vh - cardH - 16) };
  }

  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  const numbered = step >= 1 && step <= 4;

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]" aria-live="polite">
      {/* Spotlight (its huge box-shadow dims everything else) or a plain dim layer */}
      {rect ? (
        <div
          className="tour-spot pointer-events-none fixed rounded-xl transition-all duration-300"
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
        />
      ) : (
        <div className="pointer-events-auto fixed inset-0 bg-slate-950/60" />
      )}
      {/* Let clicks through to the highlighted element (e.g. valves on the map) but block the rest */}
      {rect && (
        <>
          <div className="pointer-events-auto fixed inset-x-0 top-0" style={{ height: Math.max(0, rect.top - pad) }} />
          <div className="pointer-events-auto fixed inset-x-0 bottom-0" style={{ top: rect.bottom + pad }} />
          <div className="pointer-events-auto fixed left-0" style={{ top: rect.top - pad, height: rect.height + pad * 2, width: Math.max(0, rect.left - pad) }} />
          <div className="pointer-events-auto fixed right-0" style={{ top: rect.top - pad, height: rect.height + pad * 2, left: rect.right + pad }} />
        </>
      )}

      <div
        ref={cardRef}
        className="card pointer-events-auto fixed max-h-[80vh] overflow-auto border-sky-500/60 p-4 text-sm shadow-2xl"
        style={{ ...cardStyle, width: CARD_W }}
        role="dialog"
        aria-label={def.title}
      >
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>{numbered ? `Step ${step} of 4` : step === 0 ? 'Demo Tour' : 'Demo Tour · after reload'}</span>
          <span className="inline-flex items-center gap-2">
            {step !== 0 && (
              <span className={`inline-flex items-center gap-1 tabular-nums ${elapsed > 180 ? 'text-amber-300' : ''}`}>
                <Timer size={12} /> {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')} / 3:00
              </span>
            )}
            <button onClick={finish} className="text-slate-400 hover:text-slate-100" aria-label="Close tour">
              <X size={15} />
            </button>
          </span>
        </div>
        <h3 className="mt-1 text-base font-semibold text-slate-50">{def.title}</h3>
        <div className="mt-1.5 leading-relaxed text-slate-300">{def.body(byId, network)}</div>
        {numbered && (
          <div className="mt-3 flex gap-1" aria-hidden>
            {[1, 2, 3, 4].map((i) => (
              <span key={i} className={`h-1 flex-1 rounded-full ${i <= step ? 'bg-sky-500' : 'bg-slate-600'}`} />
            ))}
          </div>
        )}
        <div className="mt-3 flex items-center justify-between gap-2">
          {numbered && step > 1 ? (
            <button onClick={() => setStep((step - 1) as TourStep)} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-100">
              <ChevronLeft size={14} /> Back
            </button>
          ) : (
            <span />
          )}
          {step === 0 && (
            <button disabled={busy} onClick={start} className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50">
              {busy ? 'Resetting…' : 'Start tour'}
            </button>
          )}
          {step >= 1 && step <= 3 && (
            <button
              disabled={busy}
              onClick={() => setStep((step + 1) as TourStep)}
              className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              Next <ChevronRight size={14} />
            </button>
          )}
          {step === 4 && (
            <button
              disabled={busy}
              onClick={reloadAndVerify}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <RotateCw size={13} /> Reload &amp; verify
            </button>
          )}
          {step === 5 && (
            <button onClick={finish} className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500">
              Finish
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
