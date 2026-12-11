// The agreement X-Ray recomputes the next state and every tagged payout
// independently. Bodies here are encoded with the SDK-backed codec, so the
// browser reader is checked against an independent encoder too.
import { describe, expect, it } from "vitest";
import golden from "../../../tests/fixtures/abi/v1.json" with { type: "json" };
import {
  type AbiRoot,
  type AbiValue,
  decodeAbi,
  encodeAbi,
  multiplyDivide,
} from "../src/index.js";
import {
  encodeAddress,
  type XRay,
  type XRayOutput,
} from "../src/xray/decode.js";
import { checkLoanTx, type LoanExpectation } from "../src/xray/loan.js";

type Agreement = AbiValue<"shield/types/AgreementDatum">;
type Owner = AbiValue<"shield/types/Owner">;

const sample = decodeAbi(
  "datum",
  golden.vectors.find((v) => v.name === "agreementUnprotected")!.cbor,
) as Extract<AbiRoot<"datum">, { kind: "Agreement" }>;
const policy = "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9";
const name = "0014df10745553444d";
const unit = policy + name;
const authPolicy = "0407f17c371c08e0b0b91c7c754d8e37f28f453c7f49e568ac0c60aa";
const vault = "addr_test1wqzq0utuxuwq3c9shyw8ca2d3cml9r6983l5netg4sxxp2sm3zrkc";
const keyOf = (n: number) => n.toString(16).padStart(2, "0").repeat(28);
const hexBytes = (h: string) =>
  Uint8Array.from(h.match(/../g)!, (b) => Number.parseInt(b, 16));
const owner = (n: number): Owner => ({
  kind: "Owner",
  payment_key_hash: keyOf(n),
  payout_address: {
    kind: "Address",
    payment_credential: { kind: "VerificationKey", value: keyOf(n) },
    stake_credential: { kind: "None" },
  },
});
const addr = (n: number) =>
  encodeAddress(Uint8Array.from([0x60, ...hexBytes(keyOf(n))]));
const L = owner(0x11);
const B = owner(0x22);
const P = [owner(0x33), owner(0x44), owner(0x55)];
const ref = (n: number, i = 0) => ({
  txHash: n.toString(16).padStart(64, "0"),
  outputIndex: i,
});
const SLOT0 = 1_655_683_200_000n;
const at = (slot: number) => SLOT0 + BigInt(slot) * 1000n;

const loan: Agreement = {
  ...sample.value,
  id: "ab".repeat(32),
  state_version: 2n,
  principal_asset: { kind: "AssetId", policy_id: policy, asset_name: name },
  original_principal: 1_000n,
  original_interest: 100n,
  remaining_debt: 1_100n,
  original_collateral_ada: 10_000_000n,
  remaining_collateral_ada: 10_000_000n,
  lender: L,
  borrower: B,
  protectors: [
    {
      kind: "ProtectorShare",
      owner: P[0]!,
      original_reserve: 300n,
      remaining_reserve: 300n,
      premium_paid: 20n,
    },
    {
      kind: "ProtectorShare",
      owner: P[1]!,
      original_reserve: 200n,
      remaining_reserve: 200n,
      premium_paid: 10n,
    },
  ],
  deposits: [
    { kind: "DepositRefund", owner: B, lovelace: 4_000_000n, ordinal: 0n },
  ],
  started_at_ms: at(1000),
  maturity_ms: at(5000),
  refinance_from: { kind: "None" },
};
const loanCbor = encodeAbi("datum", { kind: "Agreement", value: loan });
const loanRef = ref(9);

const common = {
  walletUtxos: [ref(1), ref(2)],
  ownerKeyHash: B.payment_key_hash,
  changeAddress: addr(0x22),
  vaultAddress: vault,
  authPolicy,
  principalUnit: unit,
  maxFee: 2_000_000n,
  maxTopUp: 2_000_000n,
  slotZeroMs: SLOT0,
  slotLengthMs: 1000n,
};

function tagged(
  action: string,
  entity: string,
  version: bigint,
  role: string,
  ordinal: bigint,
  address: string,
  lovelace: bigint,
  tokens = 0n,
): XRayOutput {
  const tag = {
    kind: "SettlementTag",
    protocol_version: 1n,
    action: { kind: action },
    entity_id: entity,
    state_version: version,
    role: { kind: role },
    ordinal,
  } as AbiRoot<"tag">;
  return {
    address,
    lovelace: String(lovelace),
    assets: tokens ? [{ unit, quantity: String(tokens) }] : [],
    datum: { kind: "inline", cbor: encodeAbi("tag", tag) },
  };
}
const change: XRayOutput = {
  address: addr(0x22),
  lovelace: "50000000",
  assets: [],
};

function xray(outputs: XRayOutput[], extra: Partial<XRay> = {}): XRay {
  return {
    bodyHash: "aa".repeat(32),
    networkId: 0,
    validity: { lowerSlot: 2000, upperSlot: 2090 },
    fee: "600000",
    inputs: [ref(1), loanRef],
    referenceInputs: [],
    collateral: [ref(2)],
    requiredSigners: [B.payment_key_hash],
    mint: [],
    withdrawals: [],
    outputs,
    certificates: 0,
    governanceActions: 0,
    witnessSigners: [],
    isValid: true,
    hasAuxiliaryData: false,
    unrecognizedFields: [],
    ...extra,
  };
}
const fields = (x: XRay, want: LoanExpectation) =>
  checkLoanTx(x, want).map((m) => m.field);

describe("full repayment", () => {
  const want = {
    ...common,
    action: "repay",
    loan: { ref: loanRef, cbor: loanCbor },
  } as LoanExpectation;
  const outs = () => [
    tagged(
      "RepayTag",
      loan.id,
      2n,
      "Repayment",
      0n,
      addr(0x11),
      1_200_000n,
      1_100n,
    ),
    tagged("RepayTag", loan.id, 2n, "Collateral", 0n, addr(0x22), 10_000_000n),
    tagged(
      "RepayTag",
      loan.id,
      2n,
      "Reserve",
      0n,
      addr(0x33),
      1_200_000n,
      300n,
    ),
    tagged(
      "RepayTag",
      loan.id,
      2n,
      "Reserve",
      1n,
      addr(0x44),
      1_200_000n,
      200n,
    ),
    tagged("RepayTag", loan.id, 2n, "StateDeposit", 0n, addr(0x22), 4_000_000n),
    change,
  ];
  const burn = { mint: [{ unit: authPolicy + loan.id, quantity: "-1" }] };

  it("approves the exact settlement", () => {
    expect(checkLoanTx(xray(outs(), burn), want)).toEqual([]);
  });
  it("refuses a redirected repayment or a short reserve", () => {
    const o = outs();
    o[0] = tagged(
      "RepayTag",
      loan.id,
      2n,
      "Repayment",
      0n,
      addr(0x66),
      1_200_000n,
      1_100n,
    );
    expect(fields(xray(o, burn), want)).toContain("payout.repayment.address");
    const p = outs();
    p[2] = tagged(
      "RepayTag",
      loan.id,
      2n,
      "Reserve",
      0n,
      addr(0x33),
      1_200_000n,
      299n,
    );
    expect(fields(xray(p, burn), want)).toContain("payout.reserve[0].tokens");
  });
  it("refuses a missing burn, a missing payout, or untagged value elsewhere", () => {
    expect(fields(xray(outs()), want)).toContain("mint");
    expect(fields(xray(outs().slice(1), burn), want)).toContain(
      "payout.repayment",
    );
    const stray = { address: addr(0x77), lovelace: "2000000", assets: [] };
    expect(fields(xray([...outs(), stray], burn), want)).toContain("outputs");
  });
  it("refuses repayment after maturity and the wrong signer", () => {
    expect(
      fields(
        xray(outs(), {
          ...burn,
          validity: { lowerSlot: 4950, upperSlot: 5040 },
        }),
        want,
      ),
    ).toContain("validity.maturity");
    const lender = {
      ...want,
      ownerKeyHash: L.payment_key_hash,
    } as LoanExpectation;
    expect(
      fields(
        xray(outs(), { ...burn, requiredSigners: [L.payment_key_hash] }),
        lender,
      ),
    ).toContain("signer.borrower");
  });
});

describe("lender claim at maturity", () => {
  const want = {
    ...common,
    ownerKeyHash: L.payment_key_hash,
    changeAddress: addr(0x11),
    action: "claim",
    loan: { ref: loanRef, cbor: loanCbor },
  } as LoanExpectation;
  const outs = [
    tagged(
      "DefaultTag",
      loan.id,
      2n,
      "DefaultProceeds",
      0n,
      addr(0x11),
      10_000_000n,
      500n,
    ),
    tagged(
      "DefaultTag",
      loan.id,
      2n,
      "StateDeposit",
      0n,
      addr(0x22),
      4_000_000n,
    ),
  ];
  const ok = {
    mint: [{ unit: authPolicy + loan.id, quantity: "-1" }],
    requiredSigners: [L.payment_key_hash],
    validity: { lowerSlot: 5000, upperSlot: 5090 },
  };
  it("approves the claim from maturity on", () => {
    expect(checkLoanTx(xray(outs, ok), want)).toEqual([]);
  });
  it("refuses a claim before maturity or by the borrower", () => {
    expect(
      fields(
        xray(outs, { ...ok, validity: { lowerSlot: 4990, upperSlot: 5080 } }),
        want,
      ),
    ).toContain("validity.maturity");
    const borrower = {
      ...want,
      ownerKeyHash: B.payment_key_hash,
    } as LoanExpectation;
    expect(
      fields(
        xray(outs, { ...ok, requiredSigners: [B.payment_key_hash] }),
        borrower,
      ),
    ).toContain("signer.lender");
  });
  it("refuses proceeds that skip the reserve or the borrower's deposit", () => {
    const short = [
      tagged(
        "DefaultTag",
        loan.id,
        2n,
        "DefaultProceeds",
        0n,
        addr(0x11),
        10_000_000n,
        300n,
      ),
      outs[1]!,
    ];
    expect(fields(xray(short, ok), want)).toContain("payout.proceeds.tokens");
    expect(fields(xray([outs[0]!], ok), want)).toContain("payout.deposit");
  });
});

describe("partial repayment", () => {
  const payment = 550n;
  const debt = 550n;
  const initial = 1_100n;
  const collateral = multiplyDivide(10_000_000n, debt, initial, "ceil");
  const r0 = multiplyDivide(300n, debt, initial, "floor");
  const r1 = multiplyDivide(200n, debt, initial, "floor");
  const next: Agreement = {
    ...loan,
    state_version: 3n,
    remaining_debt: debt,
    remaining_collateral_ada: collateral,
    protectors: [
      { ...loan.protectors[0]!, remaining_reserve: r0 },
      { ...loan.protectors[1]!, remaining_reserve: r1 },
    ],
  };
  const state = (
    value = next,
    lovelace = collateral + 4_000_000n,
    reserve = r0 + r1,
  ): XRayOutput => ({
    address: vault,
    lovelace: String(lovelace),
    assets: [
      { unit: authPolicy + loan.id, quantity: "1" },
      { unit, quantity: String(reserve) },
    ],
    datum: {
      kind: "inline",
      cbor: encodeAbi("datum", { kind: "Agreement", value }),
    },
  });
  const pays = [
    tagged(
      "PartialTag",
      loan.id,
      2n,
      "Repayment",
      0n,
      addr(0x11),
      1_200_000n,
      payment,
    ),
    tagged(
      "PartialTag",
      loan.id,
      2n,
      "Collateral",
      0n,
      addr(0x22),
      10_000_000n - collateral,
    ),
    tagged(
      "PartialTag",
      loan.id,
      2n,
      "Reserve",
      0n,
      addr(0x33),
      1_200_000n,
      300n - r0,
    ),
    tagged(
      "PartialTag",
      loan.id,
      2n,
      "Reserve",
      1n,
      addr(0x44),
      1_200_000n,
      200n - r1,
    ),
    change,
  ];
  const want = {
    ...common,
    action: "partial",
    payment,
    loan: { ref: loanRef, cbor: loanCbor },
  } as LoanExpectation;

  it("approves the exact continuing state and releases", () => {
    expect(checkLoanTx(xray([state(), ...pays]), want)).toEqual([]);
  });
  it("refuses a continuing state with other terms", () => {
    expect(
      fields(xray([state({ ...next, remaining_debt: 551n }), ...pays]), want),
    ).toContain("datum.next");
    expect(
      fields(
        xray([state({ ...next, maturity_ms: next.maturity_ms + 1n }), ...pays]),
        want,
      ),
    ).toContain("datum.next");
    expect(
      fields(xray([state({ ...next, lender: P[2]! }), ...pays]), want),
    ).toContain("datum.next");
  });
  it("refuses an under-collateralised vault or a kept release", () => {
    expect(
      fields(xray([state(next, collateral + 3_000_000n), ...pays]), want),
    ).toContain("vault.lovelace");
    expect(
      fields(xray([state(), ...pays.filter((_, i) => i !== 1)]), want),
    ).toContain("payout.collateral");
  });
  it("refuses a payment of the whole debt", () => {
    const whole = { ...want, payment: 1_100n } as LoanExpectation;
    expect(fields(xray([state(), ...pays]), whole)).toContain(
      "partial.payment",
    );
  });
});

describe("acceptance", () => {
  const offerRef = ref(7);
  const offer = {
    ref: offerRef,
    termsHash: "cd".repeat(32),
    lender: L.payment_key_hash,
    principal: 1_000n,
    interest: 100n,
    collateralAda: 10_000_000n,
    durationMs: 3_600_000n,
    expiryMs: at(9000),
    depositLovelace: 3_000_000n,
    minProtection: 0n,
    maxProtection: 600n,
    maxPremium: 60n,
  };
  const protections = [
    {
      ref: ref(8, 1),
      protector: P[1]!.payment_key_hash,
      reserve: 200n,
      premium: 10n,
      depositLovelace: 3_000_000n,
    },
    {
      ref: ref(8, 0),
      protector: P[0]!.payment_key_hash,
      reserve: 300n,
      premium: 20n,
      depositLovelace: 3_000_000n,
    },
  ];
  const id = "ef".repeat(32);
  const fresh: Agreement = {
    ...loan,
    id,
    state_version: 0n,
    origin_offer_ref: {
      kind: "OutputReference",
      transaction_id: offerRef.txHash,
      output_index: 0n,
    },
    terms_hash: offer.termsHash,
    remaining_debt: 1_100n,
    started_at_ms: at(2000),
    maturity_ms: at(2000) + 3_600_000n,
    deposits: [
      { kind: "DepositRefund", owner: B, lovelace: 4_200_000n, ordinal: 0n },
    ],
    protectors: [
      {
        kind: "ProtectorShare",
        owner: P[0]!,
        original_reserve: 300n,
        remaining_reserve: 300n,
        premium_paid: 20n,
      },
      {
        kind: "ProtectorShare",
        owner: P[1]!,
        original_reserve: 200n,
        remaining_reserve: 200n,
        premium_paid: 10n,
      },
    ],
  };
  const state = (value = fresh): XRayOutput => ({
    address: vault,
    lovelace: String(10_000_000n + 4_200_000n),
    assets: [
      { unit: authPolicy + id, quantity: "1" },
      { unit, quantity: "500" },
    ],
    datum: {
      kind: "inline",
      cbor: encodeAbi("datum", { kind: "Agreement", value }),
    },
  });
  const pays = [
    tagged(
      "AcceptTag",
      id,
      0n,
      "Principal",
      0n,
      addr(0x22),
      1_200_000n,
      1_000n,
    ),
    tagged(
      "AcceptTag",
      id,
      0n,
      "LenderOfferDeposit",
      0n,
      addr(0x11),
      3_000_000n,
    ),
    tagged("AcceptTag", id, 0n, "Premium", 0n, addr(0x33), 1_200_000n, 20n),
    tagged(
      "AcceptTag",
      id,
      0n,
      "ProtectorOfferDeposit",
      0n,
      addr(0x33),
      3_000_000n,
    ),
    tagged("AcceptTag", id, 0n, "Premium", 1n, addr(0x44), 1_200_000n, 10n),
    tagged(
      "AcceptTag",
      id,
      0n,
      "ProtectorOfferDeposit",
      1n,
      addr(0x44),
      3_000_000n,
    ),
    change,
  ];
  const tx = (outputs: XRayOutput[], extra: Partial<XRay> = {}) =>
    xray(outputs, {
      inputs: [ref(1), offerRef, ref(8, 0), ref(8, 1)],
      mint: [{ unit: authPolicy + id, quantity: "1" }],
      ...extra,
    });
  const want = {
    ...common,
    action: "accept",
    offer,
    protections,
    stateDeposit: 4_200_000n,
  } as LoanExpectation;

  it("approves a two-provider acceptance in key order", () => {
    expect(checkLoanTx(tx([state(), ...pays]), want)).toEqual([]);
  });
  it("refuses other terms, owners or maturity in the new state", () => {
    expect(
      fields(tx([state({ ...fresh, original_interest: 101n }), ...pays]), want),
    ).toContain("datum.interest");
    expect(
      fields(tx([state({ ...fresh, borrower: P[2]! }), ...pays]), want),
    ).toContain("datum.borrower");
    expect(
      fields(
        tx([
          state({ ...fresh, maturity_ms: fresh.maturity_ms + 60_000n }),
          ...pays,
        ]),
        want,
      ),
    ).toContain("datum.maturity");
    const swapped = {
      ...fresh,
      protectors: [fresh.protectors[1]!, fresh.protectors[0]!],
    };
    expect(fields(tx([state(swapped), ...pays]), want)).toContain(
      "datum.protector[0]",
    );
  });
  it("refuses a premium paid to someone else, a second mint, or a foreign input", () => {
    const p = [...pays];
    p[2] = tagged(
      "AcceptTag",
      id,
      0n,
      "Premium",
      0n,
      addr(0x66),
      1_200_000n,
      20n,
    );
    expect(fields(tx([state(), ...p]), want)).toContain(
      "payout.premium[0].address",
    );
    expect(
      fields(
        tx([state(), ...pays], {
          mint: [{ unit: authPolicy + id, quantity: "2" }],
        }),
        want,
      ),
    ).toContain("mint");
    expect(
      fields(
        tx([state(), ...pays], {
          inputs: [ref(1), offerRef, ref(8, 0), ref(8, 1), ref(99)],
        }),
        want,
      ),
    ).toContain("inputs");
  });
  it("refuses a window past the offer expiry", () => {
    const late = {
      ...want,
      offer: { ...offer, expiryMs: at(2050) },
    } as LoanExpectation;
    expect(fields(tx([state(), ...pays]), late)).toContain("validity.offer");
  });
});

describe("refinance", () => {
  const offerRef = ref(6);
  const id = "cd".repeat(32);
  const offer = {
    ref: offerRef,
    termsHash: "aa".repeat(32),
    lender: P[2]!.payment_key_hash,
    principal: 1_500n,
    interest: 50n,
    collateralAda: 8_000_000n,
    durationMs: 3_600_000n,
    expiryMs: at(9000),
    depositLovelace: 3_000_000n,
    minProtection: 0n,
    maxProtection: 0n,
    maxPremium: 0n,
  };
  const fresh: Agreement = {
    ...loan,
    id,
    state_version: 0n,
    origin_offer_ref: {
      kind: "OutputReference",
      transaction_id: offerRef.txHash,
      output_index: 0n,
    },
    terms_hash: offer.termsHash,
    original_principal: 1_500n,
    original_interest: 50n,
    remaining_debt: 1_550n,
    original_collateral_ada: 8_000_000n,
    remaining_collateral_ada: 8_000_000n,
    lender: P[2]!,
    protectors: [],
    deposits: [
      { kind: "DepositRefund", owner: B, lovelace: 4_000_000n, ordinal: 0n },
    ],
    started_at_ms: at(2000),
    maturity_ms: at(2000) + 3_600_000n,
    refinance_from: { kind: "Some", value: loan.id },
  };
  const state: XRayOutput = {
    address: vault,
    lovelace: String(12_000_000n),
    assets: [{ unit: authPolicy + id, quantity: "1" }],
    datum: {
      kind: "inline",
      cbor: encodeAbi("datum", { kind: "Agreement", value: fresh }),
    },
  };
  const outs = [
    state,
    tagged(
      "RefinanceTag",
      id,
      0n,
      "Principal",
      0n,
      addr(0x22),
      1_200_000n,
      400n,
    ),
    tagged(
      "RefinanceTag",
      id,
      0n,
      "LenderOfferDeposit",
      0n,
      addr(0x55),
      3_000_000n,
    ),
    tagged(
      "RefinanceTag",
      loan.id,
      2n,
      "Repayment",
      0n,
      addr(0x11),
      1_200_000n,
      1_100n,
    ),
    tagged(
      "RefinanceTag",
      loan.id,
      2n,
      "Collateral",
      0n,
      addr(0x22),
      2_000_000n,
    ),
    tagged(
      "RefinanceTag",
      loan.id,
      2n,
      "Reserve",
      0n,
      addr(0x33),
      1_200_000n,
      300n,
    ),
    tagged(
      "RefinanceTag",
      loan.id,
      2n,
      "Reserve",
      1n,
      addr(0x44),
      1_200_000n,
      200n,
    ),
    tagged(
      "RefinanceTag",
      loan.id,
      2n,
      "StateDeposit",
      0n,
      addr(0x22),
      4_000_000n,
    ),
    change,
  ];
  const extra = {
    inputs: [ref(1), offerRef, loanRef],
    mint: [
      { unit: authPolicy + id, quantity: "1" },
      { unit: authPolicy + loan.id, quantity: "-1" },
    ],
  };
  const want = {
    ...common,
    action: "refinance",
    offer,
    protections: [],
    stateDeposit: 4_000_000n,
    old: { ref: loanRef, cbor: loanCbor },
  } as LoanExpectation;

  it("approves the atomic refinance with the old debt paid in full", () => {
    expect(checkLoanTx(xray(outs, extra), want)).toEqual([]);
  });
  it("refuses an old debt payout short of the remaining debt, or a kept old token", () => {
    const o = [...outs];
    o[3] = tagged(
      "RefinanceTag",
      loan.id,
      2n,
      "Repayment",
      0n,
      addr(0x11),
      1_200_000n,
      1_000n,
    );
    expect(fields(xray(o, extra), want)).toContain(
      "payout.old.repayment.tokens",
    );
    expect(
      fields(xray(outs, { ...extra, mint: [extra.mint[0]!] }), want),
    ).toContain("mint");
  });
  it("refuses a successor that does not record its origin", () => {
    const lost = {
      ...state,
      datum: {
        kind: "inline" as const,
        cbor: encodeAbi("datum", {
          kind: "Agreement",
          value: { ...fresh, refinance_from: { kind: "None" } },
        }),
      },
    };
    expect(fields(xray([lost, ...outs.slice(1)], extra), want)).toContain(
      "datum.refinanceFrom",
    );
  });
});

describe("position assignment", () => {
  // Protector slot 1 (owner 0x44) is sold to buyer 0x66 for 150 units.
  const buyer = owner(0x66);
  const next: Agreement = {
    ...loan,
    state_version: 3n,
    protectors: [loan.protectors[0]!, { ...loan.protectors[1]!, owner: buyer }],
  };
  const state = (value = next, lovelace = 14_000_000n): XRayOutput => ({
    address: vault,
    lovelace: String(lovelace),
    assets: [
      { unit: authPolicy + loan.id, quantity: "1" },
      { unit, quantity: "500" },
    ],
    datum: {
      kind: "inline",
      cbor: encodeAbi("datum", { kind: "Agreement", value }),
    },
  });
  const purchase = (to = addr(0x44), tokens = 150n, ordinal = 1n) =>
    tagged(
      "AssignProtectorTag",
      loan.id,
      2n,
      "Purchase",
      ordinal,
      to,
      1_200_000n,
      tokens,
    );
  const buyerChange: XRayOutput = { ...change, address: addr(0x66) };
  const signers = [B, P[1]!, buyer].map((o) => o.payment_key_hash);
  // Inputs 7 and 8 are the buyer's; 1 and 2 belong to the reviewing wallet.
  const body = (outputs: XRayOutput[], extra: Partial<XRay> = {}) =>
    xray(outputs, {
      inputs: [ref(7), loanRef],
      collateral: [ref(8)],
      requiredSigners: signers,
      ...extra,
    });
  const want = (
    who: Owner,
    extra: Partial<Extract<LoanExpectation, { action: "assign" }>> = {},
  ) =>
    ({
      ...common,
      walletUtxos: who === buyer ? [ref(7), ref(8)] : [ref(1), ref(2)],
      ownerKeyHash: who.payment_key_hash,
      changeAddress: addr(0x66),
      action: "assign",
      loan: { ref: loanRef, cbor: loanCbor },
      position: { kind: "protector", index: 1 },
      buyerAddress: addr(0x66),
      purchase: 150n,
      funder: who === buyer,
      ...extra,
    }) as LoanExpectation;
  const good = [state(), purchase(), buyerChange];

  it("lets the buyer, the seller and the borrower approve the same body", () => {
    for (const who of [buyer, P[1]!, B])
      expect(checkLoanTx(body(good), want(who))).toEqual([]);
  });
  it("refuses a successor that changes anything but the sold owner (T34)", () => {
    for (const changed of [
      { ...next, remaining_debt: 1_099n },
      { ...next, maturity_ms: next.maturity_ms + 1n },
      { ...next, lender: buyer },
      {
        ...next,
        protectors: [
          { ...next.protectors[0]!, owner: buyer },
          next.protectors[1]!,
        ],
      },
      {
        ...next,
        protectors: [
          next.protectors[0]!,
          { ...next.protectors[1]!, remaining_reserve: 199n },
        ],
      },
      { ...next, deposits: [{ ...next.deposits[0]!, owner: buyer }] },
      { ...next, state_version: 2n },
    ])
      expect(
        fields(body([state(changed), purchase(), buyerChange]), want(B)),
      ).toEqual(expect.arrayContaining([expect.stringMatching(/^datum\./)]));
  });
  it("refuses an altered or redirected purchase payment (T35)", () => {
    expect(
      fields(body([state(), purchase(addr(0x55)), buyerChange]), want(P[1]!)),
    ).toContain("payout.purchase.address");
    expect(
      fields(
        body([state(), purchase(addr(0x44), 149n), buyerChange]),
        want(P[1]!),
      ),
    ).toContain("payout.purchase.tokens");
    expect(
      fields(
        body([state(), purchase(addr(0x44), 150n, 0n), buyerChange]),
        want(B),
      ),
    ).toContain("payout.purchase");
  });
  it("refuses a missing or foreign required signer (T33, T42)", () => {
    expect(
      fields(body(good, { requiredSigners: signers.slice(1) }), want(buyer)),
    ).toContain("requiredSigners");
    expect(
      fields(
        body(good, { requiredSigners: [...signers, keyOf(0x77)] }),
        want(buyer),
      ),
    ).toContain("requiredSigners");
    expect(fields(body(good), want(P[0]!))).toContain("signer");
  });
  it("refuses a buyer that already holds a role in the agreement", () => {
    const already = {
      ...want(B),
      buyerAddress: addr(0x33),
      changeAddress: addr(0x33),
    } as LoanExpectation;
    expect(fields(body(good), already)).toContain("buyer");
  });
  it("refuses to spend or pledge a consenting party's own outputs", () => {
    expect(
      fields(body(good, { inputs: [ref(7), ref(1), loanRef] }), want(B)),
    ).toContain("inputs");
    expect(fields(body(good, { collateral: [ref(2)] }), want(P[1]!))).toContain(
      "collateral",
    );
  });
  it("refuses a window past maturity and value taken from the vault", () => {
    expect(
      fields(
        body(good, { validity: { lowerSlot: 4950, upperSlot: 5040 } }),
        want(buyer),
      ),
    ).toContain("validity.maturity");
    expect(
      fields(
        body([state(next, 13_000_000n), purchase(), buyerChange]),
        want(B),
      ),
    ).toContain("vault.lovelace");
  });
});
