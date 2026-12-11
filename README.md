# Zero Leak 💧

**Water pipeline leak detection from acoustic and flow signals.** Challenge 03 · aligned with **SDG 6** (Clean Water & Sanitation) and **SDG 9** (Industry, Innovation & Infrastructure).

Hidden leaks can run for weeks before anyone sees water on the street. Zero Leak watches **pressure, inlet/outlet flow and acoustic vibration** on six pipeline segments, smooths each signal with a **5-point moving average**, and combines them into a transparent **0–100 leak-likelihood score**. The result is a **ranked field-inspection queue** that lists the exact signals behind every alert, tells the crew **where to dig**, and shows **which valve to close**.

Everything runs **100 % offline**: no API keys, no cloud, no paid services.

## Features

The whole UI is a full-screen, light-mode **Interactive City Street Map**, with floating frosted cards on top.

| Area | What you get |
|---|---|
| Detection | 5-pt SMA → normalised pressure drop / flow mismatch / vibration rise → weighted score (0.35 / 0.40 / 0.25) |
| Severity | `NORMAL` < 35 · `GRADUAL_LEAK` 35–69 · `CRITICAL_LEAK` ≥ 70 reached slowly · `SUDDEN_BURST` ≥ 70 after a jump of ≥ 40 points within 3 readings · `SENSOR_FAULT` |
| City street map | Pan (drag) and zoom (scroll or the +/− buttons) over a 1400 × 900 city: named avenues (North Trunk Ave, East Feeder Rd, Central Sub-Main Blvd, South Loop St, West Connector Ln, Old Town Cast-Iron Way), blocks and buildings, parks with trees, City Reservoir, Public Works Depot, District Hospital (Zone B), Old Town Market (Zone C) |
| Water mains | Run under the avenues (S1 → S2 → S5, S1 → S4 → S3/S6). Water droplets flow inside each main (speed follows flow; water visibly escapes at a leak). Emerald = normal · amber + a growing puddle = gradual leak · crimson + spray jets + sonar rings at the acoustic dig point = burst / critical · purple dashed = sensor fault |
| Street valves | Click V1–V6 on the map to close or reopen them (persisted). Flow stops downstream, and a floating **"Valve V6 Closed · Saving X L/hr"** pill appears with a Reopen button |
| Pipe popover | Click any main to get a street-level card: severity, score, dig point, the signals behind the alert, plus **Simulate Gradual Leak / Trigger Burst / Simulate Sensor Drift / View Signal Chart** for that pipe |
| Dispatch panel | Collapsible right panel: the ranked inspection queue with street & zone, severity, score bar, **"Dig 186m from Valve V6"**, time-to-critical, loss, and **Dispatch Repair Crew**. That button persists `inspected` and sends a truck from the depot along the streets; the crew repairs on site, then the main returns to service |
| Signal drawer | Slide-up drawer: header with street, upstream valve, pinpoint and ΔP / ΔQ / vibration chips. Raw (dotted) vs 5-point SMA (solid) charts for pressure, flow mismatch and vibration, with a play/pause scrubber, plus the valve-isolation blast radius (streets isolated vs still supplied) |
| Live clock | Runs from page load: Pause, **1x / 5x / 20x** (1x = one sim-minute per second). Optional random incidents (shuffle icon). New alarms raise a toast and the camera glides to them |
| Header metrics | Active Leaks · Total Water Loss (L/hr) · NRW Impact (₹/day and wasted pumping kWh/day) |
| Inject Sensor Reading | Modal with presets: Valid Normal, Gradual Leak, Sensor Drift, Invalid Negative Input (shows the server's HTTP 400 inline) |
| Persistence | SQLite (`better-sqlite3`): readings, scenarios, valve states and crew dispatch survive reloads and restarts |

## Stack

- **Backend:** Node.js 20+ · Express · TypeScript (run with `tsx`) · better-sqlite3
- **Frontend:** React 18 · Vite · Tailwind CSS v4 · Recharts · Lucide icons (SVG + canvas map, no map tiles or external services)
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

1. Open the app. **S6 Old Town Cast-Iron Way** is spraying (burst, #1 in the queue) and **S4 Central Sub-Main Blvd** has an amber puddle (gradual leak with a time-to-critical countdown).
2. Click the S6 main. The popover lists the signals and "Dig 186m from Valve V6". Click **View Signal Chart** and press **Replay** to watch the burst develop (raw vs SMA).
3. Click valve **V6** on the street. Flow stops and the pill shows the water saved. Open the blast-radius section in the drawer.
4. Click **Dispatch Repair Crew** on S6. A truck drives from the Public Works Depot, repairs on site, and the main goes green again.
5. Click the **S2 East Feeder Rd** main → **Simulate Gradual Leak** and watch it turn amber at 5x.
6. **+ Inject Sensor Reading → Invalid Negative Input (Test HTTP 400) → Submit** shows the server's 400; nothing is stored.
7. **Reset City Grid** restores the seeded baseline.

## API reference

| Method | Path | Description |
|---|---|---|
| GET | `/api/segments` | All segments, evaluated and sorted by `leakScore` desc (the inspection queue) |
| GET | `/api/segments/:id/readings` | `{ segment, readings }`: raw + rolling SMA fields + per-reading score. Optional `?limit=N` returns the latest N. `404` if unknown |
| PATCH | `/api/segments/:id/valve` | Close/open the segment's upstream valve: body `{ open: boolean }`, or empty to toggle (persisted). Returns the segment and the updated KPIs |
| PATCH | `/api/segments/:id/inspect` | Toggle crew dispatched / inspected (persisted). `404` if unknown |
| GET | `/api/segments/:id/isolation` | Valve-isolation preview (valve, water saved, affected vs active pipes) |
| GET | `/api/network` | KPIs (alerts, loss L/hr, NRW ₹/day, energy kWh/day) + junction mass balances |
| POST | `/api/readings` | Add a reading `{ segment_id, pressure, flow_in, flow_out, vibration, acoustic_delay_ms? }` → `201` + re-evaluated segment, or `400 { error }` |
| POST | `/api/segments/:id/scenario` | Start or stop an incident live: `{ scenario: normal \| gradual \| burst \| sensor_fault }`. The clock then develops it |
| POST | `/api/segments/:id/repair` | Crew finished: scenario back to normal, crew stood down, valve reopened |
| POST | `/api/simulate/:action` | `gradual-leak` (S2, +5 steps), `sudden-burst` (S3, +3), `sensor-fault` (S5, +5), `normal` / `tick` (+1; `tick?steps=1..50` for the live clock), `reset`. Unknown → `400` |

Validation on `POST /api/readings`: `segment_id` must exist; all values must be finite numbers; `0 < pressure ≤ 25` bar; `flow_in`, `flow_out`, `vibration`, `acoustic_delay_ms` ≥ 0. Malformed JSON → `400`. The server never crashes on bad input.

Full formulas, schema and sample payloads: [`docs/architecture.md`](docs/architecture.md). AI usage: [`docs/ai-disclosure.md`](docs/ai-disclosure.md).

## Test report

`npm test` (34 tests: maths unit tests plus end-to-end API tests against a temporary SQLite file):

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
  ✔ live clock: tick?steps advances every segment; scenario + repair endpoints drive incidents
✔ Zero Leak API
ℹ tests 34
ℹ suites 7
ℹ pass 34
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
frontend/src/  App.tsx (header, live clock, crews, incidents, toasts) · api.ts · severity.tsx
               map/{city.ts (streets, mains, landmarks, routes), CityStreetMap.tsx (pan/zoom SVG + canvas)}
               components/{DispatchPanel, PipePopover, SignalDrawer, ManualInputModal}.tsx
docs/          architecture.md · ai-disclosure.md
```

All sensor data is **synthetic** and generated by a seeded pseudo-random generator. No real personal or utility data is used.
