/**
 * Random Forest classifier (CART trees, Gini impurity) — dependency-free and deterministic.
 * Training: bootstrap sampling + random feature subsets at each split.
 * Feature importance: mean decrease in impurity, normalised to sum to 1.
 */
import { mulberry32, type Rng } from './physics';

export type TreeNode = { f: number; t: number; l: TreeNode; r: TreeNode } | { p: number[] };

export interface Forest {
  trees: TreeNode[];
  nClasses: number;
  nFeatures: number;
  importances: number[];
}

export interface ForestOptions {
  nTrees: number;
  maxDepth: number;
  minLeaf: number;
  mtry: number;
  seed: number;
}

const gini = (counts: number[], n: number) => {
  if (n === 0) return 0;
  let s = 1;
  for (const c of counts) s -= (c / n) ** 2;
  return s;
};

function buildTree(X: number[][], y: number[], idx: number[], depth: number, o: ForestOptions, nClasses: number, rng: Rng, imp: number[]): TreeNode {
  const counts = new Array(nClasses).fill(0);
  for (const i of idx) counts[y[i]]++;
  const n = idx.length;
  const parentG = gini(counts, n);
  if (depth >= o.maxDepth || n < 2 * o.minLeaf || parentG === 0) return { p: counts.map((c) => c / n) };

  // random subset of features (Fisher–Yates partial shuffle)
  const feats = Array.from({ length: X[0].length }, (_, i) => i);
  for (let i = 0; i < o.mtry; i++) {
    const j = i + Math.floor(rng() * (feats.length - i));
    [feats[i], feats[j]] = [feats[j], feats[i]];
  }

  let best = { gain: 0, f: -1, t: 0 };
  for (const f of feats.slice(0, o.mtry)) {
    const sorted = [...idx].sort((a, b) => X[a][f] - X[b][f]);
    const left = new Array(nClasses).fill(0);
    const right = [...counts];
    for (let k = 0; k < n - 1; k++) {
      const c = y[sorted[k]];
      left[c]++;
      right[c]--;
      const v = X[sorted[k]][f];
      const vNext = X[sorted[k + 1]][f];
      if (v === vNext || k + 1 < o.minLeaf || n - k - 1 < o.minLeaf) continue;
      const g = parentG - ((k + 1) / n) * gini(left, k + 1) - ((n - k - 1) / n) * gini(right, n - k - 1);
      if (g > best.gain) best = { gain: g, f, t: (v + vNext) / 2 };
    }
  }
  if (best.f < 0) return { p: counts.map((c) => c / n) };

  imp[best.f] += best.gain * n;
  const li: number[] = [];
  const ri: number[] = [];
  for (const i of idx) (X[i][best.f] <= best.t ? li : ri).push(i);
  return {
    f: best.f,
    t: best.t,
    l: buildTree(X, y, li, depth + 1, o, nClasses, rng, imp),
    r: buildTree(X, y, ri, depth + 1, o, nClasses, rng, imp),
  };
}

export function trainForest(X: number[][], y: number[], nClasses: number, opts: Partial<ForestOptions> = {}): Forest {
  const o: ForestOptions = { nTrees: 25, maxDepth: 12, minLeaf: 2, mtry: Math.max(1, Math.round(Math.sqrt(X[0].length))), seed: 1, ...opts };
  const rng = mulberry32(o.seed);
  const imp = new Array(X[0].length).fill(0);
  const trees: TreeNode[] = [];
  for (let t = 0; t < o.nTrees; t++) {
    const boot = Array.from({ length: X.length }, () => Math.floor(rng() * X.length));
    trees.push(buildTree(X, y, boot, 0, o, nClasses, rng, imp));
  }
  const total = imp.reduce((a, b) => a + b, 0) || 1;
  return { trees, nClasses, nFeatures: X[0].length, importances: imp.map((v) => v / total) };
}

function leaf(node: TreeNode, x: number[]): number[] {
  let n = node;
  while (!('p' in n)) n = x[n.f] <= n.t ? n.l : n.r;
  return n.p;
}

/** Class probabilities = mean of the leaf class distributions across trees. */
export function predictProba(forest: Forest, x: number[]): number[] {
  const out = new Array(forest.nClasses).fill(0);
  for (const t of forest.trees) leaf(t, x).forEach((p, i) => (out[i] += p / forest.trees.length));
  return out;
}

export const argmax = (xs: number[]) => xs.reduce((best, v, i) => (v > xs[best] ? i : best), 0);

export interface Metrics {
  accuracy: number;
  precision: number; // macro
  recall: number; // macro
  f1: number; // macro
  perClass: { precision: number; recall: number; f1: number; support: number }[];
  confusion: number[][]; // [actual][predicted]
}

export function evaluate(forest: Forest, X: number[][], y: number[]): Metrics {
  const k = forest.nClasses;
  const confusion = Array.from({ length: k }, () => new Array(k).fill(0));
  X.forEach((x, i) => confusion[y[i]][argmax(predictProba(forest, x))]++);
  const perClass = confusion.map((row, c) => {
    const tp = row[c];
    const support = row.reduce((a, b) => a + b, 0);
    const predicted = confusion.reduce((a, r) => a + r[c], 0);
    const precision = predicted ? tp / predicted : 0;
    const recall = support ? tp / support : 0;
    return { precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0, support };
  });
  const avg = (key: 'precision' | 'recall' | 'f1') => perClass.reduce((a, c) => a + c[key], 0) / k;
  const correct = confusion.reduce((a, row, c) => a + row[c], 0);
  return { accuracy: correct / X.length, precision: avg('precision'), recall: avg('recall'), f1: avg('f1'), perClass, confusion };
}
