import type { ChartReading, Isolation, ManualReading, NetworkInfo, SegmentEval } from './types';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`);
  return body as T;
}

export type SimAction = 'gradual-leak' | 'sudden-burst' | 'sensor-fault' | 'normal' | 'tick' | 'reset';

export const api = {
  segments: () => call<SegmentEval[]>('/segments'),
  network: () => call<NetworkInfo>('/network'),
  readings: (id: string, limit = 120) => call<{ segment: SegmentEval; readings: ChartReading[] }>(`/segments/${id}/readings?limit=${limit}`),
  tick: (steps: number) => call<{ segments: SegmentEval[]; network: NetworkInfo }>(`/simulate/tick?steps=${steps}`, { method: 'POST' }),
  startScenario: (id: string, scenario: 'normal' | 'gradual' | 'burst' | 'sensor_fault') =>
    call<SegmentEval>(`/segments/${id}/scenario`, { method: 'POST', body: JSON.stringify({ scenario }) }),
  repair: (id: string) => call<SegmentEval>(`/segments/${id}/repair`, { method: 'POST' }),
  isolation: (id: string) => call<Isolation>(`/segments/${id}/isolation`),
  toggleInspect: (id: string) => call<SegmentEval>(`/segments/${id}/inspect`, { method: 'PATCH' }),
  setValve: (id: string, open?: boolean) =>
    call<{ segment: SegmentEval; kpis: NetworkInfo['kpis'] }>(`/segments/${id}/valve`, { method: 'PATCH', body: JSON.stringify(open === undefined ? {} : { open }) }),
  simulate: (action: SimAction) => call<{ segments: SegmentEval[]; network: NetworkInfo }>(`/simulate/${action}`, { method: 'POST' }),
  addReading: (r: ManualReading) => call<SegmentEval>('/readings', { method: 'POST', body: JSON.stringify(r) }),
};
