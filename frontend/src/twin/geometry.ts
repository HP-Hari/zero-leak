/**
 * Shared world geometry for the 2D and 3D digital twins.
 * World units match the original schematic (x 0–760, y 45–375). Pipes run under the roads.
 */
import type { SegmentEval } from '../types';

export type Pt = [number, number];

export const WORLD = { x: 0, y: 45, w: 760, h: 330 };

export const PIPES: Record<string, Pt[]> = {
  S1: [[96, 190], [250, 190]],
  S2: [[250, 190], [250, 95], [440, 95]],
  S4: [[250, 190], [250, 285], [440, 285]],
  S5: [[440, 95], [700, 95]],
  S3: [[440, 285], [470, 225], [700, 225]],
  S6: [[440, 285], [470, 340], [700, 340]],
};

export const PARENT: Record<string, string | null> = { S1: null, S2: 'S1', S4: 'S1', S5: 'S2', S3: 'S4', S6: 'S4' };
export const JUNCTION_POS: Record<string, Pt> = { J1: [250, 190], J2: [440, 95], J3: [440, 285] };
export const RESERVOIR: Pt = [55, 190];
/** Crew yard, connected to the trunk main by a short access road. */
export const DEPOT: Pt = [96, 300];
export const DEPOT_ROAD: Pt[] = [DEPOT, [96, 190]];

export const ZONE_TINT: Record<string, string> = { 'Zone A': '#38bdf8', 'Zone B': '#a78bfa', 'Zone C': '#2dd4bf' };

export function polyLength(pts: Pt[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return len;
}

/** Point and heading (radians) at fraction t ∈ [0,1] of a polyline's length. */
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
  const [x, y] = pts[pts.length - 1];
  return { x, y, angle: 0 };
}

/** Sub-polyline from the start of a pipe to fraction t. */
export function slice(pts: Pt[], t: number): Pt[] {
  const total = polyLength(pts);
  let d = Math.max(0, Math.min(1, t)) * total;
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

/** Fraction along the pipe where the acoustic correlator places the leak (mid-pipe if unknown). */
export function digFraction(s: SegmentEval): number {
  return s.digDistanceMeters !== null ? Math.max(0.04, Math.min(0.96, s.digDistanceMeters / s.length_meters)) : 0.5;
}

export function digPoint(s: SegmentEval): { x: number; y: number; angle: number } {
  return pointAt(PIPES[s.id], digFraction(s));
}

/** Road route a crew truck drives: depot → trunk → every ancestor pipe → target pipe up to the dig point. */
export function truckRoute(s: SegmentEval): Pt[] {
  const chain: string[] = [];
  for (let id: string | null = PARENT[s.id]; id; id = PARENT[id]) chain.unshift(id);
  const route: Pt[] = [...DEPOT_ROAD];
  for (const id of chain) route.push(...PIPES[id].slice(1));
  route.push(...slice(PIPES[s.id], digFraction(s)).slice(1));
  return route;
}

/** Label anchor: middle of the longest leg. */
export function labelAt(pts: Pt[]): Pt {
  let best = 0;
  let bestLen = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (len > bestLen) [best, bestLen] = [i, len];
  }
  return [(pts[best][0] + pts[best + 1][0]) / 2, (pts[best][1] + pts[best + 1][1]) / 2];
}

/** Valve sits a short way inside each pipe from its upstream end. */
export function valvePoint(id: string): { x: number; y: number; angle: number } {
  const pts = PIPES[id];
  return pointAt(pts, 42 / polyLength(pts));
}

/** Deterministic PRNG for scenery. */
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

function distToSegment(px: number, py: number, [ax, ay]: Pt, [bx, by]: Pt) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function distToRoads(x: number, y: number): { d: number; pipe: string } {
  let best = { d: Infinity, pipe: 'S1' };
  for (const [id, pts] of Object.entries(PIPES)) {
    for (let i = 1; i < pts.length; i++) {
      const d = distToSegment(x, y, pts[i - 1], pts[i]);
      if (d < best.d) best = { d, pipe: id };
    }
  }
  const dd = distToSegment(x, y, DEPOT_ROAD[0], DEPOT_ROAD[1]);
  if (dd < best.d) best = { d: dd, pipe: 'S1' };
  return best;
}

export interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
  height: number; // storeys, for 3D and 2D shading
  pipe: string; // nearest pipe → zone tint
}

/** City blocks laid out on a grid, keeping clear of roads, the reservoir and the crew yard. */
export const BLOCKS: Block[] = (() => {
  const rnd = mulberry(7);
  const out: Block[] = [];
  for (let gx = 8; gx < 752; gx += 30) {
    for (let gy = 50; gy < 372; gy += 26) {
      const w = 16 + rnd() * 9;
      const h = 13 + rnd() * 8;
      const cx = gx + w / 2;
      const cy = gy + h / 2;
      const { d, pipe } = distToRoads(cx, cy);
      if (d < 24) continue;
      if (Math.hypot(cx - RESERVOIR[0], cy - RESERVOIR[1]) < 52) continue;
      if (Math.hypot(cx - DEPOT[0], cy - DEPOT[1]) < 30) continue;
      if (rnd() < 0.16) continue; // parks / gaps
      out.push({ x: gx, y: gy, w, h, height: 1 + Math.floor(rnd() * rnd() * 9), pipe });
    }
  }
  return out;
})();

export const LEAKING = new Set(['GRADUAL_LEAK', 'CRITICAL_LEAK', 'SUDDEN_BURST']);

/** Crew state shared by both views. */
export interface Crew {
  id: string;
  /** performance.now() when the truck left the depot. */
  departedAt: number;
  driveMs: number;
  /** 0–1 repair progress once on site. */
  repair: number;
  /** Arrival already announced in the event log. */
  announced?: boolean;
}

export function crewProgress(c: Crew, now: number): number {
  const t = Math.max(0, Math.min(1, (now - c.departedAt) / c.driveMs));
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; // ease in-out
}
