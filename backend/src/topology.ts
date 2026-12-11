/**
 * Directed distribution network:
 *   Reservoir → S1 → J1 → { S2, S4 }
 *               S2 → J2 → { S5 }
 *               S4 → J3 → { S3, S6 }
 * Each segment is fed through its upstream isolation valve (V1..V6).
 */
import type { Evaluation } from './algorithm.js';
import { LEAK_SEVERITIES } from './algorithm.js';
import type { SegmentRow } from './types.js';

export const CHILDREN: Record<string, string[]> = {
  S1: ['S2', 'S4'],
  S2: ['S5'],
  S4: ['S3', 'S6'],
  S3: [],
  S5: [],
  S6: [],
};

export const JUNCTIONS = [
  { id: 'J1', parent: 'S1', children: ['S2', 'S4'] },
  { id: 'J2', parent: 'S2', children: ['S5'] },
  { id: 'J3', parent: 'S4', children: ['S3', 'S6'] },
] as const;

/** Normal metered gap between inlet and outlet meters of a healthy pipe (fraction of inflow). */
export const NORMAL_GAP = 0.006;
/** Tariff used to price Non-Revenue Water (INR per litre ≈ ₹45 per m³). */
export const NRW_INR_PER_LITRE = 0.045;
/** Pumping & treatment energy embedded in each m³ delivered (kWh/m³). */
export const ENERGY_KWH_PER_M3 = 0.65;

export function descendants(id: string): string[] {
  const out: string[] = [];
  const stack = [...(CHILDREN[id] ?? [])];
  while (stack.length) {
    const c = stack.shift()!;
    out.push(c);
    stack.push(...(CHILDREN[c] ?? []));
  }
  return out;
}

/** Customer demand drawn at a junction under baseline conditions (L/s). */
export function expectedOfftake(parent: Pick<SegmentRow, 'baseline_flow'>, children: Pick<SegmentRow, 'baseline_flow'>[]): number {
  return parent.baseline_flow * (1 - NORMAL_GAP) - children.reduce((s, c) => s + c.baseline_flow, 0);
}

type Evaluated = Omit<SegmentRow, 'inspected'> & Evaluation & { isolated?: boolean };

export interface JunctionBalance {
  id: string;
  parent: string;
  children: string[];
  inflowLps: number;
  childInflowLps: number;
  expectedOfftakeLps: number;
  residualLps: number;
  balanced: boolean;
}

/**
 * Junction mass balance: flow leaving the parent pipe minus flow entering the child pipes,
 * compared with the expected customer offtake. A residual near zero means meters agree and
 * any loss is inside a pipe segment, not at the junction.
 */
export function junctionBalances(evals: Evaluated[]): JunctionBalance[] {
  const byId = new Map(evals.map((e) => [e.id, e]));
  return JUNCTIONS.map((j) => {
    const p = byId.get(j.parent)!;
    const kids = j.children.map((c) => byId.get(c)!);
    const inflow = p.smoothed?.flow_out ?? 0;
    const childIn = kids.reduce((s, k) => s + (k.smoothed?.flow_in ?? 0), 0);
    const expected = expectedOfftake(p, kids);
    const residual = inflow - childIn - expected;
    return {
      id: j.id,
      parent: j.parent,
      children: [...j.children],
      inflowLps: round2(inflow),
      childInflowLps: round2(childIn),
      expectedOfftakeLps: round2(expected),
      residualLps: round2(residual),
      balanced: Math.abs(residual) <= Math.max(1.5, 0.02 * inflow),
    };
  });
}

/** Segment ids cut off from supply: every segment whose own or any ancestor's valve is closed. */
export function isolatedSet(segs: Pick<SegmentRow, 'id' | 'valve_open'>[]): Set<string> {
  const out = new Set<string>();
  for (const s of segs) if (!s.valve_open) [s.id, ...descendants(s.id)].forEach((id) => out.add(id));
  return out;
}

export function networkKpis(evals: Evaluated[]) {
  // Water stops leaking from pipes that have been valved off: that loss counts as saved, not lost.
  const totalLossLph = evals.filter((e) => !e.isolated).reduce((s, e) => s + e.estimatedLossLph, 0);
  const waterSavedLph = evals.filter((e) => e.isolated).reduce((s, e) => s + e.estimatedLossLph, 0);
  const litresPerDay = totalLossLph * 24;
  return {
    monitoredSegments: evals.length,
    activeLeakAlerts: evals.filter((e) => LEAK_SEVERITIES.includes(e.severity)).length,
    sensorFaults: evals.filter((e) => e.severity === 'SENSOR_FAULT').length,
    totalLossLph,
    waterSavedLph,
    closedValves: evals.filter((e) => !e.valve_open).map((e) => e.upstream_valve),
    nrwCostInrPerDay: Math.round(litresPerDay * NRW_INR_PER_LITRE),
    wastedEnergyKwhPerDay: round2((litresPerDay / 1000) * ENERGY_KWH_PER_M3),
  };
}

/** Blast-radius preview of closing a segment's upstream valve. */
export function valveIsolation(id: string, evals: Evaluated[]) {
  const byId = new Map(evals.map((e) => [e.id, e]));
  const seg = byId.get(id);
  if (!seg) return null;
  const isolated = [id, ...descendants(id)];
  const lossLph = isolated.reduce((s, sid) => s + (byId.get(sid)?.estimatedLossLph ?? 0), 0);
  return {
    segmentId: id,
    valveToClose: seg.upstream_valve,
    waterSavedLitresPerDay: lossLph * 24,
    nrwSavedInrPerDay: Math.round(lossLph * 24 * NRW_INR_PER_LITRE),
    affectedSegments: isolated.map((sid) => ({ id: sid, name: byId.get(sid)!.name, zone: byId.get(sid)!.zone })),
    stillActiveSegments: evals.filter((e) => !isolated.includes(e.id)).map((e) => ({ id: e.id, name: e.name, zone: e.zone })),
    interruptedSupplyLps: round2(seg.baseline_flow),
    isLeaking: LEAK_SEVERITIES.includes(seg.severity),
    valveOpen: seg.valve_open === 1,
  };
}

const round2 = (x: number) => Math.round(x * 100) / 100;
