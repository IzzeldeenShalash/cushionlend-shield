/**
 * Contract visualizer with a mocked API: for each visual state
 * (origination, partial, assigned, repaid, defaulted, refinanced) the 3D
 * scene graph, the 2D diagram and the API agree; the scenario is labelled
 * and never offered for a closed agreement; without WebGL the 2D diagram
 * stands alone; demand rendering leaves no idle frames or render leak after
 * leaving the page; bundle sizes and frame timings are measured.
 * Real indexed agreements are checked in real-chain.spec.ts.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { accessible, loanView, mockApi } from "../borrow/mock";
import { expectParity } from "./parity";

const evidence = fileURLToPath(
  new URL("../../../evidence/stages/34/", import.meta.url),
);
const shots = `${evidence}screenshots/`;
mkdirSync(shots, { recursive: true });
const assets = fileURLToPath(
  new URL("../../../client/dist/app/assets/", import.meta.url),
);

const B = "2".repeat(56);
const P1 = "3".repeat(56);
const P2 = "4".repeat(56);
const tx = (n: number) => n.toString(16).padStart(64, "0");
const t = (
  n: number,
  action: string,
  newVersion: string | null,
  flows: Record<string, string> = {},
) => ({
  eventId: `e${n}`,
  action,
  kind: "Agreement",
  txHash: tx(n),
  blockHeight: 5_510_000 + n,
  slot: String(141_100_000 + n * 20),
  priorVersion: null,
  newVersion,
  flows,
});

function detail(
  name: string,
  o: Parameters<typeof loanView>[0],
  transitions: ReturnType<typeof t>[],
  successor: string | null = null,
) {
  const loan = { ...loanView(o), lastTx: transitions.at(-1)?.txHash ?? tx(1) };
  return { name, d: { loan, transitions, successor, freshness: {} } };
}

const protectors = [
  { key: P1, reserve: 300n, premium: 20n },
  { key: P2, reserve: 200n, premium: 10n },
];
const CASES = [
  detail(
    "origination",
    { id: "a1".repeat(32), borrower: B, version: 0n, protectors },
    [t(1, "agreement-created", "0")],
  ),
  detail(
    "partial",
    {
      id: "a2".repeat(32),
      borrower: B,
      version: 1n,
      debt: 700n,
      collateral: 13_333_334n,
      protectors,
    },
    [
      t(1, "agreement-created", "0"),
      t(2, "agreement-updated", "1", { updateAction: "PartialTag" }),
    ],
  ),
  detail(
    "assigned",
    { id: "a3".repeat(32), borrower: B, lender: "5".repeat(56), version: 1n },
    [
      t(1, "agreement-created", "0"),
      t(3, "agreement-updated", "1", { updateAction: "AssignLenderTag" }),
    ],
  ),
  detail(
    "repaid",
    {
      id: "a4".repeat(32),
      borrower: B,
      version: 0n,
      status: "closed",
      protectors: protectors.slice(0, 1),
    },
    [
      t(1, "agreement-created", "0"),
      t(4, "agreement-closed", null, { closeAction: "RepayTag" }),
    ],
  ),
  detail(
    "defaulted",
    {
      id: "a5".repeat(32),
      borrower: B,
      version: 1n,
      status: "closed",
      protectors,
    },
    [
      t(1, "agreement-created", "0"),
      t(5, "agreement-updated", "1", { updateAction: "PartialTag" }),
      t(6, "agreement-closed", null, { closeAction: "DefaultTag" }),
    ],
  ),
  detail(
    "refinanced",
    { id: "a6".repeat(32), borrower: B, version: 0n, status: "closed" },
    [
      t(1, "agreement-created", "0"),
      t(7, "agreement-closed", null, { closeAction: "RefinanceTag" }),
    ],
    "a7".repeat(32),
  ),
];
const caseOf = (name: string) => {
  const found = CASES.find((c) => c.name === name);
  if (!found) throw new Error(name);
  return found.d;
};
const loans = Object.fromEntries(CASES.map((c) => [c.d.loan.loanId, c.d]));

const frames = async (page: Page) =>
  Number((await page.getByTestId("scene").getAttribute("data-frames")) ?? "0");
/** Waits until no new frame is drawn for half a second. */
const settle = (page: Page) =>
  expect
    .poll(
      async () => {
        const before = await frames(page);
        await page.waitForTimeout(500);
        return (await frames(page)) - before;
      },
      { timeout: 60_000 },
    )
    .toBe(0);

test.beforeEach(async ({ page }) => {
  await mockApi(page, { loans });
});

test("scene and diagram match the agreement in every visual state", async ({
  page,
}) => {
  const snapshots = [];
  for (const c of CASES) {
    await page.goto(`/app/explorer/${c.d.loan.loanId}`);
    // Software WebGL in CI can stall a page for tens of seconds while it
    // swaps scenes; parity, not speed, is checked here (timings are
    // measured in the demand-rendering test).
    await expect(page.getByTestId("scene")).toHaveAttribute(
      "data-webgl",
      "true",
      { timeout: 60_000 },
    );
    snapshots.push({ case: c.name, ...(await expectParity(page, c.d)) });
    await expect(
      page.getByTestId("timeline").locator('a[target="_blank"]').first(),
    ).toHaveAttribute(
      "href",
      `https://preprod.cardanoscan.io/transaction/${c.d.transitions[0]?.txHash}`,
    );
    await page.screenshot({
      path: `${shots}state-${c.name}.png`,
      fullPage: true,
    });
  }
  writeFileSync(
    `${evidence}parity-mocked.json`,
    `${JSON.stringify(snapshots, null, 2)}\n`,
  );
  await accessible(page);
});

test("the default scenario is labelled and only offered while open", async ({
  page,
}) => {
  const open = caseOf("partial");
  await page.goto(`/app/explorer/${open.loan.loanId}`);
  await page.getByLabel("Default scenario (illustrative)").click();
  await expect(page).toHaveURL(/view=scenario/);
  await expect(page.getByTestId("scenario-badge")).toHaveText(
    "Scenario — not on chain",
  );
  const scenario = page.locator('[data-flow][data-kind="scenario"]');
  await expect(scenario).toHaveCount(1 + open.loan.protectors.length);
  await expect(scenario.first()).toContainText("Scenario — not on chain");
  // Verified flows are still the API's state, unchanged by the scenario.
  await expectParity(page, open);
  await page.screenshot({ path: `${shots}scenario.png`, fullPage: true });
  await accessible(page);

  await page.goto(
    `/app/explorer/${caseOf("defaulted").loan.loanId}?view=scenario`,
  );
  await expect(
    page.getByLabel("Default scenario (illustrative)"),
  ).toBeDisabled();
  await expect(page.getByTestId("scenario-badge")).toHaveCount(0);
  await expect(page.locator('[data-flow][data-kind="scenario"]')).toHaveCount(
    0,
  );
});

test("without WebGL the equivalent 2D diagram stands alone", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...rest: unknown[]
    ) {
      if (/webgl/i.test(kind)) return null;
      return (original as (...a: unknown[]) => unknown).call(
        this,
        kind,
        ...rest,
      );
    } as typeof original;
  });
  const c = caseOf("defaulted");
  await page.goto(`/app/explorer/${c.loan.loanId}`);
  await expect(page.getByTestId("scene")).toHaveAttribute(
    "data-webgl",
    "false",
  );
  await expect(page.getByTestId("webgl-fallback")).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
  await expectParity(page, c, false);
  await page.screenshot({ path: `${shots}webgl-fallback.png`, fullPage: true });
  await accessible(page);
});

test("demand rendering: measured frames, no idle loop, no leak after leaving", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __raf: number };
    w.__raf = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      w.__raf += 1;
      return raf(cb);
    };
  });
  const c = caseOf("partial");
  const started = Date.now();
  await page.goto(`/app/explorer/${c.loan.loanId}?probe=1`);
  await expect.poll(() => frames(page)).toBeGreaterThan(0);
  const firstFrameMs = Number(
    await page.getByTestId("scene").getAttribute("data-first-frame-ms"),
  );
  const loadToFrameMs = Date.now() - started;
  // Let the opening highlight pulse finish (at least 2 s, then until no
  // frame lands for half a second: headless Chromium can pause a page that
  // nothing touches, which would otherwise push the pulse's last frames into
  // the idle window), then measure idle.
  await page.waitForTimeout(2_000);
  await settle(page);
  const afterPulse = await frames(page);
  const rafBefore = await page.evaluate(
    () => (window as unknown as { __raf: number }).__raf,
  );
  await page.waitForTimeout(3_000);
  const idleFrames = (await frames(page)) - afterPulse;
  const idleRafPerSecond =
    ((await page.evaluate(
      () => (window as unknown as { __raf: number }).__raf,
    )) -
      rafBefore) /
    3;
  expect(idleFrames).toBe(0);

  // One state change renders a short pulse, then stops again.
  const beforeChange = await frames(page);
  await page.getByLabel("Default scenario (illustrative)").click();
  await expect(page).toHaveURL(/view=scenario/);
  await page.waitForTimeout(2_000);
  await settle(page);
  const pulseFrames = (await frames(page)) - beforeChange;
  expect(pulseFrames).toBeGreaterThan(0);
  // ...and then stops: a whole second passes with no frame. A render loop
  // never gives one; on a slow runner the pulse's last frame can still land
  // after the half-second quiet window above, so this polls for it.
  await expect
    .poll(
      async () => {
        const before = await frames(page);
        await page.waitForTimeout(1_000);
        return (await frames(page)) - before;
      },
      { timeout: 30_000 },
    )
    .toBe(0);

  // Leaving the page unmounts the canvas and releases its WebGL context.
  await page
    .locator("main")
    .getByRole("link", { name: "Explorer", exact: true })
    .click();
  await expect(page.locator("canvas")).toHaveCount(0);
  const contextLost = await page.evaluate(() => {
    const gl = (window as unknown as { __shieldGl?: WebGLRenderingContext })
      .__shieldGl;
    return gl ? gl.isContextLost() : null;
  });
  expect(contextLost).toBe(true);

  // Reduced motion: a state change draws without the animated pulse.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/app/explorer/${c.loan.loanId}`);
  await expect(page.getByTestId("scene")).toHaveAttribute(
    "data-reduced-motion",
    "true",
  );
  await expect.poll(() => frames(page)).toBeGreaterThan(0);
  await page.waitForTimeout(1_000);
  const rmBefore = await frames(page);
  await page.getByLabel("Default scenario (illustrative)").click();
  await expect(page).toHaveURL(/view=scenario/);
  await page.waitForTimeout(1_500);
  const reducedMotionFrames = (await frames(page)) - rmBefore;
  expect(reducedMotionFrames).toBeLessThanOrEqual(3);

  const chunk = (prefix: string) => {
    const file = readdirSync(assets).find(
      (f) => f.startsWith(prefix) && f.endsWith(".js"),
    );
    if (!file) return null;
    const bytes = readFileSync(`${assets}${file}`);
    return { file, bytes: bytes.length, gzipBytes: gzipSync(bytes).length };
  };
  const entry = readdirSync(assets).find((f) => /^index-.*\.js$/.test(f));
  const report = {
    measuredAt: new Date().toISOString(),
    browser: "Chromium (Playwright), software WebGL (SwiftShader), 1280x900",
    bundle: {
      sceneChunk: chunk("scene3d-"),
      vendorChunk: chunk("three-vendor-"),
      pageChunk: chunk("visualizer-page-"),
      entryChunk: entry ? chunk(entry.replace(/\.js$/, "")) : null,
      note: "three and R3F load in a separately cached vendor chunk, drei with the scene; both only after the page, and only with WebGL.",
    },
    frames: {
      firstFrameAfterMountMs: firstFrameMs,
      navigationToFirstFrameMs: loadToFrameMs,
      openingPulseFrames: afterPulse,
      idleFramesOver3s: idleFrames,
      idleRequestAnimationFramePerSecond: idleRafPerSecond,
      stateChangePulseFrames: pulseFrames,
      reducedMotionStateChangeFrames: reducedMotionFrames,
      contextLostAfterLeaving: contextLost,
    },
  };
  writeFileSync(
    `${evidence}performance.json`,
    `${JSON.stringify(report, null, 2)}\n`,
  );
});
