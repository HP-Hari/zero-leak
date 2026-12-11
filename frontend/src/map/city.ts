/**
 * City model for the Interactive City Street Map (1400 × 900 logical units).
 * Water mains run under the named avenues; everything else is neighbourhood context.
 */
import type { SegmentEval } from '../types';

export type Pt = [number, number];
export const MAP_W = 1400;
export const MAP_H = 900;

/* ------------------------------------------------------------------ mains */

export const PIPES: Record<string, Pt[]> = {
  S1: [[200, 150], [200, 180], [560, 180]],
  S2: [[560, 180], [1000, 180]],
  S5: [[1000, 180], [1000, 330], [1240, 330]],
  S4: [[560, 180], [560, 520]],
  S3: [[560, 520], [560, 760], [1000, 760]],
  S6: [[560, 520], [1240, 520]],
};

export const STREET_OF: Record<string, string> = {
  S1: 'North Trunk Ave',
  S2: 'East Feeder Rd',
  S3: 'South Loop St',
  S4: 'Central Sub-Main Blvd',
  S5: 'West Connector Ln',
  S6: 'Old Town Cast-Iron Way',
};

export const PARENT: Record<string, string | null> = { S1: null, S2: 'S1', S4: 'S1', S5: 'S2', S3: 'S4', S6: 'S4' };

/* ------------------------------------------------------------------ streets */

export interface Street {
  pts: Pt[];
  width: number;
  name?: string;
}

export const STREETS: Street[] = [
  { pts: [[0, 180], [1400, 180]], width: 38 },
  { pts: [[360, 330], [1400, 330]], width: 26 },
  { pts: [[0, 520], [1400, 520]], width: 38 },
  { pts: [[0, 760], [1400, 760]], width: 32 },
  { pts: [[360, 180], [360, 900]], width: 26, name: 'Elm St' },
  { pts: [[560, 180], [560, 900]], width: 38 },
  { pts: [[780, 0], [780, 900]], width: 26, name: 'Maple St' },
  { pts: [[1000, 0], [1000, 900]], width: 32 },
  { pts: [[1240, 180], [1240, 900]], width: 26, name: 'Harbor St' },
  { pts: [[460, 120], [460, 180]], width: 18 }, // depot access
];

/* ------------------------------------------------------------------ landmarks & blocks */

export const RESERVOIR = { x: 40, y: 34, w: 290, h: 106 };
export const DEPOT = { x: 380, y: 40, w: 160, h: 86, gate: [460, 126] as Pt, exit: [460, 180] as Pt };

export type BlockKind = 'buildings' | 'park' | 'hospital' | 'market';
export interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: BlockKind;
  label?: string;
}

const XS = [0, 360, 560, 780, 1000, 1240, 1400];
const YS = [0, 180, 330, 520, 760, 900];
const SPECIAL: Record<string, { kind: BlockKind; label?: string }> = {
  '0,0': { kind: 'park' }, // reservoir sits here (drawn separately)
  '1,0': { kind: 'park' }, // depot sits here (drawn separately)
  '3,2': { kind: 'park', label: 'Central Park' },
  '1,3': { kind: 'hospital', label: 'District Hospital' },
  '4,3': { kind: 'market', label: 'Old Town Market' },
  '0,4': { kind: 'park', label: 'Riverside Park' },
  '5,1': { kind: 'park', label: 'Harbor Green' },
};

export const BLOCKS: Block[] = (() => {
  const out: Block[] = [];
  for (let i = 0; i < XS.length - 1; i++) {
    for (let j = 0; j < YS.length - 1; j++) {
      const key = `${i},${j}`;
      if (key === '0,0' || key === '1,0') continue;
      const inset = 22;
      const x = XS[i] + (i === 0 ? 14 : inset);
      const y = YS[j] + (j === 0 ? 14 : inset);
      const w = XS[i + 1] - (i === XS.length - 2 ? 14 : inset) - x;
      const h = YS[j + 1] - (j === YS.length - 2 ? 14 : inset) - y;
      const sp = SPECIAL[key];
      out.push({ x, y, w, h, kind: sp?.kind ?? 'buildings', label: sp?.label });
    }
  }
  return out;
})();

export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Building footprints inside each ordinary block. */
export const FOOTPRINTS: { x: number; y: number; w: number; h: number }[] = (() => {
  const rnd = mulberry(11);
  const out: { x: number; y: number; w: number; h: number }[] = [];
  for (const b of BLOCKS) {
    if (b.kind !== 'buildings') continue;
    const rows = b.h > 150 ? 3 : 2;
    const rowH = (b.h - (rows - 1) * 8) / rows;
    for (let r = 0; r < rows; r++) {
      let x = b.x;
      while (x < b.x + b.w - 20) {
        const w = Math.min(b.x + b.w - x, 34 + rnd() * 46);
        if (rnd() > 0.12) out.push({ x: x + 2, y: b.y + r * (rowH + 8) + 2, w: w - 4, h: rowH - 4 - rnd() * 10 });
        x += w + 6;
      }
    }
  }
  return out;
})();

/** Trees: parks are planted densely, avenues get street trees on the verges. */
export const TREES: Pt[] = (() => {
  const rnd = mulberry(23);
  const out: Pt[] = [];
  for (const b of BLOCKS) {
    if (b.kind !== 'park') continue;
    const n = Math.floor((b.w * b.h) / 1800);
    for (let i = 0; i < n; i++) out.push([b.x + 10 + rnd() * (b.w - 20), b.y + 10 + rnd() * (b.h - 20)]);
  }
  for (const pts of Object.values(PIPES)) {
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      const len = Math.hypot(bx - ax, by - ay);
      const nx = -(by - ay) / len;
      const ny = (bx - ax) / len;
      for (let d = 40; d < len - 30; d += 64) {
        const t = d / len;
        const side = (Math.floor(d / 64) % 2 ? 1 : -1) * 25;
        out.push([ax + (bx - ax) * t + nx * side, ay + (by - ay) * t + ny * side]);
      }
    }
  }
  return out;
})();

export const ZONES = [
  { name: 'Zone A', x: 0, y: 0, w: 1400, h: 330, tint: '#e0f2fe', label: [1180, 92] as Pt },
  { name: 'Zone B', x: 0, y: 330, w: 780, h: 570, tint: '#ede9fe', label: [150, 640] as Pt },
  { name: 'Zone C', x: 780, y: 330, w: 620, h: 570, tint: '#ccfbf1', label: [1320, 860] as Pt },
];

/* ------------------------------------------------------------------ geometry helpers */

export function polyLength(pts: Pt[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return len;
}

export function pointAt(pts: Pt[], t: number): { x: number; y: number; angle: number } {
  const total = polyLength(pts);
  let d = Math.max(0, Math.min(1, t)) * total;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const seg = Math.hypot(bx - ax, by - ay);
    if (d <= seg || i === pts.length - 1) {
      const f = seg ? Math.min(1, d / seg) : 0;
      return { x: ax + (bx - ax) * f, y: ay + (by - ay) * f, angle: Math.atan2(by - ay, bx - ax) };
    }
    d -= seg;
  }
  return { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1], angle: 0 };
}

function slice(pts: Pt[], t: number): Pt[] {
  let d = Math.max(0, Math.min(1, t)) * polyLength(pts);
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (d <= seg) {
      const p = pointAt([pts[i - 1], pts[i]], seg ? d / seg : 0);
      out.push([p.x, p.y]);
      return out;
    }
    out.push(pts[i]);
    d -= seg;
  }
  return out;
}

/** Longest leg of a polyline: where badges and street names go. */
export function longestLeg(pts: Pt[]): { a: Pt; b: Pt; mid: Pt; vertical: boolean } {
  let best = 0;
  let bestLen = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (len > bestLen) [best, bestLen] = [i, len];
  }
  const a = pts[best];
  const b = pts[best + 1];
  return { a, b, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], vertical: a[0] === b[0] };
}

export const LEAKING = new Set(['GRADUAL_LEAK', 'CRITICAL_LEAK', 'SUDDEN_BURST']);
export const SPRAYING = new Set(['CRITICAL_LEAK', 'SUDDEN_BURST']);

export function digFraction(s: SegmentEval): number {
  return s.digDistanceMeters !== null ? Math.max(0.05, Math.min(0.95, s.digDistanceMeters / s.length_meters)) : 0.5;
}
export const digPoint = (s: SegmentEval) => pointAt(PIPES[s.id], digFraction(s));
export const valvePoint = (id: string) => pointAt(PIPES[id], 30 / polyLength(PIPES[id]));

/** Street route for a crew truck: depot → North Trunk Ave → each parent main → dig point. */
export function truckRoute(s: SegmentEval): Pt[] {
  const route: Pt[] = [DEPOT.gate, DEPOT.exit];
  const digSlice = slice(PIPES[s.id], digFraction(s));
  if (s.id === 'S1') {
    route.push(digSlice[digSlice.length - 1]);
    return route;
  }
  route.push([560, 180]); // junction J1
  const chain: string[] = [];
  for (let id = PARENT[s.id]; id && id !== 'S1'; id = PARENT[id]) chain.unshift(id);
  for (const id of chain) route.push(...PIPES[id].slice(1));
  route.push(...digSlice.slice(1));
  return route;
}

/** Crew state (client-side animation; dispatch itself is persisted by the API). */
export interface Crew {
  id: string;
  departedAt: number;
  driveMs: number;
  repair: number;
  announced?: boolean;
}

export function crewProgress(c: Crew, now: number): number {
  const t = Math.max(0, Math.min(1, (now - c.departedAt) / c.driveMs));
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

export const fmtDig = (s: SegmentEval) => (s.digDistanceMeters !== null ? `Dig ${s.digDistanceMeters}m from Valve ${s.upstream_valve}` : null);
