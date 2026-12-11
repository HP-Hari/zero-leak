import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateDataset } from '../../shared/dataset.ts';
import { argmax, evaluate, predictProba, trainForest } from '../../shared/forest.ts';
import { CLASSES, mulberry32 } from '../../shared/physics.ts';

describe('Random Forest', () => {
  it('learns a toy problem perfectly and returns probabilities that sum to 1', () => {
    const rnd = mulberry32(11); // deterministic: no flaky test runs
    const X = Array.from({ length: 200 }, (_, i) => [i % 2, rnd()]);
    const y = X.map((x) => x[0]);
    const f = trainForest(X, y, 2, { nTrees: 5, seed: 3 });
    const p = predictProba(f, [1, 0.5]);
    assert.equal(argmax(p), 1);
    assert.ok(Math.abs(p[0] + p[1] - 1) < 1e-9);
    assert.ok(f.importances[0] > 0.9); // the informative feature dominates
  });

  it('dataset: 1,000 samples per class, 6 features, deterministic per seed', () => {
    const a = generateDataset(50, 9);
    const b = generateDataset(50, 9);
    assert.equal(a.length, 200);
    assert.deepEqual(a[0], b[0]);
    assert.equal(a[0].x.length, 6);
    for (let c = 0; c < CLASSES.length; c++) assert.equal(a.filter((s) => s.y === c).length, 50);
  });

  it('trained on physics data, the forest generalises to held-out samples (> 95% accuracy)', () => {
    const data = generateDataset(300, 5);
    const train = data.slice(0, 960);
    const test = data.slice(960);
    const f = trainForest(train.map((s) => s.x), train.map((s) => s.y), 4, { nTrees: 15, seed: 5 });
    const m = evaluate(f, test.map((s) => s.x), test.map((s) => s.y));
    assert.ok(m.accuracy > 0.95, `accuracy ${m.accuracy}`);
    assert.equal(m.confusion.flat().reduce((a, b) => a + b, 0), test.length);
  });
});
