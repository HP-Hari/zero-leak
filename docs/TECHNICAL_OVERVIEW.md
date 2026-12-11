# Zero Leak — Technical Overview

> Water pipeline leak detection using acoustic and flow signals.
> IEEE ComSoc *Takeoff to Tech* · Challenge 03 · SDG 6 (Clean Water) · SDG 9 (Resilient Infrastructure)

This document explains **what we built, why it is new, and exactly how every algorithm works**, from the physics of a leaking main to the trained Random Forest that diagnoses it.

---

## 1. The problem

Hidden leaks in buried water mains can run for weeks or months before anyone sees water on the surface. By then a large volume of treated, pumped water has been lost (non-revenue water), and a small crack may have grown into a burst.

Utilities need a tool that:

1. watches **many pipeline segments at once**,
2. turns noisy sensor data into a **clear leak-likelihood**,
3. tells crews **which pipe to inspect first**, and
4. explains **why**: which signals raised the alert.

---

## 2. Our innovation at a glance

| # | Innovation | Why it matters |
|---|---|---|
| 1 | **Two independent "brains" that cross-check each other.** A transparent rule-based engine *and* a trained Random Forest classify every segment. | The rules give explainability and match the brief. The ML model catches patterns the rules miss and gives a calibrated confidence. When both agree, operators can trust the alert. |
| 2 | **Physics-generated training data.** The ML model is trained on 4,000 samples produced by the *same* hydraulic and acoustic equations that drive the simulation, with random pipes, breaches and sensor noise. | No real leak dataset is needed to bootstrap the model, and the model learns physics, not random correlations. Labels are the true scenario, not the rule output, so the model is not just copying the rules. |
| 3 | **Sensor-fault detection (no false digs).** A hydraulic-acoustic cross-check recognises when *only* the pressure gauge dropped while flow and pipe noise stayed normal. | A drifting transducer is the most common false alarm. Instead of sending a crew to dig up a road, Zero Leak says "Recalibrate the pressure sensor (no digging)". |
| 4 | **Acoustic time-of-arrival pinpointing.** Leak noise reaches the two hydrophones at different times; the difference locates the leak to within about a metre. | The crew gets "dig ≈ 185 m from sensor A" instead of "somewhere on this 520 m pipe". |
| 5 | **Derivative burst detection with episode memory.** A burst is detected by how *fast* the score rises, not just how high it is, and the label stays for the whole incident. | A slowly growing crack and a sudden rupture need different responses (schedule vs dispatch now). |
| 6 | **Debounced, calm alerting.** Verdicts are smoothed and must hold for about 1 s (0.5 s for bursts) before the UI changes. The queue lists only real problems, in a stable order. | Operators are not distracted by flicker from sensor noise; a new entry in the queue always means something real. |
| 7 | **Explainable, plain-language output.** Every alert comes with signal chips ("Pressure ↓ 12.7%", "Flow loss 13.4 L/s", "Vibration ↑ 52%") and a recommended action. | Field crews and managers do not need to read equations to act. |
| 8 | **Fully offline and dependency-free ML.** The Random Forest is implemented from scratch in TypeScript; the trained model is sent to the browser and runs there every 250 ms. | No cloud, no API keys, no Python runtime. It runs on any laptop at a demo or in a control room. |

---

## 3. System architecture

```
                 ┌──────────────────────── shared/ (TypeScript, zero dependencies) ───────────────────────┐
                 │ physics.ts    pipe model · sensor model · rule engine (SMA, score, rules, pinpoint)    │
                 │ network.ts    6-segment network simulator                                              │
                 │ dataset.ts    physics-based synthetic dataset (4,000 samples)                          │
                 │ forest.ts     Random Forest (CART, Gini) + evaluation metrics                          │
                 │ stabilizer.ts debounced verdicts + alert ordering                                      │
                 │ insights.ts   plain-language signals, actions, explanations                            │
                 └───────────────▲─────────────────────────────────────────────────▲──────────────────────┘
                                 │ same code                                       │ same code
 ┌───────────── Backend (Node.js + Express) ─────────────┐     ┌──────────── Frontend (React + Vite) ─────────────┐
 │ ml.ts    generate dataset → 80/20 split → train RF →  │     │ useNetwork   4 Hz clock: simulate 6 segments,    │
 │          evaluate on held-out test set                │ ◄── │              run the forest, stabilise verdicts  │
 │ store.ts JSON files (model, benchmarks, runs,         │ API │ NetworkCanvas 60 fps connected cutaway            │
 │          inspections), atomic writes                  │ ──► │ InspectionQueue · DiagnosisCard · SignalsReplay  │
 │ app.ts   REST API + input validation                  │     │ ModelQuality · ControlBar                        │
 └───────────────────────────────────────────────────────┘     └──────────────────────────────────────────────────┘
```

**The key design choice:** the physics, the rule engine and the ML code live in one shared folder used by both the server and the browser. Training data, live simulation and inference therefore use *identical* equations, so there is no mismatch between how the model was trained and how it is used.

---

## 4. The physical model

Each pipeline segment is a buried ductile-iron main of length **L** (200–1000 m). It is fed by a pump at pressure **P_in** (2–8 bar) and carries two sensor stations: **A** at 0 m (upstream) and **B** at L m (downstream). Each station has a pressure gauge, an ultrasonic flowmeter and an acoustic hydrophone.

### 4.1 Healthy operating point

| Quantity | Model |
|---|---|
| Baseline flow | Q₀ = 120 · √(P_in / 4.5) L/s (flow scales with √pressure, as through an orifice) |
| Baseline pressure at B | P_base = 0.94 · P_in (6% friction loss along the main) |
| Baseline vibration | V_base = 18 dB (quiet, laminar pipe) |

### 4.2 A breach of size s ∈ [0, 1] at x metres from sensor A

| Quantity | Model | Physical reasoning |
|---|---|---|
| Leak flow | q = 0.45 · s^1.3 · Q₀ | Orifice-like discharge that grows faster than linearly with opening |
| Inflow at A | Q_in = Q₀ + 0.4·q | The pump delivers a little more when the line is breached |
| Outflow at B | Q_out = Q₀ − 0.6·q | Customers downstream receive less |
| Pressure at A | P_A = 0.985·P_in · (1 − 0.12·s^1.2) | Upstream pressure sags slightly |
| Pressure at B | P_B = P_base · (1 − 0.45·s^1.2) | Downstream pressure falls strongly |
| Vibration | V = 18 · (1 + 1.6·s^1.1) dB | Escaping water makes the pipe wall "hiss" |
| Acoustic delay | Δt = t_B − t_A = (L − 2x) / v, with v = 1200 m/s | Leak noise travels both ways along the pipe wall at the speed of sound in ductile iron |

### 4.3 Sensor model

Each 250 ms sample adds Gaussian noise scaled by a noise factor σ:

| Sensor | Noise (×σ) |
|---|---|
| Pressure | 0.04 bar |
| Flow | 0.9 L/s |
| Vibration | 0.9 dB |
| Acoustic delay | 1.5 ms |

**Sensor drift** (the fault case): station B's transducer reads P_B · (1 − d) (for example d = 22%), while the true pressure, flow and vibration are unchanged.

Random numbers come from a seeded generator (mulberry32) with Box–Muller Gaussians, so every experiment is reproducible.

---

## 5. The rule-based detection engine

This runs on every sample, for every segment (`FormulaEngine` in `shared/physics.ts`).

### Step 1 — Noise filter: 5-point simple moving average

For each signal X ∈ {P_B, Q_in, Q_out, V}:

  **X̄ = (1/5) · Σ of the last 5 samples**

At 4 samples per second this is a 1.25-second window. It removes sensor noise while still reacting within about a second. The acoustic delay is averaged only over samples that actually contain leak noise, and needs at least 3 of the last 5.

### Step 2 — Normalised deviation features

| Feature | Formula | Meaning |
|---|---|---|
| Pressure drop | ΔP = max(0, (P_base − P̄_B) / P_base) | How far pressure has fallen |
| Flow mismatch | ΔQ = max(0, (Q̄_in − Q̄_out) / Q̄_in) | Water entering but not leaving (conservation of mass) |
| Vibration rise | ΔV = max(0, (V̄ − V_base) / V_base) | How much louder the pipe is |

Only *positive* deviations count: a pressure *rise* is not a leak.

### Step 3 — Weighted leak-likelihood score (0–100)

  **Score = min(100, 100 · [ 0.35 · ΔP/0.25 + 0.40 · ΔQ/0.20 + 0.25 · ΔV/0.60 ])**

- Each feature is divided by its **critical level** (25% pressure drop, 20% flow loss, 60% vibration rise), so all three are on the same scale.
- **Weights:** flow mismatch carries the most (0.40), because a mass-balance gap is the most direct evidence of lost water. Pressure follows (0.35), then vibration (0.25), which is the noisiest signal.

### Step 4 — Derivative burst detection

  **ΔS₃ = S_t − S_(t−3)** (score change over the last 3 samples ≈ 0.75 s)

The engine remembers the **largest ΔS₃ in the current alert episode**: the run of samples with score ≥ 35. A burst therefore keeps its label while it lasts, instead of being relabelled once the score stops climbing.

### Step 5 — Classification rules (checked in this order)

| Verdict | Rule |
|---|---|
| **SENSOR_FAULT** | ΔP > 15% **and** ΔQ < 3% **and** ΔV < 15% (pressure fell, but no water is missing and the pipe is quiet: physically impossible for a real leak) |
| **SUDDEN_BURST** | Score ≥ 70 **and** episode peak ΔS₃ ≥ 40 |
| **CRITICAL_LEAK** | Score ≥ 70, rise was slow |
| **GRADUAL_LEAK** | 35 ≤ Score < 70 |
| **NORMAL** | Score < 35 |

### Step 6 — Acoustic leak pinpointing (time of arrival)

Leak noise starts at x and travels to A (distance x) and to B (distance L − x) at speed v:

  t_A = x / v,  t_B = (L − x) / v  ⇒  Δt = t_B − t_A = (L − 2x) / v

Solving for x:

  **x̂ = (L − v · Δt) / 2**  (clamped to [0, L])

*Example:* L = 500 m, leak at 185 m → Δt = (500 − 370) / 1200 = 108.3 ms → x̂ = (500 − 1200 × 0.1083) / 2 ≈ 185 m. In tests the estimate is within about 1 m with realistic noise.

---

## 6. The machine-learning pipeline

### 6.1 Physics-based synthetic dataset (`shared/dataset.ts`)

Every sample is a short simulated sensor sequence run through the real rule engine. The features are read at the last step.

| Class | How it is generated |
|---|---|
| NORMAL | Intact pipe (30% have a tiny < 3% weep), 4–15 samples |
| GRADUAL_LEAK | Opening ramps up to 8–60% over 10–50 samples; observed anywhere from 35% of the way through the ramp (including the hard, early stage) |
| SUDDEN_BURST | 50–100% opening at once; observed 1–20 samples after rupture (including the first moments, before the average has caught up) |
| SENSOR_FAULT | Transducer drift of 10–32%, pipe intact |

Each sample also gets a random pipe length (200–1000 m), pump pressure (2–8 bar), breach position (5–95% of the length) and noise level (σ = 0.3–2.5). Every sample starts with 6 healthy readings.

- **Size:** 1,000 samples per class, 4,000 in total, shuffled with a seed.
- **Labels:** the true generating scenario, so the model learns the physics independently of our rules.
- **Hard cases on purpose:** early leaks, fresh bursts and mild drifts make the task realistic. A first version without them scored 100%, which is not believable.

### 6.2 The six features

| # | Feature | Source |
|---|---|---|
| 1 | Pressure drop ΔP | Step 2 |
| 2 | Flow mismatch ΔQ | Step 2 |
| 3 | Vibration rise ΔV | Step 2 |
| 4 | Sudden jump (episode peak ΔS₃) | Step 4 |
| 5 | Pressure fluctuation: variance of the last 5 readings of P_B / P_base, × 10⁴ | Captures transients |
| 6 | Leak-noise timing: \|Δt\| in ms (0 when there is no leak noise) | Step 6 |

### 6.3 Random Forest (implemented from scratch, `shared/forest.ts`)

| Setting | Value |
|---|---|
| Trees | 25 CART decision trees |
| Split criterion | Gini impurity: G = 1 − Σ p_k² |
| Split search | For each candidate feature, sort samples and test every midpoint between distinct values; keep the split with the largest impurity decrease |
| Randomness | Bootstrap sample per tree (3,200 draws with replacement); √6 ≈ 2 random features considered at each split |
| Limits | Max depth 12, minimum 2 samples per leaf |
| Prediction | Average of the leaf class distributions across all trees → class probabilities; the verdict is the most probable class |
| Feature importance | Mean decrease in impurity: Σ (gain × node size) per feature, normalised to sum to 1 |
| Determinism | Seeded random generator; the same seed gives the same model |

### 6.4 Training and evaluation

- **Split:** 80/20, 3,200 training samples and **800 held-out test samples** the model never sees.
- **Metrics:** accuracy, macro precision, recall and F1, per-class scores, and a 4×4 confusion matrix.
- **Typical result:** about **98–99% test accuracy**. Bursts and sensor faults are recognised essentially perfectly. The few errors are very early gradual leaks that still look like normal noise, which is also where a human would hesitate.
- **Training time:** about 0.1–0.2 s. "Retrain ML Model" regenerates all 4,000 samples with a new seed, retrains and re-evaluates live. Every run is stored as a benchmark.

### 6.5 Live inference

The trained forest (about 60 KB of JSON) is downloaded once. On every 250 ms tick the browser:

1. builds each segment's 6-feature vector with the rule engine,
2. runs all 25 trees,
3. passes the probabilities through the **verdict stabiliser** (Section 7).

---

## 7. Calm, reliable alerting (`shared/stabilizer.ts`)

Raw per-sample predictions can flicker when a signal sits near a decision boundary. Two mechanisms prevent this:

1. **Probability smoothing:** an exponential moving average, p̂ ← p̂ + 0.35 · (p − p̂).
2. **Hold-before-switch:**
   - a new verdict is shown only after it has been the top class for **4 consecutive ticks (1 s)**;
   - **bursts need only 2 ticks (0.5 s)**, because they are urgent;
   - a one-tick blip, or noise alternating between two classes, never changes what is displayed.

**Risk** = 1 − P(normal).

**Inspection queue order:**

- Only abnormal segments are listed.
- Urgency tier comes first: burst → gradual leak → sensor fault.
- Within a tier, the alert that started first comes first.
- Live score noise therefore never reshuffles the list.
- New alerts animate in; resolved ones animate out.
- Healthy segments appear in a compact "All clear" row.

---

## 8. Explainability (`shared/insights.ts`)

**Signals behind an alert** (shown as chips):

| Chip | Shown when | Red (severe) when |
|---|---|---|
| Pressure ↓ x% | ΔP ≥ 5% | ΔP ≥ 15% |
| Flow loss x L/s | ΔQ ≥ 3% | ΔQ ≥ 12% |
| Vibration ↑ x% | ΔV ≥ 15% | ΔV ≥ 60% |
| Sudden jump | the rule engine says burst | always |
| Sensor drift suspected · Flow & noise normal | the drift cross-check fired | (shown in violet) |

**Recommended action** for each ML verdict:

| Verdict | Action |
|---|---|
| Normal | No action needed |
| Gradual leak | Schedule an inspection: dig ≈ X m from sensor A |
| Sudden burst | Dispatch a crew now: dig ≈ X m from sensor A |
| Sensor fault | Recalibrate the pressure sensor (no digging) |

Each verdict also comes with a one-sentence explanation.

---

## 9. The six-segment network (`shared/network.ts`)

| Zone | Main | Segments (length, pump pressure) |
|---|---|---|
| A · North district | Header → S1 → J1 → S2 | S1 North Trunk Main (650 m, 4.6 bar), S2 East Feeder (480 m, 4.4 bar) |
| B · Central & south | Header → S4 → J2 → S3 | S4 Central Sub-Main (550 m, 4.3 bar), S3 South Loop (520 m, 4.5 bar) |
| C · West & old town | Header → S5 → J3 → S6 | S5 West Connector (410 m, 4.0 bar), S6 Old Town Line (600 m, 4.2 bar) |

- **Simulation:** each segment has its own sensors, rule engine, random stream and a 5-minute history (1,200 samples), all stepped together at 4 Hz.

**Demo scenarios:**

| Scenario | What happens |
|---|---|
| Normal day | Every segment returns to healthy, with fresh filters |
| Gradual leak | A crack on S3 at 185 m grows from 0 to 35% over 10 s |
| Sudden burst | S6 ruptures to 85% at 320 m after 1 s |
| Sensor drift | S5's pressure gauge drifts 22% low |

- **Repair segment:** seals the breach and recalibrates the sensor on one segment only.

---

## 10. Visualisation (60 fps HTML5 Canvas)

The network canvas draws the whole system as one connected engineering cutaway:

- **Ground:** asphalt road with lane markings, kerb and grass verge, stratified soil, and gravel bedding around every main.
- **Pump** with a rotating impeller, feeding a vertical **distribution header**, which feeds three zone mains through tees, with flanged junctions J1–J3 between segments.
- **Each segment at full size:** ductile-iron walls with a metallic gradient, flanges every 100 m, pressure gauges whose needles follow the live readings, flowmeter collars with live displays, and hydrophones whose LEDs flash when leak noise arrives.
- **Fluid:**
  - a full water column with a **parabolic velocity profile**, u ∝ 1 − 0.85·r² (faster in the centre, slower at the walls);
  - downstream of a breach the water visibly slows and thins, proportional to Q_out;
  - turbulent eddies swirl at the breach.
- **Breach:**
  - a crack (< 55% opening) seeps water and darkens a growing wet-soil zone;
  - a rupture (≥ 55%) blows the wall open and sends a high-velocity jet upward.
- **Acoustics:** sound pulses travel both ways along the pipe wall in slow motion and light each hydrophone on arrival. Markers show the *actual* breach vs the *estimated* position.
- **Interaction:** click a segment to select it; click again to place a breach at that metre mark. Sliders control length, pump pressure, breach size and position, noise and sensor drift.

---

## 11. Backend and persistence

- **Express + TypeScript**, storing data in local JSON files (`backend/data/`) with **atomic writes** (temp file, then rename), so a crash can never leave a half-written file.
- **Persisted:** the trained model, training benchmarks, saved simulation snapshots, and per-segment "inspected" status. "Inspected" clears automatically when a segment returns to normal.
- **API:**

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness |
| GET | `/api/ml/model` | Trained forest + test metrics |
| POST | `/api/ml/retrain` | Regenerate data and retrain (`seed`, `nTrees` 5–100) |
| GET | `/api/ml/benchmarks` | Training history |
| POST | `/api/ml/predict` | Server-side prediction for a 6-feature vector |
| GET / PATCH | `/api/segments`, `/api/segments/:id/inspect` | Segments and inspection status |
| GET / POST | `/api/runs` | Saved snapshots (selected segment + whole-network scores) |

- **Validation:**
  - bad input returns HTTP 400 with a clear message (wrong feature count, out-of-range parameters, unknown labels or segments, malformed JSON);
  - unknown segments or endpoints return HTTP 404;
  - the server never crashes on bad input.

---

## 12. Quality assurance

- **29 automated tests** (Node's built-in test runner + supertest), run on every push by **GitHub Actions** together with the frontend type-check and build:

| Area | What is tested |
|---|---|
| Formula engine | SMA window, exact score formula, time-of-arrival relation and its inversion |
| Scenarios | Normal / gradual / burst / drift produce the right verdicts; a slow crack becomes CRITICAL, not BURST |
| Machine learning | Dataset balance and determinism; forest correctness; generalisation to held-out data (> 95%) |
| Network | 6 segments in 3 zones; scenario behaviour; repair; queue ordering |
| Stabiliser | Blips ignored; 1-second hold; fast burst switch; noise immunity |
| API | Model serving (4,000 / 3,200 / 800), retraining, prediction, persistence across a restart, 400/404 handling |

- **Offline:** runs entirely on a laptop with no external services.

---

## 13. Limitations and future work

- **Simplified physics.** The hydraulic and acoustic models are steady-state, monotonic approximations chosen for clarity. Future work: full transient (water-hammer) simulation.
- **Independent segments.** Segments are simulated independently; flow does not yet carry through from S1 to S2. Future work: network-wide mass balance across junctions.
- **Assumed wave speed.** 1200 m/s is typical for ductile iron; real deployments would calibrate it per pipe material and diameter.
- **Synthetic training data.** The model is trained on simulated data only. With real labelled field data, the same pipeline could be fine-tuned, and the physics-generated data would then act as a pre-training and augmentation source.
- **More sensors.** Temperature, soil moisture and satellite data could be added as extra features.

---

## 14. Technology summary

| Layer | Technology |
|---|---|
| Shared core | TypeScript (physics, rules, dataset, Random Forest, stabiliser): no external ML libraries |
| Backend | Node.js, Express, TypeScript (tsx), JSON file storage |
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, HTML5 Canvas, Recharts, Lucide icons |
| Testing / CI | Node test runner, supertest, GitHub Actions |
| Runtime | 100% offline, no API keys |
