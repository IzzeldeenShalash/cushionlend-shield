// Isolation forest: reproducible for a seed, bounded in size and depth,
// and it ranks planted outliers above the bulk of synthetic data.
import { describe, expect, it } from "vitest";
import {
  anomalyScore,
  averagePathLength,
  FOREST_LIMITS,
  featureContributions,
  seededRandom,
  trainForest,
  treeDepth,
} from "../src/index.js";

/** A Gaussian-ish cloud around the origin from a fixed seed. */
function cloud(n: number, dims: number, seed = 7) {
  const random = seededRandom(seed);
  const normal = () =>
    Array.from({ length: 6 }, random).reduce((a, b) => a + b, 0) - 3;
  return Array.from({ length: n }, () => Array.from({ length: dims }, normal));
}

describe("seeded random", () => {
  it("repeats for a seed and stays in [0, 1)", () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const xs = Array.from({ length: 1000 }, a);
    expect(Array.from({ length: 1000 }, b)).toEqual(xs);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(seededRandom(43)()).not.toBe(xs[0]);
  });
});

describe("isolation forest", () => {
  it("is deterministic for a fixed seed", () => {
    const rows = cloud(300, 4);
    const one = trainForest(rows, { seed: 11, trees: 50 });
    const two = trainForest(rows, { seed: 11, trees: 50 });
    expect(two).toEqual(one);
    const probe = [0.3, -1.2, 2.5, 0];
    expect(anomalyScore(two, probe)).toBe(anomalyScore(one, probe));
    const other = trainForest(rows, { seed: 12, trees: 50 });
    expect(other.trees).not.toEqual(one.trees);
  });

  it("scores outliers higher than inliers", () => {
    const rows = cloud(400, 3);
    const outliers = [
      [8, 8, 8],
      [-9, 0, 0],
      [0, 7.5, -7.5],
    ];
    const forest = trainForest([...rows, ...outliers], { seed: 3 });
    const inlier = rows.map((r) => anomalyScore(forest, r));
    const mean = inlier.reduce((a, b) => a + b, 0) / inlier.length;
    const highest = Math.max(...inlier);
    for (const o of outliers) {
      const s = anomalyScore(forest, o);
      expect(s).toBeGreaterThan(0.6);
      expect(s).toBeGreaterThan(mean + 0.15);
      expect(s).toBeGreaterThanOrEqual(highest - 0.05);
    }
    expect(mean).toBeLessThan(0.5);
    // The coordinate that sets an outlier apart is the one credited.
    const c = featureContributions(forest, [0, 0, 12]);
    expect(c.indexOf(Math.max(...c))).toBe(2);
    expect(c[2]).toBeGreaterThan(1);
  });

  it("bounds trees, sample size and depth", () => {
    const rows = cloud(2000, 2);
    const forest = trainForest(rows, {
      trees: 10_000,
      sampleSize: 100_000,
      seed: 5,
    });
    expect(forest.trees).toHaveLength(FOREST_LIMITS.maxTrees);
    expect(forest.sampleSize).toBe(FOREST_LIMITS.maxSampleSize);
    expect(forest.heightLimit).toBe(Math.ceil(Math.log2(512)));
    for (const tree of forest.trees)
      expect(treeDepth(tree)).toBeLessThanOrEqual(forest.heightLimit);
    const small = trainForest(rows.slice(0, 20), { trees: 0, seed: 5 });
    expect(small.trees).toHaveLength(1);
    expect(small.sampleSize).toBe(20);
    expect(small.heightLimit).toBe(5);
    for (const tree of small.trees)
      expect(treeDepth(tree)).toBeLessThanOrEqual(5);
  });

  it("handles constant features and rejects unusable input", () => {
    const flat = Array.from({ length: 30 }, () => [1, 2]);
    const forest = trainForest(flat, { seed: 1, trees: 5 });
    expect(forest.trees.every((t) => t.leaf)).toBe(true);
    expect(anomalyScore(forest, [1, 2])).toBeGreaterThan(0);
    expect(() => trainForest([[1]])).toThrow(RangeError);
    expect(() => trainForest([[1, 2], [3]])).toThrow(RangeError);
    expect(() => trainForest([[1], [Number.NaN]])).toThrow(RangeError);
  });

  it("uses the standard path-length normaliser", () => {
    expect(averagePathLength(0)).toBe(0);
    expect(averagePathLength(1)).toBe(0);
    expect(averagePathLength(2)).toBe(1);
    // c(256) from the original paper is about 10.24.
    expect(averagePathLength(256)).toBeCloseTo(10.24, 1);
  });
});
