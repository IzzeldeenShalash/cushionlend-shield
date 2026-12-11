import assert from "node:assert/strict";
import { type AbiRoot, decodeAbi, encodeAbi } from "@cushionlend/shared";
import {
  type MeshWallet,
  resolvePaymentKeyHash,
  resolveTxHash,
} from "@meshsdk/core";
import {
  CborSet,
  CredentialType,
  EnterpriseAddress,
  Hash28ByteBase16,
  NetworkId,
  Slot,
  Transaction,
  TransactionBody,
  TransactionId,
  TransactionInput,
  TransactionWitnessSet,
} from "@meshsdk/core-cst";
import {
  ProviderError,
  type TxRef,
  type YaciLedgerProvider,
} from "../../../off-chain/src/provider/index.js";
import { referenceKey } from "../../../off-chain/src/query/index.js";
import { AgreementVault } from "../../../off-chain/src/tx/accept.js";
import { signedSize } from "../../../off-chain/src/tx/assemble.js";
import {
  type BuiltTransaction,
  buildTransaction,
  type OutputSpec,
} from "../../../off-chain/src/tx/index.js";
import { LenderOfferVault, refData } from "../../../off-chain/src/tx/offers.js";
import { minimumAda, sdkOutput } from "../../../off-chain/src/tx/value.js";
import {
  type FixtureLedger,
  waitFor,
  waitForTransaction,
} from "../fixtures/wallets.js";

type Account = { readonly wallet: MeshWallet; readonly address: string };
const ada = (quantity: bigint) => ({ unit: "lovelace", quantity });

export function fixtureDeployment(
  unit: string,
  anchor: TxRef,
  network: FixtureLedger["chain"]["network"] = "devnet",
): AbiRoot<"config"> {
  return {
    kind: "DeploymentConfig",
    deployment_anchor: refData(anchor),
    network_profile: { kind: network === "preprod" ? "Preprod" : "Devnet" },
    principal_asset: {
      kind: "AssetId",
      policy_id: unit.slice(0, 56),
      asset_name: unit.slice(56),
    },
    asset_lane: { kind: "Native" },
  };
}

export async function walletPlan(provider: FixtureLedger, account: Account) {
  const funding = (await provider.getUtxos(account.address))
    .filter(
      ({ output }) =>
        !output.plutusData &&
        !output.dataHash &&
        !output.scriptHash &&
        !output.scriptRef,
    )
    .map(({ input }) => input);
  const tip = await provider.getTip();
  return {
    chain: provider.chain,
    validity: {
      lowerSlot: tip.slot,
      upperSlot: tip.slot + (provider.chain.network === "preprod" ? 115 : 75),
    },
    funding,
    collateral: [],
    changeAddress: account.address,
    maxFee: 3_000_000n,
    maxCollateral: 5_000_000n,
  };
}

export async function send(
  provider: FixtureLedger,
  account: Account,
  transaction: BuiltTransaction,
) {
  transaction.verify(transaction.unsignedCbor);
  const signed = await account.wallet.signTx(
    transaction.unsignedCbor,
    false,
    true,
  );
  const txHash = await provider.submitTx(signed);
  assert.equal(txHash, transaction.inspection.bodyHash);
  const observed = await waitForTransaction(provider, txHash);
  return { txHash, block: observed.block, fee: observed.fee.toString() };
}

export function unlockedPost(
  provider: FixtureLedger,
  plan: Awaited<ReturnType<typeof walletPlan>>,
  outputs: readonly OutputSpec[],
) {
  return buildTransaction(
    {
      ...plan,
      outputs,
      lockedInputs: [],
      mint: [],
      mintPolicies: [],
      requiredSigners: [],
    },
    provider,
  );
}

export function indexed(provider: FixtureLedger, ref: TxRef) {
  return waitFor("indexed origination fixture output", () =>
    provider.getUtxoByRef(ref),
  );
}

export async function publishShieldScript(
  provider: FixtureLedger,
  issuer: Account,
  unit: string,
  anchor: TxRef,
  destination?: string,
) {
  const vault = new LenderOfferVault(
    provider.chain,
    fixtureDeployment(unit, anchor, provider.chain.network),
  );
  // Keep the reference publication within the ledger size limit even when
  // the issuer has a large native-asset bundle in its regular change UTxO.
  const preflight = await unlockedPost(
    provider,
    await walletPlan(provider, issuer),
    [{ address: issuer.address, value: [ada(86_000_000n)] }],
  );
  const funded = await send(provider, issuer, preflight);
  const funding = { txHash: funded.txHash, outputIndex: 0 };
  const fundedOutput = await indexed(provider, funding);
  assert.equal(fundedOutput.output.address, issuer.address);
  assert.deepEqual(fundedOutput.output.amount, [
    { unit: "lovelace", quantity: "86000000" },
  ]);
  // One enterprise output consumes the full ADA-only input minus the exact
  // size-based fee. The issuer's existing payment key controls the output.
  const address =
    destination ??
    EnterpriseAddress.fromCredentials(NetworkId.Testnet, {
      type: CredentialType.KeyHash,
      hash: Hash28ByteBase16(resolvePaymentKeyHash(issuer.address)),
    })
      .toAddress()
      .toBech32();
  const parameters = await provider.getProtocolParameters();
  const expiry = Slot(
    (await provider.getTip()).slot +
      (provider.chain.network === "preprod" ? 115 : 75),
  );
  const inputs = CborSet.fromCore(
    [
      new TransactionInput(
        TransactionId(funding.txHash),
        BigInt(funding.outputIndex),
      ).toCore(),
    ],
    TransactionInput.fromCore,
  );
  let fee = parameters.minFeeB;
  for (let attempt = 0; attempt < 4; attempt++) {
    const amount = 86_000_000n - fee;
    const output = sdkOutput({
      address,
      value: [ada(amount)],
      referenceScript: vault.referenceScript,
    });
    assert.ok(amount >= minimumAda(output, parameters.coinsPerUtxoByte));
    const transaction = new Transaction(
      new TransactionBody(inputs, [output], fee, expiry),
      new TransactionWitnessSet(),
    );
    const bytes = signedSize(transaction, 1);
    assert.ok(
      bytes <= parameters.maxTxSize,
      "Reference publication exceeds the live ledger transaction size limit.",
    );
    const next = parameters.minFeeA * BigInt(bytes) + parameters.minFeeB;
    if (fee < next) {
      fee = next;
      continue;
    }
    const unsigned = transaction.toCbor();
    const signed = await issuer.wallet.signTx(unsigned, false, true);
    assert.equal(signed.length / 2, bytes);
    const txHash = await provider.submitTx(signed);
    assert.equal(txHash, resolveTxHash(unsigned));
    const confirmed = await waitForTransaction(provider, txHash);
    const ref = { txHash, outputIndex: 0 };
    await indexed(provider, ref);
    assert.equal(await provider.getScriptRef(ref), vault.referenceScript);
    return {
      ref,
      block: confirmed.block,
      scriptHash: vault.scriptHash,
      signedBytes: bytes,
    };
  }
  throw new Error("Reference publication fee did not converge.");
}

export async function runOrigination(
  provider: YaciLedgerProvider,
  lender: Account,
  borrower: Account,
  unit: string,
  anchor: TxRef,
  published: Awaited<ReturnType<typeof publishShieldScript>>,
) {
  const deployment = fixtureDeployment(unit, anchor);
  const lending = new LenderOfferVault(
    provider.chain,
    deployment,
    published.ref,
  );
  const agreements = new AgreementVault(
    provider.chain,
    deployment,
    published.ref,
  );
  assert.equal(lending.scriptHash, agreements.scriptHash);
  assert.equal(agreements.scriptHash, published.scriptHash);
  const funding = await unlockedPost(
    provider,
    await walletPlan(provider, borrower),
    [
      { address: borrower.address, value: [ada(21_000_000n)] },
      { address: borrower.address, value: [ada(21_000_000n)] },
      { address: borrower.address, value: [ada(8_000_000n)] },
    ],
  );
  const funded = await send(provider, borrower, funding);
  const [first, second, collateral] = await Promise.all(
    [0, 1, 2].map((outputIndex) =>
      indexed(provider, { txHash: funded.txHash, outputIndex }),
    ),
  );
  assert.ok(first && second && collateral);

  const offer = await lending.buildPost(
    provider,
    await walletPlan(provider, lender),
    {
      seed_ref: { kind: "None" },
      principal: 250_000n,
      interest: 15_000n,
      collateral_ada: 7_500_000n,
      duration_ms: 90_000n,
      expiry_ms: BigInt((await provider.getTip()).time + 195) * 1000n,
      min_protection: 0n,
      max_protection: 60_000n,
      max_premium: 9_000n,
      allowed_borrower: {
        kind: "Some",
        value: resolvePaymentKeyHash(borrower.address),
      },
      deposit_lovelace: 4_000_000n,
    },
  );
  await send(provider, lender, offer.transaction);
  await indexed(provider, offer.ref);
  const request = {
    offer: offer.ref,
    expectedTermsHash: offer.termsHash,
    stateDeposit: 4_200_000n,
    maxPrincipalTopUp: 2_000_000n,
    maxLenderRefundTopUp: 1_000_000n,
  };
  const plan = {
    ...(await walletPlan(provider, borrower)),
    funding: [first.input],
    collateral: [collateral.input],
  };
  await assert.rejects(
    agreements.buildAccept(
      provider,
      await walletPlan(provider, lender),
      request,
    ),
    /borrower does not satisfy/,
  );
  await assert.rejects(
    agreements.buildAccept(provider, plan, {
      ...request,
      expectedTermsHash: "01".repeat(32),
    }),
    /lender terms hash/,
  );
  const winner = await agreements.buildAccept(provider, plan, request);
  const competitor = await agreements.buildAccept(
    provider,
    { ...plan, funding: [second.input] },
    request,
  );
  assert.equal(winner.authUnit, competitor.authUnit);
  assert.notEqual(winner.ref.txHash, competitor.ref.txHash);
  const signedCompetitor = await borrower.wallet.signTx(
    competitor.transaction.unsignedCbor,
    false,
    true,
  );

  const scriptInput = winner.transaction.inspection.inputs.findIndex(
    (input) => referenceKey(input) === referenceKey(offer.ref),
  );
  assert.ok(scriptInput >= 0);
  assert.deepEqual(
    winner.transaction.evaluation.map(({ purpose }) => purpose).sort(),
    ["MINT:0", `SPEND:${scriptInput}`],
  );
  assert.deepEqual(winner.transaction.inspection.referenceInputs, [
    published.ref,
  ]);
  assert.deepEqual(winner.transaction.inspection.signers, [
    resolvePaymentKeyHash(borrower.address),
  ]);
  const result = await send(provider, borrower, winner.transaction);
  const observed = await indexed(provider, winner.ref);
  const read = await agreements.read(provider, winner.ref);
  assert.equal(read.status, "authenticated");
  assert.deepEqual(read.state, winner.state);
  assert.equal(read.authUnit, winner.authUnit);
  assert.deepEqual(
    Object.fromEntries(
      observed.output.amount.map(({ unit, quantity }) => [unit, quantity]),
    ),
    {
      lovelace: "11700000",
      [winner.authUnit]: "1",
    },
  );
  const [principal, deposit] = await Promise.all(
    [1, 2].map((outputIndex) =>
      indexed(provider, { txHash: result.txHash, outputIndex }),
    ),
  );
  assert.ok(principal?.output.plutusData && deposit?.output.plutusData);
  assert.equal(principal.output.address, borrower.address);
  assert.equal(deposit.output.address, lender.address);
  assert.equal(
    principal.output.amount.find(({ unit: asset }) => asset === unit)?.quantity,
    "250000",
  );
  assert.deepEqual(deposit.output.amount, [
    { unit: "lovelace", quantity: "4000000" },
  ]);
  const principalTag = decodeAbi("tag", principal.output.plutusData, "ledger");
  const depositTag = decodeAbi("tag", deposit.output.plutusData, "ledger");
  assert.equal(principalTag.entity_id, winner.state.id);
  assert.equal(depositTag.entity_id, winner.state.id);
  assert.equal(principalTag.role.kind, "Principal");
  assert.equal(depositTag.role.kind, "LenderOfferDeposit");

  await waitFor("lender offer consumed", async () =>
    (await lending.read(provider, offer.ref)).status === "spent-or-missing"
      ? true
      : null,
  );
  assert.ok(await provider.getUtxoByRef(second.input));
  assert.ok(await provider.getUtxoByRef(collateral.input));
  const tip = await provider.getTip();
  assert.ok(tip.slot < competitor.transaction.inspection.upperSlot);
  await assert.rejects(
    provider.submitTx(signedCompetitor),
    (error: unknown) =>
      error instanceof ProviderError &&
      error.code === "http" &&
      error.status === 400,
  );
  assert.equal(await provider.getTx(competitor.ref.txHash), null);
  await assert.rejects(
    agreements.buildAccept(provider, plan, request),
    /unavailable or spent/,
  );

  const counterfeit = await unlockedPost(
    provider,
    { ...(await walletPlan(provider, borrower)), funding: [second.input] },
    [
      {
        address: agreements.address,
        value: [ada(11_700_000n)],
        datum: {
          kind: "inline",
          cbor: encodeAbi("datum", { kind: "Agreement", value: read.state }),
        },
      },
    ],
  );
  const counterfeitTx = await send(provider, borrower, counterfeit);
  const counterfeitRef = { txHash: counterfeitTx.txHash, outputIndex: 0 };
  await indexed(provider, counterfeitRef);
  assert.equal(
    (await agreements.read(provider, counterfeitRef)).status,
    "invalid-value",
  );
  const authOutputs = (await provider.getUtxos(agreements.address)).filter(
    ({ output }) => output.amount.some(({ unit }) => unit === winner.authUnit),
  );
  assert.deepEqual(
    authOutputs.map(({ input }) => input),
    [winner.ref],
  );

  console.log(
    `Shield origination evidence ${JSON.stringify({
      published,
      offer: { ref: offer.ref, termsHash: offer.termsHash },
      agreement: {
        ref: winner.ref,
        authUnit: winner.authUnit,
        id: winner.state.id,
        ...result,
        value: observed.output.amount,
        debt: winner.state.remaining_debt.toString(),
        borrowerDeposit: request.stateDeposit.toString(),
        maturity: winner.state.maturity_ms.toString(),
      },
      principal: {
        ref: principal.input,
        address: principal.output.address,
        value: principal.output.amount,
      },
      lenderRefund: {
        ref: deposit.input,
        address: deposit.output.address,
        value: deposit.output.amount,
      },
      budget: winner.transaction.evaluation.map(({ purpose, mem, steps }) => ({
        purpose,
        mem: mem.toString(),
        steps: steps.toString(),
      })),
      counterfeit: { ref: counterfeitRef, status: "invalid-value" },
      race: {
        competingTx: competitor.ref.txHash,
        rejectedStatus: 400,
        sharedOffer: offer.ref,
        separateWalletInputLive: true,
      },
    })}`,
  );
  return { ref: winner.ref, id: winner.state.id, authUnit: winner.authUnit };
}
