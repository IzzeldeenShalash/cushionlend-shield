/**
 * Contract visualizer against the live Preprod index: for real agreements covering
 * origination, partial repayment, refinance, assignment, repayment and
 * default, the 3D scene graph and the 2D diagram match the API's decoded
 * state, and the timeline shows each confirmed transition with its tag and a
 * Preprod link. Read-only: no wallet, no funds.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { MongoClient } from "mongodb";
import { expectParity } from "./parity";

const evidence = fileURLToPath(
  new URL("../../../evidence/stages/34/", import.meta.url),
);
const shots = `${evidence}screenshots/real/`;
mkdirSync(shots, { recursive: true });
const API = "http://127.0.0.1:4011/api/v1";

const get = async (path: string) => {
  const r = await fetch(`${API}${path}`);
  expect(r.status, path).toBe(200);
  return (await r.json()).data;
};

/** One real agreement per transition kind, newest first. */
async function pick(deploymentId: string) {
  const client = await MongoClient.connect(
    "mongodb://127.0.0.1:27017/?replicaSet=rs0",
  );
  try {
    const db = client.db(
      process.env.MONGODB_DB ?? "cushionlend_shield_preprod",
    );
    const scope = { network: "preprod", deploymentId };
    const t = db.collection("transitions");
    const newest = async (q: Record<string, unknown>) =>
      (
        await t
          .find({ ...scope, ...q })
          .sort({ blockHeight: -1 })
          .limit(1)
          .toArray()
      )[0]?.loanId as string | undefined;
    // Agreements that were never updated show a pure origination or close.
    const updated = new Set(
      (
        await t.distinct("loanId", { ...scope, action: "agreement-updated" })
      ).map(String),
    );
    const plain = async (q: Record<string, unknown>) => {
      const ids = (
        await t
          .find({ ...scope, ...q })
          .sort({ blockHeight: -1 })
          .toArray()
      ).map((x) => String(x.loanId));
      return ids.find((id) => !updated.has(id)) ?? ids[0];
    };
    const active = (
      await db
        .collection("agreements")
        .find({ ...scope, status: "active" })
        .toArray()
    ).map((a) => String(a.loanId));
    return {
      origination:
        active.find((id) => !updated.has(id)) ??
        active[0] ??
        (await newest({ action: "agreement-created" })),
      partial: await newest({ "flows.updateAction": "PartialTag" }),
      refinance: await plain({ "flows.closeAction": "RefinanceTag" }),
      assign: await newest({ "flows.updateAction": "AssignLenderTag" }),
      repaid: await plain({ "flows.closeAction": "RepayTag" }),
      defaulted: await plain({ "flows.closeAction": "DefaultTag" }),
    };
  } finally {
    await client.close();
  }
}

const TAG: Record<string, string> = {
  origination: "",
  partial: "PartialTag",
  refinance: "RefinanceTag",
  assign: "AssignLenderTag",
  repaid: "RepayTag",
  defaulted: "DefaultTag",
};

test("scene and diagram match real indexed agreements", async ({ page }) => {
  const network = await get("/network");
  const chosen = await pick(network.deploymentId);
  const snapshots = [];
  for (const [kind, loanId] of Object.entries(chosen)) {
    expect(loanId, `no indexed agreement for ${kind}`).toBeTruthy();
    const d = await get(`/loans/${loanId}`);
    await page.goto(`/app/explorer/${loanId}`);
    await expect(page.getByTestId("scene")).toHaveAttribute(
      "data-webgl",
      "true",
    );
    const snap = await expectParity(page, d);
    const entry = page.locator(`[data-timeline][data-detail="${TAG[kind]}"]`);
    await expect(entry.first()).toBeVisible();
    for (const tr of d.transitions)
      await expect(
        page.locator(
          `[data-timeline="${tr.txHash}"] a[href="https://preprod.cardanoscan.io/transaction/${tr.txHash}"]`,
        ),
      ).toHaveCount(1);
    await page.screenshot({ path: `${shots}${kind}.png`, fullPage: true });
    snapshots.push({
      kind,
      ...snap,
      timeline: d.transitions.map(
        (x: {
          action: string;
          txHash: string;
          blockHeight: number;
          flows: Record<string, string>;
        }) => ({
          action: x.action,
          detail: x.flows?.updateAction ?? x.flows?.closeAction ?? null,
          txHash: x.txHash,
          block: x.blockHeight,
        }),
      ),
    });
  }
  writeFileSync(
    `${evidence}parity-real.json`,
    `${JSON.stringify({ deploymentId: network.deploymentId, agreements: snapshots }, null, 2)}\n`,
  );
});
