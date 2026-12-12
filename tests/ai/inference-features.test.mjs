// The newer AI features against the actual pinned local model: the plain
// rewording of a pre-signing summary, data questions that become filters,
// answers from the documentation, and the wording of a credit record. Run
// with SHIELD_AI_REAL=1 on a machine with Ollama and the model
// (tests/ai/run-real.ps1); skipped elsewhere. Each case asserts only what
// must hold whatever the model says: the reply is a model answer that passed
// every guard, or the labelled rule-based fallback with its reason; the
// figures, sentences, filters and sources the code supplies are unchanged.
// One JSON line per feature records how often the model answered and why it
// fell back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { creditSummaryText } from "@cushionlend/shared";
import { intentsFor, validAction } from "../../server/dist/ai/actions.js";
import { readAiConfig } from "../../server/dist/ai/config.js";
import {
  CREDIT_DISCLAIMER,
  CREDIT_RULE_LABEL,
  CreditWordingService,
  summaryFacts,
  unmatchedNumbers,
  wordingProblem,
} from "../../server/dist/ai/credit-summary.js";
import {
  DESCRIBE_DISCLAIMER,
  DESCRIBE_LABEL,
  DescribeBody,
  DescribeService,
  guardFacts,
} from "../../server/dist/ai/describe.js";
import { DocsIndex, docNumbers } from "../../server/dist/ai/docs-index.js";
import { unsupportedNumbers } from "../../server/dist/ai/facts.js";
import { outputProblem } from "../../server/dist/ai/guard.js";
import { GUIDE, guideNumberFacts } from "../../server/dist/ai/guide.js";
import {
  DOCS_LABEL,
  GUIDE_DISCLAIMER,
  GUIDE_LABEL,
  GUIDE_SCOPE,
  GuideService,
} from "../../server/dist/ai/guide-service.js";
import { impliedNumbers, queryFor } from "../../server/dist/ai/query.js";
import * as S from "../../server/dist/api/schemas.js";

const real = process.env.SHIELD_AI_REAL === "1";
const skip = !real && "SHIELD_AI_REAL=1 runs the pinned local model";
const MODEL = process.env.OLLAMA_MODEL || "qwen3:8b";
const DIGEST =
  process.env.OLLAMA_MODEL_DIGEST ||
  "500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41";
const BASE = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
const root = fileURLToPath(new URL("../../", import.meta.url));

const config = () =>
  readAiConfig({
    OLLAMA_BASE_URL: BASE,
    OLLAMA_MODEL: MODEL,
    OLLAMA_MODEL_DIGEST: DIGEST,
    AI_TIMEOUT_MS: "120000",
  });
const MODEL_LABEL = `Local AI (${MODEL})`;
/** Fallbacks that depend on the model's reply or speed, not the setup. */
const MODEL_REASONS = [
  "invalid-output",
  "unverified-number",
  "unsafe-output",
  "timeout",
];
/** Text that could carry an address, a key, a hash or a link. */
const IDENTIFIER =
  /\b(addr|stake)(_test)?1[0-9a-z]*|\b[0-9a-f]{16,}\b|[A-Za-z0-9]{40,}|https?:\/\/|www\./i;

/** Counts per feature, printed as one JSON line. */
function tally(feature) {
  const t = {
    feature,
    model: MODEL,
    runs: 0,
    answered: 0,
    outOfScope: 0,
    fellBack: 0,
    reasons: {},
    meanMs: 0,
    examples: [],
  };
  let total = 0;
  return {
    add(r, text) {
      t.runs += 1;
      total += r.elapsedMs;
      t.meanMs = Math.round(total / t.runs);
      if (r.source === "model" && r.supported === false) t.outOfScope += 1;
      else if (r.source === "model") {
        t.answered += 1;
        if (t.examples.length < 2) t.examples.push(text.slice(0, 200));
      } else {
        t.fellBack += 1;
        t.reasons[r.fallbackReason] = (t.reasons[r.fallbackReason] ?? 0) + 1;
      }
    },
    print: () => console.log(JSON.stringify(t)),
  };
}

async function pinned(service) {
  const tags = await (await fetch(new URL("/api/tags", BASE))).json();
  const m = tags.models?.find((x) => x.name === MODEL);
  assert.ok(m, `model ${MODEL} must be installed`);
  assert.equal(m.digest, DIGEST);
  return service;
}

// ------------------------------------------------ pre-signing summaries

const SUMMARIES = [
  {
    title: "Take a loan",
    lines: [
      "You borrow 105,000 tUSDM for 30 days.",
      "You owe 110,250 tUSDM in total (5,250 tUSDM interest), due 30 days after the loan starts.",
      "You lock 8 ADA as collateral and a 4.5 ADA state deposit, which comes back to you when the loan closes.",
      "The loan has no protection.",
    ],
    facts: [
      { id: "principal", label: "Principal", value: "105,000 tUSDM" },
      { id: "term", label: "Term", value: "30 days" },
      { id: "debt", label: "Total repayment", value: "110,250 tUSDM" },
      { id: "interest", label: "Interest", value: "5,250 tUSDM" },
      { id: "collateral", label: "Collateral", value: "8 ADA" },
      { id: "state-deposit", label: "State deposit", value: "4.5 ADA" },
    ],
    useModel: true,
  },
  {
    title: "Post a lending offer",
    lines: [
      "You offer to lend 2,500 tUSDM for 14 days.",
      "A borrower would repay 2,575 tUSDM (75 tUSDM interest) and lock at least 9,000 ADA as collateral.",
      "The offer accepts protection.",
      "You lock a 2.5 ADA offer deposit, which comes back to you when the offer closes.",
      "You can cancel the offer until a borrower takes it.",
    ],
    facts: [
      { id: "principal", label: "Principal", value: "2,500 tUSDM" },
      { id: "term", label: "Term", value: "14 days" },
      { id: "debt", label: "Total repayment", value: "2,575 tUSDM" },
      { id: "interest", label: "Interest", value: "75 tUSDM" },
      { id: "collateral", label: "Minimum collateral", value: "9,000 ADA" },
      { id: "deposit", label: "Offer deposit", value: "2.5 ADA" },
    ],
    useModel: true,
  },
  {
    title: "Repay part of a loan",
    lines: [
      "You repay 400 tUSDM of the loan.",
      "After this payment you still owe 1,850 tUSDM, due at the loan's original maturity.",
      "Your 6,000 ADA collateral stays locked until the loan is fully repaid.",
    ],
    facts: [
      { id: "payment", label: "Payment", value: "400 tUSDM" },
      { id: "remaining", label: "Still owed", value: "1,850 tUSDM" },
      { id: "collateral", label: "Collateral", value: "6,000 ADA" },
    ],
    useModel: true,
  },
  {
    title: "Commit protection",
    lines: [
      "You lock 1,200 tUSDM as a protection reserve for one lending offer.",
      "If the borrower repays, you receive a 36 tUSDM premium and your reserve comes back to you.",
      "If the borrower defaults, the lender can claim your reserve, up to 1,200 tUSDM.",
      "You can cancel the commitment until a borrower takes the loan.",
    ],
    facts: [
      { id: "reserve", label: "Reserve", value: "1,200 tUSDM" },
      { id: "premium", label: "Premium", value: "36 tUSDM" },
    ],
    useModel: true,
  },
  {
    title: "Claim a defaulted loan",
    lines: [
      "The loan passed its maturity without full repayment.",
      "As the lender you claim the 8,000 ADA collateral and the 1,000 tUSDM protection reserve.",
      "The 4.5 ADA state deposit goes back to the borrower.",
    ],
    facts: [
      { id: "collateral", label: "Collateral claimed", value: "8,000 ADA" },
      { id: "reserve", label: "Reserve claimed", value: "1,000 tUSDM" },
      { id: "state-deposit", label: "State deposit", value: "4.5 ADA" },
    ],
    useModel: true,
  },
];

test("real model: summary rewording passes every guard or falls back with a reason", {
  skip,
}, async () => {
  const service = await pinned(new DescribeService(config()));
  const t = tally("describe");
  for (const body of SUMMARIES) {
    const input = DescribeBody.parse(body);
    const r = await service.describe(input);
    S.DescribeView.parse(r);
    t.add(r, r.text);
    assert.equal(r.disclaimer, DESCRIBE_DISCLAIMER);
    if (r.source === "model") {
      assert.equal(r.label, MODEL_LABEL, input.title);
      assert.deepEqual(r.model, { name: MODEL, digest: DIGEST });
      assert.equal(r.fallbackReason, null);
      assert.deepEqual(
        unsupportedNumbers(r.text, guardFacts(input), ""),
        [],
        r.text,
      );
      assert.equal(outputProblem(r.text), null, r.text);
      assert.doesNotMatch(r.text, IDENTIFIER);
    } else {
      assert.equal(r.source, "rules");
      assert.equal(r.label, DESCRIBE_LABEL);
      assert.equal(r.text, input.lines.join(" "));
      assert.equal(r.model, null);
      assert.ok(MODEL_REASONS.includes(r.fallbackReason), r.fallbackReason);
    }
  }
  t.print();
});

// ----------------------------------------------------- data questions

const QUERIES = [
  "Which of my loans mature this week?",
  "Show protection offers above 8% premium",
  "Open offers for 30 days or less",
  "Find offers with interest between 5% and 10%",
  "Which of my loans are due in two weeks?",
];

/** Numbers a guide answer may hold, as the service checks them. */
const guideNumbers = (docs = []) => [
  ...guideNumberFacts(GUIDE),
  ...docNumbers(docs),
];

test("real model: data questions keep the words' own filter or fall back to it", {
  skip,
}, async () => {
  const guide = await pinned(new GuideService(config(), null, null));
  const t = tally("query");
  for (const q of QUERIES) {
    // The fixed reading the answer must carry, model or not.
    const read = queryFor(q);
    assert.ok(read, q);
    const expected = {
      type: "query",
      target: read.subject,
      filter: read.filter,
    };
    assert.deepEqual(
      intentsFor(q).find((a) => a.type === "query"),
      expected,
      q,
    );
    const r = await guide.ask(q, "dashboard", true);
    S.GuideView.parse(r);
    t.add(r, r.answer);
    assert.equal(r.disclaimer, GUIDE_DISCLAIMER);
    for (const a of r.actions) assert.ok(validAction(a, q), JSON.stringify(a));
    if (r.source === "model") {
      assert.equal(r.label, MODEL_LABEL, q);
      assert.deepEqual(r.model, { name: MODEL, digest: DIGEST });
      if (r.supported) {
        assert.deepEqual(
          r.actions.find((a) => a.type === "query"),
          expected,
          q,
        );
        assert.equal(outputProblem(r.answer), null, r.answer);
        assert.deepEqual(
          unsupportedNumbers(
            r.answer,
            guideNumbers(),
            [q, ...impliedNumbers(q)].join(" "),
          ),
          [],
          r.answer,
        );
        assert.doesNotMatch(r.answer, IDENTIFIER);
      } else {
        assert.equal(r.answer, GUIDE_SCOPE);
        assert.deepEqual(r.actions, []);
      }
    } else {
      assert.equal(r.source, "rules", q);
      assert.equal(r.label, GUIDE_LABEL);
      assert.ok(MODEL_REASONS.includes(r.fallbackReason), r.fallbackReason);
      assert.deepEqual(
        r.actions.find((a) => a.type === "query"),
        expected,
        q,
      );
    }
  }
  t.print();
});

// ------------------------------------------------ answers from the docs

const DOC_QUESTIONS = [
  "What does the specification say about refinancing?",
  "What does the documentation say about the state deposit?",
  "How does the threat model describe double satisfaction?",
  "What does the spec say about how a protector's reserve is released?",
  "What does the documentation say about the indexer's rollback handling?",
];

test("real model: documentation answers cite the excerpts unchanged or fall back to them", {
  skip,
}, async () => {
  const docs = DocsIndex.load(root);
  assert.ok(docs, "the documentation index loads");
  const guide = await pinned(new GuideService(config(), null, docs));
  const t = tally("docs");
  for (const q of DOC_QUESTIONS) {
    assert.deepEqual(intentsFor(q), [], q);
    const hits = docs.search(q, 3);
    assert.ok(hits.length > 0, q);
    const r = await guide.ask(q, null, true);
    S.GuideView.parse(r);
    t.add(r, r.answer);
    assert.equal(r.disclaimer, GUIDE_DISCLAIMER);
    // Every source is one of the retrieved sections, exactly as indexed.
    const byId = new Map(hits.map((h) => [h.id, h]));
    for (const s of r.sources) assert.deepEqual(s, byId.get(s.id), s.id);
    assert.ok(r.cited.every((c) => !c.id.startsWith("doc:")));
    for (const c of r.cited) {
      const g = GUIDE.find((x) => x.id === c.id);
      if (g) assert.equal(c.text, g.text, c.id);
    }
    if (r.source === "model") {
      assert.equal(r.label, MODEL_LABEL, q);
      assert.deepEqual(r.model, { name: MODEL, digest: DIGEST });
      assert.equal(outputProblem(r.answer), null, r.answer);
      assert.deepEqual(
        unsupportedNumbers(r.answer, guideNumbers(hits), q),
        [],
        r.answer,
      );
      assert.doesNotMatch(r.answer, IDENTIFIER);
      if (!r.supported) assert.equal(r.answer, GUIDE_SCOPE);
    } else {
      assert.equal(r.source, "rules", q);
      assert.ok([DOCS_LABEL, GUIDE_LABEL].includes(r.label), r.label);
      assert.ok(MODEL_REASONS.includes(r.fallbackReason), r.fallbackReason);
      if (r.label === DOCS_LABEL)
        for (const s of r.sources) assert.ok(r.answer.includes(s.excerpt));
    }
  }
  t.print();
});

// ------------------------------------------------- credit record wording

const RECORDS = [
  {
    borrowed: 6,
    repaid: 3,
    defaulted: 1,
    refinanced: 1,
    open: 1,
    unclassified: 0,
    partialRepayments: 2,
    loansWithPartials: 1,
    principal: [{ asset: "tUSDM", loans: 6, average: "1250", largest: "4000" }],
    lent: 2,
    protected: 0,
    firstBlock: 4_100_250,
    lastBlock: 4_180_900,
  },
  {
    borrowed: 0,
    repaid: 0,
    defaulted: 0,
    refinanced: 0,
    open: 0,
    unclassified: 0,
    partialRepayments: 0,
    loansWithPartials: 0,
    principal: [],
    lent: 0,
    protected: 0,
    firstBlock: null,
    lastBlock: null,
  },
  {
    borrowed: 0,
    repaid: 0,
    defaulted: 0,
    refinanced: 0,
    open: 0,
    unclassified: 0,
    partialRepayments: 0,
    loansWithPartials: 0,
    principal: [],
    lent: 3,
    protected: 2,
    firstBlock: 4_200_000,
    lastBlock: 4_251_337,
  },
  {
    borrowed: 1,
    repaid: 1,
    defaulted: 0,
    refinanced: 0,
    open: 0,
    unclassified: 0,
    partialRepayments: 0,
    loansWithPartials: 0,
    principal: [{ asset: "tUSDM", loans: 1, average: "2500", largest: "2500" }],
    lent: 0,
    protected: 0,
    firstBlock: 4_300_123,
    lastBlock: 4_300_123,
  },
  {
    borrowed: 9,
    repaid: 5,
    defaulted: 0,
    refinanced: 2,
    open: 1,
    unclassified: 1,
    partialRepayments: 4,
    loansWithPartials: 3,
    principal: [
      { asset: "tUSDM", loans: 6, average: "1833", largest: "5000" },
      { asset: "pUSD", loans: 3, average: "700", largest: "1200" },
    ],
    lent: 1,
    protected: 4,
    firstBlock: 4_050_000,
    lastBlock: 4_299_870,
  },
];

test("real model: credit record wording uses only the record's numbers or falls back", {
  skip,
}, async () => {
  const service = await pinned(new CreditWordingService(config()));
  const t = tally("credit-summary");
  for (const record of RECORDS) {
    S.CreditSummaryView.parse(record);
    const sentences = creditSummaryText(record);
    const r = await service.word(record, true);
    S.CreditWordingView.parse(r);
    t.add(r, r.text);
    assert.deepEqual(r.sentences, sentences);
    assert.equal(r.disclaimer, CREDIT_DISCLAIMER);
    if (r.source === "model") {
      assert.equal(r.label, MODEL_LABEL);
      assert.deepEqual(r.model, { name: MODEL, digest: DIGEST });
      assert.equal(r.fallbackReason, null);
      assert.deepEqual(
        unmatchedNumbers(r.text, summaryFacts(record)),
        [],
        r.text,
      );
      assert.equal(wordingProblem(r.text), null, r.text);
      assert.doesNotMatch(r.text, IDENTIFIER);
    } else {
      assert.equal(r.source, "rules");
      assert.equal(r.label, CREDIT_RULE_LABEL);
      assert.equal(r.text, sentences.join(" "));
      assert.equal(r.model, null);
      assert.ok(MODEL_REASONS.includes(r.fallbackReason), r.fallbackReason);
    }
  }
  t.print();
});
