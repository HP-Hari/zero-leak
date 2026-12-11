import type { Forest, Metrics } from '../../shared/forest.ts';

export interface ModelInfo {
  forest: Forest;
  metrics: Metrics;
  classes: string[];
  features: string[];
  seed: number;
  nTrees: number;
  samples: { total: number; train: number; test: number };
  trainMs: number;
  trainedAt: string;
}

export interface SegmentInfo {
  id: string;
  name: string;
  zone: string;
  length: number;
  inletPressure: number;
  inspected: boolean;
}

export interface RunPayload {
  chapter: number | null;
  segmentId: string;
  network: { id: string; score: number; label: string }[];
  params: { length: number; inletPressure: number; breachPos: number; breachSize: number; noise: number; drift: number };
  physics: { label: string; score: number; pinpoint: number | null };
  ml: { label: string; confidence: number };
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, { ...init, headers: { 'Content-Type': 'application/json' } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

export const api = {
  model: () => call<ModelInfo>('/ml/model'),
  retrain: () => call<ModelInfo>('/ml/retrain', { method: 'POST', body: '{}' }),
  saveRun: (r: RunPayload) => call<{ id: number }>('/runs', { method: 'POST', body: JSON.stringify(r) }),
  runs: () => call<unknown[]>('/runs'),
  segments: () => call<SegmentInfo[]>('/segments'),
  inspect: (id: string, inspected?: boolean) =>
    call<{ id: string; inspected: boolean }>(`/segments/${id}/inspect`, { method: 'PATCH', body: JSON.stringify(inspected === undefined ? {} : { inspected }) }),
};
