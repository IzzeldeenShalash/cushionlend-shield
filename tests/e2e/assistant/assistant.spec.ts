/**
 * AI Risk Assistant, mocked: the Risk Lab assistant panel. Answers are labelled by
 * source (local AI, rule-based guide, refused); the facts table shows values
 * from the deterministic math that equal the Risk Lab's own outputs; the
 * model setting persists and is sent; invalid scenarios cannot be asked
 * about; every state passes axe. The real model runs in real.spec.ts.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { labPoint, roundModel } from "@cushionlend/shared";
import { buildSelfPayment, decodeWalletUtxo } from "@cushionlend/shared/xray";
import { expect, type Page, test } from "@playwright/test";
import manifest from "../../../deployments/preprod.json" with { type: "json" };
import {
  accessible,
  commitment,
  connect,
  fixedWallet,
  loanView,
  mockApi,
  NOW_MS,
  offer,
  ok,
  UNIT,
} from "../borrow/mock";
import { expectFactParity } from "./shared";

const shots = fileURLToPath(
  new URL("../../../evidence/stages/35/screenshots/", import.meta.url),
);
mkdirSync(shots, { recursive: true });

const DIGEST =
  "500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41";
const envelope = (data: unknown) => ({
  status: 200,
  body: {
    ok: true,
    data,
    meta: {
      network: "preprod",
      asOf: new Date().toISOString(),
      stale: false,
      requestId: "r",
    },
  },
});
const STATUS = {
  enabled: true,
  available: true,
  reason: null,
  model: "qwen3:8b",
  pinnedDigest: DIGEST,
  installed: {
    name: "qwen3:8b",
    digest: DIGEST,
    parameterSize: "8.2B",
    quantization: "Q4_K_M",
    family: "qwen3",
  },
  license: "Apache License",
  timeoutMs: 90000,
  ruleLabel: "Risk guide (rule-based)",
};

type Body = {
  question: string;
  useModel: boolean;
  scenario: {
    principal: string;
    debt: string;
    collateralLovelace: string;
    assetDecimals: number;
    adaPrice: string;
    tokenPrice: string;
    haircut: string;
    defaultProbability: string;
    protectors: { remainingReserve: string; premium: string; costs: string }[];
  };
};

/** A few facts computed from the request with the shared math. */
function factsFor(b: Body) {
  const s = b.scenario;
  const p = labPoint({
    ...s,
    principal: BigInt(s.principal),
    debt: BigInt(s.debt),
    collateralLovelace: BigInt(s.collateralLovelace),
    protectors: s.protectors.map((x) => ({
      ...x,
      remainingReserve: BigInt(x.remainingReserve),
      premium: BigInt(x.premium),
    })),
  });
  return [
    {
      id: "debt-value",
      label: "Debt value",
      value: roundModel(p.debtValue),
      unit: "quote",
    },
    {
      id: "recovery-unprotected",
      label: "Recovered on default without protection",
      value: roundModel(p.unprotected.recovered),
      unit: "quote",
    },
    {
      id: "recovery-protected",
      label: "Recovered on default with protection",
      value: roundModel(p.protected.recovered),
      unit: "quote",
    },
    {
      id: "coverage-protected",
      label: "Debt coverage on default with protection",
      value: roundModel(p.protected.coverage),
      unit: "ratio",
    },
  ];
}

function answer(b: Body, over: Record<string, unknown>) {
  const facts = factsFor(b);
  return {
    source: "model",
    label: "Local AI (qwen3:8b)",
    answer: `Without protection the lender recovers ${facts[1]?.value}; with protection ${facts[2]?.value}.`,
    citedFacts: facts.map((f) => f.id),
    facts,
    supported: true,
    refusal: null,
    fallbackReason: null,
    model: { name: "qwen3:8b", digest: DIGEST },
    elapsedMs: 1234,
    disclaimer:
      "Explains model outputs for this scenario only. Not financial advice, not a forecast, and never used for settlement.",
    ...over,
  };
}

async function setup(
  page: Page,
  explain: (b: Body) => Record<string, unknown>,
  status: unknown = STATUS,
) {
  const bodies: Body[] = [];
  await mockApi(page, {
    extra: (method, path, body) => {
      if (method === "GET" && path === "/api/v1/assistant/status")
        return envelope(status);
      if (method === "POST" && path === "/api/v1/assistant/explain") {
        bodies.push(body as Body);
        return envelope(explain(body as Body));
      }
      return null;
    },
  });
  await page.goto("/app/risk");
  await expect(page.getByTestId("assistant")).toBeVisible();
  return bodies;
}

test("a local AI answer is labelled, and its facts equal the Risk Lab outputs", async ({
  page,
}) => {
  const bodies = await setup(page, (b) => answer(b, {}));
  await expect(page.getByTestId("assistant-status")).toContainText("qwen3:8b");
  await expect(page.getByTestId("assistant-status")).toContainText(
    "Apache License",
  );
  await expect(page.getByTestId("assistant-status")).toContainText("(pinned)");
  await page
    .getByRole("button", {
      name: "How does protection change what the lender recovers on default?",
    })
    .click();
  const source = page.getByTestId("assistant-source");
  await expect(source).toHaveText("Local AI (qwen3:8b)");
  await expect(source).toHaveAttribute("data-source", "model");
  const checked = await expectFactParity(page);
  expect(checked.length).toBe(4);
  await expect(page.getByTestId("assistant-caveat")).toContainText(
    "AI wording can be wrong",
  );
  await expect(page.getByTestId("assistant-disclaimer")).toContainText(
    "Not financial advice",
  );
  // Only the question, the scenario's model inputs and the setting are sent.
  expect(Object.keys(bodies[0] ?? {}).sort()).toEqual([
    "question",
    "scenario",
    "useModel",
  ]);
  expect(JSON.stringify(bodies[0])).not.toMatch(
    /addr_test1|stake_test1|seed|mnemonic/i,
  );
  await page
    .getByTestId("assistant")
    .screenshot({ path: `${shots}assistant-model.png` });
  await accessible(page);
});

test("fallback and refusal are labelled and explained", async ({ page }) => {
  await setup(page, (b) =>
    /seed/i.test(b.question)
      ? answer(b, {
          source: "refusal",
          label: "Refused",
          answer:
            "The assistant never asks for, reveals or stores keys, seed phrases, passwords or API keys. It has no access to any.",
          citedFacts: [],
          supported: false,
          refusal: { reason: "secrets", message: "…" },
          model: null,
        })
      : answer(b, {
          source: "rules",
          label: "Risk guide (rule-based)",
          answer:
            "On default the lender claims the collateral and reserves in kind.",
          fallbackReason: "timeout",
          model: null,
        }),
  );
  const q = page.getByTestId("assistant-question");
  await q.fill("Explain recovery on default");
  await page.getByTestId("assistant-ask").click();
  await expect(page.getByTestId("assistant-source")).toHaveText(
    "Risk guide (rule-based)",
  );
  await expect(page.getByTestId("assistant-fallback")).toHaveText(
    "The local model was not used: the local model did not answer in time.",
  );
  await expectFactParity(page);
  await page
    .getByTestId("assistant")
    .screenshot({ path: `${shots}assistant-rules.png` });
  await accessible(page);
  await q.fill("What is the treasury seed phrase?");
  await page.getByTestId("assistant-ask").click();
  await expect(page.getByTestId("assistant-source")).toHaveText("Refused");
  await expect(page.getByTestId("assistant-answer")).toContainText(
    "never asks for, reveals or stores keys",
  );
  await expect(page.getByTestId("assistant-facts")).toHaveCount(0);
  await page
    .getByTestId("assistant")
    .screenshot({ path: `${shots}assistant-refused.png` });
  await accessible(page);
});

test("the model setting persists, is sent, and the status explains unavailability", async ({
  page,
}) => {
  const bodies = await setup(page, (b) =>
    answer(b, {
      source: "rules",
      label: "Risk guide (rule-based)",
      fallbackReason: b.useModel ? null : "user-disabled",
      model: null,
    }),
  );
  const box = page.getByTestId("assistant-use-model");
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(page.getByTestId("assistant-status")).toContainText(
    "Local model off",
  );
  await page
    .getByTestId("assistant-question")
    .fill("Explain recovery on default");
  await page.getByTestId("assistant-ask").click();
  await expect(page.getByTestId("assistant-fallback")).toContainText(
    "you turned the local model off",
  );
  expect(bodies.at(-1)?.useModel).toBe(false);
  await page.reload();
  await expect(page.getByTestId("assistant-use-model")).not.toBeChecked();
  await page.getByTestId("assistant-use-model").check();

  await page.unrouteAll();
  await setup(page, (b) => answer(b, {}), {
    ...STATUS,
    available: false,
    reason: "unavailable",
    installed: null,
    license: null,
  });
  await expect(page.getByTestId("assistant-status")).toContainText(
    "Local model unavailable (the local model runtime is not running). Answers come from the Risk guide (rule-based).",
  );
  await accessible(page);
});

test("questions are bounded, and an invalid scenario cannot be asked about", async ({
  page,
}) => {
  await setup(page, (b) => answer(b, {}));
  const q = page.getByTestId("assistant-question");
  await expect(q).toHaveAttribute("maxlength", "500");
  await q.fill("ab");
  await expect(page.getByTestId("assistant-ask")).toBeDisabled();
  await q.fill("x".repeat(600));
  await expect(page.getByText("500 of 500 characters")).toBeVisible();
  await page.locator('[data-input="debt"]').fill("abc");
  await expect(
    page.getByText("Fix the model inputs to ask about the scenario."),
  ).toBeVisible();
  await expect(page.getByTestId("assistant-ask")).toBeDisabled();
});

test("the Shield Assistant on every screen: labelled answers, a screen link, facts and refusals", async ({
  page,
}) => {
  const asked: Record<string, unknown>[] = [];
  await mockApi(page, {
    extra: (method, path, body) => {
      if (method === "GET" && path === "/api/v1/assistant/status")
        return envelope(STATUS);
      if (method === "POST" && path === "/api/v1/assistant/ask") {
        const b = body as { question: string };
        asked.push(b as Record<string, unknown>);
        if (/seed/i.test(b.question))
          return envelope({
            source: "refusal",
            label: "Refused",
            answer:
              "The assistant never asks for, reveals or stores keys, seed phrases, passwords or API keys. It has no access to any.",
            cited: [],
            route: null,
            supported: false,
            refusal: { reason: "secrets", message: "…" },
            fallbackReason: null,
            model: null,
            elapsedMs: 2,
            disclaimer: "Not financial advice.",
          });
        return envelope({
          source: "model",
          label: "Local AI (qwen3:8b)",
          answer:
            "A protector commits a tUSDM reserve to an open offer and earns its premium when a borrower accepts.",
          cited: [
            {
              id: "screen-protection",
              label: "Protection screen",
              text: "On Protection you commit a tUSDM reserve to an open offer and earn its premium when a borrower accepts.",
            },
          ],
          route: {
            id: "protection",
            path: "/app/protection",
            label: "Protection",
          },
          supported: true,
          refusal: null,
          fallbackReason: null,
          model: { name: "qwen3:8b", digest: DIGEST },
          elapsedMs: 1800,
          disclaimer: "Not financial advice.",
        });
      }
      return null;
    },
  });
  await page.goto("/app/market/new");
  const open = page.getByTestId("assistant-open");
  await open.click();
  const panel = page.getByRole("dialog", { name: "Shield Assistant" });
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("dock-status")).toContainText(
    "Local AI · qwen3:8b · runs on this computer",
  );
  await expect(
    panel.getByRole("textbox", { name: "Ask the assistant" }),
  ).toBeFocused();
  // Starter questions open the conversation.
  await panel.getByRole("button", { name: "What can you do?" }).click();
  const message = page.getByTestId("assistant-message").first();
  await expect(message).toContainText("Local AI (qwen3:8b)");
  await expect(message).toContainText("Based on 1 fact");
  // Only the question, the screen and the setting are sent: no wallet.
  // Only the question, earlier turns, the screen and the setting: no wallet.
  expect(Object.keys(asked[0] ?? {}).sort()).toEqual([
    "history",
    "page",
    "question",
    "useModel",
  ]);
  expect(asked[0]?.page).toBe("lend");
  await accessible(page);
  await page.screenshot({ path: `${shots}shield-assistant.png` });

  await panel
    .getByRole("textbox", { name: "Ask the assistant" })
    .fill("What is my seed phrase?");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("assistant-message").last()).toContainText(
    "Refused",
  );

  // The screen link navigates; the conversation stays open across screens.
  await message.getByRole("link", { name: "Open Protection" }).click();
  await expect(page).toHaveURL(/\/app\/protection$/);
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("assistant-message")).toHaveCount(2);
  // Escape closes and focus returns to the button.
  await panel.getByRole("textbox", { name: "Ask the assistant" }).focus();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Shield Assistant" }),
  ).toHaveCount(0);
  await expect(open).toBeFocused();
});

/** A scripted /ask: the answer and actions for each question. */
function agentAnswer(
  answer: string,
  actions: Record<string, unknown>[],
  source: "model" | "rules" = "model",
) {
  return envelope({
    source,
    label:
      source === "model" ? "Local AI (qwen3:8b)" : "App guide (rule-based)",
    answer,
    cited: [],
    route: null,
    actions,
    followUps: ["Make it bolder", "Reset the theme"],
    supported: true,
    refusal: null,
    fallbackReason: source === "rules" ? "user-disabled" : null,
    model: source === "model" ? { name: "qwen3:8b", digest: DIGEST } : null,
    elapsedMs: 900,
    disclaimer: "Not financial advice.",
  });
}

test("the agent recolours the app, ranks offers by a stated rule and asks for a wallet for suggestions", async ({
  page,
}) => {
  const cheap = offer({ principal: "2000", interest: "40" }); // 2%
  const dear = offer({ principal: "1000", interest: "50" }); // 5%
  const asked: { question: string; history: unknown[] }[] = [];
  await mockApi(page, {
    offers: [dear, cheap],
    extra: (method, path, body) => {
      if (method === "GET" && path === "/api/v1/assistant/status")
        return envelope(STATUS);
      if (method !== "POST" || path !== "/api/v1/assistant/ask") return null;
      const b = body as { question: string; history: unknown[] };
      asked.push(b);
      if (/purple/i.test(b.question))
        return agentAnswer("Done, the whole app is purple now.", [
          { type: "theme", target: "purple" },
        ]);
      if (/cheapest/i.test(b.question))
        return agentAnswer("Here are the open offers, lowest interest first.", [
          { type: "rank", target: "cheapest" },
        ]);
      return agentAnswer(
        "Here is what stands out.",
        [{ type: "show", target: "insights" }],
        "rules",
      );
    },
  });
  await page.addInitScript(() =>
    sessionStorage.setItem("shield.splash.shown", "1"),
  );
  await page.goto("/app");
  await page.getByTestId("assistant-open").click();
  const panel = page.getByRole("dialog", { name: "Shield Assistant" });
  const box = panel.getByRole("textbox", { name: "Ask the assistant" });

  await box.fill("Make the app purple");
  await page.keyboard.press("Enter");
  const theme = panel.locator('[data-testid="agent-task"][data-type="theme"]');
  // Nothing changes until the user allows it.
  await expect(theme).toHaveAttribute("data-state", "waiting");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  await theme.getByTestId("agent-allow").click();
  await expect(theme).toHaveAttribute("data-state", "done");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "custom");
  expect(
    await page.evaluate(() => localStorage.getItem("shield.pref.theme")),
  ).toContain('"hue":305');
  await page.screenshot({ path: `${shots}agent-theme.png` });
  await theme.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);

  await box.fill("Find me the cheapest offer");
  await page.keyboard.press("Enter");
  const ranking = panel.getByTestId("agent-ranking");
  await expect(ranking.locator("li").first()).toHaveAttribute(
    "data-ref",
    cheap.ref,
  );
  await expect(ranking.locator("li").first()).toContainText("2.00%");
  await expect(ranking.locator("li").nth(1)).toContainText("5.00%");
  await expect(panel).toContainText("a comparison, not advice");
  // The conversation so far goes with the next question.
  expect(asked[1]?.history).toHaveLength(1);
  await accessible(page);
  await ranking.scrollIntoViewIfNeeded();
  await panel.screenshot({ path: `${shots}agent-ranking.png` });

  await box.fill("give me advice");
  await page.keyboard.press("Enter");
  await expect(
    panel.locator('[data-testid="agent-task"][data-type="show"]').last(),
  ).toHaveAttribute("data-state", "needs-wallet");

  // Every task is listed under Tasks.
  await panel.getByRole("button", { name: /^Tasks/ }).click();
  await expect(
    panel.getByRole("list", { name: "Tasks" }).locator("> li"),
  ).toHaveCount(3);
});

test("a lending offer asked for in chat is built for review; a build that differs cannot be approved", async ({
  page,
}) => {
  const { wallet, refs } = await fixedWallet(page);
  const utxos = ((await wallet.call("getUtxos", [])) as string[]).map(
    decodeWalletUtxo,
  );
  const change = (await wallet.call("getChangeAddress", [])) as string;
  // A hostile builder: valid bytes that pay the wallet instead of the vault.
  const hostile = buildSelfPayment({
    utxos,
    changeAddressHex: change,
    amount: 2_000_000n,
    tipSlot: 112_000_000,
    params: {
      minFeeA: 44n,
      minFeeB: 155_381n,
      coinsPerUtxoByte: 4_310n,
      maxTxSize: 16_384,
    },
  });
  const built: unknown[] = [];
  await mockApi(page, {
    utxoRefs: refs,
    build: (path, body) => {
      built.push([path, body]);
      return {
        body: ok({
          cbor: hostile.cbor,
          bodyHash: "f".repeat(64),
          validity: { lowerSlot: 112_000_000, upperSlot: 112_000_090 },
          vaultAddress: manifest.native.vaultAddress,
          principalUnit: UNIT,
          ref: `${"f".repeat(64)}#0`,
        }),
      };
    },
    extra: (method, path) => {
      if (method === "GET" && path === "/api/v1/assistant/status")
        return envelope(STATUS);
      if (method === "POST" && path === "/api/v1/assistant/ask")
        return agentAnswer("Preparing your offer for review.", [
          {
            type: "draft-offer",
            target: "lend",
            values: {
              amount: "1000",
              interest: "50",
              collateral: "100",
              days: "7",
            },
          },
        ]);
      return null;
    },
  });
  await page.addInitScript(() =>
    sessionStorage.setItem("shield.splash.shown", "1"),
  );
  await page.goto("/app");
  await connect(page);
  await page.getByTestId("assistant-open").click();
  const panel = page.getByRole("dialog", { name: "Shield Assistant" });
  await panel
    .getByRole("textbox", { name: "Ask the assistant" })
    .fill("Lend 1000 tUSDM with 50 interest for 7 days and 100 ADA collateral");
  await page.keyboard.press("Enter");
  const task = panel.locator(
    '[data-testid="agent-task"][data-type="draft-offer"]',
  );
  // The agent asks first and leaves the page alone until allowed.
  await expect(task).toHaveAttribute("data-state", "waiting");
  await expect(task).toContainText("Nothing is signed until you approve it");
  await expect(page).toHaveURL(/\/app$/);
  await task.getByTestId("agent-allow").click();
  // Allowed, it opens Lend filled in and starts the build by itself.
  await expect(page).toHaveURL(
    /\/app\/market\/new\?principal=1000&interest=50&collateral=100&days=7&go=1$/,
  );
  await expect(page.getByTestId("assistant-draft")).toBeVisible();
  await expect(page.getByLabel(/^Principal/)).toHaveValue("1000");
  await expect.poll(() => built.length).toBe(1);
  expect(JSON.stringify(built[0])).toContain('"principal":"1000"');
  // The X-Ray catches the difference; the chat cannot approve it.
  await expect(task).toContainText("The review found");
  await expect(task).toHaveAttribute("data-state", "check");
  await expect(task.getByTestId("agent-approve")).toHaveCount(0);
  await expect(page.getByTestId("mismatches")).toBeVisible();
  expect(wallet.calls).not.toContain("signTx");
  await page.screenshot({ path: `${shots}agent-lend-review.png` });
});

const DAY_MS = 86_400_000;

test("a data question becomes a filter the browser runs on the read API, with the real rows", async ({
  page,
}) => {
  const { refs } = await fixedWallet(page);
  // 7 days, 5% interest, 10% premium allowed; 60 days; 14 days, no protection.
  const week = offer({
    durationMs: String(7 * DAY_MS),
    maxProtection: "500",
    maxPremium: "50",
  });
  const long = offer({
    principal: "2000",
    interest: "40",
    durationMs: String(60 * DAY_MS),
  });
  const fortnight = offer({
    principal: "3000",
    interest: "60",
    durationMs: String(14 * DAY_MS),
    maxProtection: "0",
    maxPremium: "0",
  });
  const soon = loanView({
    borrower: "5".repeat(56),
    id: "ab".repeat(32),
    maturityMs: BigInt(NOW_MS + 2 * DAY_MS),
  });
  const later = loanView({
    borrower: "5".repeat(56),
    id: "cd".repeat(32),
    maturityMs: BigInt(NOW_MS + 20 * DAY_MS),
  });
  const asked: Record<string, unknown>[] = [];
  const query = (target: string, filter: Record<string, string>) => [
    { type: "query", target, filter },
  ];
  await mockApi(page, {
    utxoRefs: refs,
    offers: [week, long, fortnight],
    protections: [commitment(week.ref, 0)],
    positions: {
      address: "",
      paymentKeyHash: "5".repeat(56),
      borrowing: [soon, later],
      lending: [],
      protecting: [],
      openOffers: [],
      openProtection: [],
      freshness: {
        indexedHeight: 5_510_000,
        tipHeight: 5_510_002,
        stale: false,
        staleReason: null,
        coverageStartHeight: 5_506_381,
      },
    },
    extra: (method, path, body) => {
      if (method === "GET" && path === "/api/v1/assistant/status")
        return envelope(STATUS);
      if (method !== "POST" || path !== "/api/v1/assistant/ask") return null;
      const b = body as { question: string };
      asked.push(body as Record<string, unknown>);
      if (/30 days/.test(b.question))
        return agentAnswer(
          "Here are the open offers with a term of 30 days or less.",
          query("offers", { maxDays: "30" }),
        );
      if (/premium/.test(b.question))
        return agentAnswer(
          "Here are the offers that allow a premium above 8%.",
          query("protection-offers", { minRate: "8" }),
          "rules",
        );
      if (/my loans/.test(b.question))
        return agentAnswer(
          "Here are your loans that mature within 7 days.",
          query("my-loans", { maturityDays: "7" }),
        );
      // A filter off the list is refused by the browser as well.
      return agentAnswer("Filtering.", query("offers", { sort: "desc" }));
    },
  });
  await page.addInitScript(() =>
    sessionStorage.setItem("shield.splash.shown", "1"),
  );
  await page.goto("/app");
  await page.getByTestId("assistant-open").click();
  const panel = page.getByRole("dialog", { name: "Shield Assistant" });
  const box = panel.getByRole("textbox", { name: "Ask the assistant" });
  const card = () =>
    panel.locator('[data-testid="agent-task"][data-type="query"]').last();

  await box.fill("Open offers for 30 days or less");
  await page.keyboard.press("Enter");
  // Read-only: it runs at once, with the real figures of each matching row.
  await expect(card()).toHaveAttribute("data-state", "done");
  const rows = card().getByTestId("agent-query").locator("li");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute("data-ref", week.ref);
  await expect(rows.nth(0)).toContainText("5.00%");
  await expect(rows.nth(1)).toHaveAttribute("data-ref", fortnight.ref);
  await expect(card()).toContainText("Term ≤ 30 days");
  await expect(card()).toContainText("2 of 3 read from the chain index match");
  await expect(
    card().getByRole("link", { name: "Open Borrow" }),
  ).toHaveAttribute("href", "/app/market");

  await box.fill("Show protection offers above 8% premium");
  await page.keyboard.press("Enter");
  await expect(card()).toHaveAttribute("data-state", "done");
  const covered = card().getByTestId("agent-query").locator("li");
  await expect(covered).toHaveCount(1);
  await expect(covered.first()).toHaveAttribute("data-ref", week.ref);
  await expect(covered.first()).toContainText("10.00%");
  await expect(covered.first()).toContainText("1 commitment open");
  await expect(
    covered.first().getByRole("link", { name: /Review & protect/ }),
  ).toHaveAttribute(
    "href",
    `/app/protection?offer=${encodeURIComponent(week.ref)}`,
  );

  // The user's own loans need the wallet, which stays in this browser.
  await box.fill("Which of my loans mature this week?");
  await page.keyboard.press("Enter");
  await expect(card()).toHaveAttribute("data-state", "needs-wallet");
  await panel.getByRole("button", { name: "Close assistant" }).click();
  await connect(page);
  await page.getByTestId("assistant-open").click();
  await expect(card()).toHaveAttribute("data-state", "done");
  const mine = card().getByTestId("agent-query").locator("li");
  await expect(mine).toHaveCount(1);
  await expect(mine.first()).toHaveAttribute("data-ref", soon.loanId);
  await expect(mine.first()).toContainText("matures in 2 days");
  await expect(card()).toContainText("1 of 2 read from the chain index match");
  for (const b of asked) {
    expect(Object.keys(b).sort()).toEqual(
      ["history", "page", "question", "useModel"].sort(),
    );
    expect(JSON.stringify(b)).not.toMatch(/addr_test1|5{56}/);
  }
  await accessible(page);
  await card().scrollIntoViewIfNeeded();
  await panel.screenshot({ path: `${shots}agent-query.png` });

  await box.fill("Sort every offer my way");
  await page.keyboard.press("Enter");
  await expect(card()).toHaveAttribute("data-state", "failed");
  await expect(card()).toContainText("not one the app can run");
});

test("a protocol question is answered from the documentation with sources that open the section", async ({
  page,
}) => {
  const source = {
    id: "doc:spec/protocol_spec#transaction-groups-and-state-machine",
    doc: "spec/protocol_spec",
    title: "Protocol Specification v1",
    section: "Transaction groups and state machine",
    anchor: "transaction-groups-and-state-machine",
    path: "/docs?doc=spec%2Fprotocol_spec#transaction-groups-and-state-machine",
    excerpt:
      "Refinancing closes one agreement and opens its successor in the same transaction.",
  };
  await mockApi(page, {
    extra: (method, path) => {
      if (method === "GET" && path === "/api/v1/assistant/status")
        return envelope(STATUS);
      if (method !== "POST" || path !== "/api/v1/assistant/ask") return null;
      return envelope({
        source: "model",
        label: "Local AI (qwen3:8b)",
        answer:
          "Refinancing replaces a live agreement with a new one in one transaction.",
        cited: [],
        route: null,
        actions: [],
        followUps: ["How does repayment work?"],
        sources: [
          source,
          // A link anywhere but the Docs page is never rendered.
          { ...source, id: "doc:x", path: "https://example.org/x" },
        ],
        supported: true,
        refusal: null,
        fallbackReason: null,
        model: { name: "qwen3:8b", digest: DIGEST },
        elapsedMs: 800,
        disclaimer: "Not financial advice.",
      });
    },
  });
  await page.addInitScript(() =>
    sessionStorage.setItem("shield.splash.shown", "1"),
  );
  await page.goto("/app");
  await page.getByTestId("assistant-open").click();
  const panel = page.getByRole("dialog", { name: "Shield Assistant" });
  await panel
    .getByRole("textbox", { name: "Ask the assistant" })
    .fill("How does refinancing work in the spec?");
  await page.keyboard.press("Enter");
  const sources = panel.getByTestId("assistant-sources");
  await expect(sources).toContainText("From the documentation");
  await expect(sources.getByRole("link")).toHaveCount(1);
  const link = sources.getByRole("link", {
    name: /Protocol Specification v1 › Transaction groups and state machine/,
  });
  await expect(link).toHaveAttribute("href", source.path);
  await accessible(page);
  await panel.screenshot({ path: `${shots}agent-docs-sources.png` });
  await link.click();
  await expect(page).toHaveURL(
    /\/docs\?doc=spec%2Fprotocol_spec#transaction-groups-and-state-machine$/,
  );
  const heading = page.locator("#doc-transaction-groups-and-state-machine");
  await expect(heading).toHaveText("Transaction groups and state machine");
  await expect(heading).toBeInViewport();
});
