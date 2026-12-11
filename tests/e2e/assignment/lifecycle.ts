import assert from "node:assert/strict";
import { decodeAbi } from "@cushionlend/shared";
import { resolvePaymentKeyHash } from "@meshsdk/core";
import { deserializeTx } from "@meshsdk/core-cst";
import {
  ProviderError,
  type TxRef,
  type YaciLedgerProvider,
} from "../../../off-chain/src/provider/index.js";
import {
  type AssignmentRequest,
  AssignmentVault,
} from "../../../off-chain/src/tx/assign.js";
import {
  verifySignedTransaction,
  WitnessSession,
} from "../../../off-chain/src/tx/multisig.js";
import { payoutAddress } from "../../../off-chain/src/tx/offers.js";
import { waitFor, waitForTransaction } from "../fixtures/wallets.js";
import {
  type Account,
  limits,
  loanWallet,
  prepareLoan,
} from "../multiparty/lifecycle.js";
import {
  fixtureDeployment,
  indexed,
  type publishShieldScript,
} from "../origination/lifecycle.js";

const payKey = ({ address }: Account) => resolvePaymentKeyHash(address);

export async function runAssignments(
  provider: YaciLedgerProvider,
  accounts: readonly [Account, Account, Account, Account],
  protectors: readonly Account[],
  unit: string,
  anchor: TxRef,
  reference: Awaited<ReturnType<typeof publishShieldScript>>,
  setStep: (step: string) => void,
) {
  const [lender, borrower, lenderBuyer, successorBuyer] = accounts;
  const vault = new AssignmentVault(
    provider.chain,
    fixtureDeployment(unit, anchor),
    reference.ref,
  );
  type Live = Pick<Awaited<ReturnType<typeof prepareLoan>>, "ref" | "state">;
  async function build(
    loan: Live,
    buyer: Account,
    position: AssignmentRequest["position"],
    depositOrdinals: readonly bigint[] = [],
    addedDeposit = 0n,
    purchase = 57_000n,
  ) {
    const wallet = await loanWallet(provider, buyer);
    wallet.validity.upperSlot = wallet.validity.lowerSlot + 18;
    const request = {
      ref: loan.ref,
      expectedId: loan.state.id,
      expectedVersion: loan.state.state_version,
      buyerAddress: buyer.address,
      position,
      depositOrdinals,
      addedDeposit,
      purchase,
      maxPayoutTopUp: 2_000_000n,
    };
    return {
      request,
      wallet,
      built: await vault.buildAssignment(provider, wallet, request),
    };
  }

  setStep("opening a three-protector agreement");
  const origin = await prepareLoan(
    provider,
    lender,
    borrower,
    protectors,
    unit,
    anchor,
    reference,
  );
  async function submit(
    previous: Live,
    info: Awaited<ReturnType<typeof build>>,
    seller: Account,
    buyer: Account,
    verifyRejections = false,
  ) {
    const { transaction: tx } = info.built;
    const session = new WitnessSession(tx);
    const parties = [borrower, seller, buyer];
    assert.deepEqual(
      [...tx.inspection.signers].sort(),
      parties.map(payKey).sort(),
    );
    assert.deepEqual(
      [...tx.requiredWitnesses].sort(),
      parties.map(payKey).sort(),
    );
    assert.deepEqual(tx.inspection.mint, []);
    for (const [index, account] of parties.entries()) {
      tx.verify(tx.unsignedCbor);
      const witness = await account.wallet.signTx(tx.unsignedCbor, true, false);
      if (verifyRejections && index === 0) {
        assert.throws(
          () => session.add("01".repeat(32), witness),
          /different transaction body/,
        );
      }
      assert.equal(session.add(session.bodyHash, witness), index + 1);
      if (verifyRejections && index === 0) {
        assert.throws(
          () => session.add(session.bodyHash, witness),
          /Duplicate/,
        );
        assert.throws(
          () => session.finalize(),
          /required signature is missing/,
        );
      }
    }
    const final = session.finalize();
    assert.equal(final.signedCbor.length / 2, tx.expectedSignedSize);
    if (verifyRejections) {
      const altered = deserializeTx(final.signedCbor);
      const body = altered.body();
      body.setFee(body.fee() + 1n);
      altered.setBody(body);
      assert.throws(() => verifySignedTransaction(tx, altered.toCbor()));
      const later = await build(
        previous,
        buyer,
        info.request.position,
        [],
        0n,
        56_999n,
      );
      const wrong = await borrower.wallet.signTx(
        later.built.transaction.unsignedCbor,
        true,
        false,
      );
      const newSession = new WitnessSession(tx);
      assert.throws(
        () => newSession.add(session.bodyHash, wrong),
        /Invalid signature/,
      );
    }
    const hash = await provider.submitTx(final.signedCbor);
    assert.equal(hash, final.bodyHash);
    const confirmed = await waitForTransaction(provider, hash);
    assert.equal(await provider.getUtxoByRef(previous.ref), null);
    const { output } = await indexed(provider, info.built.ref);
    assert.ok(output.plutusData);
    assert.deepEqual(decodeAbi("datum", output.plutusData, "ledger"), {
      kind: "Agreement",
      value: info.built.state,
    });
    const { output: purchase } = await indexed(provider, {
      txHash: hash,
      outputIndex: 1,
    });
    assert.ok(purchase.plutusData);
    const tag = decodeAbi("tag", purchase.plutusData, "ledger");
    const position = info.request.position;
    assert.deepEqual(
      [
        tag.entity_id,
        tag.state_version,
        tag.action.kind,
        tag.role.kind,
        tag.ordinal,
      ],
      [
        previous.state.id,
        previous.state.state_version,
        position.kind === "lender" ? "AssignLenderTag" : "AssignProtectorTag",
        "Purchase",
        position.kind === "lender" ? 0n : BigInt(position.index),
      ],
    );
    assert.equal(purchase.address, seller.address);
    assert.equal(
      purchase.amount.find(({ unit: asset }) => asset === unit)?.quantity,
      info.request.purchase.toString(),
    );
    return {
      ...info.built,
      evidence: {
        txHash: hash,
        block: confirmed.block,
        bodyHash: final.bodyHash,
        signers: final.signers,
        ref: info.built.ref,
        previous: previous.ref,
        version: info.built.state.state_version,
        role: position.kind,
        depositOrdinals: info.request.depositOrdinals,
        addedDeposit: info.request.addedDeposit,
        purchase: info.request.purchase,
        budget: await limits(provider, tx),
        fee: confirmed.fee,
      },
    };
  }

  setStep("selling the lender position with an added refund right");
  const planned = await build(
    origin,
    lenderBuyer,
    { kind: "lender" },
    [],
    2_000_000n,
  );
  await assert.rejects(
    vault.buildAssignment(provider, planned.wallet, {
      ...planned.request,
      depositOrdinals: [0n],
    }),
    /seller deposit/,
  );
  const lenderSale = await submit(origin, planned, lender, lenderBuyer, true);
  assert.equal(payoutAddress(lenderSale.state.lender), lenderBuyer.address);
  assert.deepEqual(lenderSale.state.deposits[0], origin.state.deposits[0]);
  assert.equal(lenderSale.state.deposits[1]?.lovelace, 2_000_000n);
  await assert.rejects(
    vault.buildAssignment(provider, planned.wallet, planned.request),
    /unavailable or spent/,
  );

  setStep("transferring the lender refund right in a second sale");
  const nextSale = await submit(
    lenderSale,
    await build(lenderSale, successorBuyer, { kind: "lender" }, [1n]),
    lenderBuyer,
    successorBuyer,
  );
  assert.equal(
    nextSale.state.deposits[1]?.owner.payment_key_hash,
    payKey(successorBuyer),
  );
  assert.equal(nextSale.state.deposits[1]?.lovelace, 2_000_000n);
  assert.deepEqual(nextSale.state.deposits[0], origin.state.deposits[0]);

  setStep("selling one protector slot");
  const slot = 1;
  const previousShare = nextSale.state.protectors[slot];
  assert.ok(previousShare);
  const protector = protectors.find(
    (item) => payKey(item) === previousShare.owner.payment_key_hash,
  );
  assert.ok(protector);
  const protectorSale = await submit(
    nextSale,
    await build(nextSale, lender, { kind: "protector", index: slot }),
    protector,
    lender,
  );
  const changed = protectorSale.state.protectors[slot];
  assert.ok(changed);
  assert.deepEqual({ ...changed, owner: previousShare.owner }, previousShare);
  assert.equal(changed.owner.payment_key_hash, payKey(lender));
  assert.deepEqual(protectorSale.state, {
    ...nextSale.state,
    protectors: nextSale.state.protectors.map((item, index) =>
      index === slot ? changed : item,
    ),
    state_version: nextSale.state.state_version + 1n,
  });

  setStep("rejecting an expired signed sale while its agreement is still live");
  const expired = await build(protectorSale, lenderBuyer, { kind: "lender" });
  const session = new WitnessSession(expired.built.transaction);
  for (const party of [borrower, successorBuyer, lenderBuyer])
    session.add(
      session.bodyHash,
      await party.wallet.signTx(
        expired.built.transaction.unsignedCbor,
        true,
        false,
      ),
    );
  const final = session.finalize();
  await waitFor("assignment validity expiry", async () => {
    const tip = await provider.getTip();
    return tip.slot >= expired.wallet.validity.upperSlot ? tip : null;
  });
  assert.ok(await provider.getUtxoByRef(protectorSale.ref));
  await assert.rejects(
    provider.submitTx(final.signedCbor),
    (error: unknown) =>
      error instanceof ProviderError &&
      error.code === "http" &&
      error.status === 400,
  );
  assert.equal(await provider.getTx(final.bodyHash), null);
  assert.ok(await provider.getUtxoByRef(protectorSale.ref));
  console.log(
    "Shield assignment evidence " +
      JSON.stringify(
        {
          publication: reference,
          lender: lenderSale.evidence,
          depositTransfer: nextSale.evidence,
          protector: protectorSale.evidence,
          rejected: {
            missingWitness: true,
            repeatedWitness: true,
            alteredBody: true,
            wrongBodySignature: true,
            staleState: true,
            sellerDepositRestriction: true,
            expiredHash: final.bodyHash,
            expiredAgreementStillLive: true,
          },
        },
        (_, value) => (typeof value === "bigint" ? value.toString() : value),
      ),
  );
}
