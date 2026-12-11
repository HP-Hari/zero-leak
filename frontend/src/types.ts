export type Severity = 'NORMAL' | 'GRADUAL_LEAK' | 'CRITICAL_LEAK' | 'SUDDEN_BURST' | 'SENSOR_FAULT';

export interface Smoothed {
  pressure: number;
  flow_in: number;
  flow_out: number;
  vibration: number;
  acoustic_delay_ms: number;
}

export interface Reading {
  id: number;
  segment_id: string;
  timestamp: string;
  pressure: number;
  flow_in: number;
  flow_out: number;
  vibration: number;
  acoustic_delay_ms: number;
}

export interface SegmentEval {
  id: string;
  name: string;
  zone: string;
  length_meters: number;
  baseline_pressure: number;
  baseline_flow: number;
  baseline_vibration: number;
  inspected: boolean;
  upstream_valve: string;
  parent_id: string | null;
  scenario: string;
  valveOpen: boolean;
  isolated: boolean;
  latestRaw: Reading | null;
  smoothed: Smoothed | null;
  features: { pressureDropPct: number; flowMismatchPct: number; vibrationRisePct: number };
  leakScore: number;
  severity: Severity;
  reasons: string[];
  estimatedLossLph: number;
  digDistanceMeters: number | null;
  digHint: string | null;
  hoursToCritical: number | null;
  scoreHistory: number[];
}

export interface ChartReading extends Reading {
  flow_mismatch: number;
  sma_pressure: number;
  sma_flow_mismatch: number;
  sma_vibration: number;
  leak_score: number;
}

export interface Junction {
  id: string;
  parent: string;
  children: string[];
  inflowLps: number;
  childInflowLps: number;
  expectedOfftakeLps: number;
  residualLps: number;
  balanced: boolean;
}

export interface NetworkInfo {
  kpis: {
    monitoredSegments: number;
    activeLeakAlerts: number;
    sensorFaults: number;
    totalLossLph: number;
    waterSavedLph: number;
    closedValves: string[];
    nrwCostInrPerDay: number;
    wastedEnergyKwhPerDay: number;
  };
  junctions: Junction[];
}

export interface Isolation {
  segmentId: string;
  valveToClose: string;
  waterSavedLitresPerDay: number;
  nrwSavedInrPerDay: number;
  affectedSegments: { id: string; name: string; zone: string }[];
  stillActiveSegments: { id: string; name: string; zone: string }[];
  interruptedSupplyLps: number;
  isLeaking: boolean;
  valveOpen: boolean;
}

export interface ManualReading {
  segment_id: string;
  pressure: number;
  flow_in: number;
  flow_out: number;
  vibration: number;
  acoustic_delay_ms?: number;
}
