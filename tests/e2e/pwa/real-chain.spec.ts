/**
 * Activity and notifications against the live Preprod index and its live event stream: the
 * Activity page connects to the real stream; watching two real agreements
 * (the partial-repayment run's partly repaid then repaid agreement and
 * the position-sale run's sold agreement) lists every confirmed transition the API holds
 * for them, once each, at the API's block heights; the production build's
 * worker caches no API response; the installability audit passes on the
 * real server. Read-only: no wallet, no seeds, no funds.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const evidence = `${root}evidence/stages/36/`;
const shots = `${evidence}screenshots/real/`;
mkdirSync(shots, { recursive: true });

const API = "http://127.0.0.1:4011/api/v1";
const PARTLY_REPAID: string = JSON.parse(
  readFileSync(`${root}evidence/stage34-followup/partial-live.json`, "utf8"),
).loanId;
// Sold on the secondary market in the real position-sale run.
const SOLD = "501b21132bdc6394cdf95ff70192bb8b4ef38f3521949cd4bed63008b8c8f590";

type Transition = {
  txHash: string;
  action: string;
  blockHeight: number;
  flows?: Record<string, string>;
};
const get = async (path: string) => {
  const r = await fetch(`${API}${path}`);
  expect(r.status, path).toBe(200);
  return (await r.json()).data;
};

test("real Preprod activity: live stream, watched agreements at the API's heights, static-only cache", async ({
  page,
}) => {
  const network = await get("/network");
  expect(network.network).toBe("preprod");
  const expected: Record<string, Transition[]> = {};
  for (const id of [PARTLY_REPAID, SOLD])
    expected[id] = (await get(`/loans/${id}`)).transitions;
  expect(expected[PARTLY_REPAID]?.length).toBeGreaterThanOrEqual(3);

  await page.goto("/app/activity");
  const status = page.getByTestId("update-status");
  await expect(status).toHaveAttribute("data-stream", "live");
  await expect(status).toContainText("Index at block");

  for (const id of [PARTLY_REPAID, SOLD]) {
    await page.getByTestId("watch-input").fill(id);
    await page.getByRole("button", { name: "Watch", exact: true }).click();
  }
  const rows: Record<string, unknown>[] = [];
  for (const [id, transitions] of Object.entries(expected))
    for (const t of transitions) {
      const item = page.locator(
        `[data-notification="tx:${t.txHash}:${t.action}"]`,
      );
      await expect(item).toHaveCount(1);
      await expect(item).toContainText(
        `Confirmed in block ${t.blockHeight.toLocaleString("en-US")}`,
      );
      await expect(item).toContainText("Watching");
      await expect(
        item.getByRole("link", { name: /on Cardanoscan \(Preprod\)/ }),
      ).toHaveAttribute(
        "href",
        `https://preprod.cardanoscan.io/transaction/${t.txHash}`,
      );
      rows.push({
        loanId: id,
        txHash: t.txHash,
        action: t.action,
        detail: t.flows?.updateAction ?? t.flows?.closeAction ?? null,
        blockHeight: t.blockHeight,
        title: (await item.locator("h3").textContent())?.trim() ?? "",
      });
    }
  const total = Object.values(expected).flat().length;
  await expect(page.locator('[data-kind="confirmed"]')).toHaveCount(total);
  const partial = rows.find(
    (r) => r.loanId === PARTLY_REPAID && r.detail === "PartialTag",
  );
  expect(partial?.title).toBe("Partial repayment confirmed");
  expect(
    rows.find((r) => r.loanId === PARTLY_REPAID && r.detail === "RepayTag")
      ?.title,
  ).toBe("Repaid in full");
  await page.screenshot({
    path: `${shots}activity-watched.png`,
    fullPage: true,
  });

  // The real build's worker: controlling, static-only cache, installable.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await expect(status).toHaveAttribute("data-stream", "live");
  for (const path of ["/app/market", "/app/analytics", `/app/explorer/${SOLD}`])
    await page.goto(path).then(() => page.waitForLoadState("networkidle"));
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys())
      for (const req of await (await caches.open(name)).keys())
        urls.push(new URL(req.url).pathname);
    return {
      urls,
      controlled: navigator.serviceWorker.controller !== null,
    };
  });
  expect(cached.controlled).toBe(true);
  expect(cached.urls.filter((u) => /^\/(api|health)/.test(u))).toEqual([]);
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send(
    "Page.getInstallabilityErrors",
  );
  expect(installabilityErrors).toEqual([]);

  // Phone width with real data.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/activity");
  await expect(page.locator('[data-kind="confirmed"]')).toHaveCount(total);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${shots}phone-activity.png`, fullPage: true });

  writeFileSync(
    `${evidence}real-chain.json`,
    `${JSON.stringify(
      {
        network: "preprod",
        observedAt: new Date().toISOString(),
        deploymentId: network.deploymentId,
        indexedHeight: network.freshness.indexedHeight,
        stream: "live",
        watched: [PARTLY_REPAID, SOLD],
        notifications: rows,
        apiTransitions: total,
        duplicates: 0,
        cachedPaths: cached.urls.length,
        cachedApiPaths: 0,
        installabilityErrors,
      },
      null,
      2,
    )}\n`,
  );
});
