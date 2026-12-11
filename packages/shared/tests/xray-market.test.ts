import { describe, expect, it } from "vitest";
import golden from "../../../tests/fixtures/abi/v1.json" with { type: "json" };
import { type AbiRoot, decodeAbi, encodeAbi } from "../src/index.js";
import type { XRay, XRayOutput } from "../src/xray/decode.js";
import { checkMarketTx, type MarketExpectation } from "../src/xray/market.js";

const vec = (root: string, name: string) => {
  const row = golden.vectors.find((r) => r.root === root && r.name === name);
  if (!row) throw new Error(`missing ${root}.${name}`);
  return row.cbor;
};
const lending = decodeAbi("datum", vec("datum", "lending")) as Extract<
  AbiRoot<"datum">,
  { kind: "LendingOffer" }
>;
// The app always posts unseeded offers.
const offer = { ...lending.value, seed_ref: { kind: "None" as const } };
const offerCbor = encodeAbi("datum", { kind: "LendingOffer", value: offer });
const owner = offer.lender.payment_key_hash;
const unit = offer.principal_asset.policy_id + offer.principal_asset.asset_name;
const vault = "addr_test1wqzq0utuxuwq3c9shyw8ca2d3cml9r6983l5netg4sxxp2sm3zrkc";
const me = "addr_test1qme";
const ref = (n: number) => ({
  txHash: n.toString(16).padStart(64, "0"),
  outputIndex: 0,
});

const base: Omit<MarketExpectation, "action"> = {
  walletUtxos: [ref(1), ref(2)],
  changeAddress: me,
  ownerKeyHash: owner,
  vaultAddress: vault,
  principalUnit: unit,
  maxFee: 2_000_000n,
} as never;

const postWant: MarketExpectation = {
  ...base,
  action: "post-offer",
  terms: {
    principal: offer.principal,
    interest: offer.interest,
    collateralAda: offer.collateral_ada,
    durationMs: offer.duration_ms,
    expiryMs: offer.expiry_ms,
    minProtection: offer.min_protection,
    maxProtection: offer.max_protection,
    maxPremium: offer.max_premium,
    depositLovelace: offer.deposit_lovelace,
    allowedBorrower:
      offer.allowed_borrower.kind === "Some"
        ? offer.allowed_borrower.value
        : null,
  },
} as MarketExpectation;

function xray(outputs: XRayOutput[], extra: Partial<XRay> = {}): XRay {
  return {
    bodyHash: "aa".repeat(32),
    networkId: 0,
    validity: { lowerSlot: 1000, upperSlot: 1090 },
    fee: "300000",
    inputs: [ref(1)],
    referenceInputs: [],
    collateral: [],
    requiredSigners: [owner],
    mint: [],
    withdrawals: [],
    outputs,
    certificates: 0,
    governanceActions: 0,
    witnessSigners: [],
    isValid: true,
    unrecognizedFields: [],
    ...extra,
  } as XRay;
}
const locked = (
  datum = offerCbor,
  principal = offer.principal,
): XRayOutput => ({
  address: vault,
  lovelace: offer.deposit_lovelace.toString(),
  assets: [{ unit, quantity: principal.toString() }],
  datum: { kind: "inline", cbor: datum },
});
const change: XRayOutput = { address: me, lovelace: "5000000", assets: [] };
const fields = (x: XRay, want = postWant) =>
  checkMarketTx(x, want).map((m) => m.field);

describe("market X-Ray check", () => {
  it("approves the exact offer the user entered", () => {
    expect(checkMarketTx(xray([locked(), change]), postWant)).toEqual([]);
  });

  it("rejects every mutation of a posted offer", () => {
    expect(
      fields(xray([locked(undefined, offer.principal + 1n), change])),
    ).toContain("vault.principal");
    expect(
      fields(xray([locked(), { ...change, address: "addr_test1qthief" }])),
    ).toContain("outputs");
    expect(fields(xray([change]))).toContain("vaultOutputs");
    expect(fields(xray([locked(), locked(), change]))).toContain(
      "vaultOutputs",
    );
    expect(fields(xray([locked(), change], { inputs: [ref(9)] }))).toContain(
      "inputs",
    );
    expect(
      fields(xray([locked(), change], { mint: [{ unit, quantity: "1" }] })),
    ).toContain("mint");
    expect(fields(xray([locked(), change], { fee: "2000001" }))).toContain(
      "fee",
    );
    expect(
      fields(
        xray([locked(), change], {
          validity: { lowerSlot: 1000, upperSlot: 1200 },
        }),
      ),
    ).toContain("validity");
    expect(
      fields(xray([locked(), change], { validity: { lowerSlot: 1000 } })),
    ).toContain("validity");
    expect(
      fields(xray([locked(), change], { requiredSigners: ["bb".repeat(28)] })),
    ).toContain("requiredSigners");
    expect(
      fields(xray([locked(), change], { unrecognizedFields: [99] })),
    ).toContain("unrecognizedFields");
    expect(fields(xray([locked(), change], { certificates: 1 }))).toContain(
      "sideEffects",
    );
    expect(fields(xray([locked(), change], { networkId: 1 }))).toContain(
      "networkId",
    );
    expect(
      fields(xray([locked(), change], { collateral: [ref(7)] })),
    ).toContain("collateral");
  });

  it("reads the datum itself: changed terms, owner or role are refused", () => {
    const tweak = (value: typeof offer) =>
      encodeAbi("datum", { kind: "LendingOffer", value });
    expect(
      fields(
        xray([
          locked(tweak({ ...offer, interest: offer.interest + 1n })),
          change,
        ]),
      ),
    ).toContain("datum.interest");
    expect(
      fields(
        xray([
          locked(tweak({ ...offer, expiry_ms: offer.expiry_ms + 1n })),
          change,
        ]),
      ),
    ).toContain("datum.expiry");
    expect(
      fields(
        xray([
          locked(
            tweak({
              ...offer,
              lender: { ...offer.lender, payment_key_hash: "cc".repeat(28) },
            }),
          ),
          change,
        ]),
      ),
    ).toContain("datum.lender");
    expect(
      fields(xray([locked(vec("datum", "protection")), change])),
    ).toContain("datum.kind");
    expect(
      fields(
        xray([
          { ...locked(), datum: { kind: "inline", cbor: "d87980" } },
          change,
        ]),
      ),
    ).toContain("vault.datum");
    expect(
      fields(
        xray([
          { ...locked(), datum: { kind: "hash", hash: "00".repeat(32) } },
          change,
        ]),
      ),
    ).toContain("vault.datum");
  });

  it("checks a cancellation refund in full", () => {
    const target = ref(5);
    const want = {
      ...base,
      action: "cancel-offer",
      target,
      locked: { lovelace: offer.deposit_lovelace, principal: offer.principal },
      maxTopUp: 1_000_000n,
    } as MarketExpectation;
    const refund: XRayOutput = {
      address: me,
      lovelace: offer.deposit_lovelace.toString(),
      assets: [{ unit, quantity: offer.principal.toString() }],
      datum: {
        kind: "inline",
        cbor: vec("tag", "CancelLenderTag.Cancellation"),
      },
    };
    const tx = (outs: XRayOutput[], extra: Partial<XRay> = {}) =>
      xray(outs, { inputs: [ref(1), target], collateral: [ref(2)], ...extra });
    expect(checkMarketTx(tx([refund, change]), want)).toEqual([]);
    expect(fields(tx([refund, change], { inputs: [ref(1)] }), want)).toContain(
      "inputs.target",
    );
    expect(
      fields(tx([{ ...refund, address: "addr_test1qthief" }, change]), want),
    ).toContain("outputs");
    expect(
      fields(
        tx([{ ...refund, assets: [{ unit, quantity: "1" }] }, change]),
        want,
      ),
    ).toContain("refund");
    expect(fields(tx([{ ...refund, lovelace: "1" }, change]), want)).toContain(
      "refund.lovelace",
    );
    expect(
      fields(
        tx([
          {
            ...refund,
            datum: {
              kind: "inline",
              cbor: vec("tag", "CancelProtectionTag.Cancellation"),
            },
          },
          change,
        ]),
        want,
      ),
    ).toContain("refund.tag");
    expect(fields(tx([refund, locked()]), want)).toContain("vaultOutputs");
  });
});
