import type { Fact } from "./facts.js";

/**
 * "Risk guide (rule-based)": fixed explanations filled in with the
 * deterministic facts. It keeps the assistant useful without a model, but it
 * is not AI and does not establish F21.
 */
type Topic = { test: RegExp; facts: string[]; text: (v: Values) => string };
type Values = Record<string, string>;

const TOPICS: Topic[] = [
  {
    test: /strategic|walk\s*away|rational/i,
    facts: ["strategic-default-price", "debt-value"],
    text: (v) =>
      v["strategic-default-price"] === "n/a"
        ? "Without collateral there is no strategic-default price."
        : `Below an ADA price of ${v["strategic-default-price"]} the collateral is worth less than the debt of ${v["debt-value"]}, so a borrower may rationally walk away.`,
  },
  {
    test: /over[-\s]?recover|surplus|too\s+much/i,
    facts: ["over-recovery-price"],
    text: (v) =>
      v["over-recovery-price"] === "n/a"
        ? "In this scenario a defaulted lender cannot over-recover."
        : `Above an ADA price of ${v["over-recovery-price"]} a defaulted lender's claim (collateral after the haircut plus reserves) exceeds the debt. The lender keeps the surplus; nothing returns to the borrower.`,
  },
  {
    test: /protect|reserve|premium|insur|cover/i,
    facts: [
      "protector-count",
      "reserve-value",
      "coverage-unprotected",
      "coverage-protected",
    ],
    text: (v) =>
      `There are ${v["protector-count"]} protector(s) with reserves worth ${v["reserve-value"]}. On default, coverage of the debt is ${v["coverage-unprotected"]} without protection and ${v["coverage-protected"]} with it (1 means fully covered). Protectors are paid premiums by the borrower and lose their reserves on default.`,
  },
  {
    test: /expect|average|probab|payoff|profit|earn/i,
    facts: [
      "default-probability",
      "lender-expected-unprotected",
      "lender-expected-protected",
    ],
    text: (v) =>
      `At a default probability of ${v["default-probability"]}, the lender's expected profit is ${v["lender-expected-unprotected"]} without protection and ${v["lender-expected-protected"]} with it. These are model outputs, not forecasts.`,
  },
  {
    test: /default|recover|collateral|haircut|lose|loss/i,
    facts: [
      "recovery-unprotected",
      "recovery-protected",
      "shortfall-protected",
      "haircut",
    ],
    text: (v) =>
      `On default the lender claims the collateral and reserves in kind. After a haircut of ${v.haircut}, that recovers ${v["recovery-unprotected"]} without protection and ${v["recovery-protected"]} with it, leaving a shortfall of ${v["shortfall-protected"]}.`,
  },
];

const SUMMARY: Topic = {
  test: /.*/,
  facts: ["debt-value", "lender-performing", "coverage-protected"],
  text: (v) =>
    `The debt is worth ${v["debt-value"]}. If it is repaid, the lender's profit is ${v["lender-performing"]}. On default, coverage with protection is ${v["coverage-protected"]}. Ask about default, protection, expected payoffs, strategic default or over-recovery.`,
};

export function ruleAnswer(question: string, facts: Fact[]) {
  const values: Values = Object.fromEntries(
    facts.map((f) => [f.id, f.value ?? "n/a"]),
  );
  const matched = TOPICS.filter((t) => t.test.test(question)).slice(0, 2);
  const chosen = matched.length > 0 ? matched : [SUMMARY];
  return {
    answer: chosen.map((t) => t.text(values)).join(" "),
    citedFacts: [...new Set(chosen.flatMap((t) => t.facts))],
  };
}
