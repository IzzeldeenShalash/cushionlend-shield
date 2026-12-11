/**
 * Quality sweep: every product route, on the real server and the
 * real Preprod index, in each browser of the matrix. For each route:
 * no serious or critical axe violation (WCAG 2.1 A/AA), no horizontal
 * overflow, no placeholder or broken values on screen (no fake state), and
 * on desktop a visible focus indicator on the first keyboard stops. In
 * Chromium the routes are also loaded with reduced motion requested and no
 * animation may keep running. Requests are paced under the API's per-client
 * read limit. Read-only: no wallet, no seeds, no funds.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const evidence = `${root}evidence/stages/38/`;
mkdirSync(`${evidence}screenshots/`, { recursive: true });
const API = "http://127.0.0.1:4011/api/v1";
const live = JSON.parse(
  readFileSync(`${root}evidence/stage34-followup/partial-live.json`, "utf8"),
);
const PACE_MS = 2500;

// ARIA references (aria-labelledby, aria-describedby, ...) are read from the
// attribute, not from the element-reference properties such as
// element.ariaLabelledByElements. Firefox (Playwright's build and Mozilla's
// release 162) has a null-pointer bug in that getter: reading it from axe on
// the explorer's agreement page crashed the tab (Element::
// GetAttrAssociatedElementsForBindings, from a symbolicated minidump). The
// app sets references only as attributes; in Chromium, which supports the
// properties, every route is checked for a reference the attribute lacks, so
// the scan sees the same references either way (see spec/DECISIONS.md).
const REFERENCE_PROPS = [
  "ariaActionsElements",
  "ariaActiveDescendantElement",
  "ariaControlsElements",
  "ariaDescribedByElements",
  "ariaDetailsElements",
  "ariaErrorMessageElements",
  "ariaFlowToElements",
  "ariaLabelledByElements",
  "ariaOwnsElements",
];
const referenceAttribute = (prop: string) =>
  `aria-${prop
    .slice(4)
    .replace(/Elements?$/, "")
    .toLowerCase()}`;
const axeSource = (() => {
  const require = createRequire(import.meta.url);
  const source = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
  const ariaAttrs = Object.fromEntries(
    REFERENCE_PROPS.map((p) => [referenceAttribute(p), { prop: "" }]),
  );
  return `${source}\n;axe.configure({ standards: { ariaAttrs: ${JSON.stringify(ariaAttrs)} } });`;
})();

async function data(path: string) {
  const r = await fetch(`${API}${path}`);
  return r.status === 200 ? (await r.json()).data : null;
}
async function routes() {
  const offers = await data("/offers?limit=1");
  const listings = await data("/listings?limit=1");
  const offerRef: string = offers?.items?.[0]?.ref ?? live.offer;
  const listing: string | undefined = listings?.items?.[0]?.id;
  return [
    ["/", "landing"],
    ["/features", "public features"],
    ["/documentation", "public documentation"],
    ["/security", "public security"],
    ["/protocol-status", "public status"],
    ["/app", "overview"],
    ["/app/market", "market"],
    ["/app/market/new", "new offer"],
    ["/app/protection", "protection"],
    [`/app/borrow/${encodeURIComponent(offerRef)}`, "borrow"],
    ["/app/portfolio", "portfolio"],
    [`/app/loans/${live.loanId}`, "agreement"],
    [`/app/loans/${live.loanId}/repay`, "repay"],
    [`/app/loans/${live.loanId}/refinance`, "refinance"],
    ["/app/positions", "secondary market"],
    ...(listing ? [[`/app/positions/${listing}`, "listing"]] : []),
    ["/app/risk", "risk lab"],
    ["/app/explorer", "explorer"],
    [`/app/explorer/${live.loanId}`, "explorer detail"],
    ["/app/security", "security"],
    [`/app/credit/${live.borrower}`, "credit passport"],
    ["/app/analytics", "analytics"],
    ["/app/activity", "activity"],
    ["/app/settings", "settings"],
    ["/docs", "docs"],
    ["/app/contracts", "smart contracts"],
    ["/app/status", "protocol status"],
    ["/app/no-such-page", "not found"],
  ] as [string, string][];
}

async function settle(page: Page) {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Wait for skeletons and pending states to resolve, then for the scene.
  await page
    .waitForFunction(
      () =>
        !document.querySelector(
          '[aria-busy="true"], [role="status"] .animate-pulse, .animate-pulse',
        ),
      undefined,
      { timeout: 20_000 },
    )
    .catch(() => undefined);
  await page.waitForTimeout(600);
}

const BROKEN =
  /\bNaN\b|\bundefined\b|\[object Object\]|lorem ipsum|\bTODO\b|Infinity/;

async function checkRoute(
  page: Page,
  path: string,
  name: string,
  project: string,
): Promise<Record<string, unknown>> {
  const mobile = project.startsWith("mobile");
  await page.goto(path);
  await settle(page);
  const canvases = await page.locator("canvas").count();
  // Chromium supports the element-reference properties: none may name an
  // element that the matching attribute does not.
  const referencesBeyondAttributes = project.includes("chromium")
    ? await page.evaluate(
        ([props, attrs]) => {
          const out: string[] = [];
          const attr = (p: string) => attrs[props.indexOf(p)] ?? "";
          for (const el of Array.from(document.querySelectorAll("*"))) {
            for (const p of props) {
              const v = (el as unknown as Record<string, unknown>)[p];
              const list = (Array.isArray(v) ? v : v ? [v] : []) as Element[];
              const ids = (el.getAttribute(attr(p)) ?? "").split(/\s+/);
              for (const t of list)
                if (!t.id || !ids.includes(t.id))
                  out.push(`${el.tagName.toLowerCase()} ${p}`);
            }
          }
          return out;
        },
        [REFERENCE_PROPS, REFERENCE_PROPS.map(referenceAttribute)] as const,
      )
    : undefined;
  const axe = await new AxeBuilder({ page, axeSource })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const serious = axe.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  const text = (await page.locator("main").first().textContent()) ?? "";
  const broken = text.match(BROKEN)?.[0] ?? null;
  let focus: { stops: number; withoutIndicator: string[] } | null = null;
  if (!mobile) {
    const missing: string[] = [];
    let stops = 0;
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      const f = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const s = getComputedStyle(el);
        const shown =
          (s.outlineStyle !== "none" &&
            Number.parseFloat(s.outlineWidth) > 0) ||
          s.boxShadow !== "none";
        const r = el.getBoundingClientRect();
        return {
          label: `${el.tagName.toLowerCase()} ${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}`,
          shown,
          visible: r.width > 0 && r.height > 0,
        };
      });
      if (!f) continue;
      stops++;
      if (!f.shown || !f.visible) missing.push(f.label);
    }
    focus = { stops, withoutIndicator: missing };
  }
  const row = {
    path,
    name,
    canvases,
    ...(referencesBeyondAttributes ? { referencesBeyondAttributes } : {}),
    title: await page.getByRole("heading", { level: 1 }).first().textContent(),
    seriousViolations: serious.map((v) => `${v.id}: ${v.nodes.length}`),
    otherViolations: axe.violations
      .filter((v) => !serious.includes(v))
      .map((v) => `${v.id} (${v.impact}): ${v.nodes.length}`),
    horizontalOverflowPx: Math.max(0, overflow),
    brokenValue: broken,
    focus,
  };
  // SHIELD_SWEEP_SHOTS=all captures every route in full, for design review.
  const all = process.env.SHIELD_SWEEP_SHOTS === "all";
  if (all || ["agreement", "security", "market", "activity"].includes(name))
    await page.screenshot({
      path: `${evidence}screenshots/${project}-${name.replace(/ /g, "-")}.png`,
      fullPage: all,
    });
  return row;
}

test("every route: accessibility, layout, no fake state and keyboard focus", async ({
  page,
}, info) => {
  const rows: Record<string, unknown>[] = [];
  // SHIELD_SWEEP_ONLY=<name,...> narrows the sweep while investigating.
  const only = process.env.SHIELD_SWEEP_ONLY?.split(",");
  // A crashed tab fails the run: there is no retry.
  let crashes = 0;
  page.on("crash", () => crashes++);
  for (const [path, name] of (await routes()).filter(
    ([, n]) => !only || only.includes(n),
  )) {
    console.log(`sweep ${info.project.name} ${path}`);
    rows.push(await checkRoute(page, path, name, info.project.name));
    await page.waitForTimeout(PACE_MS);
  }
  writeFileSync(
    `${evidence}sweep-${info.project.name}.json`,
    `${JSON.stringify({ project: info.project.name, checkedAt: new Date().toISOString(), routes: rows }, null, 2)}\n`,
  );
  const failures = rows.filter(
    (r) =>
      (r.seriousViolations as string[]).length ||
      (r.horizontalOverflowPx as number) > 1 ||
      r.brokenValue ||
      (r.referencesBeyondAttributes as string[] | undefined)?.length ||
      ((r.focus as { withoutIndicator: string[] } | null)?.withoutIndicator
        .length ??
        0),
  );
  expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
  expect(crashes, "tab crashes").toBe(0);
});

test("reduced motion: no animation keeps running on any route", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "chromium", "Checked once, in Chromium.");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const rows: { path: string; running: string[] }[] = [];
  for (const [path] of await routes()) {
    await page.goto(path);
    await settle(page);
    const running = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === "running")
        .map((a) => {
          const t = (a.effect as KeyframeEffect | null)
            ?.target as Element | null;
          const timing = a.effect?.getComputedTiming();
          return `${t?.tagName.toLowerCase() ?? "?"}.${(t?.getAttribute("class") ?? "").split(" ").slice(0, 2).join(".")} ${timing?.duration}ms x${timing?.iterations}`;
        })
        // A sub-frame transition is how reduced motion is applied.
        .filter((s) => !/ 0(\.\d+)?ms /.test(s) && !/ 0\.0\d+ms/.test(s)),
    );
    rows.push({ path, running });
    await page.waitForTimeout(PACE_MS);
  }
  writeFileSync(
    `${evidence}reduced-motion.json`,
    `${JSON.stringify({ checkedAt: new Date().toISOString(), routes: rows }, null, 2)}\n`,
  );
  expect(rows.filter((r) => r.running.length)).toEqual([]);
});
