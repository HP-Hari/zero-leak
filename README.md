# Zero Leak 💧

[![CI](https://github.com/HP-Hari/zero-leak/actions/workflows/ci.yml/badge.svg)](https://github.com/HP-Hari/zero-leak/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Live demo: https://zero-leak-omega.vercel.app**

**A monitoring tool that flags suspicious pipeline segments and prioritises field inspections, using acoustic and flow signals plus a trained ML model.**
IEEE ComSoc *Takeoff to Tech* · Challenge 03 · SDG 6 (Clean Water & Sanitation) · SDG 9 (Industry, Innovation & Infrastructure)

Hidden leaks can run for months before anyone sees water on the street. Zero Leak watches six pipeline segments, smooths their pressure, flow and vibration readings, scores each one for leak likelihood, and asks a trained Random Forest what is happening. It then ranks the segments so crews inspect the most urgent pipe first, and shows the signals behind every alert.

Runs 100% offline: no API keys, no cloud services.

## How it meets the brief

| Brief | Where it is |
|---|---|
| Simulated pressure, flow and vibration time series for **5–6 segments** | 6 mains (S1–S6) in 3 zones, each with its own simulated sensors sampled 4× per second (`shared/network.ts`) |
| Simple moving-average filter | 5-sample moving average on every signal. The charts show raw (dotted) vs smoothed (solid) |
| Rule-based leak-likelihood score from pressure drop, flow mismatch, vibration rise | Leak score 0–100 per segment (shown as a number and a bar), computed by the rule engine in `shared/physics.ts` |
| **Zone or segment view** | **Network view**: all 6 segments as one connected, full-size pipe network grouped into 3 zone mains |
| **Ranked inspection queue** | **Ranked Inspection Queue**: lists **only segments with a problem**. Each alert **pops in** when the model is sure and **slides out** when the segment is back to normal. The order (bursts → gradual leaks → sensor faults, then by when the alert began) stays still in between. Healthy segments show as a calm "All clear" row. Each alert has a recommended action, dig location and "Mark inspected" (saved on the server; cleared automatically once the segment is fixed) |
| Demonstrate normal, gradual leak, sudden burst | **Demo** buttons: Normal day · Gradual leak (S3) · Sudden burst (S6) · Sensor drift (S5, bonus) |
| **List the signals behind each alert** | Signal chips on every queue item and in the diagnosis, e.g. "Pressure ↓ 12.7%", "Flow loss 13.7 L/s", "Vibration ↑ 50%", "Sudden jump" |
| Optional: replay with a chart per segment | **Signals & Replay**: per-segment pressure, water-loss, vibration and score charts with Replay and a scrubber over the last 5 minutes |

Verdicts are **debounced**: a new verdict must hold for about 1 s (½ s for a burst) before the UI changes, so momentary sensor noise never flickers an alert.

On top of the brief, a trained **Random Forest** gives each segment a verdict (Normal / Gradual leak / Sudden burst / Sensor fault) with a confidence level. The UI shows **results, not formulas**: the verdict, how sure the model is, what it means, and what to do.

## The app

| Part | What it does |
|---|---|
| **Header** | Play / Pause, demo scenarios, the model accuracy badge (opens **Model quality**: accuracy, precision, recall, F1, what it got right and wrong, what it pays attention to), **Retrain ML Model** |
| **Network view** | One connected cutaway of the whole network: pump → distribution header → three zone mains (Zone A: S1→S2, Zone B: S4→S3, Zone C: S5→S6), every segment drawn full-size with iron walls, flanges, flowing water, pressure gauges, flowmeters and hydrophones, plus its ML verdict and leak score. Cracks seep and soak the soil, bursts blow a jet upward, drifting gauges glow amber, and the estimated vs actual leak position is marked. Click a segment to select it; click it again to place a breach |
| **Inspection Queue** | Alerts only, ranked by urgency, with ML verdict + confidence, recommended action ("Dispatch a crew now: dig ≈ 320 m from sensor A", "Schedule an inspection", "Recalibrate the pressure sensor (no digging)"), leak score and signal chips |
| **ML Diagnosis** | What the model says, how confident it is, a one-line explanation, the action, the estimated leak location, the signals behind the alert, and the probability of each outcome |
| **Signals & Replay** | Per-segment charts with replay |

## Stack

- **Shared engine** (`shared/`, TypeScript, zero dependencies): physics model, formula engine, dataset generator, Random Forest. Used unchanged by both backend and frontend.
- **Backend:** Node.js · Express · TypeScript (`tsx`) · persistent local JSON storage (`backend/data/`)
- **Frontend:** React 18 · TypeScript · Vite · Tailwind CSS v4 · HTML5 Canvas · Recharts · Lucide icons
- **Tests:** Node's built-in test runner + supertest

## Run it

```bash
npm run install:all     # root + backend + frontend
npm run dev             # API on :4000, lab on http://localhost:5173
npm test                # backend + shared engine tests
```

On first start the API trains the model (about 0.2 s) and stores it in `backend/data/`. Optional: `cp backend/.env.example backend/.env` to change `PORT` / `DATA_DIR`.

> Port 5173 must be free. If another dev server is running there, stop it first.

## The rule engine (documentation only; the app shows results, not formulas)

| Step | Formula |
|---|---|
| 5-pt SMA | X̄ = (1/5)·Σ of the last 5 samples, for P_B, Q_in, Q_out, V (4 samples/s) |
| Deviations | ΔP% = max(0, (P_base − P̄)/P_base) · ΔQ% = max(0, (Q̄_in − Q̄_out)/Q̄_in) · ΔV% = max(0, (V̄ − 18 dB)/18 dB) |
| LeakScore | S = min(100, 100·[0.35·ΔP/0.25 + 0.40·ΔQ/0.20 + 0.25·ΔV/0.60]) |
| Derivative | ΔS₃ = S_t − S_(t−3), and its peak over the current alert episode (S ≥ 35) |
| Rules (in order) | SENSOR_FAULT if ΔP > 15% ∧ ΔQ < 3% ∧ ΔV < 15% · SUDDEN_BURST if S ≥ 70 ∧ ΔS₃ ≥ 40 · CRITICAL_LEAK if S ≥ 70 · GRADUAL_LEAK if 35 ≤ S < 70 · NORMAL otherwise |
| Pinpoint | Δt = t_B − t_A = (L − 2x)/v ⇒ x̂ = (L − v·Δt)/2, v = 1200 m/s (Δt is the 5-pt mean of the measured delays) |

## Machine learning

- **Dataset:** 1,000 samples per class (NORMAL, GRADUAL_LEAK, SUDDEN_BURST, SENSOR_FAULT). Each sample is a short sensor sequence simulated through the formula engine with random pipe length (200–1000 m), pump pressure (2–8 bar), breach position, noise σ (0.3–2.5) and Gaussian sensor noise. It deliberately includes hard cases: leaks caught in their first seconds, bursts 1–2 samples after rupture, and mild drifts.
- **Features (6):** pressureDropPct, flowMismatchPct, vibrationRisePct, scoreJump3 (episode peak), signalVariance, acousticDelayMs.
- **Model:** Random Forest, 25 CART trees, Gini impurity, bootstrap samples, √6 features per split, max depth 12, implemented from scratch in `shared/forest.ts`. 80/20 split (3,200 train / 800 test). Typical test accuracy is 98–99%; the errors are early-stage leaks that still look like noise.
- **Inference:** the browser runs the downloaded forest on the live feature vector every 250 ms. `POST /api/ml/predict` offers the same server-side.

## API

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Liveness |
| GET | `/api/ml/model` | Trained forest + metrics (accuracy, precision, recall, F1, confusion matrix, per-class, importances), seed, sample counts |
| POST | `/api/ml/retrain` | `{ seed?: int ≥ 0, nTrees?: 5–100 }` → regenerate 4,000 samples and retrain (201). Invalid → 400 |
| GET | `/api/ml/benchmarks` | History of training runs (seed, trees, accuracy, F1, ms) |
| POST | `/api/ml/predict` | `{ features: number[6] }` → `{ label, probabilities }`. Wrong length or non-numbers → 400 |
| POST | `/api/runs` | Save a snapshot (selected segment, its params, rule and ML verdicts, and the whole network's scores). Out-of-range values, unknown labels or segments → 400 |
| GET | `/api/runs` | Latest 50 saved runs |
| GET | `/api/segments` | The 6 segments (id, name, zone, length, pump pressure) with their persisted `inspected` flag |
| PATCH | `/api/segments/:id/inspect` | Toggle (or set with `{ inspected: boolean }`) a segment's inspected status. Unknown id → 404, bad body → 400 |

Malformed JSON → 400; unknown endpoints → 404. The server never crashes on bad input.

## Test report

```text
▶ Zero Leak Lab API
  ✔ serves a model trained on 4,000 samples with an 80/20 split and real test metrics
  ✔ retrains with a new seed and records a benchmark
  ✔ predicts from a 6-feature vector and rejects malformed input
  ✔ saves simulation runs, persists them across a restart, and validates input
✔ Zero Leak Lab API
▶ Random Forest
  ✔ learns a toy problem perfectly and returns probabilities that sum to 1
  ✔ dataset: 1,000 samples per class, 6 features, deterministic per seed
  ✔ trained on physics data, the forest generalises to held-out samples (> 95% accuracy)
✔ Random Forest
▶ Six-segment network
  ✔ has 6 segments across 3 zones
  ✔ normal day: every segment is NORMAL and the queue is sorted by score
  ✔ gradual leak: S3 becomes GRADUAL_LEAK and tops the queue, with pressure / flow / vibration signals
  ✔ sudden burst: S6 becomes SUDDEN_BURST and ranks above the developing S3 leak
  ✔ sensor drift on S5 is a SENSOR_FAULT with a "no digging" action
  ✔ "normal" scenario restores the whole network
✔ Six-segment network
▶ Segment inspection API
  ✔ toggles and persists inspection status; unknown segment → 404
✔ Segment inspection API
▶ Formula engine
  ✔ 5-point SMA averages only the last 5 readings
  ✔ noise-free healthy pipe scores 0 and reads NORMAL
  ✔ score formula: 100·[0.35·ΔP/0.25 + 0.40·ΔQ/0.20 + 0.25·ΔV/0.60], capped at 100
  ✔ acoustic ToA: Δt = (L − 2x)/v and the pinpoint inverts it
✔ Formula engine
▶ Storyboard chapters
  ✔ Chapter 1 · steady state → NORMAL
  ✔ Chapter 2 · 35% crack at 185 m opening slowly → GRADUAL_LEAK, pinpoint ≈ 185 m
  ✔ Chapter 3 · 85% rupture at 320 m → SUDDEN_BURST (score jump ≥ 40 in 3 samples)
  ✔ Chapter 4 · −22% transducer drift, intact pipe → SENSOR_FAULT (not a leak)
  ✔ a slowly growing crack that passes 70 becomes CRITICAL_LEAK, not a burst
✔ Storyboard chapters
▶ Verdict stabiliser (no flicker)
  ✔ ignores a one-tick blip
  ✔ switches only after a new label wins for 4 ticks (1 s), and records when
  ✔ reacts to a burst faster (2 ticks)
  ✔ alternating noise between two labels never changes what is shown
✔ Verdict stabiliser (no flicker)
▶ Alert queue ordering
  ✔ lists only abnormal segments: bursts first, then by when the alert started
✔ Alert queue ordering
▶ Segment repair
  ✔ repairing a burst segment returns it to NORMAL without touching the others
✔ Segment repair
ℹ tests 29
ℹ suites 9
ℹ pass 29
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

## Project layout

```
shared/    physics.ts (pipe model + rule engine) · network.ts (6-segment simulator) · stabilizer.ts (debounced verdicts + alert order)
           insights.ts (plain-language signals/actions)
           dataset.ts (4,000-sample generator) · forest.ts (Random Forest + metrics)
backend/   src/{app.ts, ml.ts, store.ts, server.ts} · tests/{physics, ml, network, stabilizer, api}.test.ts
frontend/  src/App.tsx · lab/{useNetwork.ts, NetworkCanvas.tsx, ControlBar.tsx}
           panels/{InspectionQueue, DiagnosisCard, SignalsReplay, ModelQuality}.tsx
docs/      architecture.md · ai-disclosure.md
```

All data is synthetic, generated by seeded pseudo-random physics simulation. No real utility or personal data is used.

## Licence

MIT. See [LICENSE](LICENSE).

## Technical overview

See [docs/TECHNICAL_OVERVIEW.md](docs/TECHNICAL_OVERVIEW.md) for the innovation, architecture and every algorithm in detail.
