/**
 * The loan request board, against the dashboard's mocked chain. The request
 * API is mocked here and checks the test wallet's real CIP-8 signature over
 * the exact post and cancel texts. A lender checks a borrower's record and
 * opens a private offer prefilled from a request; a borrower posts and
 * cancels their own; a lender's request alert notifies once per new match.
 */
import { utf8, verifyDataSignature } from "@cushionlend/shared/xray";
import { expect, type Page, type Route, test } from "@playwright/test";
import { accessible, connect, ok } from "../borrow/mock";
import { coverage, DAY, HOUR, id, role, setup } from "./scene";

const ALICE = "addr_test1vz46h2at4w46h2at4w46h2at4w46h2at4w46h2at4w46h2cw5nyuy";
const ALICE_KEY = "ab".repeat(28);
const NEWCOMER =
  "addr_test1vq36pg84u8qw9a53lxsmc228nu6sxc5nvg69dl0czt5hvychhjc9p";

type Req = {
  requestId: string;
  borrower: string;
  borrowerAddress: string;
  principal: string;
  maxRateBps: number;
  maxInterest: string;
  termDays: number;
  maxCollateralLovelace: string;
  wantsProtection: boolean;
  createdAt: string;
  expiresAt: string;
};

const bps = (n: number) =>
  `${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0")}`;
const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

function request(o: Partial<Req> & { requestId: string }): Req {
  const now = Date.now();
  const r = {
    borrower: ALICE_KEY,
    borrowerAddress: ALICE,
    principal: "2500",
    maxRateBps: 450,
    termDays: 30,
    maxCollateralLovelace: "2400000000",
    wantsProtection: true,
    createdAt: new Date(now - 3 * HOUR).toISOString(),
    expiresAt: new Date(now + 6 * DAY + HOUR).toISOString(),
    ...o,
  };
  return {
    ...r,
    maxInterest: String((BigInt(r.principal) * BigInt(r.maxRateBps)) / 10_000n),
  } as Req;
}

type Terms = {
  principal: string;
  maxRateBps: number;
  termDays: number;
  maxCollateralAda: string;
  wantsProtection: boolean;
  expiryDays: number;
};
const postText = (t: Terms, nonce: string) =>
  `Post my CushionLend loan request: ${t.principal} tUSDM for ${plural(t.termDays, "day", "days")}, up to ${bps(t.maxRateBps)}% interest for the term, up to ${t.maxCollateralAda} ADA collateral, protection ${t.wantsProtection ? "wanted" : "not needed"}, open for ${plural(t.expiryDays, "day", "days")}. One-time code: ${nonce}`;
const cancelText = (requestId: string, nonce: string) =>
  `Cancel my CushionLend loan request ${requestId}. One-time code: ${nonce}`;

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
const refused = (route: Route, status: number, code: string) =>
  json(route, status, {
    ok: false,
    error: { code, message: "Refused.", retryable: false },
  });

/** A request board server that verifies the CIP-8 proofs it is sent. */
async function serveRequests(
  page: Page,
  initial: Req[],
  /** The connected wallet's payment key hash, for its own requests. */
  walletKey: () => string = () => "7".repeat(56),
) {
  const state = {
    items: [...initial],
    nonces: new Map<string, string>(),
    signed: [] as string[],
    reads: 0,
  };
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/requests"),
    async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      const method = route.request().method();
      if (method === "GET" && path === "/api/v1/requests") {
        state.reads++;
        const q = url.searchParams;
        const min = q.get("minPrincipal");
        const days = q.get("maxTermDays");
        const who = q.get("borrower");
        const items = state.items
          .filter((r) => !min || BigInt(r.principal) >= BigInt(min))
          .filter((r) => !days || r.termDays <= Number(days))
          .filter((r) => !who || r.borrowerAddress === who);
        return json(route, 200, ok({ items, nextCursor: null }));
      }
      const body = route.request().postDataJSON();
      if (path === "/api/v1/requests/challenges") {
        const nonce = (state.nonces.size + 1).toString(16).padStart(64, "c");
        const subject =
          body.action === "post" ? JSON.stringify(body.terms) : body.requestId;
        state.nonces.set(nonce, `${body.address}:${body.action}:${subject}`);
        return json(
          route,
          200,
          ok({
            nonce,
            action: body.action,
            message:
              body.action === "post"
                ? postText(body.terms, nonce)
                : cancelText(body.requestId, nonce),
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
          }),
        );
      }
      const cancelling = method === "DELETE";
      const requestId = cancelling ? (path.split("/").pop() ?? "") : "";
      const expected = cancelling
        ? `${body.address}:cancel:${requestId}`
        : `${body.address}:post:${JSON.stringify(body.terms)}`;
      if (state.nonces.get(body.nonce) !== expected)
        return refused(route, 409, "SESSION_EXPIRED");
      const text = cancelling
        ? cancelText(requestId, body.nonce)
        : postText(body.terms, body.nonce);
      try {
        verifyDataSignature(
          { signature: body.signature, key: body.key },
          utf8(text),
          body.address,
        );
      } catch {
        return refused(route, 403, "INVALID_WITNESS");
      }
      state.nonces.delete(body.nonce);
      state.signed.push(text);
      if (cancelling) {
        state.items = state.items.filter((r) => r.requestId !== requestId);
        return json(route, 200, ok({ requestId, status: "cancelled" }));
      }
      const t = body.terms as Terms;
      const created = request({
        requestId: "e1".repeat(16),
        borrower: walletKey(),
        borrowerAddress: body.address,
        principal: t.principal,
        maxRateBps: t.maxRateBps,
        termDays: t.termDays,
        maxCollateralLovelace: String(BigInt(t.maxCollateralAda) * 1_000_000n),
        wantsProtection: t.wantsProtection,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + t.expiryDays * DAY).toISOString(),
      });
      state.items = [created, ...state.items];
      return json(route, 201, ok(created));
    },
  );
  return state;
}

/** Alice's public record: 8 loans repaid, none defaulted, one active. */
async function serveAliceCredit(page: Page) {
  const now = Date.now();
  await page.route(`**/api/v1/credit/${ALICE}`, (route) =>
    json(
      route,
      200,
      ok({
        address: ALICE,
        paymentKeyHash: ALICE_KEY,
        coverage,
        truncated: false,
        borrower: role([
          ...Array.from({ length: 8 }, (_, i) => ({
            loanId: id(`a1c${i}`),
            outcome: "repaid" as const,
            principal: 1000,
            interest: 40,
            opened: now - (90 - i * 10) * DAY,
            closed: now - (80 - i * 10) * DAY,
          })),
          {
            loanId: id("a1ce"),
            outcome: "active" as const,
            principal: 2000,
            interest: 80,
            opened: now - 5 * DAY,
          },
        ]),
        lender: role([]),
        protector: role([]),
        limitations: [],
      }),
    ),
  );
}

/** Refetch every query now, as when the tab becomes visible again. */
async function refresh(page: Page) {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

test("a lender checks the borrower and opens a prefilled private offer", async ({
  page,
}) => {
  await setup(page);
  const alice = request({ requestId: "a1".repeat(16) });
  const newcomer = request({
    requestId: "b2".repeat(16),
    borrower: "3".repeat(56),
    borrowerAddress: NEWCOMER,
    principal: "600",
    maxRateBps: 200,
    termDays: 7,
    maxCollateralLovelace: "700000000",
    wantsProtection: false,
  });
  await serveRequests(page, [alice, newcomer]);
  await serveAliceCredit(page);
  await page.goto("/app/requests");
  await connect(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Loan Requests",
  );
  const cards = page.locator("[data-request]");
  await expect(cards).toHaveCount(2);
  const card = page.locator(`[data-request="${alice.requestId}"]`);
  await expect(card.getByRole("heading", { level: 3 })).toContainText(
    "2,500 tUSDM for 30 days",
  );
  await expect(card).toContainText("Up to 4.50% for the term (112 tUSDM)");
  await expect(card).toContainText("Collateral up to 2,400 ADA");
  await expect(card).toContainText("Repays 2,612 tUSDM at most");
  await expect(card).toContainText("Protection wanted");
  await expect(card.getByTestId("request-expiry")).toHaveText(
    "Expires in 6 days",
  );
  // The borrower check: the passport in brief, worded as a record.
  const check = card.getByTestId("borrower-check");
  await expect(check.getByTestId("borrower-grade")).toHaveText("Grade A+");
  await expect(check.getByTestId("borrower-counts")).toHaveText(
    "8 loans repaid · 0 defaults · 1 active loan",
  );
  await expect(check).toContainText(
    "A record of past loans on this protocol, not a credit rating.",
  );
  await expect(
    check.getByRole("link", { name: /Full passport/ }),
  ).toHaveAttribute("href", `/app/credit/${encodeURIComponent(ALICE)}`);
  // The scene's credit answer stands in for the newcomer: still a record.
  await expect(
    page
      .locator(`[data-request="${newcomer.requestId}"]`)
      .getByTestId("borrower-check"),
  ).toBeVisible();
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);

  // Filters go to the server as exact parameters.
  const filters = page.getByRole("form", { name: "Filter requests" });
  await filters.locator('input[name="minPrincipal"]').fill("1000");
  await filters.getByRole("button", { name: "Apply" }).click();
  await expect(cards).toHaveCount(1);

  // Answer with a private offer: the form opens prefilled for review.
  await card.getByRole("link", { name: /Make a private offer/ }).click();
  await expect(page).toHaveURL(/\/app\/market\/new\?/);
  const url = new URL(page.url());
  expect(Object.fromEntries(url.searchParams)).toEqual({
    principal: "2500",
    interest: "112",
    collateral: "2400",
    days: "30",
    borrower: ALICE_KEY,
    borrowerAddress: ALICE,
    from: "request",
    request: alice.requestId,
  });
  const form = page.getByRole("form", { name: "Offer terms" });
  await expect(form.locator('input[name="principal"]')).toHaveValue("2500");
  await expect(form.locator('input[name="interest"]')).toHaveValue("112");
  await expect(form.locator('input[name="collateralAda"]')).toHaveValue("2400");
  await expect(form.locator('input[name="term"]')).toHaveValue("30");
  const note = page.getByTestId("private-borrower");
  await expect(note.getByTestId("request-draft")).toContainText(
    "Prefilled from a loan request — review before signing.",
  );
  await expect(note.getByTestId("request-draft")).toContainText(
    "Private offer: only this borrower can accept it.",
  );
  await expect(page.getByTestId("assistant-draft")).toHaveCount(0);
  await expect(note.getByTestId("borrower-grade")).toHaveText("Grade A+");
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
});

test("a borrower signs to post a request, and to cancel it", async ({
  page,
}) => {
  let key = "";
  await setup(page, {
    // The wallet's payment key hash, read from the scene.
    offers: (k) => {
      key = k;
      return [];
    },
  });
  const server = await serveRequests(page, [], () => key);
  await page.goto("/app/requests");
  await expect(page.getByTestId("no-requests")).toContainText(
    "No open requests match",
  );
  await expect(page.getByTestId("post-request")).toContainText(
    "Connect a wallet to post a request.",
  );
  await connect(page);
  const form = page.getByRole("form", { name: "New loan request" });
  // A bad rate is refused in the form, before any signing.
  await form.locator('input[name="maxRatePct"]').fill("4.255");
  await form.getByRole("button", { name: "Sign and post request" }).click();
  await expect(form.locator('input[name="maxRatePct"]')).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  expect(server.signed).toHaveLength(0);
  await form.locator('input[name="principal"]').fill("1000");
  await form.locator('input[name="maxRatePct"]').fill("4");
  await form.locator('input[name="termDays"]').fill("30");
  await form.locator('input[name="maxCollateralAda"]').fill("1500");
  await form.locator('input[name="expiryDays"]').fill("7");
  await expect(page.getByTestId("request-message")).toHaveText(
    "Post my CushionLend loan request: 1000 tUSDM for 30 days, up to 4.00% interest for the term, up to 1500 ADA collateral, protection wanted, open for 7 days. One-time code: <one-time code>",
  );
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
  await form.getByRole("button", { name: "Sign and post request" }).click();
  await expect(page.getByTestId("request-notice")).toHaveText(
    "Your request is on the board. Nothing moved on chain.",
  );
  // The wallet signed exactly the post text, and the proof verified.
  expect(server.signed).toHaveLength(1);
  expect(server.signed[0]).toMatch(
    /^Post my CushionLend loan request: 1000 tUSDM for 30 days, up to 4\.00% interest for the term, up to 1500 ADA collateral, protection wanted, open for 7 days\. One-time code: [0-9a-f]{64}$/,
  );
  const mine = page.getByTestId("my-requests").locator("[data-my-request]");
  await expect(mine).toHaveCount(1);
  await expect(mine.first()).toContainText(
    "1,000 tUSDM for 30 days · up to 4.00%",
  );
  // On the board it is marked as the wallet's own, with no offer button.
  const own = page.locator(`[data-request="${"e1".repeat(16)}"]`);
  await expect(own).toContainText("Your request");
  await expect(
    own.getByRole("link", { name: /Make a private offer/ }),
  ).toHaveCount(0);

  // Cancelling takes its own signature over the cancel text.
  await mine
    .first()
    .getByRole("button", { name: /Cancel the request for 1,000 tUSDM/ })
    .click();
  await expect(page.getByTestId("request-notice")).toHaveText(
    "Your request was cancelled.",
  );
  expect(server.signed).toHaveLength(2);
  expect(server.signed[1]).toMatch(
    new RegExp(
      `^Cancel my CushionLend loan request ${"e1".repeat(16)}\\. One-time code: [0-9a-f]{64}$`,
    ),
  );
  await expect(page.getByTestId("my-requests")).toHaveCount(0);
  await expect(page.getByTestId("no-requests")).toBeVisible();
});

test("a lender's request alert notifies once per new matching request", async ({
  page,
}) => {
  await setup(page);
  const first = request({
    requestId: "c3".repeat(16),
    principal: "600",
    maxRateBps: 200,
  });
  const server = await serveRequests(page, [first]);
  await serveAliceCredit(page);
  await page.goto("/app/requests");
  await connect(page);
  const panel = page.getByRole("region", { name: "Request Alerts" });
  await expect(panel).toContainText("No alerts yet.");
  await panel.getByRole("button", { name: "Alert me to requests" }).click();
  const form = panel.getByRole("form", { name: "New request alert" });
  await form.locator('input[name="minRatePct"]').fill("abc");
  await form.getByRole("button", { name: "Save alert" }).click();
  await expect(form.locator('input[name="minRatePct"]')).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  // At least 1,000 tUSDM, up to 30 days, at least 3.5% for the term.
  await form.locator('input[name="minPrincipal"]').fill("1000");
  await form.locator('input[name="maxTermDays"]').fill("30");
  await form.locator('input[name="minRatePct"]').fill("3.5");
  await form.getByRole("button", { name: "Save alert" }).click();
  const alert = panel.locator("[data-request-alert]");
  await expect(alert).toHaveCount(1);
  await expect(alert).toContainText(
    "At least 1,000 tUSDM · up to 30 days · at least 3.5% for the term",
  );
  // The 600 tUSDM request is below the minimum.
  await expect(alert.getByTestId("alert-matching")).toHaveText(
    "0 open requests match now",
  );
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((k) =>
        k.startsWith("shield.request-alerts.v1:preprod:addr_test1"),
      ),
    ),
  ).toHaveLength(1);

  // A new matching request (4.50% >= 3.5%) is listed: one notification.
  const fresh = request({ requestId: "d4".repeat(16) });
  server.items = [fresh, first];
  const before = server.reads;
  await refresh(page);
  await expect.poll(() => server.reads).toBeGreaterThan(before);
  const matches = panel.locator("[data-request-match]");
  await expect(matches).toHaveCount(1);
  await expect(matches.first()).toContainText(
    "2,500 tUSDM for 30 days · up to 4.50%",
  );
  await expect(page.getByTestId("request-alerts-status")).toHaveText(
    "1 new matching request. See Notifications.",
  );
  // Seen requests never notify twice.
  const again = server.reads;
  await refresh(page);
  await expect.poll(() => server.reads).toBeGreaterThan(again);
  await expect(matches).toHaveCount(1);

  // The inbox holds it under Offers, as its own kind, linking to the board.
  await page.goto("/app/notifications");
  await connect(page);
  const row = page.locator(`[data-notification="request:${fresh.requestId}"]`);
  await expect(row).toHaveAttribute("data-kind", "request");
  await expect(row).toContainText("Matching Loan Request");
  await expect(row).toContainText(
    "A borrower asks for 2,500 tUSDM for 30 days, up to 4.50% for the term. It matches your request alert.",
  );
  await page.getByRole("tab", { name: "Offers" }).click();
  await expect(row).toBeVisible();
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
  await row
    .getByRole("link", { name: "Check the borrower and make a private offer" })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/app/requests\\?request=${fresh.requestId}$`),
  );
  await expect(
    page.locator(`[data-request="${fresh.requestId}"]`),
  ).toHaveAttribute("data-selected", "true");
});

test("request board in demo mode: made-up requests, no signing", async ({
  page,
}) => {
  await page.goto("/app/requests?demo=1");
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  await expect(page.locator("[data-request]")).toHaveCount(5);
  await expect(page.locator("[data-request]").first()).toContainText(
    "2,500 tUSDM for 30 days",
  );
  // The demo wallet's own request is marked, and posting is disabled.
  await expect(
    page.locator("[data-request]", { hasText: "Your request" }),
  ).toHaveCount(1);
  await expect(page.getByTestId("post-request")).toContainText(
    "Demo mode is read-only: signing is disabled.",
  );
  await expect(
    page.getByRole("button", { name: "Sign and post request" }),
  ).toBeDisabled();
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await accessible(page);
});
