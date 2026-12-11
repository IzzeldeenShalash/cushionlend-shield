// Settlement ledger-enforcement proof on Preprod. The app and builder refuse an
// early claim, a claim by the borrower and a repayment after maturity; this
// script removes those guards in a test-only subclass, builds otherwise valid
// and balanced transactions against a live agreement, signs them with the
// attacker's own test key and submits them. The validator must reject each in
// phase 2. A phase-1 contrast (missing signature) shows the two are distinct.
// Seeds arrive by environment from ledger-rejection.ps1 and are never printed.
//
// Usage: node --import tsx scripts/ledger-rejection.ts <case> <loanRef> <loanId> [out.json]
//   case: early-claim | wrong-role-claim | late-repay
import { appendFileSync } from "node:fs";
import {
  bytesToHex,
  decodeTransaction,
  encodeAddress,
  encodeCbor,
  hexToBytes,
} from "@cushionlend/shared/xray";
import {
  addVKeyWitnessSetToTransaction,
  deserializeTx,
} from "@meshsdk/core-cst";
import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";
import {
  DefaultVault,
  PreprodLedgerProvider,
  verifyDeployment,
} from "../off-chain/dist/preprod.js";

type Case = "early-claim" | "wrong-role-claim" | "late-repay";
const [kind, loanRef, loanId, out] = process.argv.slice(2) as [
  Case,
  string,
  string,
  string?,
];
if (
  !["early-claim", "wrong-role-claim", "late-repay"].includes(kind) ||
  !loanRef ||
  !/^[0-9a-f]{64}$/.test(loanId ?? "")
)
  throw new Error(
    "usage: ledger-rejection.ts <case> <txHash#index> <loanId> [out.json]",
  );
const gateway =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";
const SLOT0 = 1_655_683_200_000n;

class Key {
  readonly #seed: Uint8Array;
  constructor(hex: string) {
    this.#seed = hexToBytes(hex);
  }
  get vkey() {
    return ed25519.getPublicKey(this.#seed);
  }
  get hash() {
    return bytesToHex(blake2b(this.vkey, { dkLen: 28 }));
  }
  get address() {
    return encodeAddress(Uint8Array.from([0x60, ...hexToBytes(this.hash)]));
  }
  witness(bodyHash: string) {
    const signature = ed25519.sign(hexToBytes(bodyHash), this.#seed);
    return bytesToHex(
      encodeCbor({
        m: [[{ u: 0 }, { a: [{ a: [{ b: this.vkey }, { b: signature }] }] }]],
      }),
    );
  }
}

function seed(name: string) {
  const value = process.env[name];
  if (!value || !/^[0-9a-f]{64}$/.test(value))
    throw new Error(`${name} is not set.`);
  return new Key(value);
}

/**
 * Test-only: forge the builder's view of the validity window and the declared
 * signer. The transaction still carries the real window and real signatures,
 * so only the on-chain validator stands between it and the ledger.
 */
class Adversary extends DefaultVault {
  forged: { lo: bigint; hi: bigint } | null = null;
  signer: string | null = null;
  protected override window(...args: Parameters<DefaultVault["window"]>) {
    return this.forged ?? super.window(...args);
  }
  protected override transact(
    ...[plan, provider]: Parameters<DefaultVault["transact"]>
  ) {
    return super.transact(
      this.signer ? { ...plan, requiredSigners: [this.signer] } : plan,
      provider,
    );
  }
}

/** Fixed budgets in place of evaluation, which already reports the failure. */
function fixedBudgets(provider: PreprodLedgerProvider) {
  return new Proxy(provider, {
    get(target, prop, receiver) {
      if (prop === "evaluateTx")
        return async (cbor: string) => {
          const redeemers =
            deserializeTx(cbor).witnessSet().redeemers()?.values() ?? [];
          const tags: readonly (
            | "SPEND"
            | "MINT"
            | "CERT"
            | "REWARD"
            | "VOTE"
            | "PROPOSE"
          )[] = ["SPEND", "MINT", "CERT", "REWARD", "VOTE", "PROPOSE"];
          return redeemers.map((r) => ({
            tag: tags[Number(r.tag())] ?? "SPEND",
            index: Number(r.index()),
            budget: { mem: 6_000_000, steps: 4_000_000_000 },
          }));
        };
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/**
 * The wrong-role case: the builder refuses a claim whose change address is
 * not the lender's, and funds only from outputs at that address. This view
 * shows the borrower's own funding and collateral at the lender's address.
 * A transaction body names inputs only by reference, so the signed bytes are
 * exactly a borrower-funded, borrower-signed claim; the ledger resolves the
 * inputs to the borrower's real outputs.
 */
function seenAt(
  provider: PreprodLedgerProvider,
  refs: ReadonlySet<string>,
  address: string,
) {
  return new Proxy(provider, {
    get(target, prop, receiver) {
      if (prop === "getUtxoByRef")
        return async (
          ...args: Parameters<PreprodLedgerProvider["getUtxoByRef"]>
        ) => {
          const utxo = await target.getUtxoByRef(...args);
          return utxo &&
            refs.has(`${utxo.input.txHash}#${utxo.input.outputIndex}`)
            ? { ...utxo, output: { ...utxo.output, address } }
            : utxo;
        };
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

async function ogmios(
  method: "evaluateTransaction" | "submitTransaction",
  cbor: string,
) {
  const response = await fetch(new URL("ogmios", gateway), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params: { transaction: { cbor } },
    }),
  });
  return (await response.json()) as {
    result?: unknown;
    error?: { code: number; message: string; data?: unknown };
  };
}

async function utxos(address: string) {
  const response = await fetch(new URL("address_utxos", gateway), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ _addresses: [address], _extended: true }),
  });
  return (await response.json()) as {
    tx_hash: string;
    tx_index: number;
    value: string;
    asset_list?: unknown[];
    inline_datum?: unknown;
  }[];
}

const brief = (
  e: { code: number; message: string; data?: unknown } | undefined,
) =>
  e
    ? {
        code: e.code,
        message: e.message,
        data: JSON.stringify(e.data ?? null).slice(0, 1500),
      }
    : null;

const manifest = await verifyDeployment("deployments/preprod.json");
const provider = new PreprodLedgerProvider();
const vault = new Adversary(
  manifest.chain,
  manifest.native.config,
  manifest.native.reference,
);
if (vault.address !== manifest.native.address)
  throw new Error("Vault differs from the manifest.");

const lender = seed("SHIELD_LENDER_SEED");
const borrower = seed("SHIELD_BORROWER_SEED");
const attacker = kind === "early-claim" ? lender : borrower;
const [txHash, index] = loanRef.split("#");
const agreement = { txHash: txHash as string, outputIndex: Number(index) };

const status = await vault.readEligibility(provider, agreement, loanId);
if (status.status !== "active" && status.status !== "eligible-unclaimed")
  throw new Error(`The agreement is not live: ${status.status}`);
const maturity = status.state.maturity_ms;
const tip = await provider.getTip();
const nowMs = SLOT0 + BigInt(tip.slot) * 1000n;
if (kind === "early-claim" && nowMs + 120_000n >= maturity)
  throw new Error("Too close to maturity for an early-claim test.");
if (kind !== "early-claim" && nowMs < maturity)
  throw new Error("This case needs a matured agreement.");

// The attacker's own plain outputs fund the fee; the largest pure-ADA one is collateral.
const rows = (await utxos(attacker.address)).filter((u) => !u.inline_datum);
const pure = rows
  .filter((u) => !u.asset_list?.length)
  .sort((a, b) => Number(BigInt(b.value) - BigInt(a.value)));
const collateral = pure[0];
if (!collateral)
  throw new Error("The attacker key has no pure-ADA output for collateral.");
const funding = rows
  .filter((u) => u !== collateral)
  .slice(0, 20)
  .map((u) => ({ txHash: u.tx_hash, outputIndex: u.tx_index }));
const wallet = {
  // The builder's own role check reads the change address; the role holder's
  // address satisfies it while the attacker's inputs and signature are real.
  changeAddress: kind === "late-repay" ? borrower.address : lender.address,
  funding,
  collateral: [
    { txHash: collateral.tx_hash, outputIndex: collateral.tx_index },
  ],
  validity: { lowerSlot: tip.slot, upperSlot: tip.slot + 90 },
  maxFee: 3_000_000n,
  maxCollateral: 5_000_000n,
};
vault.forged =
  kind === "late-repay"
    ? { lo: maturity - 200_000n, hi: maturity - 100_000n }
    : { lo: maturity, hi: maturity + 90_000n };
vault.signer = kind === "wrong-role-claim" ? borrower.hash : null;

const request = { agreement, expectedId: loanId, maxPayoutTopUp: 12_000_000n };
const evaluating = vault.buildDefault.bind(vault);
const repaying = vault.buildRepay.bind(vault);

const reader =
  kind === "wrong-role-claim"
    ? seenAt(
        provider,
        new Set(
          [...wallet.funding, ...wallet.collateral].map(
            (r) => `${r.txHash}#${r.outputIndex}`,
          ),
        ),
        lender.address,
      )
    : provider;

// 1. Ogmios evaluation of the honest-budget body: the script itself fails.
let evaluation: ReturnType<typeof brief> = null;
try {
  await (kind === "late-repay"
    ? repaying(reader, wallet, request)
    : evaluating(reader, wallet, request));
  throw new Error(
    "The builder evaluated a transaction the validator should reject.",
  );
} catch (error) {
  evaluation = {
    code: (error as { code?: number }).code ?? -1,
    message: (error as Error).message,
    data: "",
  };
}

// 2. Build with fixed budgets, then submit unsigned (phase 1) and signed (phase 2).
const loose = fixedBudgets(reader);
const built = await (kind === "late-repay"
  ? repaying(loose, wallet, request)
  : evaluating(loose, wallet, request));
const unsigned = built.transaction.unsignedCbor;
const bodyHash = built.transaction.inspection.bodyHash;
const xray = decodeTransaction(unsigned);
const phase1 = await ogmios("submitTransaction", unsigned);
const signed = addVKeyWitnessSetToTransaction(
  unsigned,
  attacker.witness(bodyHash),
);
const evaluated = await ogmios("evaluateTransaction", signed);
const phase2 = await ogmios("submitTransaction", signed);

const record = {
  case: kind,
  observedAt: new Date().toISOString(),
  agreement: loanRef,
  loanId,
  maturityMs: maturity.toString(),
  tipSlot: tip.slot,
  tipMs: nowMs.toString(),
  validity: xray.validity,
  requiredSigners: xray.requiredSigners,
  signer: attacker.hash,
  bodyHash,
  builderEvaluation: evaluation,
  phase1Unsigned: {
    accepted: Boolean(phase1.result),
    error: brief(phase1.error),
  },
  signedEvaluation: {
    accepted: Boolean(evaluated.result),
    error: brief(evaluated.error),
  },
  phase2Signed: {
    accepted: Boolean(phase2.result),
    error: brief(phase2.error),
  },
};
console.log(JSON.stringify(record, null, 2));
if (out) appendFileSync(out, `${JSON.stringify(record)}\n`);
if (phase2.result) {
  console.error("UNEXPECTED: the ledger accepted the adversarial transaction.");
  process.exit(2);
}
