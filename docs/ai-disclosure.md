# AI Disclosure

| Tool | Used for |
|---|---|
| **Google Gemini** | Drafting the written challenge specification (please confirm or edit this line). |
| **Anthropic Claude (Claude Code)** | Generating the shared physics/formula engine, dataset generator, Random Forest implementation, Express API, React/Canvas front end, tests and documentation, from the team's specification. |

## How generated work was verified

- **Formulas:** unit tests check the 5-point SMA, the exact score formula, the acoustic time-of-arrival relation and its inversion, and that each of the four storyboard chapters produces its required label (including a slowly growing crack that becomes CRITICAL rather than BURST).
- **ML:** tests check that the dataset is balanced, deterministic per seed and 6-dimensional; that the forest learns a toy problem perfectly; and that it generalises to held-out physics samples (> 95%). Test-set accuracy, the confusion matrix and feature importances are shown in the app, computed on 800 held-out samples rather than the training data.
- **API:** tests cover model serving (4,000 / 3,200 / 800), retraining, prediction, persistence of runs and the model across a restart, and 400/404 responses for malformed input.
- **UI:** the lab was driven end to end in a headless browser through all four chapters. Physics and ML agreed on NORMAL, GRADUAL_LEAK, SUDDEN_BURST and SENSOR_FAULT. Also covered: click-to-place breach (pinpoint error < 1 m), retraining and saving runs. Screenshots were reviewed for layout problems.
