/**
 * Security evidence against the real server and Preprod: the Security Inspector
 * compares the report's deployment with the vault and policy the live API
 * serves; every valid control of both Preprod ledger runs (the adversarial
 * run and its follow-up) is confirmed on chain; no attack body is; the page
 * shows the committed manifest unchanged. Read-only: no wallet, no seeds, no
 * funds. SHIELD_SECURITY_EVIDENCE names the evidence folder (default
 * stages/37).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const evidence = `${root}evidence/${process.env.SHIELD_SECURITY_EVIDENCE ?? "stages/37"}/`;
mkdirSync(`${evidence}screenshots/`, { recursive: true });
const API = "http://127.0.0.1:4011/api/v1";
const report = JSON.parse(
  readFileSync(`${root}client/public/security-manifest.json`, "utf8"),
);
type Run = {
  runId: string;
  controls: { step: string; txHash: string }[];
  attacks: { bodyHash: string }[];
};
const load = (path: string) =>
  JSON.parse(readFileSync(`${root}${path}`, "utf8")) as Run;
const runs = [
  load("evidence/preprod-attacks/core.json"),
  ...(report.tested.followupLedgerRunId
    ? [load("evidence/preprod-attacks/extended.json")]
    : []),
  ...(report.tested.settlementLedgerRunId
    ? [load("evidence/preprod-attacks/settlement.json")]
    : []),
];
const ledger = runs[0] as Run;
const get = async (path: string) => {
  const r = await fetch(`${API}${path}`);
  return {
    status: r.status,
    body: r.status === 200 ? (await r.json()).data : null,
  };
};

test("real Preprod: the report matches the live deployment and its ledger run", async ({
  page,
}) => {
  const network = (await get("/network")).body;
  expect(network.network).toBe("preprod");
  const lane = network.lanes.find((l: { lane: string }) => l.lane === "native");
  expect(lane.vaultAddress).toBe(report.deployment.vaultAddress);
  expect(lane.loanAuthPolicy).toBe(report.deployment.loanAuthPolicy);
  expect(report.tested.ledgerRunId).toBe(ledger.runId);
  if (runs[1]) expect(report.tested.followupLedgerRunId).toBe(runs[1].runId);
  if (report.tested.settlementLedgerRunId)
    expect(report.tested.settlementLedgerRunId).toBe(runs.at(-1)?.runId);

  const controls = [];
  for (const c of runs.flatMap((r) => r.controls)) {
    const tx = await get(`/tx/${c.txHash}`);
    expect(tx.status, c.step).toBe(200);
    expect(tx.body.status, c.step).toBe("confirmed");
    controls.push({ step: c.step, txHash: c.txHash, status: tx.body.status });
  }
  // A rejected attack spent nothing: its target was consumed only by the
  // honest control that followed it, never by the attack body.
  const attackHashes = new Set(
    runs.flatMap((r) => r.attacks.map((a) => a.bodyHash)),
  );
  const leaked = [];
  for (const hash of attackHashes) {
    const tx = await get(`/tx/${hash}`);
    if (tx.status === 200 && tx.body?.status === "confirmed") leaked.push(hash);
  }
  expect(leaked).toEqual([]);

  await page.goto("/app/security");
  await expect(page.getByTestId("code-match")).toContainText(
    "Matches: vault and policy this app reads",
  );
  await expect(page.getByTestId("tested-commit")).toHaveText(
    report.tested.commit,
  );
  const shown = report.preprodLedgerRuns ?? [report.preprodLedgerRun];
  for (const [i, run] of shown.entries())
    await expect(
      page.getByTestId(i ? `ledger-summary-${i}` : "ledger-summary"),
    ).toContainText(`${run.rejectedInPhase2} of ${run.attacks}`);
  await expect(page.getByTestId("ledger-coverage")).toContainText(
    `${report.summary.contractCriticalWithLedgerRejection} of ${report.summary.contractCriticalRejectionTests ?? report.summary.contractCritical}`,
  );
  for (const t of report.tests)
    await expect(page.locator(`[data-tid="${t.id}"]`)).toHaveAttribute(
      "data-result",
      t.result,
    );
  await page.screenshot({
    path: `${evidence}screenshots/inspector-real.png`,
    fullPage: true,
  });
  writeFileSync(
    `${evidence}real-chain.json`,
    `${JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        deploymentId: network.deploymentId,
        liveVaultMatches: true,
        ledgerRunIds: runs.map((r) => r.runId),
        controlsConfirmed: controls,
        attackBodiesOnChain: leaked.length,
        attacksChecked: attackHashes.size,
        pageRowsMatchingManifest: report.tests.length,
      },
      null,
      2,
    )}\n`,
  );
});
