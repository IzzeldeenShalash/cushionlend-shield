/**
 * The protector's returned-reserve alert in the notifications inbox, and the
 * opt-in public leaderboard. The API and wallet are mocked with the
 * dashboard's shared scene; the leaderboard API is mocked here and checks
 * the test wallet's real CIP-8 signature over the exact opt-in message.
 */
import { utf8, verifyDataSignature } from "@cushionlend/shared/xray";
import { expect, type Page, type Route, test } from "@playwright/test";
import { accessible, connect, freshness, loanView, ok } from "../borrow/mock";
import { DAY, HOUR, id, setup, step, txOf } from "./scene";

const CLOSED = id("c0de");
const PROTECTED = id("9051");
const short = (hex: string) => `${hex.slice(0, 8)}…${hex.slice(-6)}`;

/** Serve one agreement's indexed detail, ahead of the scene's own mock. */
async function serveLoan(page: Page, loanId: string, detail: () => unknown) {
  await page.route(`**/api/v1/loans/${loanId}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(ok(detail())),
    }),
  );
}

test("a protector is told when the borrower's repayment returns its reserve", async ({
  page,
}) => {
  let key = "";
  const other = "2".repeat(56);
  await setup(page, {
    // The wallet's key, read from the scene.
    commitments: (k) => {
      key = k;
      return [];
    },
    // A protected loan the borrower repaid in full an hour ago.
    settled: (now) => [
      {
        loanId: CLOSED,
        outcome: "repaid",
        principal: 1000,
        interest: 50,
        opened: now - 10 * DAY,
        closed: now - HOUR,
      },
    ],
  });
  const now = Date.now();
  // Repaid in full: the remaining reserve of 250 came back, tagged as such.
  await serveLoan(page, CLOSED, () => ({
    loan: loanView({
      id: CLOSED,
      borrower: other,
      status: "closed",
      protectors: [{ key, reserve: 250n, premium: 15n }],
    }),
    transitions: [
      step(CLOSED, "c", "agreement-created", null, now - 10 * DAY, 5_400_500),
      {
        ...step(
          CLOSED,
          "d",
          "agreement-closed",
          "RepayTag",
          now - HOUR,
          5_509_950,
        ),
        flows: {
          closeAction: "RepayTag",
          "tokens:Repayment": "1050",
          "tokens:Reserve": "250",
        },
      },
    ],
    successor: null,
    freshness: freshness(),
  }));
  // Half of 3,180 repaid on the active protected loan: 250 − 125 back to
  // the wallet and 200 − 100 to the other protector, 225 tagged in all.
  await serveLoan(page, PROTECTED, () => ({
    loan: {
      ...loanView({
        id: PROTECTED,
        borrower: other,
        debt: 1590n,
        maturityMs: BigInt(now + 20 * DAY),
        protectors: [
          { key, reserve: 250n, premium: 15n },
          { key: "4".repeat(56), reserve: 200n, premium: 12n },
        ],
      }),
      originalPrincipal: "3000",
      originalInterest: "180",
    },
    transitions: [
      step(
        PROTECTED,
        "c",
        "agreement-created",
        null,
        now - 5 * HOUR,
        5_509_850,
      ),
      {
        ...step(
          PROTECTED,
          "e",
          "agreement-updated",
          "PartialTag",
          now - 2 * HOUR,
          5_509_900,
        ),
        flows: {
          updateAction: "PartialTag",
          debtDelta: "-1590",
          collateralDelta: "-10000000",
          "tokens:Repayment": "1590",
          "tokens:Reserve": "225",
        },
      },
    ],
    successor: null,
    freshness: freshness(),
  }));

  await page.goto("/app/notifications");
  await connect(page);
  const full = page.locator(
    `[data-notification="reserve:${txOf("d", CLOSED)}:${CLOSED}"]`,
  );
  const part = page.locator(
    `[data-notification="reserve:${txOf("e", PROTECTED)}:${PROTECTED}"]`,
  );
  await expect(full).toContainText(
    `Your reserve of 250 tUSDM on loan ${short(CLOSED)} was returned: the borrower repaid.`,
  );
  await expect(full).toContainText("Reserve Returned");
  await expect(full).toHaveAttribute("data-kind", "reserve");
  await expect(part).toContainText(
    `125 tUSDM of your reserve on loan ${short(PROTECTED)} was returned: the borrower repaid part of the loan.`,
  );
  // One alert per event, though the agreements are read on every poll.
  const alerts = page.locator('[data-notification^="reserve:"]');
  await expect(alerts).toHaveCount(2);
  await page.waitForTimeout(16_000);
  await expect(alerts).toHaveCount(2);
  // They file under Protection.
  await page.getByRole("tab", { name: "Protection" }).click();
  await expect(alerts).toHaveCount(2);
  await expect(full).toHaveAttribute("data-read", "false");
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);

  // Straight to the protection market, where the basket panel is.
  await full
    .getByRole("link", { name: "Protect a basket in the protection market" })
    .click();
  await expect(page).toHaveURL(/\/app\/protection$/);
  await expect(
    page.getByRole("region", { name: "Protect a basket" }),
  ).toBeVisible();
});

type Entry = { address: string; optedIn: boolean };

/** A leaderboard server that verifies the CIP-8 proof it is sent. */
async function serveLeaderboard(page: Page) {
  const state = {
    optedIn: new Set<string>(),
    nonces: new Map<string, string>(),
    verified: 0,
    signed: [] as string[],
  };
  const OTHER =
    "addr_test1vq36pg84u8qw9a53lxsmc228nu6sxc5nvg69dl0czt5hvychhjc9p";
  const text = (action: string, nonce: string) =>
    action === "opt-in"
      ? `Show my CushionLend record on the public leaderboard: ${nonce}`
      : `Remove my CushionLend record from the public leaderboard: ${nonce}`;
  const board = () => {
    const me = [...state.optedIn];
    return {
      optedIn: me.length + 1,
      truncated: false,
      borrowers: me.map((address, i) => ({
        rank: i + 1,
        address,
        paymentKeyHash: "7".repeat(56),
        agreements: 9,
        active: 1,
        repaid: 8,
        defaulted: 0,
        grade: "A+",
      })),
      protectors: [
        {
          rank: 1,
          address: OTHER,
          paymentKeyHash: "3".repeat(56),
          loansProtected: 31,
          active: 4,
          repaid: 26,
          defaulted: 1,
          premiumsEarned: "1240",
        },
      ],
      limitations: [
        "Only wallets that signed an opt-in appear; every other wallet is left out.",
      ],
    };
  };
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  await page.route("**/api/v1/leaderboard**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    if (method === "GET" && path === "/api/v1/leaderboard")
      return json(route, 200, ok(board()));
    if (method === "GET" && path === "/api/v1/leaderboard/status") {
      const address = url.searchParams.get("address") ?? "";
      return json(
        route,
        200,
        ok({ address, optedIn: state.optedIn.has(address) } as Entry),
      );
    }
    const body = route.request().postDataJSON();
    if (path === "/api/v1/leaderboard/challenges") {
      const nonce = (state.nonces.size + 1).toString(16).padStart(64, "a");
      state.nonces.set(nonce, `${body.address}:${body.action}`);
      return json(
        route,
        200,
        ok({
          nonce,
          action: body.action,
          message: text(body.action, nonce),
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
        }),
      );
    }
    const action = path.endsWith("/opt-in") ? "opt-in" : "opt-out";
    if (state.nonces.get(body.nonce) !== `${body.address}:${action}`)
      return json(route, 409, {
        ok: false,
        error: { code: "SESSION_EXPIRED", message: "Used.", retryable: false },
      });
    try {
      verifyDataSignature(
        { signature: body.signature, key: body.key },
        utf8(text(action, body.nonce)),
        body.address,
      );
    } catch {
      return json(route, 403, {
        ok: false,
        error: {
          code: "INVALID_WITNESS",
          message: "Bad proof.",
          retryable: false,
        },
      });
    }
    state.verified++;
    state.signed.push(text(action, body.nonce));
    state.nonces.delete(body.nonce);
    if (action === "opt-in") state.optedIn.add(body.address);
    else state.optedIn.delete(body.address);
    return json(
      route,
      200,
      ok({ address: body.address, optedIn: action === "opt-in" }),
    );
  });
  return state;
}

test("leaderboard: a wallet signs to show its record, and to remove it", async ({
  page,
}) => {
  await setup(page);
  const server = await serveLeaderboard(page);
  await page.goto("/leaderboard");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Leaderboard",
  );
  const borrowers = page.getByTestId("leaderboard-borrowers");
  const protectors = page.getByTestId("leaderboard-protectors");
  // Nobody has signed as a borrower yet; one protector has.
  await expect(borrowers).toContainText("No borrower has opted in yet.");
  await expect(protectors.locator("li")).toHaveCount(1);
  await expect(protectors).toContainText("1,240 tUSDM");
  await expect(protectors).toContainText("31 loans protected");
  const passport = protectors.getByRole("link", { name: /credit passport/ });
  await expect(passport).toHaveText(/^addr_test1vq36…hhjc9p/);
  await expect(passport).toHaveAttribute(
    "href",
    "/app/credit/addr_test1vq36pg84u8qw9a53lxsmc228nu6sxc5nvg69dl0czt5hvychhjc9p",
  );
  await expect(page.getByTestId("leaderboard-optin")).toContainText(
    "Connect a wallet",
  );

  await connect(page);
  const optin = page.getByTestId("leaderboard-optin");
  await expect(page.getByTestId("leaderboard-status")).toHaveText("Not shown");
  await expect(page.getByTestId("leaderboard-message")).toHaveText(
    "Show my CushionLend record on the public leaderboard: <one-time code>",
  );
  await optin.getByRole("button", { name: "Sign and show my record" }).click();
  await expect(page.getByTestId("leaderboard-notice")).toHaveText(
    "Your record is now on the public leaderboard. Nothing moved on chain.",
  );
  await expect(page.getByTestId("leaderboard-status")).toHaveText(
    "Shown on the leaderboard",
  );
  // The wallet signed exactly the opt-in message, and the proof verified.
  expect(server.verified).toBe(1);
  expect(server.signed[0]).toMatch(
    /^Show my CushionLend record on the public leaderboard: [0-9a-f]{64}$/,
  );
  const [address] = [...server.optedIn];
  const mine = borrowers.locator(`[data-address="${address}"]`);
  await expect(mine).toHaveAttribute("data-rank", "1");
  await expect(mine).toContainText("A+");
  await expect(mine).toContainText("8 of 8 repaid");
  await expect(mine.getByRole("link")).toHaveAttribute(
    "href",
    `/app/credit/${encodeURIComponent(address as string)}`,
  );
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);

  // Leaving takes its own signature over the opt-out message.
  await expect(page.getByTestId("leaderboard-message")).toHaveText(
    "Remove my CushionLend record from the public leaderboard: <one-time code>",
  );
  await optin.getByRole("button", { name: "Remove my record" }).click();
  await expect(page.getByTestId("leaderboard-notice")).toHaveText(
    "Your record was removed from the public leaderboard.",
  );
  await expect(page.getByTestId("leaderboard-status")).toHaveText("Not shown");
  await expect(borrowers).toContainText("No borrower has opted in yet.");
  expect(server.verified).toBe(2);
  expect(server.signed[1]).toMatch(
    /^Remove my CushionLend record from the public leaderboard: [0-9a-f]{64}$/,
  );
});

test("leaderboard in demo mode: made-up entries, clearly labelled, no signing", async ({
  page,
}) => {
  await page.goto("/leaderboard?demo=1");
  await expect(page.getByTestId("leaderboard-demo")).toHaveText(
    "Demo data: made-up wallets",
  );
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  await expect(
    page.getByTestId("leaderboard-borrowers").locator("li"),
  ).toHaveCount(5);
  await expect(
    page.getByTestId("leaderboard-protectors").locator("li"),
  ).toHaveCount(4);
  await expect(
    page.getByText("Demo data: these wallets and figures are made up"),
  ).toBeVisible();
  const toggle = page.getByTestId("leaderboard-toggle");
  await expect(toggle).toBeDisabled();
  await expect(page.getByTestId("leaderboard-optin")).toContainText(
    "Demo mode is read-only: signing is disabled.",
  );
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
});
