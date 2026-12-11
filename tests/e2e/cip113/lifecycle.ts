import assert from "node:assert/strict";
import {
  type Data,
  type IFetcher,
  MeshTxBuilder,
  mConStr0,
  mConStr1,
  type Protocol,
  resolvePaymentKeyHash,
  resolveTxHash,
  type UTxO,
} from "@meshsdk/core";
import {
  CborSet,
  Certificate,
  CredentialType,
  Hash28ByteBase16,
  Slot,
  StakeRegistration,
  Transaction,
  TransactionBody,
  TransactionId,
  TransactionInput,
  TransactionWitnessSet,
} from "@meshsdk/core-cst";
import {
  ProviderError,
  type TxRef,
} from "../../../off-chain/src/provider/index.js";
import { referenceKey } from "../../../off-chain/src/query/index.js";
import { signedSize } from "../../../off-chain/src/tx/assemble.js";
import {
  deriveProgrammableCore,
  programmableAddress,
  reward,
  type Script,
  scriptOutput,
  verifyProgrammableCore,
} from "../../../off-chain/src/tx/programmable/core.js";
import { sdkOutput } from "../../../off-chain/src/tx/value.js";
import { type FixtureLedger, waitForTransaction } from "../fixtures/wallets.js";
import type { Account } from "../multiparty/lifecycle.js";
import {
  indexed,
  send,
  unlockedPost,
  walletPlan,
} from "../origination/lifecycle.js";

const ada = (amount: string) => ({ unit: "lovelace", quantity: amount });
const tokens = (unit: string, quantity = "1") => ({ unit, quantity });
const refOrder = (a: TxRef, b: TxRef) =>
  a.txHash === b.txHash
    ? a.outputIndex - b.outputIndex
    : a.txHash < b.txHash
      ? -1
      : 1;
const at = (hash: string, outputIndex: number) => ({
  txHash: hash,
  outputIndex,
});

export type CoreReceipts = Record<
  "seed" | "registered" | "registry" | "template" | "params" | "issued",
  string
>;

export async function runProgrammable(
  provider: FixtureLedger,
  compatibility: IFetcher & { fetchProtocolParameters(): Promise<Protocol> },
  issuer: Account,
  recipient: Account,
  setStep: (step: string) => void,
  additionalRecipients: readonly { account: Account; quantity: number }[] = [],
  resume?: CoreReceipts,
) {
  const owner = resolvePaymentKeyHash(issuer.address);
  const horizon = provider.chain.network === "preprod" ? 115 : 70;
  const receiver = resolvePaymentKeyHash(recipient.address);
  setStep("funding isolated CIP-113 genesis inputs");
  const seed = resume
    ? { txHash: resume.seed }
    : await send(
        provider,
        issuer,
        await unlockedPost(
          provider,
          await walletPlan(provider, issuer),
          ["10000000", "10000000", "25000000", "12000000", "9000000"].map(
            (amount) => ({
              address: issuer.address,
              value: [{ unit: "lovelace", quantity: BigInt(amount) }],
            }),
          ),
        ),
      );
  const refs = [0, 1, 2, 3, 4].map((index) => at(seed.txHash, index));
  const [paramsInput, registryInput, templateInput, issueInput, collateralRef] =
    refs;
  assert.ok(
    paramsInput &&
      registryInput &&
      templateInput &&
      issueInput &&
      collateralRef,
  );
  const genesis = {
    params: paramsInput,
    registry: registryInput,
    template: templateInput,
    issuance: issueInput,
  };
  const reserved = new Set(refs.map(referenceKey));
  const collateralInput = await indexed(provider, collateralRef);
  assert.equal(collateralInput.output.address, issuer.address);
  const graph = deriveProgrammableCore(genesis);
  const s = graph.scripts;
  const sourceAddress = programmableAddress(s.base, owner);
  const recipientAddress = programmableAddress(s.base, receiver);
  const plainWallet = async () =>
    (await provider.getUtxos(issuer.address)).filter(
      ({ input, output }) =>
        !reserved.has(referenceKey(input)) &&
        !output.plutusData &&
        !output.dataHash &&
        !output.scriptHash,
    );
  const params = await compatibility.fetchProtocolParameters();
  const create = (onEvaluationFailure?: (error: unknown) => void) =>
    new MeshTxBuilder({
      fetcher: compatibility,
      evaluator: {
        async evaluateTx(cbor) {
          try {
            return await provider.evaluateTx(cbor);
          } catch (error) {
            onEvaluationFailure?.(error);
            throw error;
          }
        },
      },
      submitter: provider,
      params,
    });
  const addInput = (builder: MeshTxBuilder, input: UTxO) =>
    builder.txIn(
      input.input.txHash,
      input.input.outputIndex,
      input.output.amount,
      input.output.address,
    );
  const mint = (
    builder: MeshTxBuilder,
    script: Script,
    name: string,
    quantity: string,
    data: Data,
  ) =>
    builder
      .mintPlutusScriptV3()
      .mint(quantity, script.hash, name)
      .mintingScript(script.code)
      .mintRedeemerValue(data, "Mesh");
  const withdraw = (builder: MeshTxBuilder, script: Script, data: Data) =>
    builder
      .withdrawalPlutusScriptV3()
      .withdrawal(reward(script), "0")
      .withdrawalScript(script.code)
      .withdrawalRedeemerValue(data, "Mesh");
  const readRefs = (builder: MeshTxBuilder, refs: readonly TxRef[]) => {
    for (const ref of refs)
      builder.readOnlyTxInReference(ref.txHash, ref.outputIndex);
    return builder;
  };
  async function complete(builder: MeshTxBuilder, scripted = true) {
    if (scripted)
      builder.txInCollateral(
        collateralInput.input.txHash,
        collateralInput.input.outputIndex,
        collateralInput.output.amount,
        collateralInput.output.address,
      );
    const tip = await provider.getTip();
    return builder
      .invalidBefore(tip.slot)
      .invalidHereafter(tip.slot + horizon)
      .changeAddress(issuer.address)
      .selectUtxosFrom(await plainWallet())
      .complete();
  }
  async function submit(builder: MeshTxBuilder, scripted = true) {
    const unsigned = await complete(builder, scripted);
    const evaluated = scripted ? await provider.evaluateTx(unsigned) : [];
    const signed = await issuer.wallet.signTx(unsigned, false, true);
    const hash = await provider.submitTx(signed);
    assert.equal(hash, resolveTxHash(unsigned));
    const record = await waitForTransaction(provider, hash);
    return {
      hash,
      block: record.block,
      bytes: signed.length / 2,
      fee: record.fee.toString(),
      evaluated,
    };
  }
  async function rejected(draft: (builder: MeshTxBuilder) => MeshTxBuilder) {
    let cause: unknown;
    await assert.rejects(() =>
      complete(
        draft(
          create((error) => {
            cause = error;
          }),
        ),
      ),
    );
    // Phase-two evaluation occurs before wallet signing and catches a script
    // failure independently of missing signatures in the submitted witness set.
    assert.ok(cause instanceof ProviderError);
    assert.equal(cause.operation, "evaluate transaction");
    assert.ok(
      provider.chain.network === "preprod"
        ? cause.code === "script-rejection"
        : cause.code === "invalid-response" || cause.code === "http",
      `Unexpected evaluation failure ${cause.code} ${cause.ledgerCode ?? ""}`,
    );
  }

  async function register(credentials: readonly Script[]) {
    const sourceFunds = (await plainWallet()).find(
      ({ output }) =>
        output.amount.length === 1 &&
        output.amount[0]?.unit === "lovelace" &&
        BigInt(output.amount[0].quantity) > 25_000_000n,
    );
    assert.ok(sourceFunds?.output.amount[0]);
    const funding = BigInt(sourceFunds.output.amount[0].quantity);
    const registrationDeposit =
      BigInt(params.keyDeposit) * BigInt(credentials.length);
    const registrationInputs = CborSet.fromCore(
      [
        new TransactionInput(
          TransactionId(sourceFunds.input.txHash),
          BigInt(sourceFunds.input.outputIndex),
        ).toCore(),
      ],
      TransactionInput.fromCore,
    );
    const certificates = CborSet.fromCore(
      credentials.map(({ hash }) =>
        Certificate.newStakeRegistration(
          new StakeRegistration({
            type: CredentialType.ScriptHash,
            hash: Hash28ByteBase16(hash),
          }),
        ).toCore(),
      ),
      Certificate.fromCore,
    );
    const ledgerParameters = await provider.getProtocolParameters();
    const expiry = Slot((await provider.getTip()).slot + horizon);
    let registrationFee = ledgerParameters.minFeeB;
    let registrationCbor = "";
    for (let attempt = 0; attempt < 4; attempt++) {
      const output = sdkOutput({
        address: issuer.address,
        value: [
          {
            unit: "lovelace",
            quantity: funding - registrationDeposit - registrationFee,
          },
        ],
      });
      const body = new TransactionBody(
        registrationInputs,
        [output],
        registrationFee,
        expiry,
      );
      body.setCerts(certificates);
      const tx = new Transaction(body, new TransactionWitnessSet());
      const nextFee =
        ledgerParameters.minFeeA * BigInt(signedSize(tx, 1)) +
        ledgerParameters.minFeeB;
      if (registrationFee >= nextFee) {
        registrationCbor = tx.toCbor();
        break;
      }
      registrationFee = nextFee;
    }
    assert.ok(registrationCbor);
    const signedRegistration = await issuer.wallet.signTx(
      registrationCbor,
      false,
      true,
    );
    const registeredHash = await provider.submitTx(signedRegistration);
    assert.equal(registeredHash, resolveTxHash(registrationCbor));
    return waitForTransaction(provider, registeredHash);
  }

  async function confirmIssuance() {
    const [paramsSeed, registrySeed, templateSeed, issueSeed] =
      await Promise.all(
        [
          genesis.params,
          genesis.registry,
          genesis.template,
          genesis.issuance,
        ].map((ref) => indexed(provider, ref)),
      );
    assert.ok(paramsSeed && registrySeed && templateSeed && issueSeed);
    setStep("registering pinned CIP-113 withdrawal credentials");
    const registered = await register([
      s.guard,
      s.issuer,
      s.global,
      s.transfer,
      s.issuanceLogic,
      s.module,
      s.denied,
    ]);

    setStep("creating the immutable registry and issuance template");
    const registry = await submit(
      mint(addInput(create(), registrySeed), s.registry, "", "1", mConStr0([]))
        .txOut(scriptOutput(s.registry), [
          ada("3500000"),
          tokens(graph.assets.registry),
        ])
        .txOutInlineDatumValue(graph.data.origin),
    );
    const origin = await indexed(provider, at(registry.hash, 0));
    const template = await submit(
      mint(
        addInput(create(), templateSeed),
        s.template,
        graph.names.template,
        "1",
        mConStr0([]),
      )
        .txOut(scriptOutput(s.denied), [
          ada("16000000"),
          tokens(graph.assets.template),
        ])
        .txOutInlineDatumValue(graph.data.template),
    );
    const templateRef = at(template.hash, 0);
    await indexed(provider, templateRef);

    setStep("committing the permanently fixed protocol parameters");
    const paramsTx = await submit(
      withdraw(
        mint(
          addInput(create(), paramsSeed),
          s.params,
          graph.names.params,
          "1",
          mConStr0([]),
        ),
        s.guard,
        mConStr0([]),
      )
        .txOut(scriptOutput(s.params), [
          ada("4000000"),
          tokens(graph.assets.params),
        ])
        .txOutInlineDatumValue(graph.data.params),
    );
    const paramsRef = at(paramsTx.hash, 0);
    await indexed(provider, paramsRef);

    setStep("registering and issuing the exact programmable principal");
    const issuanceRefs = [paramsRef, templateRef].sort(refOrder);
    const paramsIndex = issuanceRefs.findIndex(
      (ref) => referenceKey(ref) === referenceKey(paramsRef),
    );
    const issuance = addInput(readRefs(create(), issuanceRefs), issueSeed)
      .spendingPlutusScriptV3()
      .txIn(
        origin.input.txHash,
        origin.input.outputIndex,
        origin.output.amount,
        origin.output.address,
      )
      .txInScript(s.registry.code)
      .txInInlineDatumPresent()
      .txInRedeemerValue(mConStr0([]), "Mesh");
    mint(
      issuance,
      s.registry,
      s.policy.hash,
      "1",
      mConStr1([s.policy.hash, mConStr1([s.issuer.hash])]),
    );
    mint(
      issuance,
      s.policy,
      graph.names.unit,
      "1000000",
      mConStr0([paramsIndex]),
    );
    withdraw(issuance, s.issuer, mConStr0([]));
    withdraw(
      issuance,
      s.issuanceLogic,
      new Map<Data, Data>([[s.policy.hash, mConStr1([1])]]),
    );
    issuance
      .txOut(scriptOutput(s.registry), [
        ada("3500000"),
        tokens(graph.assets.registry),
      ])
      .txOutInlineDatumValue(graph.data.advancedOrigin)
      .txOut(scriptOutput(s.registry), [
        ada("4000000"),
        tokens(graph.assets.node),
      ])
      .txOutInlineDatumValue(graph.data.node)
      .txOut(sourceAddress, [
        ada("7000000"),
        tokens(graph.assets.unit, "1000000"),
      ])
      .txOutInlineDatumValue(mConStr0([]));
    const issued = await submit(issuance);
    return { registered, registry, template, paramsTx, issued };
  }
  async function recoverIssuance(receipts: CoreReceipts) {
    setStep("reusing the confirmed CIP-113 issuance");
    const [registered, registry, template, paramsTx, issued] =
      await Promise.all(
        [
          receipts.registered,
          receipts.registry,
          receipts.template,
          receipts.params,
          receipts.issued,
        ].map((hash) => provider.getTx(hash)),
      );
    assert.ok(registered && registry && template && paramsTx && issued);
    return { registered, registry, template, paramsTx, issued };
  }
  const { registered, registry, template, paramsTx, issued } = resume
    ? await recoverIssuance(resume)
    : await confirmIssuance();
  const paramsRef = at(paramsTx.hash, 0);
  const templateRef = at(template.hash, 0);
  const paramsUtxo = await indexed(provider, paramsRef);
  const node = at(issued.hash, 1);
  const source = await indexed(provider, at(issued.hash, 2));
  const proven = await verifyProgrammableCore(provider, genesis, {
    params: paramsRef,
    template: templateRef,
    node,
  });
  assert.equal(source.output.address, sourceAddress);
  assert.ok(
    source.output.amount.some(
      ({ unit, quantity }) =>
        unit === graph.assets.unit && quantity === "1000000",
    ),
  );

  setStep(
    "checking custody proofs, owner authorization and immutable references",
  );
  const transferRefs = [paramsRef, node].sort(refOrder);
  const distributed = additionalRecipients.reduce(
    (total, { quantity }) => total + quantity,
    75_000,
  );
  assert.ok(distributed < 1_000_000);
  const baseIndex = transferRefs.findIndex(
    (ref) => referenceKey(ref) === referenceKey(paramsRef),
  );
  const nodeIndex = transferRefs.findIndex(
    (ref) => referenceKey(ref) === referenceKey(node),
  );
  const order = [s.global, s.transfer, s.module].map(({ hash }) => hash).sort();
  const globalIndex = order.indexOf(s.global.hash);
  const transfer = (
    context: MeshTxBuilder,
    signer: string,
    proofIndex: number,
    destination: string,
    includeModule = true,
  ) => {
    const builder = readRefs(context, transferRefs)
      .spendingPlutusScriptV3()
      .txIn(
        source.input.txHash,
        source.input.outputIndex,
        source.output.amount,
        source.output.address,
      )
      .txInScript(s.base.code)
      .txInInlineDatumPresent()
      .txInRedeemerValue(mConStr0([baseIndex, globalIndex]), "Mesh")
      .requiredSignerHash(signer);
    withdraw(builder, s.global, mConStr0([]));
    withdraw(builder, s.transfer, mConStr0([[mConStr0([proofIndex])]]));
    if (includeModule) withdraw(builder, s.module, 0);
    builder
      .txOut(destination, [ada("3000000"), tokens(graph.assets.unit, "75000")])
      .txOutInlineDatumValue(mConStr0([]))
      .txOut(sourceAddress, [
        ada("4000000"),
        tokens(graph.assets.unit, String(1_000_000 - distributed)),
      ])
      .txOutInlineDatumValue(mConStr0([]));
    for (const { account, quantity } of additionalRecipients)
      builder
        .txOut(
          programmableAddress(s.base, resolvePaymentKeyHash(account.address)),
          [ada("3000000"), tokens(graph.assets.unit, String(quantity))],
        )
        .txOutInlineDatumValue(mConStr0([]));
    return builder;
  };
  await rejected((builder) =>
    transfer(builder, receiver, nodeIndex, recipientAddress),
  );
  await rejected((builder) =>
    transfer(builder, owner, baseIndex, recipientAddress),
  );
  await rejected((builder) =>
    transfer(builder, owner, nodeIndex, recipient.address),
  );
  await rejected((builder) =>
    transfer(builder, owner, nodeIndex, recipientAddress, false),
  );
  const editParams = (builder: MeshTxBuilder) =>
    builder
      .spendingPlutusScriptV3()
      .txIn(
        paramsUtxo.input.txHash,
        paramsUtxo.input.outputIndex,
        paramsUtxo.output.amount,
        paramsUtxo.output.address,
      )
      .txInScript(s.params.code)
      .txInInlineDatumPresent()
      .txInRedeemerValue(mConStr0([]), "Mesh")
      .txOut(scriptOutput(s.params), paramsUtxo.output.amount)
      .txOutInlineDatumValue(graph.data.params);
  await rejected((builder) =>
    withdraw(editParams(builder), s.guard, mConStr0([])),
  );
  const editRegistry = (builder: MeshTxBuilder) =>
    builder
      .spendingPlutusScriptV3()
      .txIn(
        proven.node.input.txHash,
        proven.node.input.outputIndex,
        proven.node.output.amount,
        proven.node.output.address,
      )
      .txInScript(s.registry.code)
      .txInInlineDatumPresent()
      .txInRedeemerValue(mConStr0([]), "Mesh");
  await rejected((builder) =>
    withdraw(editRegistry(builder), s.issuer, mConStr0([]))
      .txOut(scriptOutput(s.registry), proven.node.output.amount)
      .txOutInlineDatumValue(
        mConStr0([
          s.policy.hash,
          "ff".repeat(30),
          mConStr1([s.issuer.hash]),
          mConStr1([s.denied.hash]),
          mConStr1([s.denied.hash]),
          mConStr1([s.denied.hash]),
          "",
        ]),
      ),
  );
  assert.ok(await provider.getUtxoByRef(source.input));

  setStep("confirming real owner-authorized programmable transfer");
  const moved = await submit(
    transfer(create(), owner, nodeIndex, recipientAddress),
  );
  const paid = await indexed(provider, at(moved.hash, 0));
  assert.equal(paid.output.address, recipientAddress);
  assert.ok(
    paid.output.amount.some(
      ({ unit, quantity }) =>
        unit === graph.assets.unit && quantity === "75000",
    ),
  );
  assert.equal(await provider.getUtxoByRef(source.input), null);
  await verifyProgrammableCore(provider, genesis, {
    params: paramsRef,
    template: templateRef,
    node,
  });
  console.log(
    "Shield programmable core evidence " +
      JSON.stringify({
        source: graph.provenance,
        unit: graph.assets.unit,
        genesis,
        scripts: Object.fromEntries(
          Object.entries(s).map(([name, script]) => [name, script.hash]),
        ),
        references: { params: paramsRef, template: templateRef, node },
        transactions: {
          registered: {
            hash: registered.hash,
            block: registered.block,
            fee: registered.fee.toString(),
          },
          registry: { ...registry, fee: registry.fee.toString() },
          template: { ...template, fee: template.fee.toString() },
          params: { ...paramsTx, fee: paramsTx.fee.toString() },
          issued: { ...issued, fee: issued.fee.toString() },
          transfer: moved,
        },
        checks: {
          wrongOwnerRejected: true,
          wrongRegistryProofRejected: true,
          missingDelegateRejected: true,
          outsideCustodyRejected: true,
          paramsRewriteRejected: true,
          registryFreezeRejected: true,
        },
      }),
  );
  return {
    graph,
    genesis,
    references: { params: paramsRef, template: templateRef, node },
    paid,
    registerVault: register,
  };
}
