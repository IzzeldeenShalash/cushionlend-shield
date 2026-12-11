/**
 * Isolation forest (Liu, Ting and Zhou, 2008): an unsupervised anomaly
 * model. Each tree splits a random sample on random features at random
 * thresholds; a point that is isolated in few splits is unusual. Training is
 * deterministic for a given seed, and both the tree count and the sample
 * size are capped, so the work per training run is bounded.
 */

/** Hard caps on one forest, whatever the options ask for. */
export const FOREST_LIMITS = {
  maxTrees: 256,
  maxSampleSize: 512,
} as const;

export type ForestOptions = {
  /** Trees in the forest (1 to 256; default 100). */
  trees?: number;
  /** Rows sampled per tree, without replacement (2 to 512; default 256). */
  sampleSize?: number;
  /** PRNG seed; the same rows and seed always give the same forest. */
  seed?: number;
};

export type IsolationNode =
  | { leaf: true; size: number }
  | {
      leaf: false;
      feature: number;
      threshold: number;
      left: IsolationNode;
      right: IsolationNode;
    };

export type IsolationForest = {
  trees: IsolationNode[];
  /** Rows each tree was grown from (the sample size actually used). */
  sampleSize: number;
  /** Depth at which growth stops: ceil(log2(sampleSize)). */
  heightLimit: number;
  dimensions: number;
  seed: number;
  /**
   * Mean split credit per feature over the training rows; the reference
   * for which features isolate one row more than they isolate a typical one.
   */
  baseline: number[];
};

/** Mulberry32: a small, fast, seeded PRNG giving floats in [0, 1). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const EULER = 0.5772156649015329;

/**
 * Average path length of an unsuccessful search in a binary search tree of
 * n points: the normaliser c(n) of the anomaly score.
 */
export function averagePathLength(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + EULER) - (2 * (n - 1)) / n;
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, Math.floor(v)));

function grow(
  rows: readonly (readonly number[])[],
  members: number[],
  depth: number,
  limit: number,
  dimensions: number,
  random: () => number,
): IsolationNode {
  if (depth >= limit || members.length <= 1)
    return { leaf: true, size: members.length };
  // Only features that vary within this node can split it.
  const ranges: { feature: number; min: number; max: number }[] = [];
  for (let f = 0; f < dimensions; f++) {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const i of members) {
      const v = (rows[i] as readonly number[])[f] as number;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (max > min) ranges.push({ feature: f, min, max });
  }
  if (!ranges.length) return { leaf: true, size: members.length };
  const pick = ranges[Math.floor(random() * ranges.length)] as {
    feature: number;
    min: number;
    max: number;
  };
  const threshold = pick.min + random() * (pick.max - pick.min);
  const left: number[] = [];
  const right: number[] = [];
  for (const i of members)
    (((rows[i] as readonly number[])[pick.feature] as number) < threshold
      ? left
      : right
    ).push(i);
  return {
    leaf: false,
    feature: pick.feature,
    threshold,
    left: grow(rows, left, depth + 1, limit, dimensions, random),
    right: grow(rows, right, depth + 1, limit, dimensions, random),
  };
}

/** The leaf a row reaches, the split features on the way, and its depth. */
function walk(tree: IsolationNode, row: readonly number[]) {
  const features: number[] = [];
  let node = tree;
  while (!node.leaf) {
    features.push(node.feature);
    node = (row[node.feature] ?? 0) < node.threshold ? node.left : node.right;
  }
  return {
    features,
    length: features.length + averagePathLength(node.size),
  };
}

/** Path length h(x) of one row in one tree, with the leaf-size correction. */
export function pathLength(tree: IsolationNode, row: readonly number[]) {
  return walk(tree, row).length;
}

/** Deepest split level of a tree (0 for a lone leaf). */
export function treeDepth(tree: IsolationNode): number {
  return tree.leaf
    ? 0
    : 1 + Math.max(treeDepth(tree.left), treeDepth(tree.right));
}

/**
 * Split credit per feature for one row: each split on its path counts
 * 1 / (path length), so features that isolate it early weigh most.
 * Averaged over the trees.
 */
function credit(
  forest: Pick<IsolationForest, "trees" | "dimensions">,
  row: readonly number[],
) {
  const out = new Array<number>(forest.dimensions).fill(0);
  for (const tree of forest.trees) {
    const { features, length } = walk(tree, row);
    if (length <= 0) continue;
    for (const f of features) out[f] = (out[f] as number) + 1 / length;
  }
  return out.map((v) => v / Math.max(1, forest.trees.length));
}

/**
 * Train a forest on rows of equal length. Throws on fewer than two rows,
 * ragged rows or non-finite values: the caller decides what "not enough
 * data" means.
 */
export function trainForest(
  rows: readonly (readonly number[])[],
  options: ForestOptions = {},
): IsolationForest {
  if (rows.length < 2) throw new RangeError("At least two rows are needed.");
  const dimensions = (rows[0] as readonly number[]).length;
  for (const row of rows)
    if (row.length !== dimensions || !row.every(Number.isFinite))
      throw new RangeError("Rows must be finite and of equal length.");
  const trees = clamp(options.trees ?? 100, 1, FOREST_LIMITS.maxTrees);
  const sampleSize = Math.min(
    rows.length,
    clamp(options.sampleSize ?? 256, 2, FOREST_LIMITS.maxSampleSize),
  );
  const seed = (options.seed ?? 1) >>> 0;
  const random = seededRandom(seed);
  const heightLimit = Math.ceil(Math.log2(sampleSize));
  const index = rows.map((_, i) => i);
  const grown: IsolationNode[] = [];
  for (let t = 0; t < trees; t++) {
    // Partial Fisher-Yates: the first sampleSize entries are the sample.
    for (let i = 0; i < sampleSize; i++) {
      const j = i + Math.floor(random() * (index.length - i));
      const swap = index[i] as number;
      index[i] = index[j] as number;
      index[j] = swap;
    }
    grown.push(
      grow(
        rows,
        index.slice(0, sampleSize),
        0,
        heightLimit,
        dimensions,
        random,
      ),
    );
  }
  const forest = { trees: grown, dimensions };
  const baseline = new Array<number>(dimensions).fill(0);
  for (const row of rows)
    credit(forest, row).forEach((v, f) => {
      baseline[f] = (baseline[f] as number) + v / rows.length;
    });
  return { trees: grown, sampleSize, heightLimit, dimensions, seed, baseline };
}

/**
 * Anomaly score s = 2^(-E[h(x)] / c(sampleSize)), in (0, 1]. Around 0.5 or
 * below is ordinary; close to 1 is isolated much sooner than usual.
 */
export function anomalyScore(
  forest: IsolationForest,
  row: readonly number[],
): number {
  let total = 0;
  for (const tree of forest.trees) total += pathLength(tree, row);
  const mean = total / Math.max(1, forest.trees.length);
  const c = averagePathLength(forest.sampleSize);
  return c > 0 ? 2 ** (-mean / c) : 0.5;
}

/**
 * Which features isolate this row more than they isolate a typical training
 * row: its split credit over the training baseline, per feature. A ratio
 * above 1 means the feature helps single this row out. An approximation in
 * the spirit of depth-based feature importance, for plain explanations.
 */
export function featureContributions(
  forest: IsolationForest,
  row: readonly number[],
): number[] {
  return credit(forest, row).map((v, f) => {
    const base = forest.baseline[f] ?? 0;
    return base > 0 ? v / base : 0;
  });
}
