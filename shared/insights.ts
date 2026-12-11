/**
 * Plain-language results for the UI: what the signals show, what the model means, what to do.
 * No formulas — only outcomes.
 */
import type { Evaluation, MlClass, PipeParams } from './physics';

export interface Signal {
  text: string;
  tone: 'bad' | 'warn' | 'info';
}

/** The signals behind an alert, as short chips. */
export function signalChips(ev: Evaluation | null): Signal[] {
  if (!ev) return [];
  const out: Signal[] = [];
  const lossLps = ev.sma.flowIn - ev.sma.flowOut;
  if (ev.label === 'SENSOR_FAULT') out.push({ text: 'Sensor drift suspected', tone: 'info' });
  if (ev.pressureDropPct >= 0.05) out.push({ text: `Pressure ↓ ${(ev.pressureDropPct * 100).toFixed(1)}%`, tone: ev.pressureDropPct >= 0.15 ? 'bad' : 'warn' });
  if (ev.flowMismatchPct >= 0.03) out.push({ text: `Flow loss ${lossLps.toFixed(1)} L/s`, tone: ev.flowMismatchPct >= 0.12 ? 'bad' : 'warn' });
  if (ev.vibrationRisePct >= 0.15) out.push({ text: `Vibration ↑ ${(ev.vibrationRisePct * 100).toFixed(0)}%`, tone: ev.vibrationRisePct >= 0.6 ? 'bad' : 'warn' });
  if (ev.label === 'SUDDEN_BURST') out.push({ text: 'Sudden jump', tone: 'bad' });
  if (ev.label === 'SENSOR_FAULT') out.push({ text: 'Flow & noise normal', tone: 'info' });
  return out;
}

export function leakLocation(ev: Evaluation | null): number | null {
  return ev?.pinpoint ?? null;
}

const ACTION: Record<MlClass, string> = {
  NORMAL: 'No action needed',
  GRADUAL_LEAK: 'Schedule an inspection',
  SUDDEN_BURST: 'Dispatch a crew now',
  SENSOR_FAULT: 'Recalibrate the pressure sensor (no digging)',
};

/** Recommended field action for an ML verdict, with the dig location when there is one. */
export function recommendedAction(ml: MlClass, ev: Evaluation | null): string {
  const loc = leakLocation(ev);
  if ((ml === 'GRADUAL_LEAK' || ml === 'SUDDEN_BURST') && loc !== null) return `${ACTION[ml]}: dig ≈ ${Math.round(loc)} m from sensor A`;
  return ACTION[ml];
}

/** One sentence describing what the model is seeing. */
export function explain(ml: MlClass, _ev: Evaluation | null, _p?: PipeParams): string {
  switch (ml) {
    case 'NORMAL':
      return 'Pressure, flow and pipe noise all look like a healthy main.';
    case 'GRADUAL_LEAK':
      return 'Pressure is easing down, some water is going missing between the two meters, and the pipe is getting noisier, all slowly. This is a developing leak.';
    case 'SUDDEN_BURST':
      return 'Pressure collapsed within about a second, with heavy water loss and loud pipe noise. This is a burst.';
    case 'SENSOR_FAULT':
      return 'Only the pressure gauge dropped; flow and pipe noise are normal. The sensor is faulty, not the pipe.';
  }
}

export const LABEL_TEXT: Record<string, string> = {
  NORMAL: 'Normal',
  GRADUAL_LEAK: 'Gradual leak',
  CRITICAL_LEAK: 'Critical leak',
  SUDDEN_BURST: 'Sudden burst',
  SENSOR_FAULT: 'Sensor fault',
};

/** Friendly names for the model's six inputs (used in the model-quality view). */
export const FEATURE_LABEL: Record<string, string> = {
  pressureDropPct: 'Pressure drop',
  flowMismatchPct: 'Flow loss',
  vibrationRisePct: 'Vibration rise',
  scoreJump3: 'Sudden jump',
  signalVariance: 'Pressure fluctuation',
  acousticDelayMs: 'Leak-noise timing',
};
