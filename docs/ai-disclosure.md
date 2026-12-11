# AI Disclosure

| Tool | Used for |
|---|---|
| **Google Gemini** | Turning the Challenge 03 brief into the written specification (`zero_leak_complete_specification_claude_prompt.md`): stack, schema, scoring formula, API contract and UI layout. |
| **Anthropic Claude (Claude Code, Opus model)** | Reviewing that specification, proposing changes (burst vs critical classification by onset rate, balanced network baselines, realistic acoustic delays, metering tolerance on loss), and generating and refactoring the backend, frontend, tests and documentation. |

## What the team decided

The team chose the feature set: acoustic pinpoint, time-to-critical countdown, sensor-fault cross-validation, junction mass balance, NRW cost and valve isolation. The team also reviewed and approved each change the AI proposed before implementation. The changes are recorded under "Deviation from the brief" in `architecture.md`.

## How generated work was verified

- **Maths:** unit tests in `backend/tests/algorithm.test.ts` reproduce the spec's worked example (score 69) and the band edges (34/35/69/70). They also check the sensor-fault rule, burst-vs-slow-climb onset detection, the leak-distance formula, the trend slope / countdown, and the exact wording of every reason string.
- **API:** `backend/tests/api.test.ts` runs the real Express app against a temporary SQLite file. It covers seeded classification, the live burst, the gradual-leak escalation sequence, the sensor fault, persistence across a simulated server restart (crew status and valve state), valve isolation of downstream pipes, 400/404 handling for eight kinds of invalid input plus malformed JSON, junction balance and valve isolation.
- **UI:** the dashboard was driven end to end in a headless browser: manual reading (invalid → 400 shown inline, valid → 201), selecting pipes on the map, replay slider, raw/SMA toggle, valve isolation drawer, Dispatch Crew persistence, the live feed and gauge jitter, valve shut-off on the map, the live clock at 1×–20× with auto incidents, crew dispatch → on-site repair → recovery, the 2D and 3D twins (including camera auto-zoom), and the full Demo Tour including its reload-and-verify step. Screenshots were reviewed for layout problems.
- All data is synthetic. No personal or real utility data was given to any AI tool.
