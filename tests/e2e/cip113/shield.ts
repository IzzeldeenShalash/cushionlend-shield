import assert from "node:assert/strict";
import { type AbiRoot, decodeAbi } from "@cushionlend/shared";
import { resolvePaymentKeyHash } from "@meshsdk/core";
import {
  deserializeTx,
  PaymentAddress,
  TransactionOutput,
  toScriptRef,
} from "@meshsdk/core-cst";
import {
  ProviderError,
  type TxRef,
} from "../../../off-chain/src/provider/index.js";
import { referenceKey } from "../../../off-chain/src/query/index.js";
import {
  AgreementVault,
  type ProtectionSelection,
} from "../../../off-chain/src/tx/accept.js";
import { AssignmentVault } from "../../../off-chain/src/tx/assign.js";
import { DefaultVault } from "../../../off-chain/src/tx/default.js";
import type { BuiltTransaction } from "../../../off-chain/src/tx/index.js";
import { WitnessSession } from "../../../off-chain/src/tx/multisig.js";
import {
  LenderOfferVault,
  type OfferWalletPlan,
} from "../../../off-chain/src/tx/offers.js";
import { PartialRepaymentVault } from "../../../off-chain/src/tx/partial.js";
import { scriptOutput } from "../../../off-chain/src/tx/programmable/core.js";
import {
  deriveVaultScripts,
  openProgrammableVault,
  type ProgrammableDeployment,
  type ProgrammableVault,
} from "../../../off-chain/src/tx/programmable/vault.js";
import { ProtectionVault } from "../../../off-chain/src/tx/protection.js";
import { RefinanceVault } from "../../../off-chain/src/tx/refinance.js";
import {
  type FullRepayment,
  RepaymentVault,
} from "../../../off-chain/src/tx/repay.js";
import {
  type FixtureLedger,
  waitFor,
  waitForTransaction,
} from "../fixtures/wallets.js";
import { type Account, limits } from "../multiparty/lifecycle.js";
import {
  fixtureDeployment,
  indexed,
  send,
  unlockedPost,
  walletPlan,
} from "../origination/lifecycle.js";
import type { runProgrammable } from "./lifecycle.js";

const ada = (quantity: bigint) => ({ unit: "lovelace", quantity });
const key = ({ address }: Account) => resolvePaymentKeyHash(address);

type ExitPlan = {
  action: "repay" | "default";
  wallet: OfferWalletPlan;
  request: FullRepayment;
};

export type SettlementProof = (
  plan: ExitPlan & {
    bodyHash: string;
    signedCbor: string;
  },
) => Promise<string>;

export async function publishProgrammable(
  provider: FixtureLedger,
  core: Awaited<ReturnType<typeof runProgrammable>>,
  issuer: Account,
  setStep: (step: string) => void,
) {
  const unit = core.graph.assets.unit;
  const config: AbiRoot<"config"> = {
    ...fixtureDeployment(unit, core.references.params, provider.chain.network),
    asset_lane: { kind: "Programmable" },
  };
  const scripts = deriveVaultScripts(core.graph, config);
  assert.throws(
    () =>
      deriveVaultScripts(core.graph, {
        ...config,
        principal_asset: { ...config.principal_asset, asset_name: "00" },
      }),
    /pinned programmable asset/,
  );
  setStep("publishing the pinned Shield programmable custody graph");
  const registered = await core.registerVault([
    scripts.primary,
    scripts.economics,
    scripts.refinance,
  ]);
  const scriptReferences = {} as Record<keyof typeof scripts, TxRef>;
  const publications: Record<string, unknown> = {};
  for (const name of Object.keys(scripts) as (keyof typeof scripts)[]) {
    const script = scripts[name];
    const referenceScript = toScriptRef({
      version: "V3",
      code: script.code,
    }).toCbor();
    const transaction = await unlockedPost(
      provider,
      await walletPlan(provider, issuer),
      [
        {
          address: scriptOutput(core.graph.scripts.denied),
          value: [ada(1n)],
          maxTopUp: 64_000_000n,
          referenceScript,
        },
      ],
    );
    const confirmation = await send(provider, issuer, transaction);
    const ref = { txHash: confirmation.txHash, outputIndex: 0 };
    await indexed(provider, ref);
    scriptReferences[name] = ref;
    publications[name] = {
      ...confirmation,
      ref,
      hash: script.hash,
      bytes: transaction.expectedSignedSize,
    };
  }
  const deployment: ProgrammableDeployment = {
    genesis: core.genesis,
    references: core.references,
    scripts: scriptReferences,
  };
  await assert.rejects(
    openProgrammableVault(
      provider,
      {
        ...config,
        network_profile: {
          kind: provider.chain.network === "preprod" ? "Devnet" : "Preprod",
        },
      },
      deployment,
    ),
    /network mismatch/,
  );
  await assert.rejects(
    openProgrammableVault(provider, config, {
      ...deployment,
      scripts: { ...deployment.scripts, module: { ...core.references.node } },
    }),
    /reference script mismatch/,
  );
  assert.throws(
    () => new LenderOfferVault(provider.chain, config),
    /custody lane/,
  );
  const runtime = await openProgrammableVault(provider, config, deployment);
  return { config, deployment, runtime, registered, publications, unit };
}

export async function runShieldProgrammable(
  provider: FixtureLedger,
  core: Awaited<ReturnType<typeof runProgrammable>>,
  issuer: Account,
  lender: Account,
  borrower: Account,
  protectors: readonly [Account, Account, Account],
  buyer: Account,
  setStep: (step: string) => void,
  published?: Awaited<ReturnType<typeof publishProgrammable>>,
  settlementProof?: SettlementProof,
) {
  const { config, deployment, runtime, registered, publications, unit } =
    published ?? (await publishProgrammable(provider, core, issuer, setStep));
  const result = await runShieldLifecycle(
    provider,
    { config, unit, runtime },
    issuer,
    lender,
    borrower,
    protectors,
    buyer,
    setStep,
    settlementProof,
  );
  const evidence = {
    registered: { hash: registered.hash, block: registered.block },
    deployment,
    custodyAddress: runtime.address,
    publications,
    ...result,
  };
  console.log(
    "Shield programmable lifecycle evidence " +
      JSON.stringify(evidence, (_key, value) =>
        typeof value === "bigint" ? value.toString() : value,
      ),
  );
  return evidence;
}

export async function runShieldLifecycle(
  provider: FixtureLedger,
  profile: {
    config: AbiRoot<"config">;
    unit: string;
    runtime?: ProgrammableVault;
    reference?: TxRef;
  },
  issuer: Account,
  lender: Account,
  borrower: Account,
  protectors: readonly [Account, Account, Account],
  buyer: Account,
  setStep: (step: string) => void,
  settlementProof?: SettlementProof,
) {
  const { config, unit, runtime, reference } = profile;
  const transactions: Record<string, unknown> = {};
  const publicNetwork = provider.chain.network === "preprod";
  const lifetime = publicNetwork ? 1_800_000n : 240_000n;
  const earlyDefaultDuration = publicNetwork ? 315_000n : 38_000n;
  const lateDefaultDuration = publicNetwork ? 420_000n : 44_000n;
  const create = <T>(
    Vault: new (
      chain: typeof provider.chain,
      config: AbiRoot<"config">,
      reference: TxRef | undefined,
      runtime?: ProgrammableVault,
    ) => T,
  ) => new Vault(provider.chain, config, reference, runtime);
  const lending = create(LenderOfferVault);
  const protection = create(ProtectionVault);
  const agreements = create(AgreementVault);
  const partial = create(PartialRepaymentVault);
  const repay = create(RepaymentVault);
  const defaults = create(DefaultVault);
  const refinance = create(RefinanceVault);
  const assign = create(AssignmentVault);

  setStep(
    "funding ADA transaction fees and collateral independently of programmable principal",
  );
  const parties = [lender, borrower, ...protectors, buyer];
  const funded = await send(
    provider,
    issuer,
    await unlockedPost(
      provider,
      await walletPlan(provider, issuer),
      parties.flatMap(({ address }) => [
        {
          address,
          value: [
            ada(120_000_000n),
            ...(!runtime ? [{ unit, quantity: 1_000_000n }] : []),
          ],
        },
        { address, value: [ada(6_000_000n)] },
      ]),
    ),
  );
  const collateral = new Map<string, TxRef>();
  for (const [index, account] of parties.entries()) {
    const output = await indexed(provider, {
      txHash: funded.txHash,
      outputIndex: index * 2 + 1,
    });
    collateral.set(account.address, output.input);
  }
  async function wallet(account: Account) {
    const plan = await walletPlan(provider, account);
    const margin = collateral.get(account.address);
    assert.ok(margin);
    return {
      ...plan,
      validity: {
        ...plan.validity,
        upperSlot: plan.validity.lowerSlot + (publicNetwork ? 110 : 25),
      },
      funding: plan.funding.filter(
        (input) => referenceKey(input) !== referenceKey(margin),
      ),
      collateral: [margin],
      programmableFunding: runtime
        ? (await provider.getUtxos(runtime.holder(key(account))))
            .filter(({ output }) =>
              output.amount.some((item) => item.unit === unit),
            )
            .map(({ input }) => input)
        : undefined,
    };
  }
  async function confirm(
    name: string,
    account: Account,
    tx: BuiltTransaction,
    cosigners: readonly Account[] = [],
    exit?: ExitPlan,
  ) {
    setStep(name);
    const session = new WitnessSession(tx);
    for (const signer of [account, ...cosigners]) {
      session.add(
        session.bodyHash,
        await signer.wallet.signTx(tx.unsignedCbor, true, false),
      );
    }
    if (cosigners.length) {
      assert.equal(session.finalize().signers.length, cosigners.length + 1);
    }
    const result = session.finalize();
    const txHash =
      exit && settlementProof
        ? await settlementProof({
            ...exit,
            bodyHash: result.bodyHash,
            signedCbor: result.signedCbor,
          })
        : await provider.submitTx(result.signedCbor);
    assert.equal(txHash, result.bodyHash);
    const confirmed = await waitForTransaction(provider, txHash);
    for (const input of tx.inspection.inputs)
      assert.equal(await provider.getUtxoByRef(input), null);
    transactions[name] = {
      txHash,
      block: confirmed.block,
      signers: result.signers,
      budget: await limits(provider, tx),
      cliExit: Boolean(exit && settlementProof),
    };
    console.log(`Shield ${config.asset_lane.kind} confirmed ${name} ${txHash}`);
    return txHash;
  }
  /** True only when the ledger can no longer include this exact body. */
  async function expiredUnincluded(tx: BuiltTransaction) {
    const ttl = deserializeTx(tx.unsignedCbor).body().ttl();
    if (ttl === undefined) return false;
    if ((await provider.getTip()).slot < Number(ttl)) return false;
    for (const input of tx.inspection.inputs)
      if (!(await provider.getUtxoByRef(input))) return false;
    return true;
  }
  /**
   * Build and confirm one step. The validity interval is capped at 120
   * seconds, so a public block gap can outlast it. Rebuild from fresh live
   * state only after the old body expired with all of its inputs unspent;
   * the ledger then cannot include both versions.
   */
  async function settle<T extends { transaction: BuiltTransaction }>(
    name: string,
    account: Account,
    build: () => Promise<T & { exit?: ExitPlan }>,
    cosigners: readonly Account[] = [],
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const built = await build();
      try {
        await confirm(name, account, built.transaction, cosigners, built.exit);
        return built;
      } catch (error) {
        if (
          !publicNetwork ||
          attempt >= 3 ||
          !(error instanceof Error) ||
          error.message !== "Timed out waiting for indexed transaction." ||
          !(await expiredUnincluded(built.transaction))
        )
          throw error;
        console.log(
          `Shield ${config.asset_lane.kind} rebuilding expired ${name} (attempt ${attempt + 1})`,
        );
      }
    }
  }
  const acceptance = (
    offer: Awaited<ReturnType<LenderOfferVault["buildPost"]>>,
  ) => ({
    offer: offer.ref,
    expectedTermsHash: offer.termsHash,
    stateDeposit: 4_500_000n,
    maxPrincipalTopUp: 3_000_000n,
    maxLenderRefundTopUp: 1_000_000n,
  });
  async function post(principal: bigint, count: number, duration = lifetime) {
    setStep(
      `building programmable lending offer with ${count} required protectors`,
    );
    const lenderOffer = await settle(
      `post ${transactionsCount()} programmable lender offer`,
      lender,
      async () =>
        lending.buildPost(provider, await wallet(lender), {
          seed_ref: { kind: "None" },
          principal,
          interest: 0n,
          collateral_ada: 8_000_000n,
          duration_ms: duration,
          expiry_ms: BigInt((await provider.getTip()).time) * 1000n + lifetime,
          min_protection: BigInt(count) * 10_000n,
          max_protection: BigInt(count) * 12_000n,
          max_premium: BigInt(count) * 1_500n,
          allowed_borrower: { kind: "Some", value: key(borrower) },
          deposit_lovelace: 4_000_000n,
        }),
    );
    await indexed(provider, lenderOffer.ref);
    return lenderOffer;
  }
  function transactionsCount() {
    return Object.keys(transactions).length + 1;
  }
  async function commit(
    offer: Awaited<ReturnType<LenderOfferVault["buildPost"]>>,
    account: Account,
  ) {
    const reserve = 10_000n;
    const premium = 1_200n;
    setStep("building programmable protection offer");
    const commitment = await settle(
      `post ${transactionsCount()} programmable protection`,
      account,
      async () =>
        protection.buildPost(provider, await wallet(account), {
          lenderOffer: offer.ref,
          expectedTermsHash: offer.termsHash,
          terms: {
            reserve,
            premium,
            expiry_ms:
              BigInt((await provider.getTip()).time) * 1000n +
              (publicNetwork ? 900_000n : 160_000n),
            deposit_lovelace: 4_000_000n,
          },
        }),
    );
    await indexed(provider, commitment.ref);
    return {
      ref: commitment.ref,
      expectedProtectorKey: key(account),
      expectedReserve: reserve,
      expectedPremium: premium,
      maxPremiumTopUp: 2_000_000n,
      maxRefundTopUp: 1_000_000n,
    } satisfies ProtectionSelection;
  }
  async function state(
    loan: Awaited<ReturnType<AgreementVault["buildAccept"]>>,
  ) {
    const output = await indexed(provider, loan.ref);
    assert.equal(output.output.address, lending.address);
    assert.ok(output.output.plutusData);
    assert.deepEqual(decodeAbi("datum", output.output.plutusData, "ledger"), {
      kind: "Agreement",
      value: loan.state,
    });
    assert.equal(
      output.output.amount.find((x) => x.unit === loan.authUnit)?.quantity,
      "1",
    );
  }
  const terminal = (loan: { ref: TxRef; state: { id: string } }) => ({
    agreement: loan.ref,
    expectedId: loan.state.id,
    maxPayoutTopUp: 12_000_000n,
  });
  const cancelOffer = await post(50_000n, 1);
  const cancelProtection = await commit(cancelOffer, protectors[0]);
  setStep("building both independent programmable offer cancellations");
  await settle("cancel programmable protection", protectors[0], async () =>
    protection.buildCancel(
      provider,
      await wallet(protectors[0]),
      cancelProtection.ref,
      2_000_000n,
    ),
  );
  await settle("cancel programmable lender offer", lender, async () =>
    lending.buildCancel(
      provider,
      await wallet(lender),
      cancelOffer.ref,
      2_000_000n,
    ),
  );

  const unprotected = await post(90_000n, 0);
  setStep("building programmable unprotected acceptance");
  const plain = await agreements.buildAccept(
    provider,
    await wallet(borrower),
    acceptance(unprotected),
  );
  setStep("evaluating wrong custody for LoanAuth and programmable settlement");
  const rejectOutputAddress = async (index: number, address: string) => {
    const altered = deserializeTx(plain.transaction.unsignedCbor);
    const body = altered.body();
    const outputs = body.outputs();
    const original = outputs[index];
    assert.ok(original);
    outputs[index] = TransactionOutput.fromCore({
      ...original.toCore(),
      address: PaymentAddress(address),
    });
    body.setOutputs(outputs);
    altered.setBody(body);
    await assert.rejects(
      provider.evaluateTx(altered.toCbor()),
      (error: unknown) =>
        error instanceof ProviderError &&
        error.operation === "evaluate transaction" &&
        (provider.chain.network === "preprod"
          ? error.code === "script-rejection"
          : error.code === "invalid-response" || error.code === "http"),
    );
    assert.ok(await provider.getUtxoByRef(unprotected.ref));
  };
  if (runtime) {
    await rejectOutputAddress(0, runtime.holder(key(borrower)));
    await rejectOutputAddress(1, borrower.address);
    const native = new LenderOfferVault(provider.chain, {
      ...config,
      asset_lane: { kind: "Native" },
    });
    assert.equal(
      (await native.read(provider, unprotected.ref)).status,
      "wrong-address",
    );
  }
  // The first attempt submits the exact body the custody checks mutated.
  let checked: typeof plain | undefined = plain;
  const accepted = await settle(
    "accept unprotected programmable loan",
    borrower,
    async () => {
      const first = checked;
      checked = undefined;
      return (
        first ??
        agreements.buildAccept(
          provider,
          await wallet(borrower),
          acceptance(unprotected),
        )
      );
    },
  );
  await state(accepted);
  setStep("building programmable partial repayment");
  const paid = await settle(
    "partially repay programmable loan",
    borrower,
    async () =>
      partial.buildPartial(provider, await wallet(borrower), {
        ...terminal(accepted),
        expectedVersion: accepted.state.state_version,
        payment: 30_000n,
      }),
  );
  assert.equal(paid.state.remaining_debt, 60_000n);
  await settle("repay unprotected programmable loan", borrower, async () => {
    const repayWallet = await wallet(borrower);
    const repayRequest = terminal(paid);
    return {
      ...(await repay.buildRepay(provider, repayWallet, repayRequest)),
      exit: {
        action: "repay",
        wallet: repayWallet,
        request: repayRequest,
      } satisfies ExitPlan,
    };
  });

  const protectedOffer = await post(105_000n, 3);
  const protections: ProtectionSelection[] = [];
  for (const protector of protectors)
    protections.push(await commit(protectedOffer, protector));
  setStep("building programmable acceptance with three protectors");
  const protectedLoan = await settle(
    "accept three-protector programmable loan",
    borrower,
    async () =>
      agreements.buildAccept(provider, await wallet(borrower), {
        ...acceptance(protectedOffer),
        protections,
      }),
  );
  await state(protectedLoan);
  setStep("building programmable lender assignment");
  const sale = await settle(
    "assign programmable lender position",
    buyer,
    async () =>
      assign.buildAssignment(provider, await wallet(buyer), {
        ref: protectedLoan.ref,
        expectedId: protectedLoan.state.id,
        expectedVersion: protectedLoan.state.state_version,
        buyerAddress: buyer.address,
        purchase: 30_000n,
        position: { kind: "lender" },
        depositOrdinals: [],
        addedDeposit: 0n,
        maxPayoutTopUp: 3_000_000n,
      }),
    [lender, borrower],
  );
  assert.equal(sale.state.lender.payment_key_hash, key(buyer));
  setStep("building programmable protector assignment");
  const seller = protectors[0];
  const slot = sale.state.protectors.findIndex(
    ({ owner }) => owner.payment_key_hash === key(seller),
  );
  assert.ok(slot >= 0);
  const protectorSale = await settle(
    "assign programmable protector position",
    lender,
    async () =>
      assign.buildAssignment(provider, await wallet(lender), {
        ref: sale.ref,
        expectedId: sale.state.id,
        expectedVersion: sale.state.state_version,
        buyerAddress: lender.address,
        purchase: 14_000n,
        position: { kind: "protector", index: slot },
        depositOrdinals: [],
        addedDeposit: 0n,
        maxPayoutTopUp: 3_000_000n,
      }),
    [seller, borrower],
  );
  assert.equal(
    protectorSale.state.protectors[slot]?.owner.payment_key_hash,
    key(lender),
  );
  setStep("building protected partial repayment in programmable custody");
  const protectedPartial = await settle(
    "partially repay protected programmable loan",
    borrower,
    async () =>
      partial.buildPartial(provider, await wallet(borrower), {
        ...terminal(protectorSale),
        expectedVersion: protectorSale.state.state_version,
        payment: 25_000n,
      }),
  );
  assert.equal(protectedPartial.state.remaining_debt, 80_000n);
  const fresh = await post(110_000n, 0);
  setStep("building programmable refinance with new LoanAuth");
  const refinanced = await settle(
    "refinance programmable loan",
    borrower,
    async () =>
      refinance.buildRefinance(provider, await wallet(borrower), {
        old: {
          ref: protectedPartial.ref,
          expectedId: protectedPartial.state.id,
          expectedVersion: protectedPartial.state.state_version,
          maxOldPayoutTopUp: 9_000_000n,
        },
        fresh: acceptance(fresh),
      }),
  );
  assert.deepEqual(refinanced.state.refinance_from, {
    kind: "Some",
    value: sale.state.id,
  });
  await settle("repay refinanced programmable loan", borrower, async () =>
    repay.buildRepay(provider, await wallet(borrower), terminal(refinanced)),
  );

  const closingOffer = await post(65_000n, 1);
  const closingCommitment = await commit(closingOffer, protectors[1]);
  setStep("building protected programmable loan for borrower-only repayment");
  const closingLoan = await settle(
    "accept protected programmable loan for repayment",
    borrower,
    async () =>
      agreements.buildAccept(provider, await wallet(borrower), {
        ...acceptance(closingOffer),
        protection: closingCommitment,
      }),
  );
  await settle(
    "repay protected programmable loan with borrower only",
    borrower,
    async () =>
      repay.buildRepay(provider, await wallet(borrower), terminal(closingLoan)),
  );

  const overdueUnprotectedOffer = await post(50_000n, 0, lateDefaultDuration);
  setStep(
    "building unprotected programmable loan for natural-maturity default",
  );
  const overdueUnprotected = await settle(
    "accept unprotected programmable loan for default",
    borrower,
    async () =>
      agreements.buildAccept(
        provider,
        await wallet(borrower),
        acceptance(overdueUnprotectedOffer),
      ),
  );
  const overdue = await post(70_000n, 1, earlyDefaultDuration);
  const member = await commit(overdue, protectors[0]);
  setStep("building programmable loan for natural-maturity default");
  const delinquent = await settle(
    "accept programmable loan for default",
    borrower,
    async () =>
      agreements.buildAccept(provider, await wallet(borrower), {
        ...acceptance(overdue),
        protection: member,
      }),
  );
  await assert.rejects(
    defaults.buildDefault(provider, await wallet(lender), terminal(delinquent)),
    /at or after maturity/,
  );
  setStep("waiting for programmable loan to reach maturity on the ledger");
  await waitFor(
    "programmable loan maturity",
    async () =>
      (await provider.getTip()).time * 1000 >=
      Number(delinquent.state.maturity_ms)
        ? true
        : null,
    publicNetwork ? 900_000 : 90_000,
  );
  const claimed = await settle(
    "claim matured protected programmable loan",
    lender,
    async () => {
      const defaultWallet = await wallet(lender);
      const defaultRequest = terminal(delinquent);
      return {
        ...(await defaults.buildDefault(
          provider,
          defaultWallet,
          defaultRequest,
        )),
        exit: {
          action: "default",
          wallet: defaultWallet,
          request: defaultRequest,
        } satisfies ExitPlan,
      };
    },
  );
  assert.equal(
    (await defaults.observeClaim(provider, claimed)).status,
    "claimed",
  );

  await waitFor(
    "unprotected programmable loan maturity",
    async () =>
      (await provider.getTip()).time * 1000 >=
      Number(overdueUnprotected.state.maturity_ms)
        ? true
        : null,
    publicNetwork ? 900_000 : 90_000,
  );
  const unprotectedClaim = await settle(
    "claim matured unprotected programmable loan",
    lender,
    async () =>
      defaults.buildDefault(
        provider,
        await wallet(lender),
        terminal(overdueUnprotected),
      ),
  );
  assert.equal(
    (await defaults.observeClaim(provider, unprotectedClaim)).status,
    "claimed",
  );

  return {
    transactions,
    rejected: {
      ...(runtime
        ? {
            preprodConfig: true,
            wrongExactAsset: true,
            wrongScriptReference: true,
            nativeReadsProgrammableOffer: true,
            loanAuthOutsideVault: true,
            payoutOutsideCustody: true,
          }
        : {}),
      prematureDefault: true,
    },
  };
}
