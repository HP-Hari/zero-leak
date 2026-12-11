# Zero Leak 💧

**Water pipeline leak detection from acoustic and flow signals.** Challenge 03 · aligned with **SDG 6** (Clean Water & Sanitation) and **SDG 9** (Industry, Innovation & Infrastructure).

Hidden leaks can run for weeks before anyone sees water on the street. Zero Leak watches **pressure, inlet/outlet flow and acoustic vibration** on six pipeline segments, smooths each signal with a **5-point moving average**, and combines them into a transparent **0–100 leak-likelihood score**. The result is a **ranked field-inspection queue** that lists the exact signals behind every alert, tells the crew **where to dig**, and shows **which valve to close**.

Everything runs **100 % offline**: no API keys, no cloud, no paid services.

## Features

| Area | What you get |
|---|---|
| Detection | 5-pt SMA → normalised pressure drop / flow mismatch / vibration rise → weighted score (0.35 / 0.40 / 0.25) |
| Severity | `NORMAL` < 35 · `GRADUAL_LEAK` 35–69 · `CRITICAL_LEAK` ≥ 70 reached slowly · `SUDDEN_BURST` ≥ 70 after a jump of ≥ 40 points within 3 readings · `SENSOR_FAULT` |
| Explainability | Each alert lists the signals behind it ("Pressure drop: -12.9% below 4.2 bar baseline", …) |
| Acoustic pinpoint | Two-sensor correlation delay → "Dig at 185m from V4" (shown on queue cards, map ✕ marker and tooltip) |
| Time-to-critical | Linear trend of the last 10 scores → "Est. 0.5 hrs to critical burst" on gradual leaks |
| Sensor-fault guard | A pressure drop with no flow loss and no acoustic signature → `SENSOR_FAULT`, so no crew is sent for a broken transducer |
| Network view | SVG tree Reservoir → S1 → {S2 → S5, S4 → {S3, S6}}, zones A/B/C, valves V1–V6, junction mass-balance residuals |
| Cost of loss | Non-revenue water ₹/day and wasted pumping energy kWh/day in the KPI bar |
| Valve isolation | "Preview Valve Isolation" drawer: which valve to close, water saved per day, and which pipes are shut off vs still supplied |
| Valve shut-off | Click any valve V1–V6 on the map to close or reopen it (stored in SQLite). The flow animation stops, the cut-off pipes dim, and a live **"Simulated Water Saved (L/hr)"** banner updates; KPIs drop the isolated loss |
| Live feel | A Web-Audio sonar chime when a segment newly bursts (muted by default; one click to unmute), sonar rings at burst dig points, and gauges that "breathe" (±0.02 bar) while the Live Feed runs |
| Demo Tour | A "Demo Tour" pill starts a guided 4-step, sub-3-minute walkthrough with spotlights and a timer: S6 burst & pinpoint → S4 replay → isolate V6 → reload and verify SQLite persistence |
| Replay | Pressure / flow mismatch / vibration / score small multiples; Raw ↔ SMA toggle; Play/Pause + timeline slider; table view |
| Demo controls | Simulate Gradual Leak (S2, escalates with every click), Sudden Burst (S3), Sensor Fault (S5), Live Feed, Reset, Manual Reading (with valid/invalid presets) |
| Persistence | SQLite (`better-sqlite3`): readings, scenarios and crew-dispatch status survive reloads and restarts |

## Stack

- **Backend:** Node.js 20+ · Express · TypeScript (run with `tsx`) · better-sqlite3
- **Frontend:** React 18 · Vite · Tailwind CSS v4 · Recharts · Lucide icons
- **Tests:** Node's built-in test runner (`node --test`) + supertest

## Setup & run

```bash
# 1. install everything (root + backend + frontend)
npm run install:all

# 2. (optional) configure: defaults are PORT=4000, DB_PATH=./zeroleak.db
cp backend/.env.example backend/.env

# 3. start API (http://localhost:4000/api) and UI (http://localhost:5173) together
npm run dev

# 4. run the automated tests
npm test
```

The database is created and seeded automatically on first start (6 segments × 30 readings, 5 minutes apart). Click **Reset Baseline** (or `POST /api/simulate/reset`) to restore it.

### Suggested 2-minute demo

**Fastest option:** click **Demo Tour** in the top bar and follow the four spotlights. It resets the data, then walks through the burst, the replay, the valve isolation, and a page reload that proves persistence.

**Manual option:**

1. On load: **S6** is a *sudden burst* (#1, red, pulsing) and **S4** a *gradual leak* (#2, amber, with a countdown). Everything else is normal.
2. Click **Simulate Gradual Leak (S2)** three times and watch S2 climb from about 39 to 63 to 78 (Normal → Gradual → Critical). It never becomes a "burst", because it rose slowly.
3. Click **Simulate Sudden Burst (S3)**. S3 jumps to 100 and moves to the top of the queue.
4. Click **Simulate Sensor Fault (S5)**. S5 is flagged grey as a *sensor fault*, not a leak, and adds no water loss.
5. Select any pipe, press **Replay**, and watch the leak unfold; toggle **Raw / 5-Point SMA**.
6. Open **Preview Valve Isolation** on S4 to see its blast radius. Click **Dispatch Crew**, reload the page, and the status is still there.
7. Click the **V6** valve on the map. S6 dims, its flow animation stops, and the banner shows the water saved. Click it again to reopen.
8. **+ Manual Reading → Invalid Negative Pressure (-2 bar) → Submit** shows the backend's `400` and stores nothing.
9. Turn on **Live Feed** (and the 🔈 sound toggle): the network advances one 5-minute step every 3 s.

## API reference

| Method | Path | Description |
|---|---|---|
| GET | `/api/segments` | All segments, evaluated and sorted by `leakScore` desc (the inspection queue) |
| GET | `/api/segments/:id/readings` | `{ segment, readings }`: raw + rolling SMA fields + per-reading score. `404` if unknown |
| PATCH | `/api/segments/:id/valve` | Close/open the segment's upstream valve: body `{ open: boolean }`, or empty to toggle (persisted). Returns the segment and the updated KPIs |
| PATCH | `/api/segments/:id/inspect` | Toggle crew dispatched / inspected (persisted). `404` if unknown |
| GET | `/api/segments/:id/isolation` | Valve-isolation preview (valve, water saved, affected vs active pipes) |
| GET | `/api/network` | KPIs (alerts, loss L/hr, NRW ₹/day, energy kWh/day) + junction mass balances |
| POST | `/api/readings` | Add a reading `{ segment_id, pressure, flow_in, flow_out, vibration, acoustic_delay_ms? }` → `201` + re-evaluated segment, or `400 { error }` |
| POST | `/api/simulate/:action` | `gradual-leak` (S2, +5 steps), `sudden-burst` (S3, +3), `sensor-fault` (S5, +5), `normal` / `tick` (+1), `reset`. Unknown → `400` |

Validation on `POST /api/readings`: `segment_id` must exist; all values must be finite numbers; `0 < pressure ≤ 25` bar; `flow_in`, `flow_out`, `vibration`, `acoustic_delay_ms` ≥ 0. Malformed JSON → `400`. The server never crashes on bad input.

Full formulas, schema and sample payloads: [`docs/architecture.md`](docs/architecture.md). AI usage: [`docs/ai-disclosure.md`](docs/ai-disclosure.md).

## Test report

`npm test` (33 tests: maths unit tests plus end-to-end API tests against a temporary SQLite file):

```text
▶ Leak score (spec §4)
  ✔ reproduces the S4 worked example: score 69 → GRADUAL_LEAK
  ✔ is 0 at baseline and ignores improvements (no negative deviations)
  ✔ caps at 100
  ✔ treats a zero inflow as no mismatch instead of dividing by zero
✔ Leak score (spec §4)
▶ Severity tiers and burst onset
  ✔ applies the 35 / 70 band edges
  ✔ labels a slow climb past 70 as CRITICAL_LEAK, not a burst
  ✔ labels a jump of ≥40 points within 3 readings as SUDDEN_BURST, and keeps it latched
  ✔ only looks at the current alert episode
✔ Severity tiers and burst onset
▶ Sensor-fault cross-validation
  ✔ flags a big pressure drop with normal flow and vibration as SENSOR_FAULT
  ✔ does not flag a real leak where flow or vibration corroborate
✔ Sensor-fault cross-validation
▶ Root-cause explainer strings
  ✔ matches the spec wording
  ✔ reports a healthy segment
✔ Root-cause explainer strings
▶ Water loss, acoustic pinpoint and time-to-critical
  ✔ counts only the gap beyond the 1 % metering tolerance
  ✔ locates the leak with (L − v·Δt)/2 and clamps to the pipe
  ✔ computes a least-squares slope
  ✔ projects hours until the score reaches 70
✔ Water loss, acoustic pinpoint and time-to-critical
▶ Moving average
  ✔ uses a trailing window of min(5, k)
  ✔ averages only non-zero acoustic delays
✔ Moving average
▶ Zero Leak API
  ✔ Test 1 — seeded classification: S6 burst, S4 gradual, S1 normal, ranked by score
  ✔ Test 2 — live sudden burst elevates S3 to SUDDEN_BURST at the top of the queue
  ✔ Test 3 — inspection status persists in SQLite (including across a reconnect)
  ✔ Test 4 — rejects negative pressure with 400 and stores nothing
  ✔ accepts a valid manual reading with 201 and returns the re-evaluated segment
  ✔ rejects other invalid inputs cleanly
  ✔ returns 404 for unknown segments and 400 for unknown simulations
  ✔ readings endpoint returns raw + SMA series and the score history
  ✔ reset restores the seeded baseline
  ✔ gradual-leak clicks escalate S2: NORMAL → GRADUAL_LEAK → … → CRITICAL_LEAK (never a burst)
  ✔ sensor-fault simulation flags S5 as SENSOR_FAULT, not a leak
  ✔ network endpoint balances junctions and prices NRW
  ✔ valve isolation preview lists the blast radius
  ✔ closing valve V6 isolates S6, moves its loss into "water saved", and persists across a restart
  ✔ closing an upstream valve isolates every downstream segment
✔ Zero Leak API
ℹ tests 33
ℹ suites 7
ℹ pass 33
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

## Project layout

```
backend/src/   algorithm.ts (SMA, score, severity, explainer, pinpoint, countdown)
               topology.ts  (network tree, junction balance, NRW, valve isolation)
               scenarios.ts (deterministic synthetic telemetry generator)
               db.ts · routes.ts · app.ts · server.ts
backend/tests/ algorithm.test.ts · api.test.ts
frontend/src/  App.tsx · api.ts · components/{ZoneMap, InspectionQueue, ReplayChart, ManualInputModal, ValveIsolationDrawer}.tsx
docs/          architecture.md · ai-disclosure.md
```

All sensor data is **synthetic** and generated by a seeded pseudo-random generator. No real personal or utility data is used.
