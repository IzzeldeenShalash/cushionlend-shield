// The loan coach: a request to borrow an amount becomes a "rank cheapest"
// action carrying exactly the amount the user wrote, whether the rules or
// the model read it; the browser then compares the cheapest offers that
// lend at least that much. No number the user did not write gets through.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { intentsFor, validAction } from "../../server/dist/ai/actions.js";
import { readAiConfig } from "../../server/dist/ai/config.js";
import { GuideService } from "../../server/dist/ai/guide-service.js";

const MODEL = "stand-in:1b";
const DIGEST = "c".repeat(64);
const FIGURES = {
  agreementsOpened: 58,
  agreementsActive: 3,
  agreementsRepaid: 33,
  agreementsDefaulted: 16,
  agreementsRefinanced: 6,
  openOffers: 4,
  openProtection: 1,
  collateralLockedAda: "21.333334",
  indexComplete: true,
};
const BLANK = { amount: "", interest: "", collateral: "", days: "" };

/** A scripted Ollama stand-in on a loopback port. */
async function ask(question, modelReply) {
  const server = createServer(async (req, res) => {
    for await (const _ of req);
    const body =
      req.url === "/api/tags"
        ? { models: [{ name: MODEL, digest: DIGEST, details: {} }] }
        : req.url === "/api/chat"
          ? {
              message: {
                role: "assistant",
                content: JSON.stringify(modelReply),
              },
            }
          : null;
    res.writeHead(body ? 200 : 404, { "content-type": "application/json" });
    res.end(JSON.stringify(body ?? {}));
  });
  server.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  try {
    const guide = new GuideService(
      readAiConfig({
        OLLAMA_BASE_URL: `http://127.0.0.1:${server.address().port}`,
        OLLAMA_MODEL: MODEL,
        OLLAMA_MODEL_DIGEST: DIGEST,
        AI_TIMEOUT_MS: "2000",
      }),
      async () => FIGURES,
    );
    return await guide.ask(question, "borrow", true);
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
}

const coach = (amount) => ({
  type: "rank",
  target: "cheapest",
  values: { amount },
});

test("loan coach: asking to borrow an amount ranks the cheapest offers for it", () => {
  const cases = [
    ["help me borrow 1,000", "1000"],
    ["Help me borrow 1000 tUSDM", "1000"],
    ["I need 1000 tUSDM", "1000"],
    ["lend me 500", "500"],
    ["Can you lend me 2,500 tUSDM?", "2500"],
    ["I need to borrow 800", "800"],
    ["I want to borrow 250 tUSDM for 30 days", "250"],
    ["loan me 75", "75"],
  ];
  for (const [q, amount] of cases) {
    const got = intentsFor(q);
    assert.deepEqual(got, [coach(amount)], q);
    assert.ok(validAction(got[0], q), `${q}: the amount is the user's`);
  }
});

test("loan coach: other rank phrasings keep their rule and carry no amount", () => {
  assert.deepEqual(intentsFor("Find me the cheapest offer"), [
    { type: "rank", target: "cheapest" },
  ]);
  assert.deepEqual(intentsFor("show the offers with the longest term"), [
    { type: "rank", target: "longest" },
  ]);
  // Lending stays a lending offer, never the coach.
  assert.equal(intentsFor("I want to lend 500 tUSDM")[0]?.type, "draft-offer");
});

test("loan coach: an amount the user did not write is rejected", () => {
  const q = "help me borrow 1,000";
  assert.ok(validAction(coach("1000"), q));
  assert.ok(!validAction(coach("2000"), q), "invented amount");
  assert.ok(!validAction(coach("1e3"), q), "not a plain number");
  assert.ok(!validAction(coach("1,000"), q), "not normalised");
});

test("loan coach: the words' amount is kept when the model leaves it out", async () => {
  const result = await ask("help me borrow 1,000", {
    supported: true,
    answer: "Here are the cheapest open offers side by side.",
    citedFacts: [],
    route: "",
    actions: [{ type: "rank", target: "cheapest", ...BLANK }],
  });
  assert.equal(result.source, "model");
  assert.deepEqual(result.actions, [coach("1000")]);
});

test("loan coach: the model's own amount, if written by the user, is kept", async () => {
  const result = await ask("I need 1000 tUSDM", {
    supported: true,
    answer: "Comparing the cheapest offers.",
    citedFacts: [],
    route: "",
    actions: [
      { type: "rank", target: "highest-return", ...BLANK, amount: "1000" },
    ],
  });
  assert.equal(result.source, "model");
  // The words' rule (cheapest) wins over the model's.
  assert.deepEqual(result.actions, [coach("1000")]);
});

test("loan coach: a model amount the user never wrote falls back to the rules", async () => {
  const result = await ask("lend me 500", {
    supported: true,
    answer: "Comparing offers.",
    citedFacts: [],
    route: "",
    actions: [{ type: "rank", target: "cheapest", ...BLANK, amount: "5000" }],
  });
  assert.equal(result.source, "rules");
  assert.equal(result.fallbackReason, "invalid-output");
  assert.deepEqual(result.actions, [coach("500")]);
  // The rule-based reply explains the comparison and who signs.
  assert.match(result.answer, /side by side/);
  assert.match(result.answer, /sign in your wallet; I never sign/);
  assert.match(result.answer, /not advice/);
});
