import {
  anomalyScore,
  featureContributions,
  type IsolationForest,
  trainForest,
} from "@cushionlend/shared";
import type { Db, Document } from "mongodb";
import type { ReadScope } from "../read.js";
import {
  type Contribution,
  explain,
  FEATURES,
  profile,
  type TrainingProfile,
  type TransitionRow,
  transactionFeatures,
} from "./anomaly-features.js";
import { type Coverage, MAX_DOCS } from "./index.js";

/**
 * Learned anomaly check for the Transaction X-Ray: an isolation forest
 * trained on the indexed protocol transactions of this deployment. It is
 * experimental and informational; the X-Ray's rule-based score stays the
 * primary explanation. With little history (Preprod) the model knows little,
 * and below MIN_TRAINING transactions it does not answer at all.
 */

/** Indexed transactions needed before the model scores anything. */
export const MIN_TRAINING = 50;
/** How long a trained model is served before a refresh starts. */
export const REFRESH_MS = 10 * 60_000;
/** Training reads at most this many of the latest transitions. */
export const TRAINING_DOCS = MAX_DOCS;
/** Fixed forest settings: the same index always trains the same model. */
export const FOREST = { trees: 100, sampleSize: 256, seed: 0x5eed } as const;
/** "Unusual" needs at least this percentile and a score above 0.5. */
export const UNUSUAL_PERCENTILE = 95;
/** Earlier transitions read per agreement for the target's own features. */
const HISTORY_DOCS = 500;

const PROJECTION = {
  _id: 0,
  txHash: 1,
  slot: 1,
  blockHeight: 1,
  seq: 1,
  action: 1,
  loanId: 1,
  flows: 1,
  datumCbor: 1,
  value: 1,
};

const row = (d: Document): TransitionRow => ({
  txHash: String(d.txHash),
  slot: String(d.slot),
  blockHeight: Number(d.blockHeight ?? 0),
  seq: Number(d.seq ?? 0),
  action: String(d.action),
  loanId: d.loanId ? String(d.loanId) : null,
  flows: (d.flows as Record<string, string> | undefined) ?? {},
  datumCbor: d.datumCbor ? String(d.datumCbor) : null,
  value: (d.value as Record<string, string> | null | undefined) ?? null,
});

type Model = {
  trainedAt: number;
  size: number;
  truncated: boolean;
  forest: IsolationForest | null;
  /** Training scores, ascending, for percentiles. */
  scores: number[];
  profile: TrainingProfile;
};

export type AnomalyOptions = {
  minTraining?: number;
  refreshMs?: number;
  now?: () => number;
};

export type AnomalyResult = {
  txHash: string;
  status: "scored" | "insufficient-data" | "not-indexed";
  minimumTrainingSize: number;
  trainingSize: number;
  trainedAt: string | null;
  truncated: boolean;
  model: {
    method: "isolation-forest";
    trees: number;
    sampleSize: number;
    seed: number;
    features: string[];
  };
  score: number | null;
  percentile: number | null;
  verdict: "typical" | "unusual" | null;
  contributions: Contribution[];
  coverage: Coverage;
  note: string;
};

const NOTE =
  "Experimental and informational: an isolation forest trained on this deployment's indexed transactions. Preprod has limited history, so the model has seen little; the rule-based score and its reasons remain the primary explanation.";

export class AnomalyService {
  readonly minTraining: number;
  readonly refreshMs: number;
  readonly #now: () => number;
  #model: Model | null = null;
  #training: Promise<Model> | null = null;

  constructor(
    readonly db: Db,
    readonly scope: ReadScope,
    readonly coverage: () => Promise<Coverage>,
    options: AnomalyOptions = {},
  ) {
    this.minTraining = Math.max(2, options.minTraining ?? MIN_TRAINING);
    this.refreshMs = options.refreshMs ?? REFRESH_MS;
    this.#now = options.now ?? Date.now;
  }

  /**
   * The cached model. The first request waits for training (bounded by
   * TRAINING_DOCS and the forest caps); after that a stale model is served
   * while one refresh runs in the background.
   */
  model(): Promise<Model> {
    const current = this.#model;
    if (current && this.#now() - current.trainedAt < this.refreshMs)
      return Promise.resolve(current);
    if (!this.#training)
      this.#training = this.#train()
        .then((m) => {
          this.#model = m;
          return m;
        })
        .finally(() => {
          this.#training = null;
        });
    if (current) {
      this.#training.catch(() => undefined);
      return Promise.resolve(current);
    }
    return this.#training;
  }

  async #train(): Promise<Model> {
    const docs = await this.db
      .collection("transitions")
      .find(this.scope, { projection: PROJECTION })
      .sort({ blockHeight: -1, seq: -1 })
      .limit(TRAINING_DOCS + 1)
      .toArray();
    const truncated = docs.length > TRAINING_DOCS;
    const rows = transactionFeatures(docs.slice(0, TRAINING_DOCS).map(row));
    const base = {
      trainedAt: this.#now(),
      size: rows.length,
      truncated,
      profile: profile(rows),
    };
    if (rows.length < this.minTraining)
      return { ...base, forest: null, scores: [] };
    const forest = trainForest(
      rows.map((r) => r.values),
      FOREST,
    );
    const scores = rows
      .map((r) => anomalyScore(forest, r.values))
      .sort((a, b) => a - b);
    return { ...base, forest, scores };
  }

  /** The target's features, with its agreements' earlier transitions. */
  async #features(hash: string) {
    const events = await this.db
      .collection("transitions")
      .find({ ...this.scope, txHash: hash }, { projection: PROJECTION })
      .limit(50)
      .toArray();
    if (!events.length) return null;
    const loans = [
      ...new Set(
        events
          .map((e) => e.loanId)
          .filter(Boolean)
          .map(String),
      ),
    ];
    const history = loans.length
      ? await this.db
          .collection("transitions")
          .find(
            { ...this.scope, loanId: { $in: loans }, txHash: { $ne: hash } },
            { projection: PROJECTION },
          )
          .sort({ blockHeight: -1, seq: -1 })
          .limit(HISTORY_DOCS)
          .toArray()
      : [];
    return (
      transactionFeatures([...history, ...events].map(row)).find(
        (r) => r.txHash === hash,
      ) ?? null
    );
  }

  async check(hash: string): Promise<AnomalyResult> {
    const [model, coverage, target] = await Promise.all([
      this.model(),
      this.coverage(),
      this.#features(hash),
    ]);
    const result: AnomalyResult = {
      txHash: hash,
      status: "insufficient-data",
      minimumTrainingSize: this.minTraining,
      trainingSize: model.size,
      trainedAt: new Date(model.trainedAt).toISOString(),
      truncated: model.truncated,
      model: {
        method: "isolation-forest",
        trees: FOREST.trees,
        sampleSize: model.forest?.sampleSize ?? 0,
        seed: FOREST.seed,
        features: FEATURES.map((f) => f.label),
      },
      score: null,
      percentile: null,
      verdict: null,
      contributions: [],
      coverage,
      note: NOTE,
    };
    if (!model.forest) return result;
    if (!target) return { ...result, status: "not-indexed" };
    const score = anomalyScore(model.forest, target.values);
    const below = model.scores.filter((s) => s < score).length;
    const percentile = Math.floor((below / model.scores.length) * 100);
    return {
      ...result,
      status: "scored",
      score: Math.round(score * 1000) / 1000,
      percentile,
      verdict:
        percentile >= UNUSUAL_PERCENTILE && score > 0.5 ? "unusual" : "typical",
      contributions: explain(
        target,
        featureContributions(model.forest, target.values),
        model.profile,
      ),
    };
  }
}
