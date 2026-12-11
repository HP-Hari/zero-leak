export type Scenario = 'normal' | 'gradual' | 'burst' | 'sensor_fault';

export type Severity =
  | 'NORMAL'
  | 'GRADUAL_LEAK'
  | 'CRITICAL_LEAK'
  | 'SUDDEN_BURST'
  | 'SENSOR_FAULT';

export interface SegmentRow {
  id: string;
  name: string;
  zone: string;
  length_meters: number;
  baseline_pressure: number;
  baseline_flow: number;
  baseline_vibration: number;
  inspected: number;
  upstream_valve: string;
  parent_id: string | null;
  scenario: Scenario;
  scenario_step: number;
  /** 1 = upstream valve open, 0 = closed (simulated shut-off). */
  valve_open: number;
}

export interface ReadingRow {
  id: number;
  segment_id: string;
  timestamp: string;
  pressure: number;
  flow_in: number;
  flow_out: number;
  vibration: number;
  acoustic_delay_ms: number;
}

export interface Smoothed {
  pressure: number;
  flow_in: number;
  flow_out: number;
  vibration: number;
  /** Mean of the non-zero acoustic correlator delays in the window (0 when no correlation peak). */
  acoustic_delay_ms: number;
}

export interface Features {
  pressureDropPct: number;
  flowMismatchPct: number;
  vibrationRisePct: number;
}
