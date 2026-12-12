// Balanced malicious transactions on Preprod.
//
// For each attack the app's own server builds the honest transaction through
// the build API. One item inside the body is then replaced (an address, an
// amount, the fee, or an inline datum) so that the transaction stays
// balanced and every other byte is unchanged, including the witness set that
// the script data hash covers. The intended signer signs the new body hash.
// The result is submitted through the self-hosted relay's Ogmios endpoint:
//   1. evaluateTransaction must fail with the validator named (code 3010);
//   2. submitTransaction must fail in phase 2 (code 3136, ValidationTagMismatch);
// and the target output must still be live afterwards. The honest transaction
// is then signed and confirmed as the valid control. One unsigned submission
// shows the phase-1 contrast (missing signature, code 3101).
//
// Seeds arrive by environment from run-preprod-ledger.ps1 and are never
// printed; the record holds only public keys hashes, references and errors.
//
// The "followup" suite adds ledger rejections for the tests that the main
// suite proved with Aiken contexts only: T02, T03, T04 on the
// acceptance, T31 on the refinance, T14 and T17 on the repayment, T16 and
// T17 on the repayment and default claim around maturity. These change the
// structure of the body (mint map, output values, inputs, validity bounds)
// or a redeemer; a redeemer edit recomputes the script data hash from the
// live PlutusV3 cost model, after the harness has reproduced the builder's
// own hash exactly. Every other rule above applies unchanged.
//
// The "settlement" suite adds ledger rejections for T15 and T18 on one
// fresh agreement: the lender's claim before maturity, the borrower's
// repayment after maturity and a claim funded and signed by the borrower.
// The builder refuses all three, so each body comes from
// scripts/ledger-rejection.ts, which removes those guards in a test-only
// subclass; the result is recorded here under the same rules (evaluation
// fails with the validator named, submit fails in phase 2, target still
// live). The lender's honest claim at maturity is the control.
//
// Usage: node --import tsx scripts/adversarial/preprod-ledger.ts <out.json> [stage37|followup|settlement]
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { agreementId, decodeAbi, encodeAbi } from "@cushionlend/shared";
import {
  attachWitnesses,
  buildConsolidation,
  bytesToHex,
  type CborItem,
  decodeCbor,
  decodeTransaction,
  type Encodable,
  encodeAddress,
  encodeCbor,
  hexToBytes,
  type WalletUtxo,
} from "@cushionlend/shared/xray";
import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";

const out = process.argv[2];
const suite = process.argv[3] ?? "stage37";
if (
  suite !== "stage37" &&
  suite !== "followup" &&
  suite !== "settlement" &&
  suite !== "probe"
)
  throw new Error("Suite must be stage37, followup, settlement or probe.");
if (!out) throw new Error("usage: preprod-ledger.ts <out.json>");
const API = process.env.SHIELD_API ?? "http://127.0.0.1:4011/api/v1";
const GATEWAY =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";
const SLOT0 = 1_655_683_200_000;
// Preprod collateralPercentage.
const COLLATERAL_PERCENT = 150n;
// SHIELD_RESUME=1 continues an interrupted run in the same record: its run
// ID, attacks and controls are kept, and finished phases are not repeated.
const prior =
  process.env.SHIELD_RESUME === "1" && existsSync(out)
    ? (JSON.parse(readFileSync(out, "utf8")) as {
        runId: string;
        startedAt: string;
        boundaryControl?: Record<string, unknown>;
        attacks: unknown[];
        controls: {
          step: string;
          txHash: string;
          blockHeight: number | null;
        }[];
        phase1Contrast: Record<string, unknown> | null;
        resumedAt?: string[];
      })
    : null;
const runId = prior?.runId ?? randomUUID();
const startedAt = prior?.startedAt ?? new Date().toISOString();
const resumedAt = [
  ...(prior?.resumedAt ?? []),
  ...(prior ? [new Date().toISOString()] : []),
];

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
  get raw() {
    return Uint8Array.from([0x60, ...hexToBytes(this.hash)]);
  }
  get address() {
    return encodeAddress(this.raw);
  }
  sign(bodyHash: string) {
    return [
      { b: this.vkey },
      { b: ed25519.sign(hexToBytes(bodyHash), this.#seed) },
    ] as const;
  }
}
function seed(name: string) {
  const value = process.env[name];
  if (!value || !/^[0-9a-f]{64}$/.test(value))
    throw new Error(`${name} is not set.`);
  return new Key(value);
}
const lender = seed("SHIELD_TEST_WALLET_SEED");
const borrower = seed("SHIELD_BORROWER_SEED");
const protector = seed("SHIELD_PROTECTOR_SEED");
// The follow-up suite's position buyer: a fourth key, distinct from every
// party of the agreement it buys into.
const buyer = process.env.SHIELD_BUYER_SEED ? seed("SHIELD_BUYER_SEED") : null;
const role = (hash: string) =>
  hash === lender.hash
    ? "lender"
    : hash === borrower.hash
      ? "borrower"
      : hash === buyer?.hash
        ? "buyer"
        : hash === protector.hash
          ? "protector"
          : "other";

/* ---------------- API, Ogmios and waiting ---------------- */

async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${API}${path}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await r.json()) as {
    ok: boolean;
    data: T;
    error?: { message: string };
  };
  if (!json.ok) throw new Error(`${path}: ${json.error?.message ?? r.status}`);
  return json.data;
}
type Rpc = {
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};
async function ogmios(
  method: "evaluateTransaction" | "submitTransaction",
  cbor: string,
): Promise<Rpc> {
  const r = await fetch(new URL("ogmios", GATEWAY), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params: { transaction: { cbor } },
    }),
  });
  return (await r.json()) as Rpc;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(
  what: string,
  check: () => Promise<T | null>,
  ms = 600_000,
) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await check().catch(() => null);
    if (v) return v;
    await sleep(5000);
  }
  throw new Error(`Timed out waiting for ${what}.`);
}
const confirmed = (hash: string) =>
  until(`confirmation of ${hash}`, async () => {
    const s = await api<{ status: string; blockHeight?: number }>(
      `/tx/${hash}`,
    );
    return s.status === "confirmed" ? s : null;
  });
/** True while the output is unspent in the relay's live ledger state. */
const live = async (ref: string) => {
  const rows = await fetch(new URL("utxo_info", GATEWAY), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ _utxo_refs: [ref], _extended: false }),
  }).then((r) => r.json() as Promise<{ is_spent?: boolean }[]>);
  return rows[0]?.is_spent === false;
};
async function tipMs() {
  const p = await api<{ tip: { slot: string } }>("/protocol-parameters");
  return SLOT0 + Number(p.tip.slot) * 1000;
}

/* ---------------- Wallet plans ---------------- */

type Row = {
  tx_hash: string;
  tx_index: number;
  value: string;
  asset_list: unknown[];
  datum_hash: string | null;
  inline_datum: unknown;
  reference_script: unknown;
};
/**
 * Funding plan from the wallet's plain outputs only. Builders refuse
 * datum-bearing inputs (tagged settlement payouts), so these come from the
 * gateway's address view, which carries datums; the build API's UTxO list
 * does not.
 */
async function plan(key: Key) {
  const rows = await fetch(new URL("address_utxos", GATEWAY), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ _addresses: [key.address] }),
  }).then((r) => r.json() as Promise<Row[]>);
  const plain = rows.filter(
    (u) => !u.datum_hash && !u.inline_datum && !u.reference_script,
  );
  const pure = plain
    .filter((u) => u.asset_list.length === 0)
    .sort((a, b) => Number(BigInt(b.value) - BigInt(a.value)));
  const collateral = pure.find(
    (u) => BigInt(u.value) >= 5_000_000n && BigInt(u.value) <= 60_000_000n,
  );
  if (!collateral)
    throw new Error(`No collateral output for ${role(key.hash)}.`);
  const ref = (u: Row) => `${u.tx_hash}#${u.tx_index}`;
  return {
    changeAddress: key.address,
    funding: plain
      .filter((u) => u !== collateral)
      .slice(0, 40)
      .map(ref),
    collateral: [ref(collateral)],
    maxFee: "3000000",
  };
}

type Built = {
  cbor: string;
  bodyHash: string;
  ref?: string;
  termsHash?: string;
};

function signed(cbor: string, keys: Key[]) {
  const bodyHash = decodeTransaction(cbor).bodyHash;
  const set = encodeCbor({
    m: [[{ u: 0 }, { a: keys.map((k) => ({ a: [...k.sign(bodyHash)] })) }]],
  });
  return attachWitnesses(cbor, bytesToHex(set));
}

async function honest(name: string, built: Built, keys: Key[]) {
  const tx = signed(built.cbor, keys);
  const r = await ogmios("submitTransaction", tx);
  if (r.error)
    throw new Error(
      `${name}: honest submit failed ${r.error.code} ${r.error.message}`,
    );
  const status = await confirmed(built.bodyHash);
  controls.push({
    step: name,
    txHash: built.bodyHash,
    blockHeight: status.blockHeight ?? null,
  });
  console.log(`control ${name} confirmed ${built.bodyHash}`);
  return built.bodyHash;
}

/* ---------------- Byte-exact body mutation ---------------- */

type Body = {
  raw: Uint8Array;
  body: CborItem;
  entry: (k: number) => CborItem | undefined;
};
function parse(cbor: string): Body {
  const raw = hexToBytes(cbor);
  const root = decodeCbor(raw);
  if (root.kind !== "array") throw new Error("transaction shape");
  const body = root.items[0] as CborItem;
  if (body.kind !== "map") throw new Error("body shape");
  return {
    raw,
    body,
    entry: (k) =>
      body.entries.find(
        ([key]) => key.kind === "uint" && key.value === BigInt(k),
      )?.[1],
  };
}
function splice(raw: Uint8Array, item: CborItem, replacement: Uint8Array) {
  return bytesToHex(
    Uint8Array.from([
      ...raw.subarray(0, item.start),
      ...replacement,
      ...raw.subarray(item.end),
    ]),
  );
}
function outputItem(b: Body, index: number) {
  const outputs = b.entry(1);
  if (outputs?.kind !== "array") throw new Error("outputs");
  const o = outputs.items[index];
  if (!o) throw new Error(`no output ${index}`);
  return o;
}
function field(o: CborItem, k: number) {
  if (o.kind === "array") return o.items[k === 0 ? 0 : 1];
  if (o.kind !== "map") throw new Error("output shape");
  return o.entries.find(
    ([key]) => key.kind === "uint" && key.value === BigInt(k),
  )?.[1];
}
function coinItem(o: CborItem) {
  const v = field(o, 1);
  if (!v) throw new Error("value");
  return v.kind === "array" ? (v.items[0] as CborItem) : v;
}
const coinOf = (item: CborItem) =>
  item.kind === "uint"
    ? item.value
    : (() => {
        throw new Error("coin");
      })();

/** Send output `index` to `address` (raw address bytes); nothing else moves. */
function redirect(cbor: string, index: number, address: Uint8Array) {
  const b = parse(cbor);
  const a = field(outputItem(b, index), 0);
  if (!a) throw new Error("address");
  return splice(b.raw, a, encodeCbor({ b: address }));
}
/** Move `amount` lovelace from output `from` to output `to`. */
function shift(cbor: string, from: number, to: number, amount: bigint) {
  let b = parse(cbor);
  const f = coinItem(outputItem(b, from));
  let next = splice(b.raw, f, encodeCbor({ u: coinOf(f) - amount }));
  b = parse(next);
  const t = coinItem(outputItem(b, to));
  next = splice(b.raw, t, encodeCbor({ u: coinOf(t) + amount }));
  return next;
}
/**
 * Move `amount` lovelace from output `from` into the fee. The builder sets
 * total collateral to exactly the collateral percentage of the fee, so the
 * collateral moves with it (total up, collateral return down by the same
 * amount); otherwise phase 1 would refuse the body before any script ran.
 */
function toFee(cbor: string, from: number, amount: bigint) {
  let b = parse(cbor);
  const f = coinItem(outputItem(b, from));
  let next = splice(b.raw, f, encodeCbor({ u: coinOf(f) - amount }));
  b = parse(next);
  const fee = b.entry(2);
  if (!fee) throw new Error("fee");
  const newFee = coinOf(fee) + amount;
  next = splice(b.raw, fee, encodeCbor({ u: newFee }));
  b = parse(next);
  const total = b.entry(17);
  if (!total) return next;
  const required = (newFee * COLLATERAL_PERCENT + 99n) / 100n;
  const raise = required - coinOf(total);
  if (raise <= 0n) return next;
  next = splice(b.raw, total, encodeCbor({ u: required }));
  b = parse(next);
  const back = b.entry(16);
  if (!back) throw new Error("collateral return");
  const coin = coinItem(back);
  return splice(b.raw, coin, encodeCbor({ u: coinOf(coin) - raise }));
}
/** Replace the inline datum of output `index` with `edit(datum)`. */
function editDatum(
  cbor: string,
  index: number,
  edit: (value: Record<string, unknown>) => void,
) {
  const b = parse(cbor);
  const option = field(outputItem(b, index), 2);
  if (option?.kind !== "array") throw new Error("inline datum");
  const tagged = option.items[1];
  if (tagged?.kind !== "tag" || tagged.item.kind !== "bytes")
    throw new Error("inline datum tag");
  const datum = decodeAbi("datum", bytesToHex(tagged.item.value)) as {
    kind: string;
    value: Record<string, unknown>;
  };
  edit(datum.value);
  const encoded = hexToBytes(encodeAbi("datum", datum as never));
  return splice(b.raw, tagged.item, encodeCbor({ b: encoded }));
}

/**
 * Send the lender's repayment to the lender's payment key with the
 * borrower's stake key (T37). A base address is 28 bytes longer than the
 * enterprise one, so that output needs about 121,000 lovelace more minimum
 * ADA and the body a little more fee; both come from the borrower's change,
 * so phase 1 passes and only the validator can refuse it.
 */
function wrongStake(cbor: string, payout: number, change: number) {
  const base = Uint8Array.from([
    0x00,
    ...hexToBytes(lender.hash),
    ...hexToBytes(borrower.hash),
  ]);
  return toFee(
    shift(redirect(cbor, payout, base), change, payout, 250_000n),
    change,
    15_000n,
  );
}

/* ---------------- Locating outputs by meaning ---------------- */

const keyOf = (address: string, keyed: Uint8Array) =>
  address === encodeAddress(keyed);
function outputs(cbor: string) {
  return decodeTransaction(cbor).outputs.map((o, i) => ({ ...o, i }));
}
function find(
  cbor: string,
  what: string,
  test: (o: ReturnType<typeof outputs>[number]) => boolean,
) {
  const all = outputs(cbor);
  const o = all.find(test);
  if (!o)
    throw new Error(
      `No ${what} output among ${JSON.stringify(
        all.map((x) => ({
          i: x.i,
          to: x.address === vault ? "vault" : x.address.slice(0, 20),
          lovelace: x.lovelace,
          principal: holds(x),
          datum: x.datum?.kind ?? null,
        })),
      )}`,
    );
  return o.i;
}
/**
 * A re-encoded datum may not keep the builder's exact byte length, so the
 * signer's change pays 20,000 lovelace more fee to stay above the minimum fee
 * in phase 1; the validator then sees the edit, not a fee shortfall.
 */
function slack(cbor: string, key: Key) {
  const change = outputs(cbor)
    .filter((o) => keyOf(o.address, key.raw) && !o.datum)
    .sort((x, y) => Number(BigInt(y.lovelace) - BigInt(x.lovelace)))[0];
  if (!change) throw new Error("No change output for the fee margin.");
  return toFee(cbor, change.i, 20_000n);
}
let vault = "";
let unit = "";
const holds = (o: {
  assets: {
    unit?: string;
    policyId?: string;
    assetName?: string;
    quantity: string;
  }[];
}) => o.assets.some((a) => (a.unit ?? `${a.policyId}${a.assetName}`) === unit);
const isState = (o: ReturnType<typeof outputs>[number]) =>
  o.address === vault && o.datum?.kind === "inline";

/* ---------------- Attack record ---------------- */

type Attack = {
  id: string;
  tests: string[];
  action: string;
  mutation: string;
  target: string;
  signer: string;
  bodyHash: string;
  evaluation: {
    code: number | null;
    failed: { purpose: string; index: number }[];
    message: string;
  };
  submit: { accepted: boolean; code: number | null; message: string };
  targetStillLive: boolean;
  verdict: "rejected-phase-2" | "UNEXPECTED";
  /** Set when a later corrected attempt replaces a harness-defective one. */
  supersededBy?: string;
  supersededReason?: string;
};
const attacks: Attack[] = (prior?.attacks as Attack[]) ?? [];
const controls: { step: string; txHash: string; blockHeight: number | null }[] =
  prior?.controls ?? [];
let phase1: Record<string, unknown> | null = prior?.phase1Contrast ?? null;
let boundary: Record<string, unknown> | null = prior?.boundaryControl ?? null;
/** Records outside the attack list (kept across a resumed run). */
type LoanRef = { loanRef: string; loanId: string; version: string };
const record: {
  f2LoanId?: string;
  counterfeitRef?: string;
  counterfeitStateRef?: string;
  settlementLoan?: LoanRef;
} =
  (
    prior as unknown as {
      record?: {
        f2LoanId?: string;
        counterfeitRef?: string;
        counterfeitStateRef?: string;
        settlementLoan?: LoanRef;
      };
    } | null
  )?.record ?? {};
const done = (step: string) => controls.find((c) => c.step === step)?.txHash;

async function attack(
  id: string,
  tests: string[],
  action: string,
  mutation: string,
  target: string,
  mutated: string,
  signers: Key | Key[],
) {
  const keys = Array.isArray(signers) ? signers : [signers];
  const signer = keys[0] as Key;
  if (
    attacks.some(
      (a) => a.id === id && a.verdict === "rejected-phase-2" && !a.supersededBy,
    )
  )
    return;
  const tx = signed(mutated, keys);
  const bodyHash = decodeTransaction(tx).bodyHash;
  const ev = await ogmios("evaluateTransaction", tx);
  const data: unknown = ev.error?.data;
  const failed = Array.isArray(data)
    ? (data as { validator?: { purpose: string; index: number } }[])
        .map((d) => d.validator)
        .filter((v): v is { purpose: string; index: number } => Boolean(v))
    : [];
  const sub = await ogmios("submitTransaction", tx);
  const stillLive = await live(target);
  const record: Attack = {
    id,
    tests,
    action,
    mutation,
    target,
    signer: role(signer.hash),
    bodyHash,
    evaluation: {
      code: ev.error?.code ?? null,
      failed,
      message: (ev.error?.message ?? "evaluation succeeded").slice(0, 160),
    },
    submit: {
      accepted: Boolean(sub.result),
      code: sub.error?.code ?? null,
      message: (sub.error?.message ?? "accepted").slice(0, 160),
    },
    targetStillLive: stillLive,
    verdict:
      !sub.result &&
      sub.error?.code === 3136 &&
      ev.error?.code === 3010 &&
      stillLive
        ? "rejected-phase-2"
        : "UNEXPECTED",
  };
  // A retried attack supersedes its earlier harness-defective record.
  for (const old of attacks)
    if (old.id === id && !old.supersededBy) {
      old.supersededBy = bodyHash;
      old.supersededReason =
        "the attack body spent a borrower output that the harness had just used to create the counterfeit state, so the submit failed on that input (3117) after phase 2 had already rejected the script; the retry builds the body after the counterfeit exists";
    }
  attacks.push(record);
  console.log(
    `${record.verdict} ${id} [${tests.join(",")}] eval=${record.evaluation.code} ${JSON.stringify(failed)} submit=${record.submit.code}`,
  );
  if (sub.result)
    throw new Error(`${id}: the ledger ACCEPTED a malicious transaction.`);
}

/* ---------------- Structural edits (follow-up suite) ---------------- */

const num = (k: CborItem) => (k.kind === "uint" ? Number(k.value) : -1);
const span = (bytes: Uint8Array, item: CborItem): Encodable => ({
  raw: bytes.subarray(item.start, item.end),
});
const int = (n: bigint): Encodable => (n >= 0n ? { u: n } : { n });
const uintOf = (item: CborItem | undefined) => {
  if (item?.kind !== "uint") throw new Error("unsigned integer");
  return item.value;
};
const TAG_SET = [0xd9, 0x01, 0x02];

/** Map `item` with entry `key` replaced, added, or removed (null). */
function setEntry(
  raw: Uint8Array,
  item: CborItem,
  key: number,
  value: Encodable | null,
) {
  if (item.kind !== "map") throw new Error("map");
  const rows: [number, Encodable, Encodable][] = [];
  let seen = false;
  for (const [k, v] of item.entries) {
    if (num(k) === key) {
      seen = true;
      if (value) rows.push([key, { u: key }, value]);
    } else rows.push([num(k), span(raw, k), span(raw, v)]);
  }
  if (!seen && value) rows.push([key, { u: key }, value]);
  rows.sort((a, b) => a[0] - b[0]);
  return splice(raw, item, encodeCbor({ m: rows.map(([, k, v]) => [k, v]) }));
}
const setBody = (cbor: string, key: number, value: Encodable | null) => {
  const b = parse(cbor);
  return setEntry(b.raw, b.body, key, value);
};
function witnesses(cbor: string) {
  const raw = hexToBytes(cbor);
  const root = decodeCbor(raw);
  if (root.kind !== "array") throw new Error("transaction shape");
  const w = root.items[1] as CborItem;
  if (w.kind !== "map") throw new Error("witness set shape");
  return {
    raw,
    w,
    entry: (k: number) => w.entries.find(([key]) => num(key) === k)?.[1],
  };
}
const setWitness = (cbor: string, key: number, value: Encodable | null) => {
  const { raw, w } = witnesses(cbor);
  return setEntry(raw, w, key, value);
};

type Assets = Map<string, Map<string, bigint>>;
function assetsOf(item: CborItem | undefined): Assets {
  const out: Assets = new Map();
  if (!item) return out;
  if (item.kind !== "map") throw new Error("multi-asset");
  for (const [p, names] of item.entries) {
    if (p.kind !== "bytes" || names.kind !== "map")
      throw new Error("multi-asset");
    const m = new Map<string, bigint>();
    for (const [n, q] of names.entries) {
      if (n.kind !== "bytes" || (q.kind !== "uint" && q.kind !== "nint"))
        throw new Error("asset");
      m.set(bytesToHex(n.value), q.value);
    }
    out.set(bytesToHex(p.value), m);
  }
  return out;
}
const sortHex = <T>(rows: [string, T][]) =>
  rows.sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
const nonEmpty = (a: Assets) =>
  [...a.values()].some((m) => [...m.values()].some((q) => q !== 0n));
function encodeAssets(a: Assets): Encodable {
  return {
    m: sortHex(
      [...a].filter(([, m]) => [...m.values()].some((q) => q !== 0n)),
    ).map(([p, m]) => [
      { b: hexToBytes(p) },
      {
        m: sortHex([...m].filter(([, q]) => q !== 0n)).map(([n, q]) => [
          { b: hexToBytes(n) },
          int(q),
        ]),
      },
    ]),
  };
}
function addAsset(a: Assets, policy: string, name: string, q: bigint) {
  const m = a.get(policy) ?? new Map<string, bigint>();
  m.set(name, (m.get(name) ?? 0n) + q);
  a.set(policy, m);
}
const mintOf = (cbor: string) => assetsOf(parse(cbor).entry(9));
function editMint(cbor: string, edit: (m: Assets) => void) {
  const m = mintOf(cbor);
  edit(m);
  return setBody(cbor, 9, nonEmpty(m) ? encodeAssets(m) : null);
}
/** Edit output `index`'s value: `edit` may change the assets and the coin. */
function editValue(cbor: string, index: number, edit: (a: Assets) => unknown) {
  const b = parse(cbor);
  const v = field(outputItem(b, index), 1);
  if (!v) throw new Error("value");
  let coin = v.kind === "array" ? coinOf(v.items[0] as CborItem) : coinOf(v);
  const a = assetsOf(v.kind === "array" ? v.items[1] : undefined);
  const extra = edit(a);
  if (typeof extra === "bigint") coin += extra;
  return splice(
    b.raw,
    v,
    encodeCbor(
      nonEmpty(a) ? { a: [{ u: coin }, encodeAssets(a)] } : { u: coin },
    ),
  );
}

type In = { tx: string; ix: number };
const refText = (x: In) => `${x.tx}#${x.ix}`;
const refOf = (text: string): In => {
  const [tx = "", ix = "0"] = text.split("#");
  return { tx, ix: Number(ix) };
};
function inputsOf(cbor: string): In[] {
  const item = parse(cbor).entry(0);
  const list = item?.kind === "tag" ? item.item : item;
  if (list?.kind !== "array") throw new Error("inputs");
  return list.items.map((i) => {
    if (i.kind !== "array" || i.items[0]?.kind !== "bytes")
      throw new Error("input");
    return { tx: bytesToHex(i.items[0].value), ix: Number(uintOf(i.items[1])) };
  });
}
const sortIns = (xs: In[]) =>
  [...xs].sort((a, b) => (a.tx === b.tx ? a.ix - b.ix : a.tx < b.tx ? -1 : 1));
function setInputs(cbor: string, xs: In[]) {
  const tagged = parse(cbor).entry(0)?.kind === "tag";
  const list = encodeCbor({
    a: sortIns(xs).map((x) => ({
      a: [{ b: hexToBytes(x.tx) }, { u: x.ix }],
    })),
  });
  return setBody(cbor, 0, {
    raw: tagged ? Uint8Array.from([...TAG_SET, ...list]) : list,
  });
}

type Redeemer = {
  tag: number;
  index: number;
  data: Uint8Array;
  mem: bigint;
  steps: bigint;
};
function redeemersOf(cbor: string) {
  const { raw, entry } = witnesses(cbor);
  const r = entry(5);
  const bytes = (i: CborItem | undefined) => {
    if (!i) throw new Error("redeemer");
    return raw.slice(i.start, i.end);
  };
  const units = (e: CborItem | undefined) => {
    if (e?.kind !== "array") throw new Error("execution units");
    return { mem: uintOf(e.items[0]), steps: uintOf(e.items[1]) };
  };
  if (r?.kind === "map")
    return {
      map: true,
      list: r.entries.map(([k, v]): Redeemer => {
        if (k.kind !== "array" || v.kind !== "array")
          throw new Error("redeemer");
        return {
          tag: Number(uintOf(k.items[0])),
          index: Number(uintOf(k.items[1])),
          data: bytes(v.items[0]),
          ...units(v.items[1]),
        };
      }),
    };
  if (r?.kind === "array")
    return {
      map: false,
      list: r.items.map((i): Redeemer => {
        if (i.kind !== "array") throw new Error("redeemer");
        return {
          tag: Number(uintOf(i.items[0])),
          index: Number(uintOf(i.items[1])),
          data: bytes(i.items[2]),
          ...units(i.items[3]),
        };
      }),
    };
  throw new Error("No redeemers.");
}
let languageViews: Uint8Array | null = null;
async function loadLanguageViews() {
  const r = (await fetch(new URL("ogmios", GATEWAY), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "queryLedgerState/protocolParameters",
    }),
  }).then((x) => x.json())) as {
    result: { plutusCostModels: Record<string, number[]> };
  };
  const v3 = r.result.plutusCostModels["plutus:v3"];
  if (!v3) throw new Error("No PlutusV3 cost model.");
  // Language view of PlutusV3: { 2: [cost, ...] } (Conway CDDL).
  languageViews = encodeCbor({
    m: [[{ u: 2 }, { a: v3.map((c) => int(BigInt(c))) }]],
  });
}
/** Script data hash: blake2b-256(redeemers || datums || language views). */
function integrity(cbor: string) {
  if (!languageViews) throw new Error("Language views not loaded.");
  const { raw, entry } = witnesses(cbor);
  const r = entry(5);
  const d = entry(4);
  return blake2b(
    Uint8Array.from([
      ...(r ? raw.subarray(r.start, r.end) : []),
      ...(d ? raw.subarray(d.start, d.end) : []),
      ...languageViews,
    ]),
    { dkLen: 32 },
  );
}
/** Refuses unless the builder's own script data hash is reproduced. */
function checkIntegrity(cbor: string) {
  const h = parse(cbor).entry(11);
  if (
    h?.kind !== "bytes" ||
    bytesToHex(h.value) !== bytesToHex(integrity(cbor))
  )
    throw new Error(
      "The builder's script data hash was not reproduced; no redeemer edit is attempted.",
    );
}
function setRedeemers(cbor: string, list: Redeemer[], map: boolean) {
  checkIntegrity(cbor);
  const rows = [...list].sort((a, b) => a.tag - b.tag || a.index - b.index);
  const ex = (r: Redeemer): Encodable => ({
    a: [{ u: r.mem }, { u: r.steps }],
  });
  const next = setWitness(
    cbor,
    5,
    map
      ? {
          m: rows.map((r) => [
            { a: [{ u: r.tag }, { u: r.index }] },
            { a: [{ raw: r.data }, ex(r)] },
          ]),
        }
      : {
          a: rows.map((r) => ({
            a: [{ u: r.tag }, { u: r.index }, { raw: r.data }, ex(r)],
          })),
        },
  );
  return setBody(next, 11, { b: integrity(next) });
}
function decodeRedeemer(root: "mint" | "spend", data: Uint8Array) {
  try {
    return decodeAbi(root, bytesToHex(data));
  } catch {
    return decodeAbi(root, bytesToHex(data), "ledger");
  }
}
/** Execution-unit fee at the live Preprod prices (577/10000, 721/10^7). */
const exFee = (r: Redeemer) =>
  (r.mem * 577n + 9_999n) / 10_000n +
  (r.steps * 721n + 9_999_999n) / 10_000_000n;

/** A one-key native policy for a same-name counterfeit (T02). */
function nativePolicy(keyHash: string, above: string) {
  const sig: Encodable = { a: [{ u: 0 }, { b: hexToBytes(keyHash) }] };
  // Plain, all-of, any-of and 1-of-1 forms give four policy ids; one is
  // chosen that sorts after the protocol policy, so the protocol's mint
  // redeemer keeps its index.
  for (const script of [
    sig,
    { a: [{ u: 1 }, { a: [sig] }] },
    { a: [{ u: 2 }, { a: [sig] }] },
    { a: [{ u: 3 }, { u: 1 }, { a: [sig] }] },
  ] as Encodable[]) {
    const bytes = encodeCbor(script);
    const policy = bytesToHex(
      blake2b(Uint8Array.from([0x00, ...bytes]), { dkLen: 28 }),
    );
    if (policy > above) return { bytes, policy };
  }
  throw new Error("No native policy sorts after the protocol policy.");
}
function addNativeScript(cbor: string, script: Uint8Array) {
  const { raw, entry } = witnesses(cbor);
  const e = entry(1);
  const list = e?.kind === "tag" ? e.item : e;
  const items =
    list?.kind === "array" ? list.items.map((i) => span(raw, i)) : [];
  return setWitness(cbor, 1, { a: [...items, { raw: script }] });
}
/** The signer's largest datum-free output: its change. */
function changeOf(cbor: string, key: Key) {
  const o = outputs(cbor)
    .filter((x) => keyOf(x.address, key.raw) && !x.datum)
    .sort((x, y) => Number(BigInt(y.lovelace) - BigInt(x.lovelace)))[0];
  if (!o) throw new Error(`No change output for ${role(key.hash)}.`);
  return o.i;
}
const slotAt = (ms: bigint) => Number((ms - BigInt(SLOT0) + 999n) / 1000n);

/* ---------------- The run ---------------- */

function save() {
  writeFileSync(
    out as string,
    `${JSON.stringify(
      {
        runId,
        network: "preprod",
        startedAt,
        finishedAt: new Date().toISOString(),
        ...(resumedAt.length ? { resumedAt } : {}),
        vault,
        principalUnit: unit,
        roles: {
          lender: lender.hash,
          borrower: borrower.hash,
          protector: protector.hash,
        },
        suite,
        ...(Object.keys(record).length ? { record } : {}),
        attacks,
        controls,
        phase1Contrast: phase1,
        ...(boundary ? { boundaryControl: boundary } : {}),
      },
      null,
      2,
    )}\n`,
  );
}

async function lenderOffer(
  name: string,
  durationMs: number,
  principal = "100",
) {
  const now = await tipMs();
  const offer = await api<Built>("/build/offer", {
    wallet: await plan(lender),
    terms: {
      principal,
      interest: "5",
      collateralLovelace: "10000000",
      durationMs: String(durationMs),
      expiryMs: String(now + 6 * 3_600_000),
      minProtection: "30",
      maxProtection: "50",
      maxPremium: "3",
      depositLovelace: "3000000",
      allowedBorrower: null,
    },
  });
  await honest(`${name}: lender offer`, offer, [lender]);
  return { offer, now };
}
async function offerAndCommitment(
  name: string,
  durationMs: number,
  principal = "100",
) {
  const { offer, now } = await lenderOffer(name, durationMs, principal);
  const commitment = await api<Built>("/build/protection", {
    wallet: await plan(protector),
    offerRef: offer.ref,
    termsHash: offer.termsHash,
    reserve: "40",
    premium: "2",
    expiryMs: String(now + 6 * 3_600_000),
    depositLovelace: "3000000",
  });
  await honest(`${name}: protector commitment`, commitment, [protector]);
  const acceptance = {
    offerRef: offer.ref,
    termsHash: offer.termsHash,
    stateDeposit: "3000000",
    protections: [
      {
        ref: commitment.ref,
        protector: protector.hash,
        reserve: "40",
        premium: "2",
      },
    ],
  };
  return { offer, commitment, acceptance };
}
async function offerAndAgreement(name: string, durationMs: number) {
  const { offer, commitment, acceptance } = await offerAndCommitment(
    name,
    durationMs,
  );
  const accept = await api<Built>("/build/accept", {
    wallet: await plan(borrower),
    acceptance,
  });
  return { offer, commitment, accept };
}

async function loanAt(txHash: string) {
  const id = await until("indexed agreement", async () => {
    const p = await api<{
      borrowing: {
        loanId: string;
        currentRef: string;
        version: string;
        status: string;
      }[];
    }>(`/wallet/${encodeURIComponent(borrower.address)}/positions`);
    return (
      p.borrowing.find(
        (l) => l.currentRef.startsWith(txHash) && l.status === "active",
      ) ?? null
    );
  });
  return { loanRef: id.currentRef, loanId: id.loanId, version: id.version };
}

try {
  const network = await api<{
    network: string;
    lanes: { lane: string; vaultAddress: string; principalUnit: string }[];
  }>("/network");
  if (network.network !== "preprod") throw new Error("Not Preprod.");
  const native = network.lanes.find((l) => l.lane === "native");
  if (!native) throw new Error("No native lane.");
  vault = native.vaultAddress;
  unit = native.principalUnit;

  if (suite === "followup") await followup();
  else if (suite === "settlement") await settlement();
  else if (suite === "probe") await probe();
  else await stage37();
} finally {
  if (suite !== "probe") save();
  console.log(
    `run ${runId}: ${attacks.filter((a) => a.verdict === "rejected-phase-2" && !a.supersededBy).length}/${attacks.filter((a) => !a.supersededBy).length} rejected in phase 2, ${attacks.filter((a) => a.supersededBy).length} superseded, ${controls.length} controls confirmed`,
  );
}
if (attacks.some((a) => a.verdict !== "rejected-phase-2" && !a.supersededBy))
  process.exit(2);

async function stage37() {
  /* A. Origination with one protector (30-minute agreement). */
  let acceptHash = done("A: borrower acceptance");
  if (!acceptHash) {
    const a = await offerAndAgreement("A", 30 * 60_000);
    const acc = a.accept.cbor;
    const state = find(acc, "agreement state", isState);
    const principal = find(
      acc,
      "borrower principal",
      (o) => keyOf(o.address, borrower.raw) && holds(o) && !isState(o),
    );
    const premium = find(
      acc,
      "protector premium",
      (o) => keyOf(o.address, protector.raw) && holds(o),
    );
    const offerRef = a.offer.ref as string;
    // Phase-1 contrast: the honest body without the borrower's signature.
    const unsigned = await ogmios("submitTransaction", acc);
    phase1 = {
      action: "accept (honest body, unsigned)",
      code: unsigned.error?.code ?? null,
      message: (unsigned.error?.message ?? "accepted").slice(0, 160),
    };
    await attack(
      "accept-principal-to-attacker",
      ["T07"],
      "accept",
      "borrower principal output sent to the protector's address",
      offerRef,
      redirect(acc, principal, protector.raw),
      borrower,
    );
    await attack(
      "accept-state-outside-vault",
      ["T05", "T06"],
      "accept",
      "agreement state output (with LoanAuth) sent to the borrower's address",
      offerRef,
      redirect(acc, state, borrower.raw),
      borrower,
    );
    await attack(
      "accept-premium-to-borrower",
      ["T11"],
      "accept",
      "protector premium output sent to the borrower's address",
      offerRef,
      redirect(acc, premium, borrower.raw),
      borrower,
    );
    await attack(
      "accept-maturity-extended",
      ["T21"],
      "accept",
      "initial state maturity_ms moved one day later",
      offerRef,
      slack(
        editDatum(acc, state, (v) => {
          v.maturity_ms = (v.maturity_ms as bigint) + 86_400_000n;
        }),
        borrower,
      ),
      borrower,
    );
    await attack(
      "accept-debt-lowered",
      ["T21", "T43"],
      "accept",
      "initial state remaining_debt lowered by 1",
      offerRef,
      slack(
        editDatum(acc, state, (v) => {
          v.remaining_debt = (v.remaining_debt as bigint) - 1n;
        }),
        borrower,
      ),
      borrower,
    );
    await attack(
      "accept-collateral-to-fee",
      ["T20", "T29"],
      "accept",
      "1 ADA of the locked collateral moved from the state output into the fee",
      offerRef,
      toFee(acc, state, 1_000_000n),
      borrower,
    );
    acceptHash = await honest("A: borrower acceptance", a.accept, [borrower]);
  }
  if (!done("C: full repayment")) {
    let loan = await loanAt(acceptHash);
    /* B. Partial repayment of 35 (debt 105). */
    const partial = await api<Built>("/build/partial", {
      wallet: await plan(borrower),
      loan,
      payment: "35",
    });
    const pc = partial.cbor;
    const successor = find(pc, "successor state", isState);
    // The borrower's change has no datum (it may hold leftover tUSDM);
    // settlement releases carry a tag datum.
    const borrowerChange = find(
      pc,
      "borrower change",
      (o) => keyOf(o.address, borrower.raw) && !o.datum,
    );
    await attack(
      "partial-collateral-release",
      ["T28"],
      "partial",
      "1 ADA moved from the successor state to the borrower's change",
      loan.loanRef,
      shift(pc, successor, borrowerChange, 1_000_000n),
      borrower,
    );
    await attack(
      "partial-debt-understated",
      ["T26", "T21"],
      "partial",
      "successor remaining_debt lowered by 10 more than paid",
      loan.loanRef,
      slack(
        editDatum(pc, successor, (v) => {
          v.remaining_debt = (v.remaining_debt as bigint) - 10n;
        }),
        borrower,
      ),
      borrower,
    );
    await attack(
      "partial-version-not-incremented",
      ["T06"],
      "partial",
      "successor state_version left unchanged",
      loan.loanRef,
      slack(
        editDatum(pc, successor, (v) => {
          v.state_version = (v.state_version as bigint) - 1n;
        }),
        borrower,
      ),
      borrower,
    );
    await attack(
      "partial-maturity-extended",
      ["T21"],
      "partial",
      "successor maturity_ms moved one day later",
      loan.loanRef,
      slack(
        editDatum(pc, successor, (v) => {
          v.maturity_ms = (v.maturity_ms as bigint) + 86_400_000n;
        }),
        borrower,
      ),
      borrower,
    );
    await attack(
      "partial-reserve-released",
      ["T28", "T21"],
      "partial",
      "successor protector remaining_reserve lowered by 5",
      loan.loanRef,
      slack(
        editDatum(pc, successor, (v) => {
          const ps = v.protectors as { remaining_reserve: bigint }[];
          if (ps[0]) ps[0].remaining_reserve -= 5n;
        }),
        borrower,
      ),
      borrower,
    );
    const partialHash = await honest("B: partial repayment 35", partial, [
      borrower,
    ]);
    loan = await until("successor indexed", async () => {
      const l = await loanAt(partialHash).catch(() => null);
      return l && l.version === "1" ? l : null;
    });

    /* C. Full repayment of the remaining 70. */
    const repay = await api<Built>("/build/repay", {
      wallet: await plan(borrower),
      loan,
    });
    const rc = repay.cbor;
    const lenderPayout = find(
      rc,
      "lender repayment",
      (o) => keyOf(o.address, lender.raw) && holds(o),
    );
    const protectorRefund = find(
      rc,
      "protector reserve refund",
      (o) => keyOf(o.address, protector.raw) && holds(o),
    );
    // Settlement payouts carry a tag datum; the borrower's change does not.
    // The largest tagged ADA payout to the borrower is the collateral return.
    const tagged = outputs(rc)
      .filter(
        (o) =>
          keyOf(o.address, borrower.raw) &&
          o.datum?.kind === "inline" &&
          !holds(o),
      )
      .sort((x, y) => Number(BigInt(y.lovelace) - BigInt(x.lovelace)))[0]?.i;
    const collateralReturn =
      tagged ?? find(rc, "borrower collateral return", () => false);
    const repayChange = find(
      rc,
      "borrower change",
      (o) => keyOf(o.address, borrower.raw) && !o.datum,
    );
    await attack(
      "repay-lender-payout-to-borrower",
      ["T22", "T12"],
      "repay",
      "lender repayment output sent to the borrower's address",
      loan.loanRef,
      redirect(rc, lenderPayout, borrower.raw),
      borrower,
    );
    await attack(
      "repay-protector-refund-to-borrower",
      ["T22"],
      "repay",
      "protector reserve refund sent to the borrower's address",
      loan.loanRef,
      redirect(rc, protectorRefund, borrower.raw),
      borrower,
    );
    await attack(
      "repay-collateral-to-lender",
      ["T23"],
      "repay",
      "borrower collateral return sent to the lender's address",
      loan.loanRef,
      redirect(rc, collateralReturn, lender.raw),
      borrower,
    );
    await attack(
      "repay-collateral-to-fee",
      ["T20", "T23"],
      "repay",
      "1 ADA of the collateral return moved into the fee",
      loan.loanRef,
      toFee(rc, collateralReturn, 1_000_000n),
      borrower,
    );
    await attack(
      "repay-lender-wrong-stake",
      ["T37"],
      "repay",
      "lender repayment sent to the lender's payment key with the borrower's stake key",
      loan.loanRef,
      wrongStake(rc, lenderPayout, repayChange),
      borrower,
    );
    await honest("C: full repayment", repay, [borrower]);
  }

  if (!done("D: default claim")) {
    /* D. Default claim on a 6-minute agreement. */
    let dHash = done("D: borrower acceptance");
    if (!dHash) {
      const d = await offerAndAgreement("D", 6 * 60_000);
      dHash = await honest("D: borrower acceptance", d.accept, [borrower]);
    }
    const dLoan = await loanAt(dHash);
    const maturity = await api<{ loan: { maturityMs: string } }>(
      `/loans/${dLoan.loanId}`,
    );
    await until(
      "maturity",
      async () =>
        (await tipMs()) > Number(maturity.loan.maturityMs) + 60_000
          ? true
          : null,
      900_000,
    );
    const claim = await api<Built>("/build/claim", {
      wallet: await plan(lender),
      loan: dLoan,
    });
    const cc = claim.cbor;
    const lenderProceeds = find(
      cc,
      "lender proceeds",
      (o) => keyOf(o.address, lender.raw) && holds(o),
    );
    // In a default the borrower's state deposit is refunded (tagged); the
    // protector's commitment deposit was settled at acceptance.
    const depositRefund = find(
      cc,
      "borrower deposit refund",
      (o) => keyOf(o.address, borrower.raw) && !holds(o) && Boolean(o.datum),
    );
    await attack(
      "claim-proceeds-to-protector",
      ["T24"],
      "claim",
      "lender proceeds (reserve and collateral) sent to the protector's address",
      dLoan.loanRef,
      redirect(cc, lenderProceeds, protector.raw),
      lender,
    );
    await attack(
      "claim-deposit-to-lender",
      ["T24", "T44"],
      "claim",
      "borrower state deposit refund sent to the lender's address",
      dLoan.loanRef,
      redirect(cc, depositRefund, lender.raw),
      lender,
    );
    await attack(
      "claim-collateral-to-fee",
      ["T20", "T24"],
      "claim",
      "1 ADA of the lender proceeds moved into the fee",
      dLoan.loanRef,
      toFee(cc, lenderProceeds, 1_000_000n),
      lender,
    );
    await honest("D: default claim", claim, [lender]);
  }

  /* E. Corrected re-run of an attack whose first attempt never reached the
     validators in phase 2 because of a harness defect. */
  const retry = attacks.filter(
    (x) =>
      x.id === "repay-lender-wrong-stake" &&
      x.verdict !== "rejected-phase-2" &&
      !x.supersededBy,
  );
  if (retry.length) {
    const e = await offerAndAgreement("E", 30 * 60_000);
    const eHash = await honest("E: borrower acceptance", e.accept, [borrower]);
    const eLoan = await loanAt(eHash);
    const er = await api<Built>("/build/repay", {
      wallet: await plan(borrower),
      loan: eLoan,
    });
    const payout = find(
      er.cbor,
      "lender repayment",
      (o) => keyOf(o.address, lender.raw) && holds(o),
    );
    const change = find(
      er.cbor,
      "borrower change",
      (o) => keyOf(o.address, borrower.raw) && !o.datum,
    );
    await attack(
      "repay-lender-wrong-stake",
      ["T37"],
      "repay",
      "lender repayment sent to the lender's payment key with the borrower's stake key (output minimum ADA funded)",
      eLoan.loanRef,
      wrongStake(er.cbor, payout, change),
      borrower,
    );
    const latest = attacks.at(-1) as Attack;
    for (const x of retry) {
      x.supersededBy = latest.bodyHash;
      x.supersededReason =
        "Refused in phase 1 (3125, an output below its minimum ADA): the harness lengthened the payout address without funding the larger minimum. The validator had already failed it in evaluation (3010). Re-run on a fresh agreement with the output funded.";
    }
    await honest("E: full repayment", er, [borrower]);
  }
}

/** Value of a live output, from the relay's ledger state. */
async function liveValue(ref: string) {
  const [row] = await fetch(new URL("utxo_info", GATEWAY), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ _utxo_refs: [ref], _extended: true }),
  }).then(
    (r) =>
      r.json() as Promise<
        {
          value: string;
          is_spent: boolean;
          inline_datum: { bytes: string } | null;
          asset_list: {
            policy_id: string;
            asset_name: string;
            quantity: string;
          }[];
        }[]
      >,
  );
  if (!row || row.is_spent) throw new Error(`${ref} is not live.`);
  return row;
}
type Ref = {
  kind: "OutputReference";
  transaction_id: string;
  output_index: bigint;
};
function asRef(x: In): Ref {
  return {
    kind: "OutputReference",
    transaction_id: x.tx,
    output_index: BigInt(x.ix),
  };
}

/**
 * A plain 5-60 ADA output is the collateral of every script transaction.
 * When a role has none, one self-payment from its largest plain output
 * splits off 20 ADA; it is recorded as a control.
 */
async function ensureCollateral(key: Key) {
  const rows = await fetch(new URL("address_utxos", GATEWAY), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ _addresses: [key.address] }),
  }).then(
    (r) =>
      r.json() as Promise<
        (Row & {
          asset_list: {
            policy_id: string;
            asset_name: string;
            quantity: string;
          }[];
        })[]
      >,
  );
  const plain = rows.filter(
    (u) => !u.datum_hash && !u.inline_datum && !u.reference_script,
  );
  const fits = (u: Row) =>
    u.asset_list.length === 0 &&
    BigInt(u.value) >= 5_000_000n &&
    BigInt(u.value) <= 60_000_000n;
  if (plain.some(fits)) return;
  const source = plain.sort((a, b) =>
    Number(BigInt(b.value) - BigInt(a.value)),
  )[0];
  if (!source || BigInt(source.value) < 26_000_000n)
    throw new Error(
      `No output to split collateral from for ${role(key.hash)}.`,
    );
  const fee = 400_000n;
  const assets: Assets = new Map();
  for (const t of source.asset_list)
    addAsset(assets, t.policy_id, t.asset_name, BigInt(t.quantity));
  const rest = BigInt(source.value) - 20_000_000n - fee;
  const address = { b: key.raw };
  const body: Encodable = {
    m: [
      [
        { u: 0 },
        {
          a: [
            { a: [{ b: hexToBytes(source.tx_hash) }, { u: source.tx_index }] },
          ],
        },
      ],
      [
        { u: 1 },
        {
          a: [
            { a: [address, { u: 20_000_000n }] },
            {
              a: [
                address,
                nonEmpty(assets)
                  ? { a: [{ u: rest }, encodeAssets(assets)] }
                  : { u: rest },
              ],
            },
          ],
        },
      ],
      [{ u: 2 }, { u: fee }],
    ],
  };
  const cbor = bytesToHex(
    encodeCbor({ a: [body, { m: [] }, { t: true }, { t: null }] }),
  );
  await honest(
    `collateral output for ${role(key.hash)}`,
    { cbor, bodyHash: decodeTransaction(cbor).bodyHash },
    [key],
  );
}

function f2Id(): string {
  if (!record.f2LoanId) throw new Error("Unknown refinanced agreement.");
  return record.f2LoanId;
}
/** The agreement's live state, once the index shows an unspent output. */
async function loanById(loanId: string) {
  for (let attempt = 0; ; attempt++) {
    const found = await indexedLoan(loanId);
    if (
      found &&
      (await liveValue(found.loanRef).then(
        () => true,
        () => false,
      ))
    )
      return found;
    if (attempt >= 90)
      throw new Error(`Agreement ${loanId} has no live indexed state.`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}
async function indexedLoan(loanId: string) {
  const p = await api<{
    borrowing: {
      loanId: string;
      currentRef: string;
      version: string;
      status: string;
    }[];
  }>(`/wallet/${encodeURIComponent(borrower.address)}/positions`);
  const l = p.borrowing.find(
    (x) => x.loanId === loanId && x.status === "active",
  );
  if (!l) return null;
  return { loanRef: l.currentRef, loanId: l.loanId, version: l.version };
}
/**
 * T01's counterfeit: a plain payment to the vault with a copy of a live
 * agreement's datum, ADA and tokens, all but its LoanAuth. The ledger
 * accepts it (no script guards a payment); it can never be spent.
 */
async function counterfeitState(
  vault: Uint8Array,
  lovelace: bigint,
  datumHex: string,
  tokens: Assets,
) {
  const rows = await fetch(new URL("address_utxos", GATEWAY), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ _addresses: [borrower.address] }),
  }).then((r) => r.json() as Promise<Row[]>);
  const source = rows
    .filter(
      (u) =>
        !u.datum_hash &&
        !u.inline_datum &&
        !u.reference_script &&
        u.asset_list.length === 0 &&
        BigInt(u.value) >= lovelace + 3_000_000n &&
        BigInt(u.value) > 60_000_000n === false,
    )
    .sort((a, b) => Number(BigInt(b.value) - BigInt(a.value)))[0];
  if (!source) throw new Error("No borrower output to fund the counterfeit.");
  type Tok = { policy_id: string; asset_name: string; quantity: string };
  // Token outputs that cover the copied tokens; the rest returns as change.
  const need = new Map(
    [...tokens].flatMap(([p, m]) => [...m].map(([n, q]) => [p + n, q])),
  );
  const holding = rows.filter(
    (u) =>
      !u.datum_hash &&
      !u.inline_datum &&
      !u.reference_script &&
      u.asset_list.length > 0,
  );
  const picked: Row[] = [];
  const have = new Map<string, bigint>();
  for (const u of holding) {
    if ([...need].every(([k, q]) => (have.get(k) ?? 0n) >= q)) break;
    if (
      !(u.asset_list as Tok[]).some((t) => need.has(t.policy_id + t.asset_name))
    )
      continue;
    picked.push(u);
    for (const t of u.asset_list as Tok[])
      have.set(
        t.policy_id + t.asset_name,
        (have.get(t.policy_id + t.asset_name) ?? 0n) + BigInt(t.quantity),
      );
  }
  if (![...need].every(([k, q]) => (have.get(k) ?? 0n) >= q))
    throw new Error("The borrower does not hold the state's tokens.");
  const changeAssets: Assets = new Map();
  for (const u of picked)
    for (const t of u.asset_list as Tok[])
      addAsset(changeAssets, t.policy_id, t.asset_name, BigInt(t.quantity));
  for (const [p, m] of tokens)
    for (const [n, q] of m) addAsset(changeAssets, p, n, -q);
  const sources = [source, ...picked];
  const total = sources.reduce((t, u) => t + BigInt(u.value), 0n);
  const value = (coin: bigint, a: Assets): Encodable =>
    [...a.values()].some((m) => [...m.values()].some((q) => q !== 0n))
      ? { a: [{ u: coin }, encodeAssets(a)] }
      : { u: coin };
  const fee = 400_000n;
  const datum = hexToBytes(datumHex);
  const body: Encodable = {
    m: [
      [
        { u: 0 },
        {
          a: sortIns(
            sources.map((u) => ({ tx: u.tx_hash, ix: u.tx_index })),
          ).map((x) => ({ a: [{ b: hexToBytes(x.tx) }, { u: x.ix }] })),
        },
      ],
      [
        { u: 1 },
        {
          a: [
            {
              m: [
                [{ u: 0 }, { b: vault }],
                [{ u: 1 }, value(lovelace, tokens)],
                [
                  { u: 2 },
                  {
                    a: [
                      { u: 1 },
                      {
                        raw: Uint8Array.from([
                          0xd8,
                          0x18,
                          ...encodeCbor({ b: datum }),
                        ]),
                      },
                    ],
                  },
                ],
              ],
            },
            {
              a: [
                { b: borrower.raw },
                value(total - lovelace - fee, changeAssets),
              ],
            },
          ],
        },
      ],
      [{ u: 2 }, { u: fee }],
    ],
  };
  const cbor = bytesToHex(
    encodeCbor({ a: [body, { m: [] }, { t: true }, { t: null }] }),
  );
  const hash = await honest(
    "T01: counterfeit state (no LoanAuth) at the vault",
    { cbor, bodyHash: decodeTransaction(cbor).bodyHash },
    [borrower],
  );
  return `${hash}#0`;
}
/**
 * Settlement payouts reach a wallet as tagged (datum-bearing) outputs that
 * the builders do not fund from. Like the app's "move payouts" action, this
 * moves them into one plain output with the shared consolidation builder.
 */
async function consolidate(key: Key, step: string) {
  if (done(step)) return;
  const rows = await fetch(new URL("address_utxos", GATEWAY), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ _addresses: [key.address] }),
  }).then((r) => r.json() as Promise<Row[]>);
  if (!rows.some((r) => r.inline_datum)) return;
  type Tok = { policy_id: string; asset_name: string; quantity: string };
  const utxos: WalletUtxo[] = rows.map((r) => ({
    ref: { txHash: r.tx_hash, outputIndex: r.tx_index },
    output: {
      address: key.address,
      lovelace: r.value,
      assets: (r.asset_list as Tok[]).map((t) => ({
        unit: t.policy_id + t.asset_name,
        quantity: t.quantity,
      })),
      ...(r.inline_datum
        ? {
            datum: {
              kind: "inline" as const,
              cbor: (r.inline_datum as { bytes: string }).bytes,
            },
          }
        : {}),
      ...(r.reference_script ? { referenceScriptHash: "present" } : {}),
    },
  }));
  const p = await api<{
    tip: { slot: string };
    minFeeA: string;
    minFeeB: string;
    coinsPerUtxoByte: string;
    maxTxSize: number;
  }>("/protocol-parameters");
  const built = buildConsolidation({
    utxos,
    changeAddressHex: bytesToHex(key.raw),
    exclude: [],
    tipSlot: Number(p.tip.slot),
    params: {
      minFeeA: BigInt(p.minFeeA),
      minFeeB: BigInt(p.minFeeB),
      coinsPerUtxoByte: BigInt(p.coinsPerUtxoByte),
      maxTxSize: p.maxTxSize,
    },
  });
  await honest(
    step,
    { cbor: built.cbor, bodyHash: decodeTransaction(built.cbor).bodyHash },
    [key],
  );
}

/**
 * T33 on a lender sale: the borrower's consent left out of the required
 * signers (and the borrower does not sign), so only the validator can
 * refuse it. The sale itself is not submitted.
 */
async function consentAttack(loan: {
  loanRef: string;
  loanId: string;
  version: string;
}) {
  if (!buyer) throw new Error("SHIELD_BUYER_SEED is not set.");
  const sale = await api<Built>("/build/assign", {
    wallet: await plan(buyer),
    loan,
    position: { kind: "lender" },
    purchase: "50",
  });
  const ac = sale.cbor;
  const req = parse(ac).entry(14);
  const reqList = req?.kind === "tag" ? req.item : req;
  if (reqList?.kind !== "array") throw new Error("No required signers.");
  const kept = reqList.items.filter(
    (x) => !(x.kind === "bytes" && bytesToHex(x.value) === borrower.hash),
  );
  if (kept.length !== reqList.items.length - 1)
    throw new Error("The borrower is not a required signer.");
  const keptList = encodeCbor({
    a: kept.map((x) => ({ b: (x as { value: Uint8Array }).value })),
  });
  await attack(
    "assign-borrower-consent-missing",
    ["T33"],
    "assign",
    "the borrower's key removed from the required signers and its signature left off; buyer and seller sign",
    loan.loanRef,
    setBody(ac, 14, {
      raw:
        req?.kind === "tag"
          ? Uint8Array.from([...TAG_SET, ...keptList])
          : keptList,
    }),
    [buyer, lender],
  );
}

/**
 * T14 and T17 on an honest full repayment: an unbounded and a widened
 * validity window, and an open lender offer added as a second vault input.
 * Returns the honest body.
 */
async function repayAttacks(
  loan: { loanRef: string; loanId: string; version: string },
  xRef: string,
) {
  const repay = await api<Built>("/build/repay", {
    wallet: await plan(borrower),
    loan,
  });
  const rp = repay.cbor;
  checkIntegrity(rp);
  const change = changeOf(rp, borrower);
  const lower = Number(uintOf(parse(rp).entry(8)));
  await attack(
    "repay-unbounded-upper",
    ["T17"],
    "repay",
    "validity upper bound removed (unbounded)",
    loan.loanRef,
    setBody(rp, 3, null),
    borrower,
  );
  await attack(
    "repay-wide-window",
    ["T17"],
    "repay",
    "validity window widened to 600 s, still before maturity (the protocol allows 120 s)",
    loan.loanRef,
    setBody(rp, 3, { u: lower + 600 }),
    borrower,
  );
  const extra = refOf(xRef);
  const ins = inputsOf(rp);
  const before = sortIns(ins);
  const after = sortIns([...ins, extra]);
  const position = (x: In) => after.findIndex((y) => refText(y) === refText(x));
  const { list, map } = redeemersOf(rp);
  const stateRedeemer = list.find(
    (r) => r.tag === 0 && refText(before[r.index] as In) === loan.loanRef,
  );
  if (!stateRedeemer) throw new Error("No agreement spend redeemer.");
  const moved: Redeemer[] = list.map((r) =>
    r.tag === 0 ? { ...r, index: position(before[r.index] as In) } : r,
  );
  // The copy keeps the transaction within the per-transaction limits.
  const used = list.reduce(
    (t, r) => ({ mem: t.mem + r.mem, steps: t.steps + r.steps }),
    { mem: 0n, steps: 0n },
  );
  const copy: Redeemer = {
    ...stateRedeemer,
    index: position(extra),
    mem: [stateRedeemer.mem, 17_500_000n - used.mem].reduce((a, b) =>
      a < b ? a : b,
    ),
    steps: [stateRedeemer.steps, 10_000_000_000n - used.steps].reduce((a, b) =>
      a < b ? a : b,
    ),
  };
  const xv = await liveValue(xRef);
  let t14 = setRedeemers(setInputs(rp, [...ins, extra]), [...moved, copy], map);
  t14 = editValue(t14, change, (a) => {
    for (const t of xv.asset_list)
      addAsset(a, t.policy_id, t.asset_name, BigInt(t.quantity));
    return BigInt(xv.value);
  });
  await attack(
    "repay-unassigned-vault-input",
    ["T14"],
    "repay",
    "an open lender offer added as a second vault input under the agreement's repayment redeemer; its value goes to the borrower's change",
    loan.loanRef,
    toFee(t14, change, exFee(copy) + 60_000n),
    borrower,
  );
  return repay;
}

/**
 * T16, repayment side: a repayment whose upper bound is one slot after the
 * maturity tick, with a window under 120 s so only the maturity rule can
 * fail it. The builder never makes a window that ends after maturity, so the
 * body is built at least 125 s before it and both bounds are then moved.
 * Returns false when the agreement is already too close to maturity.
 */
async function repayAfterMaturityAttack(
  loan: { loanRef: string; loanId: string; version: string },
  maturity: bigint,
) {
  if (
    attacks.some(
      (a) => a.id === "repay-one-tick-after-maturity" && !a.supersededBy,
    )
  )
    return true;
  if ((await tipMs()) > Number(maturity) - 125_000) return false;
  await until(
    "130 s before maturity",
    async () => ((await tipMs()) >= Number(maturity) - 130_000 ? true : null),
    900_000,
  );
  const repay = await api<Built>("/build/repay", {
    wallet: await plan(borrower),
    loan,
  });
  await until(
    "105 s before maturity",
    async () => ((await tipMs()) >= Number(maturity) - 105_000 ? true : null),
    300_000,
  );
  const T = slotAt(maturity);
  await attack(
    "repay-one-tick-after-maturity",
    ["T16"],
    "repay",
    "validity interval moved to [maturity - 105 s, maturity + 1 slot]: a 106 s window whose upper bound is one slot after the maturity tick",
    loan.loanRef,
    setBody(setBody(repay.cbor, 8, { u: T - 105 }), 3, { u: T + 1 }),
    borrower,
  );
  return true;
}

/** T08, T09, T10, T36 on an honest acceptance body. */
async function acceptanceAttacks(acc: string, offerRef: string) {
  const state = find(acc, "agreement state", isState);
  const change = changeOf(acc, borrower);
  const principal = find(
    acc,
    "borrower principal",
    (o) => keyOf(o.address, borrower.raw) && holds(o) && !isState(o),
  );
  const [authPolicy = ""] = [...mintOf(acc).keys()];
  const fake = nativePolicy(borrower.hash, authPolicy);
  const [pPolicy, pName] = [unit.slice(0, 56), unit.slice(56)];
  const amount = BigInt(
    decodeTransaction(acc).outputs[principal]?.assets.find(
      (a) => a.unit === unit,
    )?.quantity ?? "0",
  );
  let t08 = editMint(acc, (m) => addAsset(m, fake.policy, pName, amount));
  t08 = editValue(t08, principal, (a) => {
    addAsset(a, pPolicy, pName, -amount);
    addAsset(a, fake.policy, pName, amount);
  });
  t08 = editValue(t08, change, (a) => addAsset(a, pPolicy, pName, amount));
  await attack(
    "accept-principal-wrong-policy",
    ["T08"],
    "accept",
    "the borrower's principal paid in a same-name token (tUSDM) under a borrower-controlled native policy; the real tUSDM goes to the borrower's change",
    offerRef,
    slack(addNativeScript(t08, fake.bytes), borrower),
    borrower,
  );
  await attack(
    "accept-reserve-underfunded",
    ["T09"],
    "accept",
    "the protection reserve locked in the state lowered by 1 tUSDM, moved to the borrower's change",
    offerRef,
    editValue(
      editValue(acc, state, (a) => addAsset(a, pPolicy, pName, -1n)),
      change,
      (a) => addAsset(a, pPolicy, pName, 1n),
    ),
    borrower,
  );
  await attack(
    "accept-duplicate-protector",
    ["T10"],
    "accept",
    "the state lists the same protector share twice",
    offerRef,
    slack(
      editDatum(acc, state, (v) => {
        const shares = v.protectors as unknown[];
        v.protectors = [...shares, shares[0]];
      }),
      borrower,
    ),
    borrower,
  );
  const junk = "6a756e6b";
  await attack(
    "accept-state-extra-token",
    ["T36"],
    "accept",
    "an arbitrary extra token, minted under a borrower-controlled native policy, locked in the agreement state",
    offerRef,
    slack(
      addNativeScript(
        editValue(
          editMint(acc, (m) => addAsset(m, fake.policy, junk, 1n)),
          state,
          (a) => addAsset(a, fake.policy, junk, 1n),
        ),
        fake.bytes,
      ),
      borrower,
    ),
    borrower,
  );
}

async function followup() {
  await loadLanguageViews();
  for (const key of [lender, borrower, protector]) await ensureCollateral(key);
  // SHIELD_CANCEL=offer:<ref>,protection:<ref> returns open outputs left by
  // an interrupted attempt to their owners (honest cancels, recorded).
  for (const item of (process.env.SHIELD_CANCEL ?? "")
    .split(",")
    .filter(Boolean)) {
    const [kind, target = ""] = item.split(/:(.*)/s);
    if ((kind !== "offer" && kind !== "protection") || !(await live(target)))
      continue;
    const owner = kind === "offer" ? lender : protector;
    const built = await api<Built>(`/build/${kind}-cancel`, {
      wallet: await plan(owner),
      target,
    });
    await honest(
      `cancel of an interrupted attempt's ${kind} ${target}`,
      built,
      [owner],
    );
  }

  /* F. Origination attacks (T02, T03, T04) on a 30-minute agreement. */
  let fHash = done("F: borrower acceptance");
  if (!fHash) {
    const f = await offerAndAgreement("F", 30 * 60_000);
    const acc = f.accept.cbor;
    checkIntegrity(acc);
    const offerRef = f.offer.ref as string;
    const state = find(acc, "agreement state", isState);
    const change = changeOf(acc, borrower);
    const mint = mintOf(acc);
    const [policy = "", names = new Map<string, bigint>()] = [...mint][0] ?? [];
    const [name = "", quantity = 0n] = [...names][0] ?? [];
    if (mint.size !== 1 || names.size !== 1 || quantity !== 1n)
      throw new Error("Unexpected acceptance mint.");
    const consumed = inputsOf(acc).map(refText);
    const spare = (await plan(borrower)).funding.find(
      (r) => !consumed.includes(r),
    );
    const walletInput = consumed.find(
      (r) => r !== offerRef && r !== f.commitment.ref,
    );
    if (!spare || !walletInput)
      throw new Error("No spare or consumed borrower output.");

    const fake = nativePolicy(borrower.hash, policy);
    let t02 = editMint(acc, (m) => addAsset(m, fake.policy, name, 1n));
    t02 = editValue(t02, state, (a) => {
      addAsset(a, policy, name, -1n);
      addAsset(a, fake.policy, name, 1n);
    });
    t02 = editValue(t02, change, (a) => addAsset(a, policy, name, 1n));
    await attack(
      "accept-wrong-policy-auth",
      ["T02"],
      "accept",
      "agreement state carries a same-name token minted under a borrower-controlled native policy; the protocol LoanAuth goes to the borrower's change",
      offerRef,
      slack(addNativeScript(t02, fake.bytes), borrower),
      borrower,
    );
    await attack(
      "accept-auth-minted-twice",
      ["T03"],
      "accept",
      "LoanAuth minted with quantity 2; the second token goes to the borrower's change",
      offerRef,
      slack(
        editValue(
          editMint(acc, (m) => addAsset(m, policy, name, 1n)),
          change,
          (a) => addAsset(a, policy, name, 1n),
        ),
        borrower,
      ),
      borrower,
    );
    const unrelated = agreementId(asRef(refOf(spare)));
    await attack(
      "accept-unrelated-name-minted",
      ["T03"],
      "accept",
      "an unrelated token name minted under the protocol policy beside the LoanAuth; it goes to the borrower's change",
      offerRef,
      slack(
        editValue(
          editMint(acc, (m) => addAsset(m, policy, unrelated, 1n)),
          change,
          (a) => addAsset(a, policy, unrelated, 1n),
        ),
        borrower,
      ),
      borrower,
    );
    const { list, map } = redeemersOf(acc);
    const mintRedeemer = list.find((r) => r.tag === 1);
    if (!mintRedeemer) throw new Error("No mint redeemer.");
    const reseed = (seed: In) => {
      const auth = decodeRedeemer("mint", mintRedeemer.data) as unknown as {
        actions: { offer_ref: Ref }[];
      };
      const action = auth.actions[0];
      if (!action) throw new Error("No authorization action.");
      action.offer_ref = { ...action.offer_ref, ...asRef(seed) };
      const data = hexToBytes(encodeAbi("mint", auth as never));
      return list.map((r) => (r === mintRedeemer ? { ...r, data } : r));
    };
    await attack(
      "accept-mint-unconsumed-seed",
      ["T04"],
      "accept",
      "the mint redeemer names an unconsumed borrower output as the origin seed (script data hash recomputed)",
      offerRef,
      slack(setRedeemers(acc, reseed(refOf(spare)), map), borrower),
      borrower,
    );
    const seed = refOf(walletInput);
    const seedId = agreementId(asRef(seed));
    let t04 = setRedeemers(acc, reseed(seed), map);
    t04 = editMint(t04, (m) => {
      addAsset(m, policy, name, -1n);
      addAsset(m, policy, seedId, 1n);
    });
    t04 = editValue(t04, state, (a) => {
      addAsset(a, policy, name, -1n);
      addAsset(a, policy, seedId, 1n);
    });
    t04 = editDatum(t04, state, (v) => {
      v.id = seedId;
      v.origin_offer_ref = { ...(v.origin_offer_ref as Ref), ...asRef(seed) };
    });
    await attack(
      "accept-mint-non-offer-seed",
      ["T04"],
      "accept",
      "LoanAuth name, state id, origin reference and mint redeemer all derived from a consumed borrower wallet output instead of the offer",
      offerRef,
      slack(t04, borrower),
      borrower,
    );
    fHash = await honest("F: borrower acceptance", f.accept, [borrower]);
  }

  /* Refinance attacks (T31) on agreement F. */
  let refinanceHash = done("F: refinance");
  if (!refinanceHash) {
    const loan = await loanAt(fHash);
    // The new principal must cover the old debt (105).
    const r = await offerAndCommitment("F refinance", 30 * 60_000, "110");
    const built = await api<Built>("/build/refinance", {
      wallet: await plan(borrower),
      loan,
      acceptance: r.acceptance,
    });
    const rc = built.cbor;
    const change = changeOf(rc, borrower);
    const mint = mintOf(rc);
    const [policy = "", names = new Map<string, bigint>()] = [...mint][0] ?? [];
    const old = loan.loanId;
    const fresh = [...names.keys()].find((n) => n !== old);
    if (
      mint.size !== 1 ||
      names.get(old) !== -1n ||
      !fresh ||
      names.get(fresh) !== 1n
    )
      throw new Error("Unexpected refinance mint.");
    const successor = find(
      rc,
      "successor state",
      (o) => isState(o) && o.assets.some((a) => a.unit === policy + fresh),
    );
    await attack(
      "refinance-old-auth-kept",
      ["T31"],
      "refinance",
      "the old LoanAuth is not burned; it goes to the borrower's change",
      loan.loanRef,
      slack(
        editValue(
          editMint(rc, (m) => addAsset(m, policy, old, 1n)),
          change,
          (a) => addAsset(a, policy, old, 1n),
        ),
        borrower,
      ),
      borrower,
    );
    const consumed = inputsOf(rc).map(refText);
    const spare = (await plan(borrower)).funding.find(
      (x) => !consumed.includes(x),
    );
    if (!spare) throw new Error("No spare borrower output.");
    const renamed = agreementId(asRef(refOf(spare)));
    await attack(
      "refinance-new-auth-renamed",
      ["T31"],
      "refinance",
      "the successor's new LoanAuth minted and locked under another name than the id derived from the new offer",
      loan.loanRef,
      slack(
        editValue(
          editMint(rc, (m) => {
            addAsset(m, policy, fresh, -1n);
            addAsset(m, policy, renamed, 1n);
          }),
          successor,
          (a) => {
            addAsset(a, policy, fresh, -1n);
            addAsset(a, policy, renamed, 1n);
          },
        ),
        borrower,
      ),
      borrower,
    );
    await attack(
      "refinance-successor-collateral-taken",
      ["T30"],
      "refinance",
      "1 ADA of the collateral carried into the successor moved to the borrower's change",
      loan.loanRef,
      shift(rc, successor, change, 1_000_000n),
      borrower,
    );
    const oldPayout = outputs(rc).find(
      (o) => keyOf(o.address, lender.raw) && holds(o),
    );
    if (oldPayout)
      await attack(
        "refinance-old-debt-short",
        ["T30"],
        "refinance",
        "the old lender's repayment lowered by 1 tUSDM, moved to the borrower's change",
        loan.loanRef,
        editValue(
          editValue(rc, oldPayout.i, (a) =>
            addAsset(a, unit.slice(0, 56), unit.slice(56), -1n),
          ),
          change,
          (a) => addAsset(a, unit.slice(0, 56), unit.slice(56), 1n),
        ),
        borrower,
      );
    await attack(
      "refinance-claims-other-loan",
      ["T32"],
      "refinance",
      "the successor's refinance_from names another agreement id than the retired loan",
      loan.loanRef,
      slack(
        editDatum(rc, successor, (v) => {
          v.refinance_from = { kind: "Some", value: renamed };
        }),
        borrower,
      ),
      borrower,
    );
    refinanceHash = await honest("F: refinance", built, [borrower]);
  }

  /* F2: T01 and the lender sale (T33-T35) on the refinanced agreement. */
  if (
    !done("F2: full repayment") &&
    !done("F2: matured claim by the new lender")
  ) {
    const loanId =
      (await loanAt(refinanceHash).catch(() => null))?.loanId ?? f2Id();
    record.f2LoanId = loanId;
    if (!done("F2: lender position assigned")) {
      const loan = await loanById(loanId);
      /* T01: a counterfeit state (the agreement's datum and ADA, no
         LoanAuth) spent with the partial-repayment redeemer. */
      const buildPartial = async () =>
        (
          await api<Built>("/build/partial", {
            wallet: await plan(borrower),
            loan,
            payment: "10",
          })
        ).cbor;
      const real = await liveValue(loan.loanRef);
      if (!record.counterfeitStateRef) {
        // Making the counterfeit spends borrower outputs, so the partial
        // body used for the attack is built after it.
        const probe = await buildPartial();
        const vaultBytes = field(
          outputItem(parse(probe), find(probe, "successor state", isState)),
          0,
        );
        if (vaultBytes?.kind !== "bytes" || !real.inline_datum)
          throw new Error("No vault address or datum.");
        const copied: Assets = new Map();
        for (const t of real.asset_list)
          if (t.asset_name !== loan.loanId)
            addAsset(copied, t.policy_id, t.asset_name, BigInt(t.quantity));
        record.counterfeitStateRef = await counterfeitState(
          vaultBytes.value,
          BigInt(real.value),
          real.inline_datum.bytes,
          copied,
        );
      }
      const fakeRef = record.counterfeitStateRef;
      const pc = await buildPartial();
      checkIntegrity(pc);
      const successor = find(pc, "successor state", isState);
      const ins = inputsOf(pc);
      const swap = (x: In) =>
        refText(x) === loan.loanRef ? refOf(fakeRef) : x;
      const before = sortIns(ins);
      const after = sortIns(ins.map(swap));
      const { list, map } = redeemersOf(pc);
      const moved = list.map((r) =>
        r.tag === 0
          ? {
              ...r,
              index: after.findIndex(
                (y) => refText(y) === refText(swap(before[r.index] as In)),
              ),
            }
          : r,
      );
      let t01 = setRedeemers(setInputs(pc, ins.map(swap)), moved, map);
      t01 = editValue(t01, successor, (a) => {
        for (const t of real.asset_list)
          if (t.asset_name === loan.loanId)
            addAsset(a, t.policy_id, t.asset_name, -BigInt(t.quantity));
        if ([...a.values()].some((m) => [...m.values()].some((q) => q < 0n)))
          throw new Error("The successor does not carry the LoanAuth.");
      });
      await attack(
        "partial-spends-counterfeit-state",
        ["T01"],
        "partial",
        "a counterfeit state at the vault (the agreement's datum, ADA and tokens, but no LoanAuth) spent in place of the real state with the partial-repayment redeemer",
        fakeRef,
        slack(t01, borrower),
        borrower,
      );

      /* T33-T35: the lender position sold to a fourth key. */
      if (!buyer) throw new Error("SHIELD_BUYER_SEED is not set.");
      const sale = await api<Built>("/build/assign", {
        wallet: await plan(buyer),
        loan,
        position: { kind: "lender" },
        purchase: "50",
      });
      const ac = sale.cbor;
      const parties = [buyer, lender, borrower];
      const assigned = find(ac, "successor state", isState);
      const buyerChange = changeOf(ac, buyer);
      const sellerPayment = outputs(ac).find(
        (o) => keyOf(o.address, lender.raw) && holds(o),
      );
      if (!sellerPayment) throw new Error("No seller payment.");
      await attack(
        "assign-seller-paid-less",
        ["T35"],
        "assign",
        "the seller's sale payment lowered by 1 tUSDM, kept in the buyer's change (all three parties sign)",
        loan.loanRef,
        editValue(
          editValue(ac, sellerPayment.i, (a) =>
            addAsset(a, unit.slice(0, 56), unit.slice(56), -1n),
          ),
          buyerChange,
          (a) => addAsset(a, unit.slice(0, 56), unit.slice(56), 1n),
        ),
        parties,
      );
      await attack(
        "assign-unrelated-reserve-changed",
        ["T34"],
        "assign",
        "the successor lowers the protector's remaining reserve by 1, a term the lender sale must not touch (all three parties sign)",
        loan.loanRef,
        slack(
          editDatum(ac, assigned, (v) => {
            const shares = v.protectors as { remaining_reserve: bigint }[];
            const first = shares[0];
            if (!first) throw new Error("No protector share.");
            first.remaining_reserve -= 1n;
          }),
          buyer,
        ),
        parties,
      );
      await attack(
        "assign-maturity-extended",
        ["T34"],
        "assign",
        "the successor moves maturity one day later during the lender sale (all three parties sign)",
        loan.loanRef,
        slack(
          editDatum(ac, assigned, (v) => {
            v.maturity_ms = (v.maturity_ms as bigint) + 86_400_000n;
          }),
          buyer,
        ),
        parties,
      );
      await honest("F2: lender position assigned", sale, parties);
    }
    // F2 matured while an earlier attempt stopped, so its new lender (the
    // buyer) settles it with the matured claim; the repayment attacks run
    // on agreement H.
    if (!buyer) throw new Error("SHIELD_BUYER_SEED is not set.");
    const loan = await loanById(loanId);
    const maturity = BigInt(
      (await api<{ loan: { maturityMs: string } }>(`/loans/${loan.loanId}`))
        .loan.maturityMs,
    );
    await until(
      "F2 maturity",
      async () => ((await tipMs()) >= Number(maturity) + 1_000 ? true : null),
      2_400_000,
    );
    await ensureCollateral(buyer);
    const claim = await api<Built>("/build/claim", {
      wallet: await plan(buyer),
      loan,
    });
    await honest("F2: matured claim by the new lender", claim, [buyer]);
  }

  /* G. Maturity boundary (T16, T17) on a 6-minute agreement. */
  if (!done("G: default claim")) {
    let gHash = done("G: borrower acceptance");
    if (!gHash) {
      const g = await offerAndAgreement("G", 6 * 60_000);
      await acceptanceAttacks(g.accept.cbor, g.offer.ref as string);
      gHash = await honest("G: borrower acceptance", g.accept, [borrower]);
    }
    const loan = await loanAt(gHash);
    const maturity = BigInt(
      (await api<{ loan: { maturityMs: string } }>(`/loans/${loan.loanId}`))
        .loan.maturityMs,
    );
    const T = slotAt(maturity);
    await repayAfterMaturityAttack(loan, maturity);
    await until(
      "maturity",
      async () => ((await tipMs()) >= Number(maturity) + 1_000 ? true : null),
      900_000,
    );
    const claim = await api<Built>("/build/claim", {
      wallet: await plan(lender),
      loan,
    });
    const cc = claim.cbor;
    await attack(
      "claim-one-tick-before-maturity",
      ["T16"],
      "claim",
      "validity lower bound set to the slot before the maturity tick (window 110 s)",
      loan.loanRef,
      setBody(setBody(cc, 8, { u: T - 1 }), 3, { u: T - 1 + 110 }),
      lender,
    );
    await attack(
      "claim-unbounded-lower",
      ["T17"],
      "claim",
      "validity lower bound removed (unbounded)",
      loan.loanRef,
      setBody(cc, 8, null),
      lender,
    );
    // The valid control starts exactly at the first slot at or after
    // maturity; if the ledger refuses it (for example a budget changed), the
    // builder's own claim is the control.
    const atT = setBody(setBody(cc, 8, { u: T }), 3, { u: T + 110 });
    try {
      await honest(
        "G: default claim",
        { cbor: atT, bodyHash: decodeTransaction(atT).bodyHash },
        [lender],
      );
      boundary = {
        lowerSlot: T,
        maturityMs: maturity.toString(),
        accepted: true,
      };
    } catch (error) {
      boundary = {
        lowerSlot: T,
        maturityMs: maturity.toString(),
        accepted: false,
        reason: String(error).slice(0, 200),
      };
      await honest("G: default claim", claim, [lender]);
    }
  }

  /* H. T33 on a lender sale of a fresh agreement, then an honest repayment. */
  if (!done("H: full repayment")) {
    let hHash = done("H: borrower acceptance");
    if (!hHash) {
      const h = await offerAndAgreement("H", 30 * 60_000);
      hHash = await honest("H: borrower acceptance", h.accept, [borrower]);
    }
    const loan = await loanAt(hHash);
    await consentAttack(loan);
    await consolidate(borrower, "H: borrower payouts moved to a plain output");
    // An open lender offer is the unassigned vault input of T14; a resumed
    // run reuses the one an earlier attempt created.
    const xOpen = done("X: lender offer");
    const xRef = xOpen
      ? `${xOpen}#0`
      : ((await lenderOffer("X", 60 * 60_000)).offer.ref as string);
    const repay = await repayAttacks(loan, xRef);
    await honest("H: full repayment", repay, [borrower]);
    const cancel = await api<Built>("/build/offer-cancel", {
      wallet: await plan(lender),
      target: xRef,
    });
    await honest("X: lender offer cancel", cancel, [lender]);
  }

  /* I. T16 repayment side, when G was too close to maturity for it; the
     lender then claims I at maturity. */
  if (
    !attacks.some((x) => x.id === "repay-one-tick-after-maturity") &&
    !done("I: default claim")
  ) {
    let iHash = done("I: borrower acceptance");
    if (!iHash) {
      const g = await offerAndAgreement("I", 6 * 60_000);
      iHash = await honest("I: borrower acceptance", g.accept, [borrower]);
    }
    const loan = await loanAt(iHash);
    const maturity = BigInt(
      (await api<{ loan: { maturityMs: string } }>(`/loans/${loan.loanId}`))
        .loan.maturityMs,
    );
    if (!(await repayAfterMaturityAttack(loan, maturity)))
      throw new Error("Agreement I is too close to maturity.");
    await until(
      "I maturity",
      async () => ((await tipMs()) >= Number(maturity) + 1_000 ? true : null),
      900_000,
    );
    const claim = await api<Built>("/build/claim", {
      wallet: await plan(lender),
      loan,
    });
    await honest("I: default claim", claim, [lender]);
  }
}

/**
 * Offline check of the follow-up edits on confirmed main-suite bodies: the
 * builder's script data hash must be reproduced, and every edited body must
 * decode. Nothing is signed or submitted.
 */
async function probe() {
  await loadLanguageViews();
  const run = JSON.parse(
    readFileSync("evidence/stages/37/ledger-adversarial.json", "utf8"),
  ) as { controls: { step: string; txHash: string }[] };
  const body = async (step: string) => {
    const hash = run.controls.find((c) => c.step === step)?.txHash;
    const [row] = await fetch(new URL("tx_cbor", GATEWAY), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ _tx_hashes: [hash] }),
    }).then((r) => r.json() as Promise<{ cbor: string }[]>);
    if (!row) throw new Error(`No body for ${step}.`);
    return row.cbor;
  };
  const big = (_: string, v: unknown) =>
    typeof v === "bigint" ? v.toString() : v;
  const show = (label: string, cbor: string) => {
    const t = decodeTransaction(cbor);
    console.log(
      `probe ${label}: ${cbor.length / 2} bytes, mint ${JSON.stringify(t.mint, big)}, inputs ${inputsOf(cbor).length}, validity ${JSON.stringify([parse(cbor).entry(8) && uintOf(parse(cbor).entry(8)), parse(cbor).entry(3) && uintOf(parse(cbor).entry(3))], big)}`,
    );
  };
  const acc = await body("A: borrower acceptance");
  checkIntegrity(acc);
  console.log("probe acceptance script data hash reproduced");
  const mint = mintOf(acc);
  const [policy = "", names = new Map<string, bigint>()] = [...mint][0] ?? [];
  const [name = ""] = [...names][0] ?? [];
  const state = find(acc, "agreement state", isState);
  const change = changeOf(acc, borrower);
  const fake = nativePolicy(borrower.hash, policy);
  let t02 = editMint(acc, (m) => addAsset(m, fake.policy, name, 1n));
  t02 = editValue(t02, state, (a) => {
    addAsset(a, policy, name, -1n);
    addAsset(a, fake.policy, name, 1n);
  });
  t02 = addNativeScript(
    editValue(t02, change, (a) => addAsset(a, policy, name, 1n)),
    fake.bytes,
  );
  show("T02", t02);
  console.log(
    `probe T02 state assets ${JSON.stringify(decodeTransaction(t02).outputs[state]?.assets, big)}`,
  );
  show(
    "T03",
    editValue(
      editMint(acc, (m) => addAsset(m, policy, name, 1n)),
      change,
      (a) => addAsset(a, policy, name, 1n),
    ),
  );
  const { list, map } = redeemersOf(acc);
  const mintRedeemer = list.find((r) => r.tag === 1);
  if (!mintRedeemer) throw new Error("No mint redeemer.");
  const auth = decodeRedeemer("mint", mintRedeemer.data) as unknown as {
    actions: { offer_ref: Ref }[];
  };
  console.log(`probe mint redeemer ${JSON.stringify(auth, big)}`);
  const same = setRedeemers(acc, list, map);
  console.log(
    `probe unchanged redeemers keep the hash: ${bytesToHex((parse(same).entry(11) as { value: Uint8Array }).value) === bytesToHex((parse(acc).entry(11) as { value: Uint8Array }).value)}`,
  );
  const t04 = editDatum(acc, state, (v) => {
    v.id = "00".repeat(32);
  });
  show("T04 datum", t04);
  const rp = await body("C: full repayment");
  checkIntegrity(rp);
  console.log("probe repayment script data hash reproduced");
  show("T17 unbounded", setBody(rp, 3, null));
  const ins = inputsOf(rp);
  const extra = { tx: "ff".repeat(32), ix: 0 };
  const after = sortIns([...ins, extra]);
  const rr = redeemersOf(rp);
  const moved = rr.list.map((r) =>
    r.tag === 0
      ? {
          ...r,
          index: after.findIndex(
            (y) => refText(y) === refText(sortIns(ins)[r.index] as In),
          ),
        }
      : r,
  );
  const t14 = setRedeemers(setInputs(rp, [...ins, extra]), moved, rr.map);
  show("T14", t14);
  console.log(
    `probe T14 redeemers ${JSON.stringify(
      redeemersOf(t14).list.map((r) => [r.tag, r.index]),
      big,
    )} from ${JSON.stringify(
      rr.list.map((r) => [r.tag, r.index]),
      big,
    )}`,
  );
}

/* ---------------- Settlement suite (T15, T18) ---------------- */

type CaseError = { code: number; message: string; data: string } | null;
type CaseRecord = {
  case: string;
  signer: string;
  bodyHash: string;
  tipMs: string;
  maturityMs: string;
  phase1Unsigned: { accepted: boolean; error: CaseError };
  signedEvaluation: { accepted: boolean; error: CaseError };
  phase2Signed: { accepted: boolean; error: CaseError };
};

/**
 * One case of scripts/ledger-rejection.ts against the live agreement. The
 * child gets the lender and borrower seeds by environment only; its record
 * (public hashes, references and errors) is appended to a JSON-lines file
 * next to the run record and converted into an attack entry here.
 */
async function rejectionCase(
  id: string,
  tests: string[],
  kind: "early-claim" | "late-repay" | "wrong-role-claim",
  action: string,
  mutation: (c: CaseRecord) => string,
  loan: LoanRef,
) {
  if (
    attacks.some(
      (a) => a.id === id && a.verdict === "rejected-phase-2" && !a.supersededBy,
    )
  )
    return;
  const log = `${(out as string).replace(/\.json$/, "")}.cases.jsonl`;
  const lines = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .split("\n")
          .filter((l) => l.trim())
      : [];
  const before = lines().length;
  const child = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "scripts/ledger-rejection.ts",
      kind,
      loan.loanRef,
      loan.loanId,
      log,
    ],
    {
      env: {
        ...process.env,
        SHIELD_LENDER_SEED: process.env.SHIELD_TEST_WALLET_SEED,
        SHIELD_BORROWER_SEED: process.env.SHIELD_BORROWER_SEED,
      },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const after = lines();
  if (after.length <= before)
    throw new Error(
      `${id}: the ${kind} case wrote no record (exit ${child.status}): ${(child.stderr ?? "").slice(-800)}`,
    );
  const c = JSON.parse(after.at(-1) as string) as CaseRecord;
  const failed = [
    ...(c.signedEvaluation.error?.data ?? "").matchAll(
      /"validator":(\{[^}]*\})/g,
    ),
  ].map(
    (m) => JSON.parse(m[1] as string) as { purpose: string; index: number },
  );
  const stillLive = await live(loan.loanRef);
  const ev = c.signedEvaluation.error;
  const sub = c.phase2Signed;
  const entry: Attack = {
    id,
    tests,
    action,
    mutation: mutation(c),
    target: loan.loanRef,
    signer: role(c.signer),
    bodyHash: c.bodyHash,
    evaluation: {
      code: ev?.code ?? null,
      failed,
      message: (ev?.message ?? "evaluation succeeded").slice(0, 160),
    },
    submit: {
      accepted: sub.accepted,
      code: sub.error?.code ?? null,
      message: (sub.error?.message ?? "accepted").slice(0, 160),
    },
    targetStillLive: stillLive,
    verdict:
      !sub.accepted &&
      sub.error?.code === 3136 &&
      ev?.code === 3010 &&
      stillLive
        ? "rejected-phase-2"
        : "UNEXPECTED",
  };
  attacks.push(entry);
  if (!phase1 && c.phase1Unsigned.error)
    phase1 = {
      action: `${action} (attack body, unsigned)`,
      code: c.phase1Unsigned.error.code,
      message: c.phase1Unsigned.error.message.slice(0, 160),
    };
  save();
  console.log(
    `${entry.verdict} ${id} [${tests.join(",")}] eval=${entry.evaluation.code} ${JSON.stringify(failed)} submit=${entry.submit.code}`,
  );
  if (sub.accepted)
    throw new Error(`${id}: the ledger ACCEPTED a malicious transaction.`);
}

async function settlement() {
  for (const key of [lender, borrower, protector]) await ensureCollateral(key);
  let jHash = done("J: borrower acceptance");
  if (!jHash) {
    const j = await offerAndAgreement("J", 10 * 60_000);
    jHash = await honest("J: borrower acceptance", j.accept, [borrower]);
  }
  record.settlementLoan ??= await loanAt(jHash);
  const loan = record.settlementLoan;
  save();
  const maturity = BigInt(
    (await api<{ loan: { maturityMs: string } }>(`/loans/${loan.loanId}`)).loan
      .maturityMs,
  );
  const ahead = (c: CaseRecord) =>
    Math.round((Number(c.maturityMs) - Number(c.tipMs)) / 1000);
  const after = (c: CaseRecord) =>
    Math.round((Number(c.tipMs) - Number(c.maturityMs)) / 1000);

  if (!attacks.some((a) => a.id === "claim-before-maturity")) {
    if ((await tipMs()) + 150_000 >= Number(maturity))
      throw new Error("Agreement J is too close to maturity for T15.");
    await rejectionCase(
      "claim-before-maturity",
      ["T15"],
      "early-claim",
      "claim",
      (c) =>
        `the lender's default claim with a real validity window from the current slot, ${ahead(c)} s before the maturity tick; signed by the lender`,
      loan,
    );
  }
  await until(
    "J maturity",
    async () => ((await tipMs()) >= Number(maturity) + 1_000 ? true : null),
    1_200_000,
  );
  await rejectionCase(
    "repay-after-maturity",
    ["T15"],
    "late-repay",
    "repay",
    (c) =>
      `the borrower's full repayment with a real validity window ${after(c)} s after the maturity tick; signed by the borrower`,
    loan,
  );
  await rejectionCase(
    "claim-by-borrower",
    ["T18"],
    "wrong-role-claim",
    "claim",
    () =>
      "a matured default claim funded, listed and signed by the borrower instead of the lender",
    loan,
  );
  if (!done("J: default claim")) {
    const claim = await api<Built>("/build/claim", {
      wallet: await plan(lender),
      loan,
    });
    await honest("J: default claim", claim, [lender]);
  }
}
