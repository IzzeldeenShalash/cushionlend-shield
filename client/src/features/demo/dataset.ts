/**
 * Demo mode dataset. A deterministic, internally consistent fake Preprod
 * index that answers the client's read API locally, so every screen has
 * content for a walkthrough: closed and active agreements, partial
 * repayments, defaults, refinances, position sales, open offers and
 * commitments, secondary-market listings, analytics and a credit record.
 *
 * Every agreement view carries the exact ABI encoding of its own fields as
 * `datumCbor`, so the pages that decode the datum agree with the view.
 * Nothing here signs, builds or submits; writes answer DEMO_READ_ONLY.
 */
import { encodeAddress, hexToBytes, readAbi } from "@cushionlend/shared/xray";
import preprod from "../../../../deployments/preprod.json";
import type {
  Analytics,
  Coverage,
  Credit,
  ExplorerTx,
  Outcome,
  RoleHistory,
} from "../analytics/model";
import type { LoanDetail, LoanView } from "../loans/model";
import type { OfferView, ProtectionView } from "../market/model";
import type { Listing } from "../positions/model";
import type { LoanRequest } from "../requests/board";

/** The demo wallet's payment key hash (56 hex chars): the "logged in" user. */
export const DEMO_KEY =
  "d3e05b7a19c4e8f2306d9a41bc57e2083f6d14a9c7b3e5d2068f1ac4";

/* ------------------------------------------------------------- constants */

const UNIT = preprod.native.principalUnit;
const POLICY_ID = UNIT.slice(0, 56);
const ASSET_NAME = UNIT.slice(56);
/** The served deployment: SHA-256 of deployments/preprod.json. */
const DEPLOYMENT_ID =
  "8f9e8e0fed3ad821e0758fd4b66a4073108f6be1bb0f469acd88eb209c20e20b";
/** Preprod slot zero in POSIX ms; one slot per second. */
const SLOT0 = 1_655_683_200_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Average Preprod block interval. */
const BLOCK_MS = 20_000;
const TIP_HEIGHT = 5_540_000;
/** Refundable ADA the borrower locks with the agreement state. */
const STATE_DEPOSIT = 3_000_000n;
const OFFER_DEPOSIT = "3000000";
/** Age of the deployment: the index covers everything since. */
const DEPLOYED_DAYS_AGO = 305;

const READ_ONLY = "Demo mode is read-only: transactions are disabled.";

/* ------------------------------------------------------------ randomness */

/** 32-bit string hash (xmur3), the seed for labelled values. */
function seedOf(text: string): number {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Seeded PRNG (mulberry32) in [0, 1). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic lowercase hex of `bytes` bytes for a label. */
function hexOf(label: string, bytes: number): string {
  const r = prng(seedOf(label));
  let out = "";
  for (let i = 0; i < bytes; i++)
    out += Math.floor(r() * 256)
      .toString(16)
      .padStart(2, "0");
  return out;
}

const txOf = (label: string) => hexOf(`tx:${label}`, 32);

/* -------------------------------------------------------------- datum ABI */

/** Plutus data, encoded the way the ledger datums are (indefinite lists). */
type Pd = { c: number; f: Pd[] } | { i: bigint } | { b: string } | { l: Pd[] };

function head(major: number, n: bigint): string {
  const m = major << 5;
  const hex = (v: number) => v.toString(16).padStart(2, "0");
  if (n < 24n) return hex(m | Number(n));
  const size = n < 0x100n ? 1 : n < 0x10000n ? 2 : n < 0x100000000n ? 4 : 8;
  const ai = size === 1 ? 24 : size === 2 ? 25 : size === 4 ? 26 : 27;
  return hex(m | ai) + n.toString(16).padStart(size * 2, "0");
}

function cbor(d: Pd): string {
  if ("i" in d) {
    if (d.i < 0n) throw new RangeError("Negative datum integer.");
    return head(0, d.i);
  }
  if ("b" in d) return head(2, BigInt(d.b.length / 2)) + d.b;
  if ("l" in d)
    return d.l.length === 0 ? "80" : `9f${d.l.map(cbor).join("")}ff`;
  const tag = head(6, BigInt(121 + d.c));
  return d.f.length === 0 ? `${tag}80` : `${tag}9f${d.f.map(cbor).join("")}ff`;
}

const I = (v: bigint): Pd => ({ i: v });
const B = (hex: string): Pd => ({ b: hex });
const C = (c: number, ...f: Pd[]): Pd => ({ c, f });

/** shield/types/Owner with an enterprise payout address of the same key. */
const owner = (key: string): Pd => C(0, B(key), C(0, C(0, B(key)), C(1)));

/* ------------------------------------------------------------- the model */

type Share = {
  key: string;
  reserve: bigint;
  premium: bigint;
  remaining: bigint;
};

type Ev = {
  eventId: string;
  action: string;
  kind: string;
  lane: "native";
  loanId: string | null;
  txHash: string;
  blockHeight: number;
  blockHash: string;
  slot: string;
  inputRef: string | null;
  outputRef: string | null;
  priorVersion: string | null;
  newVersion: string | null;
  flows: Record<string, string>;
};
type Stamped = { ev: Ev; at: number; seq: number };

type Step =
  | { kind: "partial"; at: number; pay: number }
  | { kind: "assignLender"; at: number; to: string; price: number }
  | {
      kind: "assignProtector";
      at: number;
      index: number;
      to: string;
      price: number;
    }
  | { kind: "flag"; at: number }
  | { kind: "repay"; at: number }
  | { kind: "default"; at: number }
  | { kind: "refinance"; at: number; into: Spec };

type Spec = {
  tag: string;
  borrower: string;
  lender: string;
  principal: number;
  /** Interest as a percentage of principal. */
  rate: number;
  /** Collateral in whole ADA. */
  ada: number;
  start: number;
  days: number;
  protectors?: { key: string; reserve: number; premium: number }[];
  steps?: Step[];
};

type LoanRecord = {
  view: LoanView;
  transitions: Ev[];
  successor: string | null;
  outcome: Outcome;
  partials: number;
  assignments: number;
  createdTx: string;
  createdSlot: string;
  closedTx: string | null;
  closedSlot: string | null;
  /** Current holders, for credit and positions. */
  originOffer: OfferView;
};

type Data = {
  now: number;
  tipSlot: number;
  coverageStartHeight: number;
  keys: string[];
  loans: Map<string, LoanRecord>;
  loanOrder: string[];
  offers: OfferView[];
  spentOffers: Map<string, OfferView>;
  protections: ProtectionView[];
  listings: Listing[];
  events: Stamped[];
  byTx: Map<string, Stamped[]>;
  analytics: Omit<Analytics, "coverage">;
};

const addressOf = (key: string) => encodeAddress(hexToBytes(`60${key}`));

/** The demo wallet's Preprod enterprise address. */
export const DEMO_ADDRESS = addressOf(DEMO_KEY);

let cache: Data | null = null;

function data(): Data {
  if (!cache) cache = build();
  return cache;
}

/* ---------------------------------------------------------------- builder */

function build(): Data {
  const NOW = Date.now();
  const rand = prng(0x5eed_d3e0);
  const slotOf = (ms: number) => Math.floor((ms - SLOT0) / 1000);
  const align = (ms: number) => SLOT0 + slotOf(ms) * 1000;
  const heightOf = (ms: number) =>
    TIP_HEIGHT - Math.floor((NOW - ms) / BLOCK_MS);
  const ago = (days: number, hours = 0) =>
    align(NOW - days * DAY - hours * HOUR);
  const between = (a: number, b: number) => a + rand() * (b - a);
  const K = Array.from({ length: 26 }, (_, i) => hexOf(`party:${i}`, 28));
  const k = (i: number) => K[i % K.length] as string;
  const D = DEMO_KEY;

  const events: Stamped[] = [];
  let seq = 0;
  const emit = (
    at: number,
    txHash: string,
    e: Omit<
      Ev,
      "eventId" | "txHash" | "blockHeight" | "blockHash" | "slot" | "lane"
    >,
  ): Ev => {
    const height = heightOf(at);
    const ref = e.inputRef ?? e.outputRef ?? `${txHash}#0`;
    const ev: Ev = {
      eventId: `${txHash}:${e.action}:${ref}`,
      txHash,
      blockHeight: height,
      blockHash: hexOf(`block:${height}`, 32),
      slot: String(slotOf(at)),
      lane: "native",
      ...e,
    };
    events.push({ ev, at, seq: seq++ });
    return ev;
  };

  const loans = new Map<string, LoanRecord>();
  const loanOrder: string[] = [];
  const spentOffers = new Map<string, OfferView>();

  /** Run one agreement through its life; returns its ID. */
  const run = (
    spec: Spec,
    from: { id: string; tx: string } | null = null,
  ): string => {
    const id = hexOf(`loan:${spec.tag}`, 32);
    const start = align(spec.start);
    const principal = BigInt(spec.principal);
    const interest = BigInt(Math.round((spec.principal * spec.rate) / 100));
    const initial = principal + interest;
    const collateral0 = BigInt(Math.round(spec.ada)) * 1_000_000n;
    const maturity = start + spec.days * DAY;
    const shares: Share[] = (spec.protectors ?? []).map((p) => ({
      key: p.key,
      reserve: BigInt(p.reserve),
      premium: BigInt(p.premium),
      remaining: BigInt(p.reserve),
    }));
    const termsHash = hexOf(`terms:${spec.tag}`, 32);

    // The lending offer it came from, and the protection commitments.
    const offerAt = align(start - between(0.3, 3) * DAY);
    const offerTx = txOf(`offer:${spec.tag}`);
    const offerRef = `${offerTx}#0`;
    const totalReserve = shares.reduce((n, s) => n + s.reserve, 0n);
    const totalPremium = shares.reduce((n, s) => n + s.premium, 0n);
    const originOffer: OfferView = {
      ref: offerRef,
      lane: "native",
      lender: spec.lender,
      termsHash,
      asset: UNIT,
      principal: principal.toString(),
      interest: interest.toString(),
      collateralLovelace: collateral0.toString(),
      depositLovelace: OFFER_DEPOSIT,
      durationMs: String(spec.days * DAY),
      expiryMs: String(offerAt + 7 * DAY),
      minProtection: "0",
      maxProtection: (totalReserve > 0n
        ? totalReserve + principal / 10n
        : 0n
      ).toString(),
      maxPremium: (totalPremium > 0n ? totalPremium + 10n : 0n).toString(),
      allowedBorrower: null,
      createdSlot: String(slotOf(offerAt)),
      status: "spent",
    };
    spentOffers.set(offerRef, originOffer);
    emit(offerAt, offerTx, {
      action: "offer-posted",
      kind: "LendingOffer",
      loanId: null,
      inputRef: null,
      outputRef: offerRef,
      priorVersion: null,
      newVersion: null,
      flows: {},
    });
    const commitRefs = shares.map((_share, i) => {
      const tx = txOf(`commit:${spec.tag}:${i}`);
      emit(align(start - between(0.05, 0.28) * DAY), tx, {
        action: "protection-posted",
        kind: "ProtectionOffer",
        loanId: null,
        inputRef: null,
        outputRef: `${tx}#0`,
        priorVersion: null,
        newVersion: null,
        flows: {},
      });
      return `${tx}#0`;
    });

    // Acceptance (or the refinance transaction that created it).
    const acceptTx = from ? from.tx : txOf(`accept:${spec.tag}`);
    emit(start, acceptTx, {
      action: "offer-spent",
      kind: "LendingOffer",
      loanId: null,
      inputRef: offerRef,
      outputRef: null,
      priorVersion: null,
      newVersion: null,
      flows: {},
    });
    for (const ref of commitRefs)
      emit(start, acceptTx, {
        action: "protection-spent",
        kind: "ProtectionOffer",
        loanId: null,
        inputRef: ref,
        outputRef: null,
        priorVersion: null,
        newVersion: null,
        flows: {},
      });
    const transitions: Ev[] = [];
    // Index of the agreement output in the acceptance transaction.
    const created = emit(start, acceptTx, {
      action: "agreement-created",
      kind: "Agreement",
      loanId: id,
      inputRef: null,
      outputRef: `${acceptTx}#${from ? 1 : 0}`,
      priorVersion: null,
      newVersion: "0",
      flows: {},
    });
    transitions.push(created);

    const st = {
      version: 0n,
      debt: initial,
      collateral: collateral0,
      lender: spec.lender,
      ref: created.outputRef as string,
      lastTx: acceptTx,
      lastAt: start,
    };
    let outcome: Outcome = "active";
    let partials = 0;
    let assignments = 0;
    let closedTx: string | null = null;
    let closedAt: number | null = null;
    let successor: string | null = null;

    const steps = [...(spec.steps ?? [])].sort((a, b) => a.at - b.at);
    steps.forEach((step, n) => {
      const at = align(step.at);
      const tx = txOf(`${step.kind}:${spec.tag}:${n}`);
      const update = (flows: Record<string, string>, dd = 0n, dc = 0n) => {
        const prior = st.version;
        st.version += 1n;
        const ev = emit(at, tx, {
          action: "agreement-updated",
          kind: "Agreement",
          loanId: id,
          inputRef: st.ref,
          outputRef: `${tx}#0`,
          priorVersion: prior.toString(),
          newVersion: st.version.toString(),
          flows: {
            ...flows,
            debtDelta: dd.toString(),
            collateralDelta: dc.toString(),
          },
        });
        transitions.push(ev);
        st.ref = `${tx}#0`;
        st.lastTx = tx;
        st.lastAt = at;
      };
      const close = (flows: Record<string, string>, closeTx = tx) => {
        const ev = emit(at, closeTx, {
          action: "agreement-closed",
          kind: "Agreement",
          loanId: id,
          inputRef: st.ref,
          outputRef: null,
          priorVersion: st.version.toString(),
          newVersion: null,
          flows,
        });
        transitions.push(ev);
        st.lastTx = closeTx;
        st.lastAt = at;
        closedTx = closeTx;
        closedAt = at;
      };
      const reserves = () => shares.reduce((s, p) => s + p.remaining, 0n);
      switch (step.kind) {
        case "partial": {
          const pay = BigInt(step.pay);
          const debt = st.debt - pay;
          const coll = (collateral0 * debt + initial - 1n) / initial;
          let released = 0n;
          for (const s of shares) {
            const next = (s.reserve * debt) / initial;
            released += s.remaining - next;
            s.remaining = next;
          }
          const freed = st.collateral - coll;
          st.debt = debt;
          st.collateral = coll;
          partials++;
          update(
            {
              updateAction: "PartialTag",
              "tokens:Repayment": pay.toString(),
              "lovelace:Repayment": "1500000",
              "lovelace:Collateral": freed.toString(),
              ...(released > 0n
                ? { "tokens:Reserve": released.toString() }
                : {}),
            },
            -pay,
            -freed,
          );
          break;
        }
        case "assignLender":
          st.lender = step.to;
          assignments++;
          update({
            updateAction: "AssignLenderTag",
            "tokens:Purchase": String(step.price),
            "lovelace:Purchase": "1500000",
          });
          break;
        case "assignProtector": {
          const share = shares[step.index];
          if (share) share.key = step.to;
          assignments++;
          update({
            updateAction: "AssignProtectorTag",
            "tokens:Purchase": String(step.price),
            "lovelace:Purchase": "1500000",
          });
          break;
        }
        case "flag":
          update({ updateAction: "unknown" });
          break;
        case "repay": {
          outcome = "repaid";
          const r = reserves();
          close({
            closeAction: "RepayTag",
            "tokens:Repayment": st.debt.toString(),
            "lovelace:Repayment": "1500000",
            "lovelace:Collateral": st.collateral.toString(),
            ...(r > 0n ? { "tokens:Reserve": r.toString() } : {}),
            "lovelace:StateDeposit": STATE_DEPOSIT.toString(),
          });
          break;
        }
        case "default": {
          outcome = "defaulted";
          const r = reserves();
          const paid = r < st.debt ? r : st.debt;
          close({
            closeAction: "DefaultTag",
            "lovelace:DefaultProceeds": st.collateral.toString(),
            ...(paid > 0n ? { "tokens:DefaultProceeds": paid.toString() } : {}),
            ...(r > paid ? { "tokens:Reserve": (r - paid).toString() } : {}),
            "lovelace:StateDeposit": STATE_DEPOSIT.toString(),
          });
          break;
        }
        case "refinance": {
          outcome = "refinanced";
          const r = reserves();
          close({
            closeAction: "RefinanceTag",
            "tokens:Repayment": st.debt.toString(),
            "lovelace:Repayment": "1500000",
            ...(r > 0n ? { "tokens:Reserve": r.toString() } : {}),
            "lovelace:StateDeposit": STATE_DEPOSIT.toString(),
          });
          successor = run({ ...step.into, start: at }, { id, tx });
          break;
        }
      }
    });

    // The last state's exact datum.
    const datum = C(
      2,
      C(
        0,
        I(1n),
        B(id),
        I(st.version),
        C(0, B(offerTx), I(0n)),
        B(termsHash),
        C(0, B(POLICY_ID), B(ASSET_NAME)),
        I(principal),
        I(interest),
        I(st.debt),
        I(collateral0),
        I(st.collateral),
        owner(st.lender),
        owner(spec.borrower),
        {
          l: shares.map((s) =>
            C(0, owner(s.key), I(s.reserve), I(s.remaining), I(s.premium)),
          ),
        },
        { l: [C(0, owner(spec.borrower), I(STATE_DEPOSIT), I(0n))] },
        I(BigInt(start)),
        I(BigInt(maturity)),
        from ? C(0, B(from.id)) : C(1),
        C(0),
      ),
    );
    const view: LoanView = {
      loanId: id,
      lane: "native",
      status: outcome === "active" ? "active" : "closed",
      currentRef: st.ref,
      version: st.version.toString(),
      borrower: spec.borrower,
      lender: st.lender,
      protectors: shares.map((s) => ({
        protector: s.key,
        originalReserve: s.reserve.toString(),
        remainingReserve: s.remaining.toString(),
        premiumPaid: s.premium.toString(),
      })),
      principalAsset: UNIT,
      originalPrincipal: principal.toString(),
      originalInterest: interest.toString(),
      remainingDebt: st.debt.toString(),
      remainingCollateralLovelace: st.collateral.toString(),
      startedAtMs: String(start),
      maturityMs: String(maturity),
      confirmedSlot: String(slotOf(st.lastAt)),
      lastTx: st.lastTx,
      datumCbor: cbor(datum),
      refinanceFrom: from ? from.id : null,
    };
    loans.set(id, {
      view,
      transitions,
      successor,
      outcome,
      partials,
      assignments,
      createdTx: acceptTx,
      createdSlot: String(slotOf(start)),
      closedTx,
      closedSlot: closedAt === null ? null : String(slotOf(closedAt)),
      originOffer,
    });
    loanOrder.push(id);
    return id;
  };

  /* ---- The demo wallet as borrower ---- */
  const on = (spec: { start: number }, days: number) => spec.start + days * DAY;
  const specs: Spec[] = [];
  const add = (s: Spec) => {
    specs.push(s);
    return s;
  };
  const b1 = add({
    tag: "b1",
    borrower: D,
    lender: k(0),
    principal: 2000,
    rate: 3.5,
    ada: 4800,
    start: ago(290),
    days: 30,
  });
  b1.steps = [{ kind: "repay", at: on(b1, 27) }];
  const b2 = add({
    tag: "b2",
    borrower: D,
    lender: k(1),
    principal: 5000,
    rate: 5,
    ada: 12_500,
    start: ago(240),
    days: 45,
    protectors: [{ key: k(2), reserve: 1000, premium: 45 }],
  });
  b2.steps = [
    { kind: "partial", at: on(b2, 20), pay: 1500 },
    { kind: "repay", at: on(b2, 40) },
  ];
  const b10 = add({
    tag: "b10",
    borrower: D,
    lender: k(4),
    principal: 800,
    rate: 6,
    ada: 2100,
    start: ago(205),
    days: 21,
  });
  b10.steps = [{ kind: "default", at: on(b10, 23) }];
  const b3 = add({
    tag: "b3",
    borrower: D,
    lender: k(3),
    principal: 3500,
    rate: 4,
    ada: 8200,
    start: ago(181),
    days: 30,
  });
  b3.steps = [{ kind: "repay", at: on(b3, 29) }];
  const b4 = add({
    tag: "b4",
    borrower: D,
    lender: k(5),
    principal: 8000,
    rate: 6.5,
    ada: 19_500,
    start: ago(130),
    days: 60,
    protectors: [
      { key: k(6), reserve: 1500, premium: 70 },
      { key: k(7), reserve: 1000, premium: 48 },
    ],
  });
  const b4n: Spec = {
    tag: "b4n",
    borrower: D,
    lender: k(8),
    principal: 6520,
    rate: 4.5,
    ada: 15_600,
    start: 0,
    days: 60,
  };
  b4.steps = [
    { kind: "partial", at: on(b4, 18), pay: 2000 },
    { kind: "refinance", at: on(b4, 55), into: b4n },
  ];
  b4n.steps = [{ kind: "repay", at: on(b4, 55 + 50) }];
  const b5 = add({
    tag: "b5",
    borrower: D,
    lender: k(9),
    principal: 1200,
    rate: 2.5,
    ada: 3000,
    start: ago(95),
    days: 30,
  });
  b5.steps = [{ kind: "repay", at: on(b5, 12) }];
  const b6 = add({
    tag: "b6",
    borrower: D,
    lender: k(10),
    principal: 12_000,
    rate: 7,
    ada: 29_000,
    start: ago(40),
    days: 60,
    protectors: [
      { key: k(11), reserve: 2500, premium: 110 },
      { key: k(12), reserve: 1500, premium: 70 },
    ],
  });
  b6.steps = [
    { kind: "partial", at: on(b6, 10), pay: 3000 },
    { kind: "partial", at: on(b6, 34), pay: 2500 },
  ];
  add({
    tag: "b7",
    borrower: D,
    lender: k(13),
    principal: 6500,
    rate: 4.2,
    ada: 15_800,
    start: ago(2, 3),
    days: 30,
    protectors: [
      { key: k(14), reserve: 1300, premium: 58 },
      { key: k(15), reserve: 700, premium: 32 },
    ],
  });
  // Matures in about 18 hours: a maturity reminder.
  add({
    tag: "b8",
    borrower: D,
    lender: k(16),
    principal: 2500,
    rate: 3,
    ada: 6100,
    start: align(NOW - 30 * DAY + 18 * HOUR),
    days: 30,
  });
  const b9 = add({
    tag: "b9",
    borrower: D,
    lender: k(17),
    principal: 4000,
    rate: 5,
    ada: 9800,
    start: ago(40),
    days: 45,
  });
  b9.steps = [
    {
      kind: "refinance",
      at: on(b9, 30),
      into: {
        tag: "b9n",
        borrower: D,
        lender: k(18),
        principal: 4200,
        rate: 4,
        ada: 10_000,
        start: 0,
        days: 45,
        protectors: [{ key: k(19), reserve: 800, premium: 35 }],
      },
    },
  ];

  /* ---- The demo wallet as lender ---- */
  const l1 = add({
    tag: "l1",
    borrower: k(20),
    lender: D,
    principal: 4000,
    rate: 4,
    ada: 9600,
    start: ago(262),
    days: 30,
  });
  l1.steps = [{ kind: "repay", at: on(l1, 26) }];
  const l2 = add({
    tag: "l2",
    borrower: k(21),
    lender: D,
    principal: 7500,
    rate: 6,
    ada: 18_000,
    start: ago(150),
    days: 30,
    protectors: [
      { key: k(22), reserve: 1500, premium: 75 },
      { key: k(23), reserve: 1200, premium: 60 },
    ],
  });
  l2.steps = [{ kind: "default", at: on(l2, 32) }];
  const l3 = add({
    tag: "l3",
    borrower: k(24),
    lender: D,
    principal: 10_000,
    rate: 5.5,
    ada: 24_500,
    start: ago(112),
    days: 45,
  });
  l3.steps = [
    { kind: "partial", at: on(l3, 15), pay: 3000 },
    { kind: "partial", at: on(l3, 30), pay: 4000 },
    { kind: "repay", at: on(l3, 44) },
  ];
  add({
    tag: "l4",
    borrower: k(25),
    lender: D,
    principal: 15_000,
    rate: 6,
    ada: 36_000,
    start: ago(12),
    days: 60,
    protectors: [{ key: k(0), reserve: 3000, premium: 130 }],
  });
  const l5 = add({
    tag: "l5",
    borrower: k(1),
    lender: k(3),
    principal: 9000,
    rate: 5,
    ada: 21_500,
    start: ago(35),
    days: 60,
  });
  l5.steps = [{ kind: "assignLender", at: on(l5, 26), to: D, price: 9150 }];
  add({
    tag: "l6",
    borrower: k(5),
    lender: D,
    principal: 3000,
    rate: 3.8,
    ada: 7400,
    start: ago(43),
    days: 45,
  });
  const l7 = add({
    tag: "l7",
    borrower: k(7),
    lender: D,
    principal: 5500,
    rate: 5,
    ada: 13_000,
    start: ago(85),
    days: 60,
  });
  const l7n: Spec = {
    tag: "l7n",
    borrower: k(7),
    lender: k(9),
    principal: 5775,
    rate: 4,
    ada: 14_000,
    start: 0,
    days: 60,
  };
  l7.steps = [{ kind: "refinance", at: on(l7, 40), into: l7n }];
  l7n.steps = [{ kind: "repay", at: on(l7, 40 + 38) }];
  add({
    tag: "l8",
    borrower: k(11),
    lender: D,
    principal: 1000,
    rate: 2,
    ada: 2500,
    start: ago(0, 6),
    days: 14,
  });

  /* ---- The demo wallet as protector ---- */
  const p1 = add({
    tag: "p1",
    borrower: k(12),
    lender: k(13),
    principal: 6000,
    rate: 5,
    ada: 14_500,
    start: ago(200),
    days: 30,
    protectors: [{ key: D, reserve: 1200, premium: 60 }],
  });
  p1.steps = [{ kind: "repay", at: on(p1, 28) }];
  const p2 = add({
    tag: "p2",
    borrower: k(14),
    lender: k(15),
    principal: 9000,
    rate: 6,
    ada: 21_000,
    start: ago(120),
    days: 30,
    protectors: [
      { key: D, reserve: 1800, premium: 90 },
      { key: k(16), reserve: 1000, premium: 50 },
    ],
  });
  p2.steps = [{ kind: "default", at: on(p2, 34) }];
  const p3 = add({
    tag: "p3",
    borrower: k(17),
    lender: k(18),
    principal: 4500,
    rate: 4.5,
    ada: 10_800,
    start: ago(76),
    days: 45,
    protectors: [{ key: D, reserve: 900, premium: 40 }],
  });
  p3.steps = [
    { kind: "partial", at: on(p3, 20), pay: 2000 },
    { kind: "repay", at: on(p3, 41) },
  ];
  add({
    tag: "p4",
    borrower: k(19),
    lender: k(20),
    principal: 20_000,
    rate: 6.5,
    ada: 48_000,
    start: ago(15),
    days: 45,
    protectors: [
      { key: D, reserve: 4000, premium: 180 },
      { key: k(21), reserve: 2000, premium: 90 },
    ],
  });
  add({
    tag: "p5",
    borrower: k(22),
    lender: k(23),
    principal: 3000,
    rate: 3.2,
    ada: 7300,
    start: ago(0, 5),
    days: 30,
    protectors: [
      { key: k(24), reserve: 400, premium: 18 },
      { key: D, reserve: 600, premium: 26 },
    ],
  });
  const p6 = add({
    tag: "p6",
    borrower: k(25),
    lender: k(2),
    principal: 7000,
    rate: 5,
    ada: 17_000,
    start: ago(20),
    days: 60,
    protectors: [{ key: k(4), reserve: 1400, premium: 63 }],
  });
  p6.steps = [
    { kind: "assignProtector", at: on(p6, 16), index: 0, to: D, price: 1380 },
  ];

  /* ---- Other counterparties (fixed: listings refer to these) ---- */
  add({
    tag: "o1",
    borrower: k(6),
    lender: k(8),
    principal: 11_000,
    rate: 5,
    ada: 26_500,
    start: ago(18),
    days: 60,
    protectors: [
      { key: k(10), reserve: 2200, premium: 95 },
      { key: k(12), reserve: 1000, premium: 45 },
    ],
  });
  add({
    tag: "o2",
    borrower: k(9),
    lender: k(24),
    principal: 2500,
    rate: 3,
    ada: 6000,
    start: ago(8),
    days: 30,
  });
  const o3 = add({
    tag: "o3",
    borrower: k(15),
    lender: k(16),
    principal: 6000,
    rate: 4.5,
    ada: 14_500,
    start: ago(25),
    days: 45,
  });
  o3.steps = [{ kind: "partial", at: on(o3, 10), pay: 1500 }];
  const o4 = add({
    tag: "o4",
    borrower: k(18),
    lender: k(21),
    principal: 14_000,
    rate: 6,
    ada: 33_000,
    start: ago(30),
    days: 60,
    protectors: [{ key: k(3), reserve: 3000, premium: 140 }],
  });
  // An unclassified update: the 30-day window's flagged transaction.
  o4.steps = [{ kind: "flag", at: on(o4, 22) }];
  // A recent default: the 30-day window's high-risk transaction.
  const o5 = add({
    tag: "o5",
    borrower: k(13),
    lender: k(19),
    principal: 3200,
    rate: 5,
    ada: 7800,
    start: ago(40),
    days: 30,
    protectors: [{ key: k(20), reserve: 600, premium: 28 }],
  });
  o5.steps = [{ kind: "default", at: on(o5, 33) }];

  /* ---- Other counterparties (generated) ---- */
  for (let i = 0; i < 12; i++) {
    const b = 1 + Math.floor(rand() * 25);
    const l = (b + 1 + Math.floor(rand() * 24)) % 26;
    const days = [14, 30, 30, 45, 60, 90][Math.floor(rand() * 6)] ?? 30;
    const start = ago(between(3, 295));
    const principal = Math.round((500 + rand() ** 2 * 24_500) / 50) * 50;
    const rate = Math.round(between(2, 8) * 10) / 10;
    const ada = Math.round(principal * between(2.1, 2.9));
    const protectors =
      rand() < 0.5
        ? Array.from({ length: rand() < 0.5 ? 1 : 2 }, (_, j) => {
            const reserve =
              Math.round((principal * between(0.08, 0.2)) / 10) * 10;
            return {
              key: k(l + 3 + j * 5),
              reserve,
              premium: Math.max(1, Math.round(reserve * between(0.04, 0.07))),
            };
          })
        : [];
    const spec = add({
      tag: `x${i}`,
      borrower: k(b),
      lender: k(l),
      principal,
      rate,
      ada,
      start,
      days,
      protectors,
    });
    const maturity = start + days * DAY;
    const r = rand();
    const steps: Step[] = [];
    const life = (f: number) => start + f * days * DAY;
    // Two unclassified updates: the window's flagged transactions.
    if (i === 2 || i === 7) steps.push({ kind: "flag", at: life(0.2) });
    if (maturity + 5 * DAY < NOW) {
      if (r < 0.12)
        steps.push({ kind: "default", at: maturity + between(1, 4) * DAY });
      else if (r < 0.35) {
        steps.push({
          kind: "partial",
          at: life(0.4),
          pay: Math.round(principal * between(0.2, 0.4)),
        });
        steps.push({ kind: "repay", at: life(between(0.6, 0.95)) });
      } else steps.push({ kind: "repay", at: life(between(0.3, 0.98)) });
    } else if (r < 0.3 && life(0.4) < NOW - HOUR)
      steps.push({
        kind: "partial",
        at: life(0.4),
        pay: Math.round(principal * between(0.15, 0.3)),
      });
    spec.steps = steps.filter((s) => s.at < NOW - 10 * 60_000);
  }

  // Run the agreements oldest first, as the chain saw them.
  for (const s of [...specs].sort((a, b) => a.start - b.start)) run(s);

  /* ---- Open lending offers ---- */
  const offers: OfferView[] = [];
  const offer = (
    tag: string,
    o: {
      lender: string;
      principal: number;
      rate: number;
      ada: number;
      days: number;
      created: number;
      expiresIn: number;
      minProtection?: number;
      maxProtection?: number;
      maxPremium?: number;
      allowedBorrower?: string;
    },
  ) => {
    const tx = txOf(`open-offer:${tag}`);
    const created = align(o.created);
    const view: OfferView = {
      ref: `${tx}#0`,
      lane: "native",
      lender: o.lender,
      termsHash: hexOf(`terms:open:${tag}`, 32),
      asset: UNIT,
      principal: String(o.principal),
      interest: String(Math.round((o.principal * o.rate) / 100)),
      collateralLovelace: String(o.ada * 1_000_000),
      depositLovelace: OFFER_DEPOSIT,
      durationMs: String(o.days * DAY),
      expiryMs: String(align(NOW + o.expiresIn)),
      minProtection: String(o.minProtection ?? 0),
      maxProtection: String(o.maxProtection ?? 0),
      maxPremium: String(o.maxPremium ?? 0),
      allowedBorrower: o.allowedBorrower ?? null,
      createdSlot: String(slotOf(created)),
      status: "open",
    };
    emit(created, tx, {
      action: "offer-posted",
      kind: "LendingOffer",
      loanId: null,
      inputRef: null,
      outputRef: view.ref,
      priorVersion: null,
      newVersion: null,
      flows: {},
    });
    offers.push(view);
    return view;
  };
  const uo1 = offer("u1", {
    lender: D,
    principal: 5000,
    rate: 5,
    ada: 12_000,
    days: 30,
    created: ago(2, 4),
    expiresIn: 5 * DAY,
    minProtection: 500,
    maxProtection: 1500,
    maxPremium: 75,
  });
  const uo2 = offer("u2", {
    lender: D,
    principal: 2000,
    rate: 3.5,
    ada: 4900,
    days: 14,
    created: ago(0, 20),
    expiresIn: 3 * DAY,
    maxProtection: 400,
    maxPremium: 20,
  });
  // Expired but still open: the owner can cancel it and recover the deposit.
  offer("u3", {
    lender: D,
    principal: 1500,
    rate: 3,
    ada: 3700,
    days: 21,
    created: ago(12),
    expiresIn: -2 * DAY,
  });
  const others = [
    [7, 25_000, 6.5, 60_000, 90, 1, 9, 0, 6000, 300],
    [11, 1000, 2, 2500, 14, 0.2, 2, 0, 0, 0],
    [14, 7500, 4.8, 18_000, 45, 3, 6, 0, 2000, 95],
    [19, 3000, 3.2, 7300, 30, 1.5, 4, 300, 900, 45],
    [2, 12_000, 6, 29_000, 60, 4, 10, 0, 3000, 140],
    [22, 600, 1.8, 1500, 7, 0.1, 1, 0, 0, 0],
    [5, 4500, 4, 10_900, 30, 2.5, 7, 0, 1200, 55],
    [16, 18_000, 7.2, 43_000, 90, 5, 12, 2000, 5000, 240],
    [9, 2200, 2.9, 5400, 21, 0.6, 3, 0, 500, 25],
    [23, 9500, 5.1, 23_000, 45, 6, 8, 0, 2500, 110],
  ] as const;
  const otherOffers = others.map(
    ([who, principal, rate, ada, days, age, expires, min, max, prem], i) =>
      offer(`o${i}`, {
        lender: k(who),
        principal,
        rate,
        ada,
        days,
        created: ago(age),
        expiresIn: expires * DAY,
        minProtection: min,
        maxProtection: max,
        maxPremium: prem,
        // One private offer, made for the demo wallet.
        ...(i === 8 ? { allowedBorrower: D } : {}),
      }),
  );

  /* ---- Open protection commitments ---- */
  const protections: ProtectionView[] = [];
  const commit = (
    tag: string,
    o: OfferView,
    protector: string,
    reserve: number,
    premium: number,
    ageHours: number,
  ) => {
    const tx = txOf(`open-commit:${tag}`);
    const created = align(NOW - ageHours * HOUR);
    const view: ProtectionView = {
      ref: `${tx}#0`,
      lane: "native",
      offerRef: o.ref,
      termsHash: o.termsHash,
      protector,
      reserve: String(reserve),
      premium: String(premium),
      expiryMs: o.expiryMs,
      depositLovelace: "2500000",
      createdSlot: String(slotOf(created)),
      status: "open",
    };
    emit(created, tx, {
      action: "protection-posted",
      kind: "ProtectionOffer",
      loanId: null,
      inputRef: null,
      outputRef: view.ref,
      priorVersion: null,
      newVersion: null,
      flows: {},
    });
    protections.push(view);
  };
  // Waiting on the demo wallet's own offers.
  commit("u1a", uo1, k(10), 600, 30, 40);
  commit("u1b", uo1, k(14), 500, 24, 22);
  commit("u1c", uo1, k(22), 400, 20, 3);
  commit("u2a", uo2, k(12), 300, 14, 9);
  // The demo wallet's commitments on other lenders' offers.
  const oo = (i: number) => otherOffers[i] as OfferView;
  commit("d1", oo(0), D, 1000, 45, 18);
  commit("d2", oo(4), D, 750, 36, 50);
  // Other protectors.
  commit("x1", oo(0), k(3), 2000, 90, 20);
  commit("x2", oo(2), k(8), 1200, 55, 60);
  commit("x3", oo(7), k(17), 2500, 115, 100);
  commit("x4", oo(9), k(21), 900, 40, 30);

  /* ---- Background market activity: offers posted then cancelled ---- */
  for (let d = DEPLOYED_DAYS_AGO - 2; d >= 0; d--) {
    const progress = (DEPLOYED_DAYS_AGO - d) / DEPLOYED_DAYS_AGO;
    const weekday = new Date(NOW - d * DAY).getUTCDay();
    const weekend = weekday === 0 || weekday === 6 ? 0.65 : 1;
    const lambda = (1 + 8.5 * progress ** 1.6) * weekend * between(0.6, 1.4);
    const cycles = Math.max(0, Math.round(lambda));
    for (let c = 0; c < cycles; c++) {
      const posted = align(NOW - (d + rand()) * DAY);
      const cancelled = align(posted + between(0.1, 6) * DAY);
      if (cancelled >= NOW - 5 * 60_000) continue;
      const lend = rand() < 0.6;
      const tag = `bg:${d}:${c}`;
      const post = txOf(`${tag}:post`);
      const ref = `${post}#0`;
      emit(posted, post, {
        action: lend ? "offer-posted" : "protection-posted",
        kind: lend ? "LendingOffer" : "ProtectionOffer",
        loanId: null,
        inputRef: null,
        outputRef: ref,
        priorVersion: null,
        newVersion: null,
        flows: {},
      });
      emit(cancelled, txOf(`${tag}:cancel`), {
        action: lend ? "offer-spent" : "protection-spent",
        kind: lend ? "LendingOffer" : "ProtectionOffer",
        loanId: null,
        inputRef: ref,
        outputRef: null,
        priorVersion: null,
        newVersion: null,
        flows: {},
      });
    }
  }

  events.sort((a, b) => a.at - b.at || a.seq - b.seq);
  const byTx = new Map<string, Stamped[]>();
  for (const s of events) {
    const list = byTx.get(s.ev.txHash);
    if (list) list.push(s);
    else byTx.set(s.ev.txHash, [s]);
  }

  /* ---- Secondary-market listings ---- */
  const loanByTag = (tag: string) => {
    const rec = loans.get(hexOf(`loan:${tag}`, 32));
    if (!rec) throw new Error(`demo: no agreement ${tag}`);
    return rec.view;
  };
  const listings: Listing[] = [];
  const list = (
    tag: string,
    loanTag: string,
    o: {
      role: "lender" | "protector";
      index?: number;
      seller: string;
      price: number;
      createdAgo: number;
      expiresIn?: number;
      status?: Listing["status"];
      validity?: Listing["validity"];
      stateVersion?: string;
      currentRef?: string;
    },
  ) => {
    const loan = loanByTag(loanTag);
    const created = NOW - o.createdAgo;
    const end = Math.min(
      NOW + (o.expiresIn ?? 7 * DAY),
      Number(loan.maturityMs),
    );
    listings.push({
      listingId: hexOf(`listing:${tag}`, 32),
      loanId: loan.loanId,
      stateVersion: o.stateVersion ?? loan.version,
      currentRef: o.currentRef ?? loan.currentRef,
      role: o.role,
      index: o.role === "protector" ? (o.index ?? 0) : null,
      seller: o.seller,
      sellerAddress: addressOf(o.seller),
      asset: UNIT,
      price: String(o.price),
      expiresAtMs: String(end),
      createdAt: new Date(created).toISOString(),
      status: o.status ?? "listed",
      validity: o.validity ?? "valid",
      verified: true,
      holdsFunds: false,
    });
  };
  const createdRef = (tag: string) => `${txOf(`accept:${tag}`)}#0`;
  list("l4", "l4", {
    role: "lender",
    seller: D,
    price: 15_300,
    createdAgo: 3 * DAY,
  });
  list("p4", "p4", {
    role: "protector",
    index: 0,
    seller: D,
    price: 3950,
    createdAgo: 26 * HOUR,
    expiresIn: 5 * DAY,
  });
  list("o1l", "o1", {
    role: "lender",
    seller: k(8),
    price: 11_250,
    createdAgo: 6 * DAY,
    expiresIn: 4 * DAY,
  });
  list("o1p", "o1", {
    role: "protector",
    index: 1,
    seller: k(12),
    price: 980,
    createdAgo: 2 * DAY,
  });
  list("o2l", "o2", {
    role: "lender",
    seller: k(24),
    price: 2520,
    createdAgo: 7 * HOUR,
    expiresIn: 5 * HOUR,
  });
  list("o4p", "o4", {
    role: "protector",
    index: 0,
    seller: k(3),
    price: 2900,
    createdAgo: 4 * DAY,
  });
  // Listed before a partial repayment moved the agreement on.
  list("o3stale", "o3", {
    role: "lender",
    seller: k(16),
    price: 6100,
    createdAgo: 16 * DAY,
    expiresIn: 18 * DAY,
    stateVersion: "0",
    currentRef: createdRef("o3"),
    validity: "stale",
  });
  list("o4exp", "o4", {
    role: "lender",
    seller: k(21),
    price: 14_200,
    createdAgo: 9 * DAY,
    expiresIn: -2 * DAY,
    status: "expired",
    validity: "expired",
  });
  // The sale the demo wallet bought (see agreement l5).
  list("l5sold", "l5", {
    role: "lender",
    seller: k(3),
    price: 9150,
    createdAgo: 12 * DAY,
    expiresIn: -5 * DAY,
    stateVersion: "0",
    currentRef: createdRef("l5"),
    status: "filled",
    validity: "filled",
  });
  list("l6wd", "l6", {
    role: "lender",
    seller: D,
    price: 3050,
    createdAgo: 10 * DAY,
    expiresIn: -8 * DAY,
    status: "withdrawn",
    validity: "withdrawn",
  });

  /* ---- Analytics ---- */
  const tipSlot = slotOf(NOW);
  const records = [...loans.values()];
  const active = records.filter((r) => r.view.status === "active");
  const count = (o: Outcome) => records.filter((r) => r.outcome === o).length;
  const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);
  const outstanding = sum(active.map((r) => BigInt(r.view.remainingDebt)));
  const reserves = sum(
    active.flatMap((r) =>
      r.view.protectors.map((p) => BigInt(p.remainingReserve)),
    ),
  );
  const txs = new Map<
    string,
    { slot: number; flagged: boolean; highRisk: boolean }
  >();
  for (const { ev } of events) {
    const t = txs.get(ev.txHash) ?? {
      slot: Number(ev.slot),
      flagged: false,
      highRisk: false,
    };
    const tag = ev.flows.closeAction ?? ev.flows.updateAction;
    if (tag === "unknown") t.flagged = true;
    if (tag === "DefaultTag") t.highRisk = true;
    txs.set(ev.txHash, t);
  }
  const windowOf = (from: number, to: number) => {
    const w = { total: 0, flagged: 0, highRisk: 0, verified: 0 };
    for (const t of txs.values()) {
      if (t.slot <= from || t.slot > to) continue;
      w.total++;
      if (t.flagged) w.flagged++;
      else w.verified++;
      if (t.highRisk) w.highRisk++;
    }
    return w;
  };
  const series = (length: number, size: number) => {
    const out = Array.from({ length }, () => ({
      total: 0,
      flagged: 0,
      highRisk: 0,
    }));
    for (const t of txs.values()) {
      const back = Math.floor((tipSlot - t.slot) / size);
      if (t.slot > tipSlot || back >= length) continue;
      const cell = out[length - 1 - back];
      if (!cell) continue;
      cell.total++;
      if (t.flagged) cell.flagged++;
      if (t.highRisk) cell.highRisk++;
    }
    return out;
  };
  const span = 30 * 86_400;
  const recent = [...events]
    .sort(
      (a, b) =>
        b.ev.blockHeight - a.ev.blockHeight || b.at - a.at || b.seq - a.seq,
    )
    .slice(0, 20)
    .map(({ ev }) => ({
      txHash: ev.txHash,
      action: ev.action,
      detail: ev.flows.closeAction ?? ev.flows.updateAction ?? null,
      loanId: ev.loanId,
      newVersion: ev.newVersion,
      blockHeight: ev.blockHeight,
      slot: ev.slot,
    }));
  const analytics: Omit<Analytics, "coverage"> = {
    truncated: false,
    agreements: {
      originated: records.length,
      active: active.length,
      closed: records.length - active.length,
      repaid: count("repaid"),
      defaulted: count("defaulted"),
      refinanced: count("refinanced"),
      unclassified: count("closed-unclassified"),
      partialRepayments: records.reduce((n, r) => n + r.partials, 0),
      assignments: records.reduce((n, r) => n + r.assignments, 0),
    },
    assets: [
      {
        unit: UNIT,
        originated: records.length,
        active: active.length,
        originatedPrincipal: sum(
          records.map((r) => BigInt(r.view.originalPrincipal)),
        ).toString(),
        outstandingDebt: outstanding.toString(),
        activeReserves: reserves.toString(),
        reserveCoverageBps:
          outstanding > 0n
            ? ((reserves * 10_000n) / outstanding).toString()
            : null,
      },
    ],
    activeCollateralLovelace: sum(
      active.map((r) => BigInt(r.view.remainingCollateralLovelace)),
    ).toString(),
    transactions: {
      days: 30,
      current: windowOf(tipSlot - span, tipSlot),
      previous: windowOf(tipSlot - 2 * span, tipSlot - span),
      endSlot: String(tipSlot),
      daily: series(365, 86_400),
      hourly: series(24, 3_600),
    },
    openOffers: offers.length,
    openProtection: protections.length,
    recent,
  };

  return {
    now: NOW,
    tipSlot,
    coverageStartHeight: heightOf(ago(DEPLOYED_DAYS_AGO)),
    keys: K,
    loans,
    loanOrder,
    offers,
    spentOffers,
    protections,
    listings,
    events,
    byTx,
    analytics,
  };
}

/* ------------------------------------------------------------ live chain */

/** The live tip: chain time keeps moving while the demo runs. */
function tip(d: Data) {
  const now = Date.now();
  const slot = Math.floor((now - SLOT0) / 1000);
  const height = TIP_HEIGHT + Math.max(0, Math.floor((now - d.now) / BLOCK_MS));
  return { slot, height, hash: hexOf(`block:${height}`, 32) };
}

function freshness(d: Data) {
  const { height } = tip(d);
  return {
    indexedHeight: height,
    tipHeight: height,
    stale: false,
    staleReason: null,
    coverageStartHeight: d.coverageStartHeight,
  };
}

function coverage(d: Data): Coverage {
  const f = freshness(d);
  return {
    ...f,
    complete: true,
    rollbacks: 0,
    lastRollback: null,
    label: `Complete for this deployment over blocks ${f.coverageStartHeight}–${f.indexedHeight}.`,
  };
}

/* ----------------------------------------------------------- addresses */

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

/** Payment key hash of a bech32 test address; null for script or invalid. */
function keyOfAddress(address: string): string | null {
  if (!/^addr_test1[02-9ac-hj-np-z]{20,200}$/.test(address)) return null;
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const c of address.slice("addr_test1".length, -6)) {
    const v = CHARSET.indexOf(c);
    if (v < 0) return null;
    acc = ((acc << 5) | v) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  const header = bytes[0];
  if (header === undefined || bytes.length < 29) return null;
  if ((header >> 4) & 1) return null;
  return bytes
    .slice(1, 29)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Payment and stake credentials (hex) of a bech32 test address. */
function credsOf(address: string) {
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const c of address.slice("addr_test1".length, -6)) {
    const v = CHARSET.indexOf(c);
    if (v < 0) return null;
    acc = ((acc << 5) | v) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  const type = (bytes[0] ?? 0xff) >> 4;
  const hex = (from: number) =>
    bytes
      .slice(from, from + 28)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  return {
    payment: type & 1 ? hex(1) : null,
    stake: type <= 3 && bytes.length >= 57 ? hex(29) : null,
  };
}

/* ------------------------------------------------------ reserves (demo) */

/** The indexed block and the newest protocol transition (network route). */
function indexTip(d: Data) {
  const t = tip(d);
  const last = d.events.reduce<Stamped | null>(
    (best, e) => (!best || e.at > best.at ? e : best),
    null,
  );
  return {
    height: t.height,
    slot: String(t.slot),
    blockHash: t.hash,
    updatedAt: new Date().toISOString(),
    lastTransition: last
      ? {
          txHash: last.ev.txHash,
          action: last.ev.action,
          kind: last.ev.kind,
          loanId: last.ev.loanId,
          blockHeight: last.ev.blockHeight,
          slot: last.ev.slot,
        }
      : null,
  };
}

/**
 * Every output the demo scripts hold: open offers and commitments with
 * their principal or reserve and deposit, and active agreements with
 * collateral, the state deposit, remaining reserves and the auth token.
 */
function reserves(d: Data, q: URLSearchParams) {
  const created = new Map(
    d.events
      .filter((e) => e.ev.outputRef)
      .map((e) => [e.ev.outputRef as string, e]),
  );
  const lanes = [preprod.native, preprod.programmable];
  const scripts = (["native", "programmable"] as const).map((lane, i) => {
    const l = lanes[i] as (typeof lanes)[number];
    const c = credsOf(l.vaultAddress);
    return {
      lane,
      vaultAddress: l.vaultAddress,
      paymentScriptHash: c?.payment ?? null,
      stakeCredential: c?.stake ?? null,
      loanAuthPolicy: l.loanAuthPolicy,
      principalUnit: l.principalUnit,
    };
  });
  const AUTH = preprod.native.loanAuthPolicy;
  const none = {
    loanId: null,
    offerRef: null,
    collateralLovelace: null,
    reserve: null,
    reserveUnit: null,
    principal: null,
    principalUnit: null,
  };
  const at = (ref: string) => {
    const e = created.get(ref);
    return {
      slot: e?.ev.slot ?? null,
      blockHeight: e?.ev.blockHeight ?? null,
      key: e ? e.at * 1000 + e.seq : 0,
    };
  };
  const items = [
    ...d.offers.map((o) => ({
      ...none,
      ref: o.ref,
      kind: "offer" as const,
      lane: "native" as const,
      address: preprod.native.vaultAddress,
      ...at(o.ref),
      value: { lovelace: o.depositLovelace, [UNIT]: o.principal },
      principal: o.principal,
      principalUnit: UNIT,
    })),
    ...d.protections.map((p) => ({
      ...none,
      ref: p.ref,
      kind: "protection" as const,
      lane: "native" as const,
      address: preprod.native.vaultAddress,
      ...at(p.ref),
      offerRef: p.offerRef,
      value: { lovelace: p.depositLovelace, [UNIT]: p.reserve },
      reserve: p.reserve,
      reserveUnit: UNIT,
    })),
    ...[...d.loans.values()]
      .filter((r) => r.view.status === "active")
      .map((r) => {
        const v = r.view;
        const reserve = v.protectors.reduce(
          (n, p) => n + BigInt(p.remainingReserve),
          0n,
        );
        return {
          ...none,
          ref: v.currentRef,
          kind: "agreement" as const,
          lane: "native" as const,
          address: preprod.native.vaultAddress,
          ...at(v.currentRef),
          loanId: v.loanId,
          value: {
            lovelace: (
              BigInt(v.remainingCollateralLovelace) + STATE_DEPOSIT
            ).toString(),
            ...(reserve > 0n ? { [UNIT]: reserve.toString() } : {}),
            [`${AUTH}${v.loanId}`]: "1",
          },
          collateralLovelace: v.remainingCollateralLovelace,
          reserve: reserve.toString(),
          reserveUnit: UNIT,
        };
      }),
  ].sort((a, b) => b.key - a.key);

  type Total = {
    unit: string;
    class: string;
    quantity: bigint;
    outputs: number;
  };
  const add = (m: Map<string, Total>, unit: string, quantity: bigint) => {
    const auth = unit.startsWith(AUTH);
    const key = auth ? AUTH : unit;
    const t = m.get(key) ?? {
      unit: key,
      class:
        unit === "lovelace"
          ? "ada"
          : auth
            ? "auth"
            : unit === UNIT
              ? "principal"
              : "other",
      quantity: 0n,
      outputs: 0,
    };
    t.quantity += quantity;
    t.outputs++;
    m.set(key, t);
  };
  const list = (m: Map<string, Total>) =>
    [...m.values()]
      .sort((x, y) =>
        x.class === "ada"
          ? -1
          : y.class === "ada"
            ? 1
            : x.unit < y.unit
              ? -1
              : 1,
      )
      .map((t) => ({ ...t, quantity: t.quantity.toString() }));
  const all = new Map<string, Total>();
  const kinds = (["agreement", "protection", "offer"] as const).map((kind) => {
    const m = new Map<string, Total>();
    const mine = items.filter((i) => i.kind === kind);
    for (const i of mine)
      for (const [unit, qty] of Object.entries(i.value)) {
        add(m, unit, BigInt(qty));
        add(all, unit, BigInt(qty));
      }
    return { kind, outputs: mine.length, assets: list(m) };
  });
  const sum = (xs: (string | null)[]) =>
    xs.reduce((n, x) => n + BigInt(x ?? "0"), 0n).toString();

  const kind = q.get("kind");
  const listed = items.filter((i) => !kind || i.kind === kind);
  const limit = Math.min(100, Math.max(1, Number(q.get("limit") ?? 50) || 50));
  const offset = Math.max(0, Number(q.get("cursor") ?? 0) || 0);
  const f = freshness(d);
  const t = tip(d);
  return {
    asOf: {
      ...f,
      slot: String(t.slot),
      blockHash: t.hash,
    },
    scripts,
    truncated: false,
    totals: {
      outputs: items.length,
      unvalued: 0,
      byAsset: list(all),
      byKind: kinds,
      collateralLovelace: sum(items.map((i) => i.collateralLovelace)),
      reserves: [{ unit: UNIT, quantity: sum(items.map((i) => i.reserve)) }],
      offeredPrincipal: [
        { unit: UNIT, quantity: sum(items.map((i) => i.principal)) },
      ],
    },
    items: listed
      .slice(offset, offset + limit)
      .map(({ key: _key, ...item }) => item),
    nextCursor: offset + limit < listed.length ? String(offset + limit) : null,
  };
}

/* ----------------------------------------------------------- envelopes */

type Reply = { status: number; body: unknown };

const ok = (payload: unknown): Reply => ({
  status: 200,
  body: {
    ok: true,
    data: payload,
    meta: {
      network: "preprod",
      asOf: new Date().toISOString(),
      stale: false,
      requestId: "demo",
    },
  },
});

const fail = (status: number, code: string, message: string): Reply => ({
  status,
  body: {
    ok: false,
    error: { code, message, retryable: false, requestId: "demo" },
  },
});

const notFound = (message: string) => fail(404, "NOT_FOUND", message);
const badInput = (message: string) => fail(400, "INVALID_INPUT", message);

function paged<T>(items: T[], q: URLSearchParams, d: Data) {
  const limit = Math.min(100, Math.max(1, Number(q.get("limit") ?? 20) || 20));
  const offset = Math.max(0, Number(q.get("cursor") ?? 0) || 0);
  const page = items.slice(offset, offset + limit);
  const next = offset + limit < items.length ? String(offset + limit) : null;
  return { items: page, nextCursor: next, freshness: freshness(d) };
}

/* -------------------------------------------------------------- views */

function detail(d: Data, rec: LoanRecord): LoanDetail {
  return {
    loan: rec.view,
    transitions: rec.transitions,
    successor: rec.successor,
    freshness: freshness(d),
  };
}

function positions(d: Data, address: string, key: string) {
  const active = d.loanOrder
    .map((id) => d.loans.get(id))
    .filter((r): r is LoanRecord => r?.view.status === "active")
    .map((r) => r.view)
    .reverse();
  return {
    address,
    paymentKeyHash: key,
    borrowing: active.filter((l) => l.borrower === key),
    lending: active.filter((l) => l.lender === key),
    protecting: active.filter((l) =>
      l.protectors.some((p) => p.protector === key),
    ),
    openOffers: d.offers.filter((o) => o.lender === key),
    openProtection: d.protections.filter((p) => p.protector === key),
    freshness: freshness(d),
  };
}

const LIMITATIONS = [
  "Counts only agreements of this deployment that the index holds since its coverage start.",
  "An address or payment key is not an identity: one person can use many keys, and a key can be shared.",
  "Lender and protector counts follow the current position holder; a position sold to someone else leaves this history.",
  "This is a record of past chain events, not a credit score, rating or prediction.",
];

function credit(d: Data, address: string, key: string): Credit {
  const records = [...d.loans.values()];
  const role = (r: "borrower" | "lender" | "protector"): RoleHistory => {
    const mine = records.filter((x) =>
      r === "protector"
        ? x.view.protectors.some((p) => p.protector === key)
        : x.view[r] === key,
    );
    const loans = mine
      .map((x) => ({
        loanId: x.view.loanId,
        outcome: x.outcome,
        asset: UNIT,
        principal: x.view.originalPrincipal,
        interest: x.view.originalInterest,
        partialRepayments: x.partials,
        createdTx: x.createdTx,
        createdSlot: x.createdSlot,
        closedTx: x.closedTx,
        closedSlot: x.closedSlot,
      }))
      .sort((a, b) => Number(b.createdSlot) - Number(a.createdSlot));
    const slots = loans
      .flatMap((l) => [l.createdSlot, l.closedSlot])
      .filter((s): s is string => s !== null)
      .map(Number);
    const n = (o: Outcome) => mine.filter((x) => x.outcome === o).length;
    return {
      agreements: mine.length,
      active: n("active"),
      repaid: n("repaid"),
      defaulted: n("defaulted"),
      refinanced: n("refinanced"),
      unclassified: n("closed-unclassified"),
      firstSlot: slots.length ? String(Math.min(...slots)) : null,
      lastSlot: slots.length ? String(Math.max(...slots)) : null,
      loans: loans.slice(0, 100),
    };
  };
  return {
    address,
    paymentKeyHash: key,
    coverage: coverage(d),
    truncated: false,
    borrower: role("borrower"),
    lender: role("lender"),
    protector: role("protector"),
    limitations: LIMITATIONS,
  };
}

function offerMatches(o: OfferView, q: URLSearchParams): boolean {
  const lane = q.get("lane");
  if (lane && lane !== o.lane) return false;
  const asset = q.get("asset");
  if (asset && asset !== o.asset) return false;
  const big = (name: string) => {
    const v = q.get(name);
    return v && /^\d{1,40}$/.test(v) ? BigInt(v) : null;
  };
  const min = big("minPrincipal");
  const max = big("maxPrincipal");
  const dur = big("maxDurationMs");
  const interest = big("maxInterest");
  if (min !== null && BigInt(o.principal) < min) return false;
  if (max !== null && BigInt(o.principal) > max) return false;
  if (dur !== null && BigInt(o.durationMs) > dur) return false;
  if (interest !== null && BigInt(o.interest) > interest) return false;
  return true;
}

/* ------------------------------------------------------------ routing */

/**
 * Answer one API request from the dataset, or null when it has nothing for
 * it (the caller passes those through, e.g. the assistant).
 */
export function demoResponse(
  method: string,
  pathAndQuery: string,
  _body: unknown,
): Reply | null {
  const verb = method.toUpperCase();
  const cut = pathAndQuery.indexOf("?");
  const rawPath = cut < 0 ? pathAndQuery : pathAndQuery.slice(0, cut);
  const q = new URLSearchParams(cut < 0 ? "" : pathAndQuery.slice(cut + 1));
  const path = rawPath.replace(/\/+$/, "");
  if (!path.startsWith("/api/v1/")) return null;
  let parts: string[];
  try {
    parts = path
      .slice("/api/v1/".length)
      .split("/")
      .map((p) => decodeURIComponent(p));
  } catch {
    return badInput("Malformed path.");
  }
  const [root = "", a, b] = parts;
  if (root === "assistant" || root === "events" || root === "openapi.json")
    return null;

  if (verb !== "GET" && verb !== "HEAD") {
    // Pure calculations carry no chain effect; the server answers them.
    if (root === "simulate" || root === "evaluate") return null;
    return fail(403, "DEMO_READ_ONLY", READ_ONLY);
  }

  const d = data();
  switch (root) {
    case "network":
      return ok({
        network: "preprod",
        deploymentId: DEPLOYMENT_ID,
        provider: "demo",
        lanes: [
          {
            lane: "native",
            vaultAddress: preprod.native.vaultAddress,
            loanAuthPolicy: preprod.native.loanAuthPolicy,
            principalUnit: preprod.native.principalUnit,
          },
          {
            lane: "programmable",
            vaultAddress: preprod.programmable.vaultAddress,
            loanAuthPolicy: preprod.programmable.loanAuthPolicy,
            principalUnit: preprod.programmable.principalUnit,
          },
        ],
        freshness: freshness(d),
        index: indexTip(d),
      });

    case "reserves":
      return ok(reserves(d, q));

    case "protocol-parameters":
      return ok({
        minFeeA: "44",
        minFeeB: "155381",
        maxTxSize: 16384,
        coinsPerUtxoByte: "4310",
        tip: { ...tip(d), slot: String(tip(d).slot) },
      });

    case "utxos": {
      if (!a) return badInput("An address is required.");
      if (a === DEMO_ADDRESS)
        return ok({
          address: a,
          utxos: [
            {
              txHash: "de".repeat(32),
              outputIndex: 0,
              address: a,
              lovelace: "1250000000",
              assets: [],
            },
            {
              txHash: "de".repeat(32),
              outputIndex: 1,
              address: a,
              lovelace: "8000000",
              assets: [],
            },
          ],
          truncated: false,
        });
      return ok({ address: a, utxos: [], truncated: false });
    }

    case "tx": {
      if (!a || !/^[0-9a-f]{64}$/.test(a))
        return badInput("Expected a 32-byte transaction hash.");
      const found = d.byTx.get(a)?.[0];
      if (!found) return null;
      const t = tip(d);
      return ok({
        txHash: a,
        status: "confirmed",
        blockHash: found.ev.blockHash,
        blockHeight: found.ev.blockHeight,
        slot: found.ev.slot,
        confirmations: t.height - found.ev.blockHeight + 1,
        tipHeight: t.height,
      });
    }

    case "explorer": {
      if (a !== "tx" || !b) return null;
      if (!/^[0-9a-f]{64}$/.test(b))
        return badInput("Expected a 32-byte transaction hash.");
      const found = d.byTx.get(b);
      if (!found) return null;
      const out: ExplorerTx = {
        txHash: b,
        events: found.map(({ ev }) => ev),
        coverage: coverage(d),
      };
      return ok(out);
    }

    case "offers": {
      if (a) {
        const open = d.offers.find((o) => o.ref === a);
        if (open)
          return ok({ offer: open, live: true, freshness: freshness(d) });
        const spent = d.spentOffers.get(a);
        if (spent)
          return ok({ offer: spent, live: null, freshness: freshness(d) });
        return notFound("No indexed offer at that output.");
      }
      const now = Date.now();
      const items = d.offers
        .filter((o) => Number(o.expiryMs) > now && offerMatches(o, q))
        .sort((x, y) => Number(y.createdSlot) - Number(x.createdSlot));
      return ok(paged(items, q, d));
    }

    case "protection-offers": {
      const ref = q.get("offerRef");
      const items = d.protections
        .filter((p) => !ref || p.offerRef === ref)
        .sort((x, y) => Number(y.createdSlot) - Number(x.createdSlot));
      return ok(paged(items, q, d));
    }

    case "loans": {
      if (a) {
        if (!/^[0-9a-f]{64}$/.test(a))
          return badInput("Expected a 32-byte agreement ID.");
        const rec = d.loans.get(a);
        return rec
          ? ok(detail(d, rec))
          : notFound("No indexed agreement with that ID.");
      }
      const address = q.get("address");
      const key = address ? keyOfAddress(address) : null;
      if (address && !key)
        return badInput("Expected a key-hash payment address.");
      const role = q.get("role");
      const state = q.get("state");
      const items = d.loanOrder
        .map((id) => d.loans.get(id)?.view)
        .filter((l): l is LoanView => Boolean(l))
        .reverse()
        .filter((l) => !state || l.status === state)
        .filter((l) => {
          if (!key) return true;
          const as = {
            borrower: l.borrower === key,
            lender: l.lender === key,
            protector: l.protectors.some((p) => p.protector === key),
          };
          if (role === "borrower" || role === "lender" || role === "protector")
            return as[role];
          return as.borrower || as.lender || as.protector;
        });
      return ok(paged(items, q, d));
    }

    case "wallet": {
      if (!a || b !== "positions") return null;
      const key = keyOfAddress(a);
      if (!key) return badInput("Expected a key-hash payment address.");
      return ok(positions(d, a, key));
    }

    case "credit": {
      if (!a) return badInput("An address is required.");
      const key = keyOfAddress(a);
      if (!key) return badInput("Expected a key-hash payment address.");
      return ok(credit(d, a, key));
    }

    case "analytics":
      // The learned anomaly check is not trained on demo data.
      if (a) return null;
      return ok({ coverage: coverage(d), ...d.analytics });

    case "listings": {
      if (a) {
        const found = d.listings.find((l) => l.listingId === a);
        return found ? ok(found) : notFound("No such listing.");
      }
      const seller = q.get("seller");
      const role = q.get("role");
      const loanId = q.get("loanId");
      const stale = q.get("includeStale") === "true";
      const items = d.listings
        .filter((l) => !seller || l.sellerAddress === seller)
        .filter((l) => !role || l.role === role)
        .filter((l) => !loanId || l.loanId === loanId)
        .filter((l) => stale || l.validity === "valid")
        .sort((x, y) => y.createdAt.localeCompare(x.createdAt));
      return ok({ items });
    }

    case "requests": {
      if (a) return null;
      const num = (k: string) => {
        const v = q.get(k);
        return v && /^\d{1,15}$/.test(v) ? BigInt(v) : null;
      };
      const minP = num("minPrincipal");
      const maxP = num("maxPrincipal");
      const maxDays = num("maxTermDays");
      const minBps = num("minRateBps");
      const protection = q.get("protection");
      const who = q.get("borrower");
      const now = Date.now();
      const items = demoRequests(d)
        .filter((r) => Date.parse(r.expiresAt) > now)
        .filter((r) => minP === null || BigInt(r.principal) >= minP)
        .filter((r) => maxP === null || BigInt(r.principal) <= maxP)
        .filter((r) => maxDays === null || BigInt(r.termDays) <= maxDays)
        .filter((r) => minBps === null || BigInt(r.maxRateBps) >= minBps)
        .filter(
          (r) => !protection || r.wantsProtection === (protection === "wanted"),
        )
        .filter((r) => !who || r.borrowerAddress === who);
      return ok({ items, nextCursor: null });
    }

    default:
      return null;
  }
}

/* ------------------------------------------------------- loan requests */

/**
 * Made-up open loan requests: three from demo borrowers with a record, one
 * from a newcomer, and one of the demo wallet's own. Some match the demo
 * account's request alert, so the board and the inbox are not empty.
 */
function demoRequests(d: Data): LoanRequest[] {
  const now = Date.now();
  const borrowers = [
    ...new Set(
      d.loanOrder
        .map((id) => d.loans.get(id)?.view.borrower)
        .filter((k): k is string => Boolean(k) && k !== DEMO_KEY),
    ),
  ];
  const newcomer = hexOf("party:newcomer", 28);
  const rows: [string, number, number, number, number, boolean, number][] = [
    // borrower, principal, bps, days, max ADA, protection, hours old
    [borrowers[0] ?? newcomer, 2500, 450, 30, 2400, true, 3],
    [borrowers[1] ?? newcomer, 1200, 320, 14, 1100, false, 9],
    [DEMO_KEY, 1500, 400, 21, 1600, true, 20],
    [newcomer, 600, 200, 7, 700, false, 30],
    [borrowers[2] ?? newcomer, 8000, 600, 90, 9000, true, 52],
  ];
  return rows.map(([key, principal, bps, termDays, ada, protect, hours], i) => {
    const created = now - hours * HOUR;
    return {
      requestId: hexOf(`request:${i}`, 16),
      borrower: key,
      borrowerAddress: addressOf(key),
      principal: String(principal),
      maxRateBps: bps,
      maxInterest: String(Math.floor((principal * bps) / 10_000)),
      termDays,
      maxCollateralLovelace: String(ada * 1_000_000),
      wantsProtection: protect,
      createdAt: new Date(created).toISOString(),
      expiresAt: new Date(created + (7 + i * 3) * DAY).toISOString(),
    };
  });
}

/* ---------------------------------------------------------- self-check */

type Plain = Record<string, unknown>;

/**
 * Decode every agreement's datum and compare it with its view and the
 * protocol's arithmetic. Returns the mismatches; empty means consistent.
 */
export function selfCheck(): string[] {
  const d = data();
  const out: string[] = [];
  const keyOf = (o: unknown) => (o as Plain).payment_key_hash;
  for (const rec of d.loans.values()) {
    const v = rec.view;
    const bad = (field: string, want: unknown, got: unknown) => {
      if (String(want) !== String(got))
        out.push(`${v.loanId.slice(0, 8)} ${field}: view ${want} datum ${got}`);
    };
    let datum: Plain;
    try {
      const root = readAbi("datum", v.datumCbor) as unknown as Plain;
      if (root.kind !== "Agreement") throw new Error(`kind ${root.kind}`);
      datum = root.value as Plain;
    } catch (error) {
      out.push(`${v.loanId.slice(0, 8)}: ${(error as Error).message}`);
      continue;
    }
    bad("id", v.loanId, datum.id);
    bad("version", v.version, datum.state_version);
    bad("originalPrincipal", v.originalPrincipal, datum.original_principal);
    bad("originalInterest", v.originalInterest, datum.original_interest);
    bad("remainingDebt", v.remainingDebt, datum.remaining_debt);
    bad(
      "remainingCollateral",
      v.remainingCollateralLovelace,
      datum.remaining_collateral_ada,
    );
    bad("startedAtMs", v.startedAtMs, datum.started_at_ms);
    bad("maturityMs", v.maturityMs, datum.maturity_ms);
    bad("borrower", v.borrower, keyOf(datum.borrower));
    bad("lender", v.lender, keyOf(datum.lender));
    const asset = datum.principal_asset as Plain;
    bad(
      "principalAsset",
      v.principalAsset,
      `${asset.policy_id}${asset.asset_name}`,
    );
    const from = datum.refinance_from as Plain;
    bad(
      "refinanceFrom",
      v.refinanceFrom,
      from.kind === "Some" ? from.value : null,
    );
    const shares = datum.protectors as Plain[];
    bad("protectors", v.protectors.length, shares.length);
    v.protectors.forEach((p, i) => {
      const s = shares[i];
      if (!s) return;
      bad(`protector[${i}]`, p.protector, keyOf(s.owner));
      bad(`reserve[${i}]`, p.originalReserve, s.original_reserve);
      bad(`remaining[${i}]`, p.remainingReserve, s.remaining_reserve);
      bad(`premium[${i}]`, p.premiumPaid, s.premium_paid);
    });
    const initial = BigInt(v.originalPrincipal) + BigInt(v.originalInterest);
    if (BigInt(v.remainingDebt) > initial || BigInt(v.remainingDebt) <= 0n)
      out.push(`${v.loanId.slice(0, 8)} debt out of range`);
    if (BigInt(v.maturityMs) <= BigInt(v.startedAtMs))
      out.push(`${v.loanId.slice(0, 8)} maturity before start`);
    const versions = rec.transitions
      .map((t) => t.newVersion)
      .filter((x): x is string => x !== null);
    bad("last transition version", v.version, versions.at(-1));
    if (rec.successor && !d.loans.get(rec.successor))
      out.push(`${v.loanId.slice(0, 8)} missing successor`);
    if (v.refinanceFrom && d.loans.get(v.refinanceFrom)?.successor !== v.loanId)
      out.push(`${v.loanId.slice(0, 8)} refinance link not mutual`);
  }
  for (const l of d.listings)
    if (!d.loans.has(l.loanId)) out.push(`listing ${l.listingId} loan missing`);
  for (const p of d.protections)
    if (
      !d.offers.some((o) => o.ref === p.offerRef && o.termsHash === p.termsHash)
    )
      out.push(`commitment ${p.ref} has no offer`);
  return out;
}
