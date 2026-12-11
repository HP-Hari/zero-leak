import { Sigma } from 'lucide-react';
import { baseline, SMA_N, T_P, T_Q, T_V, W_P, W_Q, W_V, WAVE_SPEED, type Evaluation, type PipeParams, type Reading } from '../../../shared/physics.ts';
import { LabelBadge } from '../labels';

interface Props {
  ev: Evaluation | null;
  params: PipeParams;
  window: Reading[];
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function Row({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-slate-100 py-2 last:border-0">
      <h3 className="mb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
        {n}. {title}
      </h3>
      <div className="formula space-y-0.5 text-slate-700">{children}</div>
    </section>
  );
}

const V = ({ children }: { children: React.ReactNode }) => <b className="font-semibold text-blue-700">{children}</b>;

export default function MathCard({ ev, params: p, window: win }: Props) {
  const b = baseline(p);
  if (!ev) return <div className="card p-4 text-sm text-slate-500">Waiting for the first sensor sample…</div>;
  const sm = ev.sma;
  const terms = [W_P * (ev.pressureDropPct / T_P), W_Q * (ev.flowMismatchPct / T_Q), W_V * (ev.vibrationRisePct / T_V)];
  const rules: { label: string; test: string; on: boolean }[] = [
    { label: 'SENSOR_FAULT', test: `ΔP>15% ∧ ΔQ<3% ∧ ΔV<15% → ${pct(ev.pressureDropPct)}, ${pct(ev.flowMismatchPct)}, ${pct(ev.vibrationRisePct)}`, on: ev.label === 'SENSOR_FAULT' },
    { label: 'SUDDEN_BURST', test: `S≥70 ∧ ΔS₃≥40 → S=${ev.score}, peak ΔS₃=${ev.episodeJump}`, on: ev.label === 'SUDDEN_BURST' },
    { label: 'CRITICAL_LEAK', test: `S≥70 ∧ ΔS₃<40`, on: ev.label === 'CRITICAL_LEAK' },
    { label: 'GRADUAL_LEAK', test: `35 ≤ S < 70`, on: ev.label === 'GRADUAL_LEAK' },
    { label: 'NORMAL', test: `S < 35`, on: ev.label === 'NORMAL' },
  ];

  return (
    <div className="card flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Sigma size={16} className="text-blue-600" /> Live Math &amp; Physics Engine
        </h2>
        <LabelBadge label={ev.label} />
      </header>
      <div className="flex-1 overflow-auto px-4 py-1">
        <Row n={1} title={`${SMA_N}-point simple moving average`}>
          <div>
            P̄_B = (1/5)·Σ P_B,i = ({win.map((r) => r.pressureB.toFixed(2)).join(' + ')}) / {win.length} = <V>{sm.pressureB.toFixed(3)} bar</V>
          </div>
          <div>
            Q̄_in = <V>{sm.flowIn.toFixed(1)}</V> L/s · Q̄_out = <V>{sm.flowOut.toFixed(1)}</V> L/s · V̄ = <V>{sm.vibration.toFixed(1)}</V> dB
          </div>
        </Row>
        <Row n={2} title="Normalised deviations">
          <div>
            ΔP% = (P_base − P̄)/P_base = ({b.pressureB.toFixed(2)} − {sm.pressureB.toFixed(2)}) / {b.pressureB.toFixed(2)} = <V>{pct(ev.pressureDropPct)}</V>
          </div>
          <div>
            ΔQ% = (Q̄_in − Q̄_out)/Q̄_in = ({sm.flowIn.toFixed(1)} − {sm.flowOut.toFixed(1)}) / {sm.flowIn.toFixed(1)} = <V>{pct(ev.flowMismatchPct)}</V>
          </div>
          <div>
            ΔV% = (V̄ − V_base)/V_base = ({sm.vibration.toFixed(1)} − {b.vibration}) / {b.vibration} = <V>{pct(ev.vibrationRisePct)}</V>
          </div>
        </Row>
        <Row n={3} title="Weighted leak-likelihood score">
          <div>
            S = 100·[0.35·ΔP/0.25 + 0.40·ΔQ/0.20 + 0.25·ΔV/0.60]
          </div>
          <div>
            &nbsp;&nbsp;= 100·[{terms.map((t) => t.toFixed(3)).join(' + ')}] = <V>{ev.score}</V>
            {terms.reduce((a, c) => a + c, 0) > 1 ? ' (capped at 100)' : ''}
          </div>
          <div>
            ΔS₃ = S_t − S_(t−3) = <V>{ev.scoreJump3 >= 0 ? '+' : ''}{ev.scoreJump3}</V> · peak this alert episode = <V>+{ev.episodeJump}</V>
          </div>
        </Row>
        <Row n={4} title="Derivative burst & drift classification">
          {rules.map((r) => (
            <div key={r.label} className={`flex items-center gap-2 rounded px-1 ${r.on ? 'bg-blue-50 font-semibold text-blue-900' : 'text-slate-500'}`}>
              <span className="w-3">{r.on ? '✓' : ''}</span>
              <span className="w-28 shrink-0">{r.label}</span>
              <span className="truncate">{r.test}</span>
            </div>
          ))}
        </Row>
        <Row n={5} title="Acoustic time-of-arrival pinpoint">
          {ev.pinpoint !== null ? (
            <>
              <div>
                Δt = t_B − t_A = <V>{ev.sma.delayMs.toFixed(1)} ms</V> (5-pt average of measured delays)
              </div>
              <div>
                d̂ = (L − v·Δt)/2 = ({p.length} − {WAVE_SPEED}·{(ev.sma.delayMs / 1000).toFixed(4)}) / 2 = <V>{ev.pinpoint.toFixed(1)} m</V>
              </div>
              <div>
                True breach = <b className="text-emerald-700">{p.breachPos.toFixed(0)} m</b> · error <V>{Math.abs(ev.pinpoint - p.breachPos).toFixed(1)} m</V>
              </div>
            </>
          ) : (
            <div className="text-slate-500">No leak noise at the hydrophones: Δt undefined, nothing to pinpoint.</div>
          )}
        </Row>
        <ul className="pb-2 text-xs text-slate-600">
          {ev.reasons.map((r) => (
            <li key={r} className="list-inside list-disc">
              {r}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
