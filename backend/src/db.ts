import Database from 'better-sqlite3';
import { gradualProfile, networkReadings, profileFor, reseed, STEP_MS, stepForIntensity, type LeakProfile, type NewReading } from './scenarios.js';
import type { ReadingRow, Scenario, SegmentRow } from './types.js';

export type DB = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS segments (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  zone               TEXT NOT NULL,
  length_meters      REAL NOT NULL,
  baseline_pressure  REAL NOT NULL,
  baseline_flow      REAL NOT NULL,
  baseline_vibration REAL NOT NULL,
  inspected          INTEGER NOT NULL DEFAULT 0,
  upstream_valve     TEXT NOT NULL,
  parent_id          TEXT REFERENCES segments(id),
  scenario           TEXT NOT NULL DEFAULT 'normal',
  scenario_step      INTEGER NOT NULL DEFAULT 0,
  valve_open         INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS readings (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  segment_id        TEXT NOT NULL REFERENCES segments(id),
  timestamp         TEXT NOT NULL,
  pressure          REAL NOT NULL,
  flow_in           REAL NOT NULL,
  flow_out          REAL NOT NULL,
  vibration         REAL NOT NULL,
  acoustic_delay_ms REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_readings_segment_ts ON readings(segment_id, timestamp, id);
`;

/** Baselines balance at every junction: parent outflow = child inflows + customer offtake. */
export const SEED_SEGMENTS: Omit<SegmentRow, 'inspected' | 'scenario' | 'scenario_step' | 'valve_open'>[] = [
  { id: 'S1', name: 'Main Trunk North', zone: 'Zone A', length_meters: 650, baseline_pressure: 4.2, baseline_flow: 300, baseline_vibration: 18, upstream_valve: 'V1', parent_id: null },
  { id: 'S2', name: 'East Feeder', zone: 'Zone A', length_meters: 480, baseline_pressure: 4.1, baseline_flow: 110, baseline_vibration: 17, upstream_valve: 'V2', parent_id: 'S1' },
  { id: 'S3', name: 'South Loop', zone: 'Zone B', length_meters: 520, baseline_pressure: 4.0, baseline_flow: 70, baseline_vibration: 19, upstream_valve: 'V3', parent_id: 'S4' },
  { id: 'S4', name: 'Central Sub-Main', zone: 'Zone B', length_meters: 550, baseline_pressure: 4.2, baseline_flow: 175, baseline_vibration: 19, upstream_valve: 'V4', parent_id: 'S1' },
  { id: 'S5', name: 'West Connector', zone: 'Zone C', length_meters: 410, baseline_pressure: 4.3, baseline_flow: 85, baseline_vibration: 16, upstream_valve: 'V5', parent_id: 'S2' },
  { id: 'S6', name: 'Old Town Cast-Iron Line', zone: 'Zone C', length_meters: 600, baseline_pressure: 4.2, baseline_flow: 95, baseline_vibration: 18, upstream_valve: 'V6', parent_id: 'S4' },
];

export const SEED_POINTS = 30;
const S4_LEAK_POINTS = 15;
const S6_BURST_POINTS = 4;
const S4_FINAL_INTENSITY = 0.6;

export function openDb(path: string): DB {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrate(db);
  seedDatabase(db);
  return db;
}

/** Adds columns introduced after a database file was first created. */
function migrate(db: DB) {
  const cols = (db.prepare('PRAGMA table_info(segments)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('valve_open')) db.exec('ALTER TABLE segments ADD COLUMN valve_open INTEGER NOT NULL DEFAULT 1');
}

/** Idempotent: only seeds when the segments table is empty. */
export function seedDatabase(db: DB): boolean {
  const count = (db.prepare('SELECT COUNT(*) AS n FROM segments').get() as { n: number }).n;
  if (count > 0) return false;
  reseed();

  const insertSeg = db.prepare(`INSERT INTO segments
    (id, name, zone, length_meters, baseline_pressure, baseline_flow, baseline_vibration, inspected, upstream_valve, parent_id, scenario, scenario_step)
    VALUES (@id, @name, @zone, @length_meters, @baseline_pressure, @baseline_flow, @baseline_vibration, 0, @upstream_valve, @parent_id, @scenario, @scenario_step)`);

  const tx = db.transaction(() => {
    const segRows: SegmentRow[] = SEED_SEGMENTS.map((s) => {
      const scenario: Scenario = s.id === 'S4' ? 'gradual' : s.id === 'S6' ? 'burst' : 'normal';
      const scenario_step = s.id === 'S4' ? stepForIntensity(S4_FINAL_INTENSITY) : s.id === 'S6' ? S6_BURST_POINTS : 0;
      return { ...s, inspected: 0, scenario, scenario_step, valve_open: 1 };
    });
    // Insert parents before children (foreign key).
    for (const id of ['S1', 'S2', 'S4', 'S3', 'S5', 'S6']) insertSeg.run(segRows.find((s) => s.id === id)!);

    const end = Math.floor(Date.now() / STEP_MS) * STEP_MS;
    const start = end - (SEED_POINTS - 1) * STEP_MS;
    for (let t = 0; t < SEED_POINTS; t++) {
      const profiles: Record<string, LeakProfile> = {};
      const k4 = t - (SEED_POINTS - S4_LEAK_POINTS) + 1; // 1..15 over the last 15 points
      if (k4 > 0) profiles.S4 = gradualProfile('S4', (S4_FINAL_INTENSITY * k4) / S4_LEAK_POINTS);
      if (t >= SEED_POINTS - S6_BURST_POINTS) profiles.S6 = profileFor(segRows.find((s) => s.id === 'S6')!, 'burst', 1);
      insertReadings(db, networkReadings(segRows, profiles, new Date(start + t * STEP_MS)));
    }
  });
  tx();
  return true;
}

export function resetDatabase(db: DB) {
  db.transaction(() => {
    db.exec('DELETE FROM readings; DELETE FROM segments;');
    db.exec("DELETE FROM sqlite_sequence WHERE name = 'readings'");
  })();
  seedDatabase(db);
}

export function insertReadings(db: DB, rows: NewReading[]): number[] {
  const stmt = db.prepare(`INSERT INTO readings (segment_id, timestamp, pressure, flow_in, flow_out, vibration, acoustic_delay_ms)
    VALUES (@segment_id, @timestamp, @pressure, @flow_in, @flow_out, @vibration, @acoustic_delay_ms)`);
  return rows.map((r) => Number(stmt.run(r).lastInsertRowid));
}

export const getSegments = (db: DB) => db.prepare('SELECT * FROM segments ORDER BY id').all() as SegmentRow[];
export const getSegment = (db: DB, id: string) => db.prepare('SELECT * FROM segments WHERE id = ?').get(id) as SegmentRow | undefined;
export const getReadings = (db: DB, segmentId: string) =>
  db.prepare('SELECT * FROM readings WHERE segment_id = ? ORDER BY timestamp, id').all(segmentId) as ReadingRow[];

/** The most recent `limit` readings, oldest first (keeps evaluation fast while the live clock runs for hours). */
export const getRecentReadings = (db: DB, segmentId: string, limit: number) =>
  (
    db
      .prepare('SELECT * FROM (SELECT * FROM readings WHERE segment_id = ? ORDER BY timestamp DESC, id DESC LIMIT ?) ORDER BY timestamp, id')
      .all(segmentId, limit) as ReadingRow[]
  );

/** Field crew fixed the pipe: back to normal behaviour, crew stood down, valve reopened. */
export function repairSegment(db: DB, id: string) {
  db.prepare("UPDATE segments SET scenario = 'normal', scenario_step = 0, inspected = 0, valve_open = 1 WHERE id = ?").run(id);
}

export function latestTimestamp(db: DB, segmentId?: string): number {
  const row = (segmentId
    ? db.prepare('SELECT MAX(timestamp) AS ts FROM readings WHERE segment_id = ?').get(segmentId)
    : db.prepare('SELECT MAX(timestamp) AS ts FROM readings').get()) as { ts: string | null };
  return row.ts ? Date.parse(row.ts) : Math.floor(Date.now() / STEP_MS) * STEP_MS;
}

/** Advance the whole network by `ticks` time steps, each segment following its scenario. */
export function advanceNetwork(db: DB, ticks: number) {
  const setStep = db.prepare('UPDATE segments SET scenario_step = ? WHERE id = ?');
  db.transaction(() => {
    let ts = latestTimestamp(db);
    for (let i = 0; i < ticks; i++) {
      ts += STEP_MS;
      const segs = getSegments(db);
      const profiles: Record<string, LeakProfile> = {};
      for (const s of segs) {
        if (s.scenario === 'normal') continue;
        const step = s.scenario_step + 1;
        setStep.run(step, s.id);
        profiles[s.id] = profileFor(s, s.scenario, step);
      }
      insertReadings(db, networkReadings(segs, profiles, new Date(ts)));
    }
  })();
}

/** Put a segment into a scenario (keeps escalating if it is already in it). */
export function setScenario(db: DB, id: string, scenario: Scenario) {
  const seg = getSegment(db, id);
  if (!seg || seg.scenario === scenario) return;
  db.prepare('UPDATE segments SET scenario = ?, scenario_step = 0 WHERE id = ?').run(scenario, id);
}
