import { generateDataset } from '../../shared/dataset.ts';
import { evaluate, trainForest, type Forest, type Metrics } from '../../shared/forest.ts';
import { CLASSES, FEATURE_NAMES } from '../../shared/physics.ts';

export const SAMPLES_PER_CLASS = 1000;
export const TRAIN_FRACTION = 0.8;

export interface TrainedModel {
  forest: Forest;
  metrics: Metrics;
  classes: readonly string[];
  features: readonly string[];
  seed: number;
  nTrees: number;
  samples: { total: number; train: number; test: number };
  trainMs: number;
  trainedAt: string;
}

/** Generate 4,000 physics samples, split 80/20, train the forest, evaluate on the held-out 800. */
export function trainModel(seed: number, nTrees = 25): TrainedModel {
  const t0 = performance.now();
  const data = generateDataset(SAMPLES_PER_CLASS, seed);
  const cut = Math.round(data.length * TRAIN_FRACTION);
  const train = data.slice(0, cut);
  const test = data.slice(cut);
  const forest = trainForest(
    train.map((s) => s.x),
    train.map((s) => s.y),
    CLASSES.length,
    { nTrees, seed },
  );
  const metrics = evaluate(
    forest,
    test.map((s) => s.x),
    test.map((s) => s.y),
  );
  return {
    forest,
    metrics,
    classes: CLASSES,
    features: FEATURE_NAMES,
    seed,
    nTrees,
    samples: { total: data.length, train: train.length, test: test.length },
    trainMs: Math.round(performance.now() - t0),
    trainedAt: new Date().toISOString(),
  };
}
