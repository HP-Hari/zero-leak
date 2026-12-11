# Zero Leak — Architecture

## 1. System overview

```
 ┌─────────────────────────── Browser (React + Vite, :5173) ───────────────────────────┐
 │  KPI bar & demo controls   ZoneMap (SVG)   InspectionQueue   ReplayChart (Recharts) │
 │        │                       │                 │                  │               │
 │        └──────────── fetch /api/* (Vite dev proxy → :4000) ─────────┘               │
 └───────────────────────────────────────┬─────────────────────────────────────────────┘
                                         │ JSON over HTTP
 ┌───────────────────────── Express API (Node + TypeScript, :4000) ────────────────────┐
 │ routes.ts ── validation (400/404) ── evaluate every segment on each request          │
 │     │                                                                                │
 │     ├─ algorithm.ts  SMA → features → score → severity → reasons → pinpoint/ETA      │
 │     ├─ topology.ts   network tree, junction mass balance, NRW ₹, energy, isolation   │
 │     └─ scenarios.ts  deterministic synthetic telemetry (normal/gradual/burst/fault)  │
 │ db.ts ── better-sqlite3 (WAL) ── zeroleak.db  (idempotent seed on first start)       │
 └──────────────────────────────────────────────────────────────────────────────────────┘
```

Scores are **never stored**: they are recomputed from the raw readings on every request, so the database cannot hold a stale or hand-set label.

## 2. Network topology

```
Reservoir ─V1─ S1 Main Trunk North (A, 300 L/s) ─ J1 ─┬─V2─ S2 East Feeder (A, 110 L/s) ─ J2 ──V5─ S5 West Connector (C, 85 L/s)
                                                      └─V4─ S4 Central Sub-Main (B, 175 L/s) ─ J3 ─┬─V3─ S3 South Loop (B, 70 L/s)
                                                                                                  └─V6─ S6 Old Town Cast-Iron (C, 95 L/s)
```

Baseline flows are chosen so every junction balances. Parent outflow (with the 0.6 % normal meter gap) = child inflows + customer offtake (J1 ≈ 13.2, J2 ≈ 24.3, J3 ≈ 8.9 L/s).

> **Deviation from the original brief:** the brief's baselines (S1 = 120 L/s feeding S2 + S4 = 195 L/s) cannot balance once the network is a tree. The flows were rescaled. Pressure and vibration baselines are unchanged.

## 3. SQLite schema

```sql
CREATE TABLE segments (
  id TEXT PRIMARY KEY,                 -- 'S1'..'S6'
  name TEXT NOT NULL,
  zone TEXT NOT NULL,                  -- 'Zone A' | 'Zone B' | 'Zone C'
  length_meters REAL NOT NULL,
  baseline_pressure REAL NOT NULL,     -- bar
  baseline_flow REAL NOT NULL,         -- L/s
  baseline_vibration REAL NOT NULL,    -- dB
  inspected INTEGER NOT NULL DEFAULT 0,
  upstream_valve TEXT NOT NULL,        -- 'V1'..'V6'
  parent_id TEXT REFERENCES segments(id),
  scenario TEXT NOT NULL DEFAULT 'normal',   -- normal | gradual | burst | sensor_fault
  scenario_step INTEGER NOT NULL DEFAULT 0,  -- how far the simulated scenario has progressed
  valve_open INTEGER NOT NULL DEFAULT 1      -- simulated upstream valve state (1 open, 0 closed)
);

CREATE TABLE readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  segment_id TEXT NOT NULL REFERENCES segments(id),
  timestamp TEXT NOT NULL,             -- ISO-8601, 5-minute steps
  pressure REAL NOT NULL,              -- bar
  flow_in REAL NOT NULL,               -- L/s upstream meter
  flow_out REAL NOT NULL,              -- L/s downstream meter
  vibration REAL NOT NULL,             -- dB RMS
  acoustic_delay_ms REAL NOT NULL DEFAULT 0  -- leak-noise arrival-time difference between the two end sensors
);
```

**Seed** (only when `segments` is empty): 6 segments × 30 readings. S4 is a gradual leak over the last 15 points (seeded score ≈ 49). S6 is a sudden burst over the last 4 points (score 100). S1, S2, S3 and S5 are normal with sensor noise and a ±2 % diurnal swing. Noise comes from a seeded PRNG (mulberry32), so the demo is reproducible.

## 4. Signal-processing pipeline (`algorithm.ts`)

**Step 1 — 5-point SMA.** For readings r₁…r_k, N = min(5, k):

  P̄ = (1/N) Σ Pᵢ,  Q̄_in = (1/N) Σ Q_in,i,  Q̄_out = (1/N) Σ Q_out,i,  V̄ = (1/N) Σ Vᵢ

The rolling SMA is also computed at every index for the Raw-vs-Smoothed charts.

**Step 2 — positive deviations.**

  ΔP% = max(0, (P_base − P̄) / P_base)
  ΔQ% = max(0, (Q̄_in − Q̄_out) / Q̄_in)  (0 if Q̄_in = 0)
  ΔV% = max(0, (V̄ − V_base) / V_base)

**Step 3 — score.**

  LeakScore = round(min(100, 100 × [0.35·ΔP%/0.25 + 0.40·ΔQ%/0.20 + 0.25·ΔV%/0.60]))

Worked example (spec): P̄ 3.74, Q̄ 100 → 86, V̄ 30.5 on S4 baselines gives 0.1533 + 0.2800 + 0.2522 → **69**. This is checked by a unit test.

**Step 4 — severity.**

| Condition (evaluated in order) | Severity |
|---|---|
| ΔP% > 0.15 and ΔQ% < 0.03 and ΔV% < 0.15 | `SENSOR_FAULT` |
| score < 35 | `NORMAL` |
| 35 ≤ score < 70 | `GRADUAL_LEAK` |
| score ≥ 70 and, within the current alert episode, the score rose ≥ 40 points over 3 readings | `SUDDEN_BURST` |
| score ≥ 70 otherwise | `CRITICAL_LEAK` |

> **Deviation from the brief:** the brief classified *any* score ≥ 70 as a burst. A slow leak that grows large is not a burst, so the onset rate is used to tell them apart. A slow climb never jumps 40 points in 15 minutes (≈ 25–28 at most in testing), while a burst jumps 60–100. The *alert episode* is the trailing run of readings with score ≥ 35, so the label stays "burst" for as long as that alert lasts.

**Reasons** (exact strings): pressure drop when ΔP% ≥ 5 %; flow mismatch when ΔQ% ≥ 3 %; vibration spike when ΔV% ≥ 15 %; otherwise "All hydraulic and acoustic signals within normal operating tolerances". Sensor faults add "Hydraulic-acoustic mismatch: Pressure sensor drift suspected (flow & vibration normal)".

**Estimated loss** (leak severities only): `max(0, round((Q̄_in − Q̄_out − 0.01·Q̄_in) × 3600))` L/hr. The 1 % metering tolerance keeps healthy pipes (≈ 0.6 % gap) from adding phantom loss.

**Acoustic pinpoint.** Leak noise reaches the two end sensors with a delay Δt. With wave speed v = 1200 m/s:

  digDistance = round(clamp((L − v·Δt) / 2, 0, L)) metres from the upstream valve

Δt is the mean of the non-zero delays in the SMA window. Seeded values: S4 ≈ 150 ms → 185 m from V4; S6 ≈ 190 ms → 186 m from V6. (A sub-millisecond Δt would put every leak at mid-pipe, which is why the delays are in the 100 ms range.)

**Time-to-critical** (gradual leaks only): least-squares slope of the last 10 scores × 12 readings/hr;
`hoursToCritical = slope > 0.5 ? max(0.5, round1((70 − score)/slope)) : null`. The target is 70, the critical threshold.

## 5. Network analytics (`topology.ts`)

- **Junction residual** = parent Q̄_out − Σ child Q̄_in − expected offtake. Within ±max(1.5 L/s, 2 %) counts as balanced. A large residual means the meters disagree at the junction, not inside a pipe. (A manually-entered S1 burst reading, for example, shows up as an unbalanced J1.)
- **NRW cost** = Σ loss L/hr × 24 × ₹0.045/L. **Wasted energy** = Σ loss × 24 / 1000 × 0.65 kWh/m³.
- **Live valve shut-off:** `PATCH /api/segments/:id/valve` stores `valve_open`. A segment is *isolated* when its own valve or any ancestor's valve is closed. Isolated segments keep reporting telemetry (the sensors are still there), but their estimated loss moves from `totalLossLph` into `waterSavedLph`, and NRW cost and energy are computed only from non-isolated loss. Older database files get the column via a startup migration.
- **Valve isolation preview:** closing a segment's upstream valve shuts that segment and all its descendants. The preview reports water saved (L/day), NRW avoided, interrupted supply, and affected vs still-supplied pipes.

## 6. Simulation model (`scenarios.ts`)

Every simulation advances the **whole network** by whole 5-minute ticks, so all segments stay time-aligned. Leak flow is added to the leaking pipe's inflow and to every upstream pipe's in/out flows, which keeps the junctions physically balanced.

| Scenario | Profile per step s |
|---|---|
| gradual | g = min(1, 0.28·s^0.4): ΔP = 0.25g, ΔQ = 0.20g, ΔV = 0.60g (score ≈ 100g). Each click adds 5 steps, giving ≈ 39 / 63 / 78 on S2 |
| burst | ΔP 0.28, ΔQ 0.32, ΔV 2.2 immediately |
| sensor_fault | pressure reads min(0.24, 0.06s) low; flow and vibration are untouched |

## 7. Interactive City Street Map (frontend)

- **Layout.** The map fills the viewport. The header, the dispatch panel (360 px), the signal drawer (420 px) and the modal float above it as frosted cards. The camera centres targets in the space those cards leave free.
- **Map.** `map/city.ts` defines a 1400 × 900 city: streets, blocks, landmarks, trees and the mains under the avenues. `CityStreetMap.tsx` renders the static city as SVG (memoised) and the moving parts on a canvas: water droplets, spray, trucks. One `requestAnimationFrame` loop drives pan/zoom (the camera lives in refs, so panning never re-renders React), fly-to animation, the canvas, and pinning the pipe popover to its world anchor.
- **Clock.** `App.tsx` runs a 400 ms loop. At speed *s* it accumulates *s* × 0.08 readings per loop (1x ≈ one 5-minute reading every 5 s) and calls `POST /api/simulate/tick?steps=n`. The response carries re-evaluated segments and KPIs.
- **Incidents and pipe actions.** `POST /api/segments/:id/scenario` starts an incident (from the popover or the optional random-incident timer). When paused, the popover also advances the clock by 5 / 3 / 5 readings so the result is visible at once. Detection is always the scoring algorithm's job.
- **Crews.** Dispatch persists `inspected = 1` and starts a truck on `truckRoute()`: depot → North Trunk Ave → each parent main → the acoustic dig point. The 6.5 s drive runs in real time; the 6-reading repair (30 sim-min) advances with the clock, then `POST /api/segments/:id/repair` returns the main to service.
- All animation is presentation only. Every number shown comes from the backend evaluation.

## 8. Sample payloads

`GET /api/segments` (one item, abridged):

```json
{
  "id": "S4", "name": "Central Sub-Main", "zone": "Zone B", "length_meters": 550,
  "baseline_pressure": 4.2, "baseline_flow": 175, "baseline_vibration": 19,
  "inspected": false, "upstream_valve": "V4", "parent_id": "S1",
  "latestRaw": { "timestamp": "2026-12-11T07:20:00.000Z", "pressure": 3.612, "flow_in": 242.6, "flow_out": 218.69, "vibration": 25.23, "acoustic_delay_ms": 150.21 },
  "smoothed": { "pressure": 3.657, "flow_in": 230.27, "flow_out": 210.14, "vibration": 25.11, "acoustic_delay_ms": 150.5 },
  "features": { "pressureDropPct": 0.1293, "flowMismatchPct": 0.0874, "vibrationRisePct": 0.3214 },
  "leakScore": 49,
  "severity": "GRADUAL_LEAK",
  "reasons": [
    "Pressure drop: -12.9% below 4.2 bar baseline",
    "Flow mismatch: 20.1 L/s unaccounted loss (8.7%)",
    "Acoustic vibration spike: +32% above 19 dB baseline"
  ],
  "estimatedLossLph": 64185,
  "digDistanceMeters": 185,
  "digHint": "Dig at 185m from V4",
  "hoursToCritical": 0.5,
  "scoreHistory": [36, 40, 43, 46, 49]
}
```

`POST /api/readings` with invalid input:

```http
POST /api/readings
{ "segment_id": "S1", "pressure": -5, "flow_in": 100, "flow_out": 95, "vibration": 20 }

HTTP/1.1 400 Bad Request
{ "error": "pressure must be greater than 0 and at most 25 bar" }
```

`GET /api/network` (abridged):

```json
{
  "kpis": { "monitoredSegments": 6, "activeLeakAlerts": 2, "sensorFaults": 0, "totalLossLph": 186766, "nrwCostInrPerDay": 201707, "wastedEnergyKwhPerDay": 2913.55 },
  "junctions": [
    { "id": "J1", "parent": "S1", "children": ["S2", "S4"], "inflowLps": 354.2, "childInflowLps": 341.25, "expectedOfftakeLps": 13.2, "residualLps": -0.25, "balanced": true }
  ]
}
```

## 9. Assumptions & limitations

- Telemetry is simulated. Real deployments need per-site calibration of baselines, thresholds and wave speed (which depends on pipe material and diameter).
- Weights and thresholds are rule-based expert settings, not fitted to field data.
- Pressure effects of a leak are applied to the leaking segment only. Downstream pressure coupling is not modelled.
- The SMA adds about 2 readings (≈ 10 min) of lag. This is the price of noise rejection, and the replay chart shows it.
- A manual reading updates one segment only. It does not propagate through the network, so it can unbalance a junction (by design: that is what a disagreeing meter looks like).
- Single-user, no authentication: this is a local demo tool.
