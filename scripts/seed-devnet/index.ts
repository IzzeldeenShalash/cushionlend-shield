import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  MeshTxBuilder,
  MeshWallet,
  resolvePaymentKeyHash,
  resolveScriptHash,
  serializeNativeScript,
  stringToHex,
} from "@meshsdk/core";
import {
  deserializeTx,
  HexBlob,
  normalizePlutusScript,
  resolveTxHash,
  Script,
} from "@meshsdk/core-cst";
import profile from "../../devnet/config/shield-fixture.json" with {
  type: "json",
};
import {
  GiftCardContract,
  getBundledValidators,
} from "../../off-chain/src/contract.js";
import {
  type DevnetIdentity,
  discoverDevnet,
  ProviderError,
  YaciLedgerProvider,
} from "../../off-chain/src/provider/index.js";
import { YaciProvider } from "../../off-chain/src/yaci-provider.js";
import { runAssignments } from "../../tests/e2e/assignment/lifecycle.js";
import { runProgrammable } from "../../tests/e2e/cip113/lifecycle.js";
import { runShieldProgrammable } from "../../tests/e2e/cip113/shield.js";
import { runDefaultClaim } from "../../tests/e2e/default/lifecycle.js";
import {
  disposableWallet,
  fixtureRoles,
  temporarilyOffline,
  waitFor,
  waitForTransaction,
} from "../../tests/e2e/fixtures/wallets.js";
import { runMultiparty } from "../../tests/e2e/multiparty/lifecycle.js";
import { runOfferLifecycle } from "../../tests/e2e/offers/lifecycle.js";
import {
  publishShieldScript,
  runOrigination,
} from "../../tests/e2e/origination/lifecycle.js";
import { runPartial } from "../../tests/e2e/partial/lifecycle.js";
import { runProtectedOrigination } from "../../tests/e2e/protected/lifecycle.js";
import { runProtectionLifecycle } from "../../tests/e2e/protection/lifecycle.js";
import { runRefinance } from "../../tests/e2e/refinance/lifecycle.js";
import { runRepayments } from "../../tests/e2e/repay/lifecycle.js";
import { runKernelSmoke } from "./kernel-smoke.js";

const lovelace = (quantity: string) => ({ unit: "lovelace", quantity });
const tokenName = stringToHex("SHIELD-DEVNET");
// `just test-ledger <suite>` runs one lifecycle (and what it depends on).
const SUITES = [
  "offers",
  "protection",
  "origination",
  "protected",
  "repay",
  "default",
  "multiparty",
  "partial",
  "refinance",
  "assignment",
  "cip113",
];
const suite = process.env.SHIELD_LEDGER_SUITE?.trim() || null;
if (suite && !SUITES.includes(suite))
  throw new Error(
    `Unknown ledger suite ${suite}; use one of ${SUITES.join(", ")}.`,
  );
const needed = new Set(
  suite === "repay"
    ? ["repay", "origination", "protected"]
    : suite
      ? [suite]
      : SUITES,
);
const runs = (key: string) => needed.has(key);
let phase = "configuration";

async function main() {
  const {
    INDEXER_URL: indexerUrl,
    YACI_ADMIN_URL: adminUrl,
    SHIELD_DEVNET_GENESIS: file,
  } = process.env;
  if (!indexerUrl || !adminUrl || !file)
    throw new Error("Run through the isolated devnet fixture launcher.");
  const config = { indexerUrl, adminUrl };
  const identity = await discoverDevnet(config, profile, await readFile(file));
  const provider = new YaciLedgerProvider(config, identity);
  const compatibility = new YaciProvider(indexerUrl, adminUrl);
  const tip = await provider.getTip();
  const parameters = await provider.getProtocolParameters();
  assert.equal(parameters.costModels.length, 3);
  assert.ok(tip.height > 1);
  assert.ok(parameters.coinsPerUtxoByte > 0n && parameters.minFeeA > 0n);
  // Pass only scope-bound public fields into the evidence log.
  console.log(`Shield fixture identity ${JSON.stringify(identity)}`);

  async function admin(
    path:
      | "addresses/topup"
      | "admin/yaci-store/stop"
      | "admin/yaci-store/start",
    body?: unknown,
  ) {
    const response = await fetch(
      new URL(`/local-cluster/api/${path}`, adminUrl),
      {
        method: "POST",
        headers:
          body === undefined
            ? undefined
            : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      },
    );
    const status = response.status;
    await response.body?.cancel();
    if (!response.ok)
      throw new ProviderError("http", `fixture ${path}`, status);
  }

  phase = "disposable wallet funding";
  const issuer = await disposableWallet(compatibility);
  const borrowerWords = MeshWallet.brew();
  assert.ok(Array.isArray(borrowerWords));
  const accounts = await Promise.all(
    fixtureRoles.map(async (role) => ({
      role,
      ...(await disposableWallet(
        compatibility,
        role === "borrower" ? borrowerWords : undefined,
      )),
    })),
  );
  const multipartyAccounts = await Promise.all(
    Array.from({ length: 6 }, () => disposableWallet(compatibility)),
  );
  const partialAccounts = await Promise.all(
    Array.from({ length: 2 }, () => disposableWallet(compatibility)),
  );
  const refinanceAccounts = await Promise.all(
    Array.from({ length: 2 }, () => disposableWallet(compatibility)),
  );
  const assignmentAccounts = await Promise.all(
    Array.from({ length: 4 }, () => disposableWallet(compatibility)),
  );
  const allAccounts = [
    ...accounts,
    ...multipartyAccounts,
    ...partialAccounts,
    ...refinanceAccounts,
    ...assignmentAccounts,
  ];
  assert.equal(
    new Set([issuer.address, ...allAccounts.map(({ address }) => address)])
      .size,
    allAccounts.length + 1,
  );
  await provider.verifyIdentity();
  await admin("addresses/topup", { address: issuer.address, adaAmount: 2000 });
  const funded = await waitFor("issuer funds", async () => {
    const outputs = await provider.getUtxos(issuer.address);
    return outputs.length ? outputs : null;
  });
  assert.ok(
    funded.some(({ output }) =>
      output.amount.some(
        ({ unit, quantity }) =>
          unit === "lovelace" && BigInt(quantity) >= 2_000_000_000n,
      ),
    ),
  );

  const [cipRecipient, cipLender] = accounts;
  assert.ok(cipRecipient && cipLender);
  const programmable = async () => {
    const [a, b, c, buyer] = assignmentAccounts;
    assert.ok(a && b && c && buyer);
    const setStep = (step: string) => {
      phase = `programmable deployment: ${step}`;
    };
    setStep("funding the separate programmable deployment wallet");
    const cipIssuer = await disposableWallet(compatibility);
    await admin("addresses/topup", {
      address: cipIssuer.address,
      adaAmount: 2000,
    });
    await waitFor("programmable deployment funds", async () =>
      (await provider.getUtxos(cipIssuer.address)).some(({ output }) =>
        output.amount.some(
          ({ unit, quantity }) =>
            unit === "lovelace" && BigInt(quantity) >= 2_000_000_000n,
        ),
      )
        ? true
        : null,
    );
    const core = await runProgrammable(
      provider,
      compatibility,
      cipIssuer,
      cipRecipient,
      setStep,
      [
        { account: cipLender, quantity: 400_000 },
        ...[a, b, c, buyer].map((account) => ({ account, quantity: 75_000 })),
      ],
    );
    await runShieldProgrammable(
      provider,
      core,
      cipIssuer,
      cipLender,
      cipRecipient,
      [a, b, c],
      buyer,
      setStep,
    );
  };
  if (process.env.SHIELD_CIP113_ONLY === "1" || suite === "cip113") {
    await programmable();
    return;
  }

  phase = "test asset issuance";
  const expiry = (await provider.getTip()).slot + 700;
  const native = serializeNativeScript(
    {
      type: "all",
      scripts: [
        { type: "sig", keyHash: resolvePaymentKeyHash(issuer.address) },
        { type: "before", slot: String(expiry) },
      ],
    },
    undefined,
    0,
  ).scriptCbor;
  assert.ok(native);
  const policy = resolveScriptHash(native);
  const unit = policy + tokenName;
  const reference = normalizePlutusScript(
    getBundledValidators().redeem,
    "DoubleCBOR",
  );
  const referenceHash = resolveScriptHash(reference, "V3");
  const newBuilder = async () =>
    new MeshTxBuilder({
      fetcher: compatibility,
      evaluator: provider,
      submitter: provider,
      params: await compatibility.fetchProtocolParameters(),
    });
  const mint = (await newBuilder())
    .mint(
      (BigInt(allAccounts.length) * 1_000_000n).toString(),
      policy,
      tokenName,
    )
    .mintingScript(native)
    .invalidHereafter(expiry)
    .changeAddress(issuer.address)
    .selectUtxosFrom(funded);
  for (const account of [
    ...accounts,
    ...multipartyAccounts,
    ...assignmentAccounts,
  ]) {
    mint.txOut(account.address, [
      lovelace("60000000"),
      { unit, quantity: "1000000" },
    ]);
  }
  for (const account of [...partialAccounts, ...refinanceAccounts]) {
    mint.txOut(account.address, [
      lovelace("85000000"),
      { unit, quantity: "1000000" },
    ]);
  }
  for (const account of [
    ...multipartyAccounts.slice(0, 3),
    ...partialAccounts,
    ...refinanceAccounts,
    ...assignmentAccounts,
  ])
    mint.txOut(account.address, [lovelace("6000000")]);
  mint
    .txOut(issuer.address, [lovelace("8000000")])
    .txOutReferenceScript(reference, "V3");
  mint.txOut(issuer.address, [lovelace("6000000")]);
  const unsignedMint = await mint.complete();
  const referenceIndex = deserializeTx(unsignedMint)
    .body()
    .outputs()
    .findIndex((entry) => entry.scriptRef()?.hash() === referenceHash);
  assert.ok(
    referenceIndex >= 0,
    "The built issuance must commit the expected reference script.",
  );
  const issuance = await provider.submitTx(
    await issuer.wallet.signTx(unsignedMint, false, true),
  );
  const issued = await waitForTransaction(provider, issuance);
  console.log(`Shield fixture issuance indexed ${issuance}, fee ${issued.fee}`);
  assert.ok(issued.fee > 0n);
  const publicRoles = [];
  for (const { role, address } of accounts) {
    phase = `indexing funded ${role}`;
    const seeded = await waitFor(
      `funded ${role}`,
      async () =>
        (await provider.getUtxos(address)).find(
          (candidate) => candidate.input.txHash === issuance,
        ) ?? null,
    );
    const found = await provider.getUtxoByRef(seeded.input);
    assert.deepEqual(found, seeded);
    assert.equal(
      seeded.output.amount.find((item) => item.unit === unit)?.quantity,
      "1000000",
    );
    assert.equal(
      seeded.output.amount.find((item) => item.unit === "lovelace")?.quantity,
      "60000000",
    );
    publicRoles.push({ role, address, input: seeded.input });
  }
  phase = "Plutus reference output";
  const ref = { txHash: issuance, outputIndex: referenceIndex };
  const indexedRef = await provider.getUtxoByRef(ref);
  assert.equal(indexedRef?.output.scriptHash, referenceHash);
  const script = await provider.getScriptRef(ref);
  assert.ok(script);
  assert.equal(Script.fromCbor(HexBlob(script)).hash(), referenceHash);

  phase = "ordinary transfer";
  const borrower = accounts[0];
  const lender = accounts[1];
  assert.ok(borrower && lender);
  const source = publicRoles[0]?.input;
  assert.ok(source);
  const spending = await provider.getUtxoByRef(source);
  assert.ok(spending);
  const payment = await (await newBuilder())
    .txIn(
      source.txHash,
      source.outputIndex,
      spending.output.amount,
      borrower.address,
    )
    .txOut(lender.address, [lovelace("3000000"), { unit, quantity: "123" }])
    .changeAddress(borrower.address)
    .complete();
  assert.deepEqual(await provider.evaluateTx(payment), []);
  const signed = await borrower.wallet.signTx(payment, false, true);
  const transfer = await provider.submitTx(signed);
  assert.equal(transfer, resolveTxHash(payment));
  const confirmed = await waitForTransaction(provider, transfer);
  assert.ok(confirmed.fee > 0n);
  const destination = await waitFor("transfer output", () =>
    provider.getUtxoByRef({ txHash: transfer, outputIndex: 0 }),
  );
  assert.equal(destination.output.address, lender.address);
  assert.equal(
    destination.output.amount.find((item) => item.unit === unit)?.quantity,
    "123",
  );
  assert.equal(await provider.getUtxoByRef(source), null);

  phase = "nonempty Plutus evaluation";
  const scaffold = new GiftCardContract({
    fetcher: compatibility,
    evaluator: provider,
    submitter: provider,
    wallet: issuer.wallet,
    networkId: 0,
  });
  const evaluation = await provider.evaluateTx(
    await scaffold.createGiftCard("stage09-evaluation", [lovelace("3500000")]),
  );
  const budget = evaluation.find(({ tag }) => tag === "MINT")?.budget;
  assert.ok(budget && budget.mem > 0 && budget.steps > 0);

  phase = "identity rejection and indexer restart";
  const wrongNetwork = {
    ...identity,
    networkMagic: 1,
  } satisfies DevnetIdentity;
  await assert.rejects(new YaciLedgerProvider(config, wrongNetwork).getTip(), {
    code: "identity-mismatch",
  });
  await assert.rejects(
    new YaciLedgerProvider(config, {
      ...identity,
      blockOne: "01".repeat(32),
    }).getTip(),
    { code: "identity-mismatch" },
  );
  await assert.rejects(provider.getUtxos("addr1invalid"), TypeError);
  await admin("admin/yaci-store/stop");
  let outage: string;
  try {
    outage = await waitFor("indexer outage", async () => {
      try {
        await provider.getUtxos(lender.address);
        return null;
      } catch (error) {
        if (!(error instanceof ProviderError) || !temporarilyOffline(error))
          throw error;
        return error.code;
      }
    });
  } finally {
    await admin("admin/yaci-store/start");
  }
  const resumed = await waitFor(
    "restarted indexer",
    async () => {
      try {
        const tx = await provider.getTx(transfer);
        return tx?.hash === transfer ? provider.getTip() : null;
      } catch (error) {
        if (temporarilyOffline(error)) return null;
        throw error;
      }
    },
    100_000,
  );
  assert.ok(resumed.height >= tip.height);
  assert.deepEqual(await provider.getUtxoByRef(destination.input), destination);
  assert.equal(await provider.getUtxoByRef(source), null);

  phase = "transaction kernel";
  await runKernelSmoke(provider, issuer.wallet, issuer.address, scaffold);

  phase = "publishing the applied Shield reference script";
  const shieldScript = await publishShieldScript(provider, issuer, unit, ref);

  phase = "lender offer lifecycle";
  if (runs("offers"))
    await runOfferLifecycle(
      provider,
      lender,
      borrower,
      unit,
      ref,
      shieldScript.ref,
    );

  phase = "protection commitment lifecycle";
  const protector = accounts[2];
  assert.ok(protector);
  if (runs("protection"))
    await runProtectionLifecycle(
      provider,
      lender,
      protector,
      borrower,
      unit,
      ref,
      shieldScript.ref,
    );

  phase = "unprotected origination";
  const unprotected = !runs("origination")
    ? null
    : await runOrigination(provider, lender, borrower, unit, ref, shieldScript);

  phase = "protected atomic origination";
  const protectedLoan = !runs("protected")
    ? null
    : await runProtectedOrigination(
        provider,
        lender,
        protector,
        borrower,
        unit,
        ref,
        shieldScript,
      );

  phase = "independent full repayment";
  if (runs("repay") && unprotected && protectedLoan)
    await runRepayments(
      provider,
      identity,
      borrower,
      borrowerWords,
      lender,
      unit,
      ref,
      shieldScript,
      unprotected,
      protectedLoan,
    );

  phase = "independent mature default";
  const defaultLender = accounts[3];
  const defaultBorrower = accounts[4];
  assert.ok(defaultLender && defaultBorrower);
  if (runs("default"))
    await runDefaultClaim(
      provider,
      identity,
      defaultLender,
      defaultBorrower,
      protector,
      unit,
      ref,
      shieldScript,
    );

  phase = "multiparty origination and settlement";
  const [newLender, newBorrower, sponsor, ...protectors] = multipartyAccounts;
  assert.ok(newLender && newBorrower && sponsor);
  if (runs("multiparty"))
    await runMultiparty(
      provider,
      newLender,
      newBorrower,
      sponsor,
      protectors,
      unit,
      ref,
      shieldScript,
      (step) => {
        phase = `multiparty: ${step}`;
      },
    );

  const [partialLender, partialBorrower] = partialAccounts;
  assert.ok(partialLender && partialBorrower);
  if (runs("partial"))
    await runPartial(
      provider,
      partialLender,
      partialBorrower,
      protectors,
      unit,
      ref,
      shieldScript,
      (step) => {
        phase = `partial repayment: ${step}`;
      },
    );

  const [refinanceLender, refinanceBorrower] = refinanceAccounts;
  assert.ok(refinanceLender && refinanceBorrower);
  if (runs("refinance"))
    await runRefinance(
      provider,
      refinanceLender,
      refinanceBorrower,
      protectors,
      unit,
      ref,
      shieldScript,
      (step) => {
        phase = `refinance: ${step}`;
      },
    );

  const [assignmentLender, assignmentBorrower, buyer, nextBuyer] =
    assignmentAccounts;
  assert.ok(assignmentLender && assignmentBorrower && buyer && nextBuyer);
  if (runs("assignment"))
    await runAssignments(
      provider,
      [assignmentLender, assignmentBorrower, buyer, nextBuyer],
      protectors,
      unit,
      ref,
      shieldScript,
      (step) => {
        phase = `assignment: ${step}`;
      },
    );

  if (suite) {
    console.log(`Shield ledger suite ${suite} passed.`);
    return;
  }
  await programmable();

  console.log(
    `Shield provider evidence ${JSON.stringify({
      identity,
      tip,
      parameters: {
        maxTxSize: parameters.maxTxSize,
        maxValSize: parameters.maxValSize,
        coinsPerUtxoByte: parameters.coinsPerUtxoByte.toString(),
        costModelSizes: parameters.costModels.map((model) => model.length),
      },
      nativeAsset: {
        unit,
        issuance,
        supply: (BigInt(allAccounts.length) * 1_000_000n).toString(),
      },
      fundedRoles: publicRoles,
      issuerFunding: funded.map(({ input }) => input),
      reference: { input: ref, hash: referenceHash },
      transfer: {
        hash: transfer,
        block: confirmed.block,
        fee: confirmed.fee.toString(),
        output: destination.input,
      },
      evaluation: budget,
      restart: { outage, resumed, retained: true },
      wrongNetworkRejected: true,
    })}`,
  );
}

main().catch((error: unknown) => {
  // Provider messages omit response bodies. Other errors may include CBOR or
  // wallet internals, so report the phase and the error kind only.
  const diagnostic =
    error instanceof ProviderError
      ? error.message
      : error instanceof Error
        ? error.name
        : "UnknownError";
  const line =
    error instanceof Error
      ? /(?:seed-devnet[/\\]index|(?:offers|protection|origination|protected|repay|default|multiparty|partial|refinance|assignment|cip113)[/\\]lifecycle|cip113[/\\]shield|tx[/\\](?:offers|protection|accept|repay|default|partial|refinance|assign|multisig|index|plan|balance|payouts|programmable[/\\](?:core|vault)))\.ts:(\d+):/.exec(
          error.stack ?? "",
        )?.[0]
      : undefined;
  console.error(
    `Shield fixture failed during ${phase}. ${diagnostic}${line ? ` (fixture line ${line})` : ""}`,
  );
  process.exitCode = 1;
});
