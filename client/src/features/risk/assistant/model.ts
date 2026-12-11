import type { LabInput } from "@cushionlend/shared/math";
import { Decimal } from "decimal.js";

/** Local AI Risk Assistant (F21): request and response shapes. */
export type AssistantFact = {
  id: string;
  label: string;
  value: string | null;
  unit: "quote" | "ratio" | "ada-price" | "count";
};

export type AssistantAnswer = {
  source: "model" | "rules" | "refusal";
  label: string;
  answer: string;
  citedFacts: string[];
  facts: AssistantFact[];
  supported: boolean;
  refusal: { reason: string; message: string } | null;
  fallbackReason: string | null;
  model: { name: string; digest: string } | null;
  elapsedMs: number;
  disclaimer: string;
};

export type AssistantStatus = {
  enabled: boolean;
  available: boolean;
  reason: string | null;
  model: string | null;
  pinnedDigest: string | null;
  installed: {
    name: string;
    digest: string;
    parameterSize: string | null;
    quantization: string | null;
  } | null;
  license: string | null;
  timeoutMs: number;
  ruleLabel: string;
};

export const MAX_QUESTION = 500;
export const PREF_KEY = "shield.assistant.useModel";

export const EXAMPLES = [
  "How does protection change what the lender recovers on default?",
  "What does the strategic default price mean here?",
  "What does the protector earn if the loan is repaid?",
];

/** The model input as the API's JSON body (integers as decimal strings). */
export function scenarioBody(i: LabInput) {
  return {
    principal: i.principal.toString(),
    debt: i.debt.toString(),
    collateralLovelace: i.collateralLovelace.toString(),
    assetDecimals: i.assetDecimals,
    adaPrice: i.adaPrice,
    tokenPrice: i.tokenPrice,
    haircut: i.haircut,
    defaultProbability: i.defaultProbability,
    protectors: i.protectors.map((p) => ({
      remainingReserve: p.remainingReserve.toString(),
      premium: p.premium.toString(),
      costs: p.costs,
    })),
  };
}

const REASONS: Record<string, string> = {
  disabled: "the local model is turned off on this server",
  "user-disabled": "you turned the local model off",
  unavailable: "the local model runtime is not running",
  "model-unavailable": "the pinned model is not installed",
  "digest-mismatch": "the installed model does not match the pinned digest",
  timeout: "the local model did not answer in time",
  busy: "the local model is answering another question",
  "invalid-output": "the model's answer was not in the required format",
  "unverified-number":
    "the model's answer contained a number that is not a fact",
  "unsafe-output": "the model's answer failed a safety check",
};

export const reasonText = (reason: string | null) =>
  reason ? (REASONS[reason] ?? reason) : "";

/** A fact value for display: ratios also as a percentage. */
export function factText(f: AssistantFact): string {
  if (f.value === null) return "not defined";
  if (f.unit === "ratio") {
    const pct = new Decimal(f.value).times(100);
    return `${f.value} (${pct.toFixed(2, Decimal.ROUND_HALF_EVEN)}%)`;
  }
  return f.value;
}
