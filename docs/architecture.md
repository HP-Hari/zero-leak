# Zero Leak — Architecture

```
 ┌──────────────────────────── Browser (React + Vite) ─────────────────────────────┐
 │  useNetwork (4 Hz clock over NetworkSim: 6 segments, demo scenarios)             │
 │     │  sampleSensors(params) ──► FormulaEngine.push() ──► Evaluation + 6 features │
 │     │                                                     │                      │
 │     │                                   predictProba(forest, features) ◄─────────┤
 │     ▼                                                                            │
 │  PipeCanvas (60 fps: trueState(params) drives fluid, breach, acoustics, gauges)  │
 │  ZoneView · InspectionQueue · DiagnosisCard · SignalsReplay · ModelQuality       │
 └───────────────────────────────┬─────────────────────────────────────────────────┘
                                 │ /api (Vite proxy)
 ┌───────────────────────────────▼──────── Express API ────────────────────────────┐
 │ ml.ts: generateDataset(1000/class) → 80/20 split → trainForest(25) → evaluate()  │
 │ store.ts: backend/data/{model,benchmarks,runs}.json (atomic writes)              │
 └──────────────────────────────────────────────────────────────────────────────────┘
        both sides import the same shared/physics.ts, dataset.ts, forest.ts
```

## 0. Network and UI

`shared/network.ts` runs six independent segments (S1–S6, Zones A–C), each with its own sensors, rule engine and 5-minute history, stepped together every 250 ms. Demo scenarios script one segment at a time: gradual crack on S3, burst on S6, drift on S5. `rankQueue()` orders segments by ML risk (1 − P(normal)), then by leak score. `shared/insights.ts` turns each evaluation into plain-language signal chips, a recommended action and a one-line explanation. **The UI shows only these results and the ML verdict; no formulas are displayed.** The browser runs the trained forest on each segment's features every tick. Inspection status persists in `backend/data/inspections.json`.

## 1. Physical model (`trueState`)

With pump pressure P_in, baseline flow Q₀ = 120·√(P_in/4.5) L/s, baseline downstream pressure P_base = 0.94·P_in, breach opening s ∈ [0, 1] at x metres from sensor A:

| Quantity | Model |
|---|---|
| Leak flow | q = 0.45·s^1.3·Q₀ (orifice-like) |
| Inflow / outflow | Q_in = Q₀ + 0.4q · Q_out = Q₀ − 0.6q |
| Pressure at B | P_B = P_base·(1 − 0.45·s^1.2) |
| Vibration | V = 18 dB·(1 + 1.6·s^1.1) |
| Acoustic delay | Δt = t_B − t_A = (L − 2x)/v, v = 1200 m/s (0 when there is no leak) |
| Sensor drift | station B reads P_B·(1 − d) while everything else is unchanged |

Sensors add Gaussian noise scaled by σ: 0.04 bar, 0.9 L/s, 0.9 dB, 1.5 ms. Samples arrive every 250 ms.

## 2. Formula engine (`FormulaEngine.push`)

Exactly the steps in the README table: 5-pt SMA → ΔP/ΔQ/ΔV → weighted score → ΔS₃ → rule classification → pinpoint. The burst rule uses the **peak ΔS₃ within the current alert episode** (consecutive samples with S ≥ 35). That way a rupture stays a SUDDEN_BURST after the derivative settles, instead of decaying to CRITICAL a second later. A slowly growing crack that crosses 70 never jumps ≥ 40 in 3 samples, so it is CRITICAL_LEAK.

**Assumption note:** the challenge brief's formula symbols were not legible in the copy we received. The thresholds above (25% / 20% / 60% critical deviations, 0.35 / 0.40 / 0.25 weights, 35 / 70 bands, 40-point jump, 15% / 3% / 15% drift cross-check, v = 1200 m/s) follow the team's earlier specification.

## 3. Dataset and model

`simulateScenario(class)` runs 6 healthy samples, then the scenario:

| Class | Scenario |
|---|---|
| NORMAL | intact pipe (30% have a sub-3% weep), 4–15 more samples |
| GRADUAL_LEAK | opening ramps to 8–60% over 10–50 samples; observed from 35% of the ramp onward |
| SUDDEN_BURST | 50–100% opening at once; observed 1–20 samples after rupture |
| SENSOR_FAULT | drift 10–32%, pipe intact |

The label is the generating scenario (ground truth), not the rule output, so the forest learns the physics rather than copying the rules. CART trees split on Gini impurity over √6 random features per node, with bootstrap sampling. Importance is the impurity decrease weighted by node size, normalised. Metrics are computed on the 800 held-out samples.

## 4. Sample payloads

```http
POST /api/ml/predict
{ "features": [0.37, 0.32, 1.34, 99, 0.84, 115.6] }
→ 200 { "label": "SUDDEN_BURST", "probabilities": { "NORMAL": 0, "GRADUAL_LEAK": 0, "SUDDEN_BURST": 1, "SENSOR_FAULT": 0 } }

POST /api/ml/predict
{ "features": [1, 2, 3] }
→ 400 { "error": "features must be an array of 6 finite numbers: pressureDropPct, ..." }

POST /api/runs
{ "chapter": 2, "params": { "length": 500, "inletPressure": 4.5, "breachPos": 185, "breachSize": 0.35, "noise": 1, "drift": 0 },
  "physics": { "label": "GRADUAL_LEAK", "score": 61, "pinpoint": 184.6 }, "ml": { "label": "GRADUAL_LEAK", "confidence": 0.96 } }
→ 201 { "id": 1, "savedAt": "…", … }
```

## 5. Limitations

- The hydraulic and acoustic models are simplified, monotonic engineering approximations, chosen for teaching clarity rather than full transient (water-hammer) simulation.
- Wave speed depends on pipe material and diameter; 1200 m/s is typical for ductile iron.
- The ML model is trained only on synthetic data from this model; field use would need real labelled data.
- Acoustic waves are drawn in slow motion; the labelled arrival times are the real-speed values.
