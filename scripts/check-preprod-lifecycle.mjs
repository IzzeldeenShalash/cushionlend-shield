// Independent Preprod deployment check: every recorded lifecycle transaction is on the
// Preprod chain in its recorded block, and both lanes settled through the CLI.
// Usage: node scripts/check-preprod-lifecycle.mjs <lifecycle.json> <koios-v1-url> <out.json>
import { readFileSync, writeFileSync } from "node:fs";

const [lifecycle, gateway, out] = process.argv.slice(2);
const j = JSON.parse(readFileSync(lifecycle, "utf8"));
const tip = (await (await fetch(new URL("tip", gateway))).json())[0];
const rows = [];
for (const lane of ["native", "programmable"])
  for (const [step, t] of Object.entries(j[lane].transactions)) {
    const r = await fetch(new URL("tx_info", gateway), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ _tx_hashes: [t.txHash] }),
    });
    const [info] = await r.json();
    const ok = info && info.tx_hash === t.txHash && info.block_hash === t.block;
    rows.push({
      lane,
      step,
      txHash: t.txHash,
      block: t.block,
      height: info?.block_height ?? null,
      confirmations: info ? tip.block_no - info.block_height + 1 : 0,
      signedBytes: t.budget?.signedBytes,
      mem: t.budget?.mem,
      steps: t.budget?.steps,
      cliExit: t.cliExit,
      onChain: Boolean(ok),
    });
  }
const bad = rows.filter((r) => !r.onChain);
const cli = rows.filter((r) => r.cliExit).map((r) => `${r.lane}: ${r.step}`);
if (cli.length !== 4)
  bad.push({ reason: "expected four CLI settlement exits", cli });
writeFileSync(
  out,
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      tip: { height: tip.block_no, hash: tip.hash },
      total: rows.length,
      failures: bad.length,
      cliSettlementExits: cli,
      rejected: {
        native: j.native.rejected,
        programmable: j.programmable.rejected,
      },
      transactions: rows,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  JSON.stringify({
    total: rows.length,
    failures: bad.length,
    cliExits: cli.length,
    minConfirmations: Math.min(...rows.map((r) => r.confirmations)),
    maxBytes: Math.max(...rows.map((r) => r.signedBytes ?? 0)),
    maxMem: Math.max(...rows.map((r) => Number(r.mem ?? 0))),
    maxSteps: Math.max(...rows.map((r) => Number(r.steps ?? 0))),
  }),
);
if (bad.length) {
  console.log(JSON.stringify(bad.slice(0, 5)));
  process.exit(1);
}
