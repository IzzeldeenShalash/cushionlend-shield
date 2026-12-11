/**
 * Independent review of agreement transactions built by the server:
 * acceptance, refinance, full and partial repayment, and the lender's claim
 * at maturity. The expectation comes from what the user chose, the live
 * agreement datum the user is acting on, wallet facts and the public
 * manifest. The next state and every tagged payout are recomputed here, so
 * a body that moves value anywhere else, or records other terms, is refused.
 * The ledger and validator remain the authority; this check only decides
 * whether the wallet is asked to sign.
 */
import { bech32 } from "@scure/base";
import { type PlainAbi, readAbi } from "./abi.js";
import type { XRay, XRayOutput, XRayRef } from "./decode.js";
import { encodeAddress } from "./decode.js";
import type { Mismatch } from "./intent.js";
import { MAX_VALIDITY_SLOTS } from "./market.js";

type Plain = { readonly kind: string; readonly [field: string]: PlainAbi };

export type LoanCommon = {
  /** The wallet's own outputs, as CIP-30 reported them. */
  walletUtxos: readonly XRayRef[];
  /** The wallet change address; every non-protocol output goes here. */
  changeAddress: string;
  /** Payment key hash of the change address: the only required signer. */
  ownerKeyHash: string;
  /** Custody address, LoanAuth policy and principal unit, from the manifest. */
  vaultAddress: string;
  authPolicy: string;
  principalUnit: string;
  maxFee: bigint;
  /** Lovelace each payout may add to meet the ledger minimum. */
  maxTopUp: bigint;
  /** POSIX milliseconds of slot zero (the network's slot-to-time origin). */
  slotZeroMs: bigint;
  slotLengthMs: bigint;
};

/** The lending offer the user selected, as the market showed it. */
export type OfferChoice = {
  ref: XRayRef;
  termsHash: string;
  lender: string;
  principal: bigint;
  interest: bigint;
  collateralAda: bigint;
  durationMs: bigint;
  expiryMs: bigint;
  depositLovelace: bigint;
  minProtection: bigint;
  maxProtection: bigint;
  maxPremium: bigint;
};

/** A protection commitment the user selected to fund the agreement. */
export type ProtectionChoice = {
  ref: XRayRef;
  protector: string;
  reserve: bigint;
  premium: bigint;
  depositLovelace: bigint;
};

/** A live agreement: its output reference and decoded inline datum. */
export type LiveLoan = { ref: XRayRef; cbor: string };

export type LoanExpectation = LoanCommon &
  (
    | {
        action: "accept";
        offer: OfferChoice;
        protections: readonly ProtectionChoice[];
        stateDeposit: bigint;
      }
    | {
        action: "refinance";
        offer: OfferChoice;
        protections: readonly ProtectionChoice[];
        stateDeposit: bigint;
        old: LiveLoan;
      }
    | { action: "repay" | "claim"; loan: LiveLoan }
    | { action: "partial"; loan: LiveLoan; payment: bigint }
    | {
        /**
         * A lender or protector position sold to a buyer. The buyer funds
         * the body; the seller and the borrower only consent. Every party
         * runs this same check, with `changeAddress` set to the buyer's
         * address and `funder` true only for the buyer.
         */
        action: "assign";
        loan: LiveLoan;
        position: { kind: "lender" } | { kind: "protector"; index: number };
        buyerAddress: string;
        purchase: bigint;
        funder: boolean;
      }
  );

type Payout = {
  name: string;
  action: string;
  entity: string;
  version: bigint;
  role: string;
  ordinal: bigint;
  owner: Plain;
  lovelace: bigint;
  tokens: bigint;
};

const key = (r: XRayRef) => `${r.txHash}#${r.outputIndex}`;
const isPlain = (v: PlainAbi | undefined): v is Plain =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function at(value: PlainAbi | undefined, path: string): PlainAbi | undefined {
  let cur = value;
  for (const name of path.split(".")) {
    if (!isPlain(cur)) return undefined;
    cur = cur[name];
  }
  return cur;
}
const big = (v: PlainAbi | undefined) => (typeof v === "bigint" ? v : -1n);
const str = (v: PlainAbi | undefined) => (typeof v === "string" ? v : "");
const list = (v: PlainAbi | undefined) =>
  (Array.isArray(v) ? v : []) as readonly PlainAbi[];

/** Canonical text of a decoded value, for whole-structure comparison. */
export function plainText(value: PlainAbi | undefined): string {
  return JSON.stringify(value, (_k, v) =>
    typeof v === "bigint" ? `${v}n` : v,
  );
}

/** The payout address a datum owner designates (native lane). */
export function ownerAddress(owner: PlainAbi | undefined): string {
  const payment = str(at(owner, "payment_key_hash"));
  const stakeOption = at(owner, "payout_address.stake_credential");
  if (
    !/^[0-9a-f]{56}$/.test(payment) ||
    str(at(owner, "payout_address.payment_credential.value")) !== payment
  )
    return "invalid owner";
  const hex = (h: string) =>
    Uint8Array.from(h.match(/../g) ?? [], (b) => Number.parseInt(b, 16));
  if (at(stakeOption, "kind") === "None")
    return encodeAddress(Uint8Array.from([0x60, ...hex(payment)]));
  const stake = str(at(stakeOption, "value.value.value"));
  if (
    at(stakeOption, "value.kind") !== "Inline" ||
    !/^[0-9a-f]{56}$/.test(stake)
  )
    return "unsupported owner stake";
  return encodeAddress(Uint8Array.from([0x00, ...hex(payment), ...hex(stake)]));
}

/** Payment key hash of a key address, or "" for scripts and bad input. */
export function paymentKeyOf(address: string): string {
  try {
    const raw = bech32.fromWords(
      bech32.decode(address as `${string}1${string}`, 1023).words,
    );
    const kind = (raw[0] ?? 0xff) >> 4;
    if (![0, 2, 4, 6].includes(kind) || raw.length < 29) return "";
    return Array.from(raw.slice(1, 29), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  } catch {
    return "";
  }
}

function tokensOf(out: XRayOutput, unit: string): bigint {
  return out.assets
    .filter((a) => a.unit === unit)
    .reduce((n, a) => n + BigInt(a.quantity), 0n);
}

function agreement(cbor: string): Plain {
  const datum = readAbi("datum", cbor);
  if (!isPlain(datum) || datum.kind !== "Agreement" || !isPlain(datum.value))
    throw new TypeError("Not an agreement datum.");
  return datum.value;
}

/** Released collateral and reserves of a partial payment (validator rules). */
export function partialStep(loan: Plain, payment: bigint) {
  const initial =
    big(at(loan, "original_principal")) + big(at(loan, "original_interest"));
  const debt = big(at(loan, "remaining_debt")) - payment;
  const collateral =
    (big(at(loan, "original_collateral_ada")) * debt + initial - 1n) / initial;
  const reserves = list(at(loan, "protectors")).map(
    (share) => (big(at(share, "original_reserve")) * debt) / initial,
  );
  return { debt, collateral, reserves };
}

/** Check the decoded body against the user's expectation. Empty means approved. */
export function checkLoanTx(xray: XRay, want: LoanExpectation): Mismatch[] {
  const out: Mismatch[] = [];
  const check = (name: string, expected: unknown, actual: unknown) => {
    const e = typeof expected === "string" ? expected : String(expected);
    const a = typeof actual === "string" ? actual : String(actual);
    if (e !== a) out.push({ field: name, expected: e, actual: a });
  };
  const owned = new Set(want.walletUtxos.map(key));

  // The live states this transaction acts on, decoded from their own bytes.
  let loan: Plain | undefined;
  let old: Plain | undefined;
  try {
    if ("loan" in want) loan = agreement(want.loan.cbor);
    if (want.action === "refinance") old = agreement(want.old.cbor);
  } catch (error) {
    check("agreement", "a live agreement datum", (error as Error).message);
    return out;
  }

  // Common envelope: network, wallet inputs, no side effects, bounded window.
  const protocol: XRayRef[] =
    want.action === "accept" || want.action === "refinance"
      ? [
          want.offer.ref,
          ...want.protections.map((p) => p.ref),
          ...(want.action === "refinance" ? [want.old.ref] : []),
        ]
      : [want.loan.ref];
  const protocolKeys = new Set(protocol.map(key));
  check("networkId", 0, xray.networkId ?? "absent");
  // A consenting party's signature must authorize nothing of its own: none
  // of its outputs may be spent or offered as collateral.
  const consentOnly = want.action === "assign" && !want.funder;
  for (const input of xray.inputs)
    if (consentOnly) {
      if (owned.has(key(input)))
        check("inputs", "none of your own outputs", key(input));
    } else if (!owned.has(key(input)) && !protocolKeys.has(key(input)))
      check(
        "inputs",
        "a wallet output or a selected protocol output",
        key(input),
      );
  for (const ref of protocol)
    if (!xray.inputs.some((i) => key(i) === key(ref)))
      check("inputs.protocol", key(ref), "missing");
  for (const c of xray.collateral)
    if (consentOnly) {
      if (owned.has(key(c)))
        check("collateral", "none of your own outputs", key(c));
    } else if (!owned.has(key(c)))
      check("collateral", "a wallet output", key(c));
  if (
    xray.collateralReturn &&
    xray.collateralReturn.address !== want.changeAddress
  )
    check(
      "collateralReturn",
      want.changeAddress,
      xray.collateralReturn.address,
    );
  if (xray.withdrawals.length || xray.certificates || xray.governanceActions)
    check("sideEffects", "none", "withdrawals, certificates or governance");
  if (xray.unrecognizedFields.length)
    check("unrecognizedFields", "none", xray.unrecognizedFields.join(","));
  if (BigInt(xray.fee) > want.maxFee)
    out.push({ field: "fee", expected: `<= ${want.maxFee}`, actual: xray.fee });
  const { lowerSlot, upperSlot } = xray.validity;
  if (
    lowerSlot === undefined ||
    upperSlot === undefined ||
    upperSlot <= lowerSlot ||
    upperSlot - lowerSlot > MAX_VALIDITY_SLOTS
  ) {
    check(
      "validity",
      `a bounded window of at most ${MAX_VALIDITY_SLOTS} slots`,
      `${lowerSlot ?? "open"}..${upperSlot ?? "open"}`,
    );
    return out;
  }
  const lo = want.slotZeroMs + BigInt(lowerSlot) * want.slotLengthMs;
  const hi = want.slotZeroMs + BigInt(upperSlot) * want.slotLengthMs;

  // Role: who must sign, and when.
  const signer = want.ownerKeyHash;
  if (want.action === "assign" && loan) {
    // Borrower, current owner and buyer: exactly these three, all distinct.
    const seller =
      want.position.kind === "lender"
        ? str(at(loan, "lender.payment_key_hash"))
        : str(
            at(
              list(at(loan, "protectors"))[want.position.index],
              "owner.payment_key_hash",
            ),
          );
    if (!seller) check("position", "an existing position", "none");
    const buyer = paymentKeyOf(want.buyerAddress);
    const parties = [str(at(loan, "borrower.payment_key_hash")), seller, buyer];
    const others = [
      str(at(loan, "lender.payment_key_hash")),
      ...list(at(loan, "protectors")).map((p) =>
        str(at(p, "owner.payment_key_hash")),
      ),
    ];
    if (!buyer || new Set(parties).size !== 3 || others.includes(buyer))
      check("buyer", "a distinct key outside the agreement", buyer || "none");
    check(
      "requiredSigners",
      [...parties].sort().join(","),
      [...xray.requiredSigners].sort().join(","),
    );
    if (!parties.includes(signer))
      check("signer", "the borrower, the seller or the buyer", signer);
    const maturity = big(at(loan, "maturity_ms"));
    if (hi > maturity)
      check("validity.maturity", `by ${maturity}`, `${lo}..${hi}`);
  } else check("requiredSigners", signer, xray.requiredSigners.join(","));
  if (loan && want.action !== "assign") {
    const role = want.action === "claim" ? "lender" : "borrower";
    check(`signer.${role}`, str(at(loan, `${role}.payment_key_hash`)), signer);
    const maturity = big(at(loan, "maturity_ms"));
    if (want.action === "claim" ? lo < maturity : hi > maturity)
      check(
        "validity.maturity",
        want.action === "claim" ? `from ${maturity}` : `by ${maturity}`,
        `${lo}..${hi}`,
      );
  }
  if (old) {
    check("signer.borrower", str(at(old, "borrower.payment_key_hash")), signer);
    if (hi > big(at(old, "maturity_ms")))
      check(
        "validity.oldMaturity",
        `by ${at(old, "maturity_ms")}`,
        `${lo}..${hi}`,
      );
  }

  // Vault outputs: the one continuing or new state, or none when closing.
  const vault = xray.outputs.filter((o) => o.address === want.vaultAddress);
  const opens =
    want.action === "accept" ||
    want.action === "refinance" ||
    want.action === "partial" ||
    want.action === "assign";
  check("vaultOutputs", opens ? 1 : 0, vault.length);
  const auth = (id: string) => want.authPolicy + id;
  const payouts: Payout[] = [];
  const payout = (p: Payout) => payouts.push(p);
  const mint: Record<string, bigint> = {};

  let state: Plain | undefined;
  const [locked] = vault;
  if (opens && locked) {
    if (locked.datum?.kind !== "inline") {
      check("vault.datum", "inline", locked.datum?.kind ?? "absent");
    } else {
      try {
        state = agreement(locked.datum.cbor);
      } catch (error) {
        check("vault.datum", "an agreement datum", (error as Error).message);
      }
    }
    if (locked.referenceScriptHash)
      check("vault.referenceScript", "none", locked.referenceScriptHash);
  }

  if ((want.action === "accept" || want.action === "refinance") && state) {
    const o = want.offer;
    const id = str(at(state, "id"));
    const [policy, name] = [
      want.principalUnit.slice(0, 56),
      want.principalUnit.slice(56),
    ];
    // Providers fund in ascending key order; at most three, all distinct.
    const chosen = [...want.protections].sort((a, b) =>
      a.protector < b.protector ? -1 : a.protector > b.protector ? 1 : 0,
    );
    const shares = list(at(state, "protectors"));
    check("protectors.count", chosen.length, shares.length);
    if (chosen.length > 3) check("protectors.max", 3, chosen.length);
    const reserve = chosen.reduce((n, p) => n + p.reserve, 0n);
    const premium = chosen.reduce((n, p) => n + p.premium, 0n);
    if (
      reserve < o.minProtection ||
      reserve > o.maxProtection ||
      premium > o.maxPremium
    )
      check(
        "protection.limits",
        "within the lender's terms",
        `${reserve}/${premium}`,
      );
    if (lo + o.durationMs < hi || hi > o.expiryMs)
      check("validity.offer", `by ${o.expiryMs}`, `${lo}..${hi}`);
    const s = (path: string) => at(state, path);
    check("datum.version", 1, s("version"));
    check("datum.stateVersion", 0, s("state_version"));
    check(
      "datum.origin",
      key(o.ref),
      `${s("origin_offer_ref.transaction_id")}#${s("origin_offer_ref.output_index")}`,
    );
    check("datum.termsHash", o.termsHash, s("terms_hash"));
    check("datum.asset.policy", policy, s("principal_asset.policy_id"));
    check("datum.asset.name", name, s("principal_asset.asset_name"));
    check("datum.principal", o.principal, s("original_principal"));
    check("datum.interest", o.interest, s("original_interest"));
    check("datum.debt", o.principal + o.interest, s("remaining_debt"));
    check("datum.collateral", o.collateralAda, s("original_collateral_ada"));
    check(
      "datum.remainingCollateral",
      o.collateralAda,
      s("remaining_collateral_ada"),
    );
    check("datum.lender", o.lender, s("lender.payment_key_hash"));
    check("datum.borrower", signer, s("borrower.payment_key_hash"));
    check(
      "datum.borrower.payout",
      want.changeAddress,
      ownerAddress(s("borrower")),
    );
    check("datum.startedAt", lo, s("started_at_ms"));
    check("datum.maturity", lo + o.durationMs, s("maturity_ms"));
    check(
      "datum.deposits",
      plainText([
        {
          kind: "DepositRefund",
          owner: s("borrower") as PlainAbi,
          lovelace: want.stateDeposit,
          ordinal: 0n,
        },
      ]),
      plainText(s("deposits")),
    );
    check(
      "datum.refinanceFrom",
      old ? `Some ${str(at(old, "id"))}` : "None",
      old
        ? `${at(s("refinance_from"), "kind")} ${str(at(s("refinance_from"), "value"))}`
        : at(s("refinance_from"), "kind"),
    );
    chosen.forEach((p, i) => {
      const share = shares[i];
      check(
        `datum.protector[${i}]`,
        p.protector,
        at(share, "owner.payment_key_hash"),
      );
      check(
        `datum.protector[${i}].reserve`,
        p.reserve,
        at(share, "original_reserve"),
      );
      check(
        `datum.protector[${i}].remaining`,
        p.reserve,
        at(share, "remaining_reserve"),
      );
      check(
        `datum.protector[${i}].premium`,
        p.premium,
        at(share, "premium_paid"),
      );
    });
    if (locked) {
      check(
        "vault.lovelace",
        o.collateralAda + want.stateDeposit,
        locked.lovelace,
      );
      check("vault.auth", 1, tokensOf(locked, auth(id)));
      check("vault.reserve", reserve, tokensOf(locked, want.principalUnit));
      check("vault.assets", reserve > 0n ? 2 : 1, locked.assets.length);
    }
    mint[auth(id)] = 1n;
    const tag = old ? "RefinanceTag" : "AcceptTag";
    const base = { action: tag, entity: id, version: 0n };
    const surplus = o.principal - (old ? big(at(old, "remaining_debt")) : 0n);
    if (old && surplus < 0n)
      check("refinance.principal", "covers the old debt", surplus);
    if (surplus > 0n)
      payout({
        ...base,
        name: "principal",
        role: "Principal",
        ordinal: 0n,
        owner: s("borrower") as Plain,
        lovelace: 0n,
        tokens: surplus,
      });
    payout({
      ...base,
      name: "lenderDeposit",
      role: "LenderOfferDeposit",
      ordinal: 0n,
      owner: s("lender") as Plain,
      lovelace: o.depositLovelace,
      tokens: 0n,
    });
    chosen.forEach((p, i) => {
      const owner = at(shares[i], "owner") as Plain;
      if (p.premium > 0n)
        payout({
          ...base,
          name: `premium[${i}]`,
          role: "Premium",
          ordinal: BigInt(i),
          owner,
          lovelace: 0n,
          tokens: p.premium,
        });
      payout({
        ...base,
        name: `protectorDeposit[${i}]`,
        role: "ProtectorOfferDeposit",
        ordinal: BigInt(i),
        owner,
        lovelace: p.depositLovelace,
        tokens: 0n,
      });
    });
    if (old) {
      const oldId = str(at(old, "id"));
      check(
        "datum.borrower.same",
        ownerAddress(at(old, "borrower")),
        ownerAddress(s("borrower")),
      );
      mint[auth(oldId)] = -1n;
      const prior = {
        action: tag,
        entity: oldId,
        version: big(at(old, "state_version")),
      };
      payout({
        ...prior,
        name: "old.repayment",
        role: "Repayment",
        ordinal: 0n,
        owner: at(old, "lender") as Plain,
        lovelace: 0n,
        tokens: big(at(old, "remaining_debt")),
      });
      const released =
        big(at(old, "remaining_collateral_ada")) - o.collateralAda;
      if (released > 0n)
        payout({
          ...prior,
          name: "old.collateral",
          role: "Collateral",
          ordinal: 0n,
          owner: at(old, "borrower") as Plain,
          lovelace: released,
          tokens: 0n,
        });
      list(at(old, "protectors")).forEach((share, i) => {
        const left = big(at(share, "remaining_reserve"));
        if (left > 0n)
          payout({
            ...prior,
            name: `old.reserve[${i}]`,
            role: "Reserve",
            ordinal: BigInt(i),
            owner: at(share, "owner") as Plain,
            lovelace: 0n,
            tokens: left,
          });
      });
      for (const right of list(at(old, "deposits")))
        payout({
          ...prior,
          name: "old.deposit",
          role: "StateDeposit",
          ordinal: big(at(right, "ordinal")),
          owner: at(right, "owner") as Plain,
          lovelace: big(at(right, "lovelace")),
          tokens: 0n,
        });
    }
  }

  if (want.action === "partial" && loan) {
    const payment = want.payment;
    const debt = big(at(loan, "remaining_debt"));
    if (payment <= 0n || payment >= debt)
      check("partial.payment", `between 1 and ${debt - 1n}`, payment);
    const step = partialStep(loan, payment);
    const shares = list(at(loan, "protectors"));
    const next = {
      ...loan,
      state_version: big(at(loan, "state_version")) + 1n,
      remaining_debt: step.debt,
      remaining_collateral_ada: step.collateral,
      protectors: shares.map((share, i) => ({
        ...(share as Plain),
        remaining_reserve: step.reserves[i] ?? 0n,
      })),
    } as Plain;
    if (state) check("datum.next", plainText(next), plainText(state));
    const deposits = list(at(loan, "deposits")).reduce<bigint>(
      (n, d) => n + big(at(d, "lovelace")),
      0n,
    );
    const reserve = step.reserves.reduce((n, r) => n + r, 0n);
    if (locked) {
      check("vault.lovelace", step.collateral + deposits, locked.lovelace);
      check("vault.auth", 1, tokensOf(locked, auth(str(at(loan, "id")))));
      check("vault.reserve", reserve, tokensOf(locked, want.principalUnit));
      check("vault.assets", reserve > 0n ? 2 : 1, locked.assets.length);
    }
    const base = {
      action: "PartialTag",
      entity: str(at(loan, "id")),
      version: big(at(loan, "state_version")),
    };
    payout({
      ...base,
      name: "repayment",
      role: "Repayment",
      ordinal: 0n,
      owner: at(loan, "lender") as Plain,
      lovelace: 0n,
      tokens: payment,
    });
    const released =
      big(at(loan, "remaining_collateral_ada")) - step.collateral;
    if (released > 0n)
      payout({
        ...base,
        name: "collateral",
        role: "Collateral",
        ordinal: 0n,
        owner: at(loan, "borrower") as Plain,
        lovelace: released,
        tokens: 0n,
      });
    shares.forEach((share, i) => {
      const freed =
        big(at(share, "remaining_reserve")) - (step.reserves[i] ?? 0n);
      if (freed > 0n)
        payout({
          ...base,
          name: `reserve[${i}]`,
          role: "Reserve",
          ordinal: BigInt(i),
          owner: at(share, "owner") as Plain,
          lovelace: 0n,
          tokens: freed,
        });
    });
  }

  if (want.action === "assign" && loan) {
    const slot = want.position.kind === "lender" ? -1 : want.position.index;
    const shares = list(at(loan, "protectors"));
    // The only change: the sold role's owner becomes the buyer, version + 1.
    if (state) {
      const sold =
        slot === -1
          ? at(state, "lender")
          : at(list(at(state, "protectors"))[slot], "owner");
      check("datum.buyer", want.buyerAddress, ownerAddress(sold));
      const next = {
        ...loan,
        state_version: big(at(loan, "state_version")) + 1n,
        lender: slot === -1 ? sold : at(loan, "lender"),
        protectors: shares.map((share, i) =>
          i === slot ? { ...(share as Plain), owner: sold } : share,
        ),
      } as Plain;
      check("datum.next", plainText(next), plainText(state));
    }
    const deposits = list(at(loan, "deposits")).reduce<bigint>(
      (n, d) => n + big(at(d, "lovelace")),
      0n,
    );
    const reserve = shares.reduce<bigint>(
      (n, sh) => n + big(at(sh, "remaining_reserve")),
      0n,
    );
    if (locked) {
      check(
        "vault.lovelace",
        big(at(loan, "remaining_collateral_ada")) + deposits,
        locked.lovelace,
      );
      check("vault.auth", 1, tokensOf(locked, auth(str(at(loan, "id")))));
      check("vault.reserve", reserve, tokensOf(locked, want.principalUnit));
      check("vault.assets", reserve > 0n ? 2 : 1, locked.assets.length);
    }
    if (want.purchase <= 0n) check("purchase", "positive", want.purchase);
    payout({
      action: slot === -1 ? "AssignLenderTag" : "AssignProtectorTag",
      entity: str(at(loan, "id")),
      version: big(at(loan, "state_version")),
      name: "purchase",
      role: "Purchase",
      ordinal: BigInt(Math.max(0, slot)),
      owner: (slot === -1
        ? at(loan, "lender")
        : at(shares[slot], "owner")) as Plain,
      lovelace: 0n,
      tokens: want.purchase,
    });
  }

  if ((want.action === "repay" || want.action === "claim") && loan) {
    const id = str(at(loan, "id"));
    mint[auth(id)] = -1n;
    const claim = want.action === "claim";
    const base = {
      action: claim ? "DefaultTag" : "RepayTag",
      entity: id,
      version: big(at(loan, "state_version")),
    };
    const shares = list(at(loan, "protectors"));
    const collateral = big(at(loan, "remaining_collateral_ada"));
    if (claim) {
      const reserve = shares.reduce<bigint>(
        (n, s) => n + big(at(s, "remaining_reserve")),
        0n,
      );
      payout({
        ...base,
        name: "proceeds",
        role: "DefaultProceeds",
        ordinal: 0n,
        owner: at(loan, "lender") as Plain,
        lovelace: collateral,
        tokens: reserve,
      });
    } else {
      payout({
        ...base,
        name: "repayment",
        role: "Repayment",
        ordinal: 0n,
        owner: at(loan, "lender") as Plain,
        lovelace: 0n,
        tokens: big(at(loan, "remaining_debt")),
      });
      payout({
        ...base,
        name: "collateral",
        role: "Collateral",
        ordinal: 0n,
        owner: at(loan, "borrower") as Plain,
        lovelace: collateral,
        tokens: 0n,
      });
      shares.forEach((share, i) => {
        const left = big(at(share, "remaining_reserve"));
        if (left > 0n)
          payout({
            ...base,
            name: `reserve[${i}]`,
            role: "Reserve",
            ordinal: BigInt(i),
            owner: at(share, "owner") as Plain,
            lovelace: 0n,
            tokens: left,
          });
      });
    }
    for (const right of list(at(loan, "deposits")))
      payout({
        ...base,
        name: "deposit",
        role: "StateDeposit",
        ordinal: big(at(right, "ordinal")),
        owner: at(right, "owner") as Plain,
        lovelace: big(at(right, "lovelace")),
        tokens: 0n,
      });
  }

  // Mint: exactly the expected LoanAuth movements, nothing else.
  const minted = Object.fromEntries(
    xray.mint.map((m) => [m.unit, BigInt(m.quantity)]),
  );
  check(
    "mint",
    plainText(Object.entries(mint).sort()),
    plainText(Object.entries(minted).sort()),
  );

  // Tagged payouts: each expected one exactly once, to its owner, exact value.
  const others = xray.outputs.filter((o) => o.address !== want.vaultAddress);
  const used = new Set<XRayOutput>();
  for (const p of payouts) {
    const match = others.filter((o) => {
      if (o.datum?.kind !== "inline") return false;
      try {
        const tag = readAbi("tag", o.datum.cbor);
        return (
          at(tag, "action.kind") === p.action &&
          at(tag, "entity_id") === p.entity &&
          at(tag, "state_version") === p.version &&
          at(tag, "role.kind") === p.role &&
          at(tag, "ordinal") === p.ordinal &&
          at(tag, "protocol_version") === 1n
        );
      } catch {
        return false;
      }
    });
    check(
      `payout.${p.name}`,
      "exactly one tagged output",
      match.length === 1
        ? "exactly one tagged output"
        : `${match.length} outputs`,
    );
    const [o] = match;
    if (!o) continue;
    used.add(o);
    check(`payout.${p.name}.address`, ownerAddress(p.owner), o.address);
    check(`payout.${p.name}.tokens`, p.tokens, tokensOf(o, want.principalUnit));
    check(`payout.${p.name}.assets`, p.tokens > 0n ? 1 : 0, o.assets.length);
    const lovelace = BigInt(o.lovelace);
    if (lovelace < p.lovelace || lovelace > p.lovelace + want.maxTopUp)
      check(
        `payout.${p.name}.lovelace`,
        `${p.lovelace}..${p.lovelace + want.maxTopUp}`,
        o.lovelace,
      );
    if (o.referenceScriptHash)
      check(`payout.${p.name}.referenceScript`, "none", o.referenceScriptHash);
  }

  // Everything else is the wallet's own change: plain, untagged, no LoanAuth.
  for (const o of others) {
    if (used.has(o)) continue;
    if (o.address !== want.changeAddress)
      check("outputs", `your address ${want.changeAddress}`, o.address);
    if (o.datum) check("outputs.datum", "none on change", o.datum.kind);
    if (o.referenceScriptHash)
      check("outputs.referenceScript", "none", o.referenceScriptHash);
    if (o.assets.some((a) => a.unit.startsWith(want.authPolicy)))
      check("outputs.auth", "no LoanAuth token in change", "present");
  }
  return out;
}
