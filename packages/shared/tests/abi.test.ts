import { describe, expect, it } from "vitest";
import golden from "../../../tests/fixtures/abi/v1.json" with { type: "json" };
import {
  type AbiRoot,
  agreementId,
  decodeAbi,
  encodeAbi,
  encodeOutputRef,
  inspectVaultCandidate,
  intervalEligible,
  MAX_DATUM_BYTES,
  termsHash,
  vaultAddress,
} from "../src/index.js";

function vector(root: string, name: string): string {
  const entry = golden.vectors.find(
    (row) => row.root === root && row.name === name,
  );
  if (!entry) throw new Error(`Missing ABI vector ${root}.${name}.`);
  return entry.cbor;
}

const scriptHash = "c1".repeat(28);
const identity = {
  scriptHash,
  config: decodeAbi("config", vector("config", "preprod")),
};
const address = vaultAddress(identity);
const { principal_asset: asset } = identity.config;
const principal = asset.policy_id + asset.asset_name;
const agreementDatum = decodeAbi("datum", vector("datum", "agreementMaximum"));
const lenderDatum = decodeAbi("datum", vector("datum", "lending"));
if (
  agreementDatum.kind !== "Agreement" ||
  lenderDatum.kind !== "LendingOffer"
) {
  throw new Error("Fixture has the wrong vault datum.");
}
const loan = agreementDatum.value;
const auth = scriptHash + loan.id;
const validLoan = {
  address,
  inlineDatum: encodeAbi("datum", agreementDatum),
  value: {
    lovelace:
      loan.remaining_collateral_ada +
      loan.deposits.reduce((sum, deposit) => sum + deposit.lovelace, 0n),
    [principal]: loan.protectors.reduce(
      (sum, share) => sum + share.remaining_reserve,
      0n,
    ),
    [auth]: 1n,
  },
  hasReferenceScript: false,
};

describe("CIP-57 ABI", () => {
  it("pins canonical encodings and hashes the actual offer reference", () => {
    expect(encodeOutputRef(loan.origin_offer_ref)).toBe(golden.originOfferRef);
    expect(agreementId(loan.origin_offer_ref)).toBe(golden.agreementId);
    expect(termsHash(lenderDatum.value)).toBe(golden.termsHash);
    expect(
      agreementId({ ...loan.origin_offer_ref, output_index: 0n }),
    ).not.toBe(golden.agreementId);
    expect(() =>
      encodeOutputRef({ ...loan.origin_offer_ref, output_index: 65536n }),
    ).toThrow();
    expect(termsHash({ ...lenderDatum.value, interest: 0n })).not.toBe(
      golden.termsHash,
    );
  });

  it("rejects incompatible constructors, excess/trailing bytes, fields, and noncanonical wrappers", () => {
    const encoded = vector("spend", "Accept");
    expect(() => decodeAbi("datum", encoded)).toThrow();
    expect(() => decodeAbi("spend", `${encoded}00`)).toThrow();
    expect(() => decodeAbi("spend", `${encoded}00`, "ledger")).toThrow();
    expect(() => decodeAbi("spend", "00".repeat(12289))).toThrow();
    expect(() => decodeAbi("spend", "d87982d8798080")).toThrow(/canonical/);
    expect(decodeAbi("spend", "d87982d8798080", "ledger")).toEqual(
      decodeAbi("spend", encoded),
    );
    expect(() =>
      encodeAbi("spend", {
        ...decodeAbi("spend", encoded),
        extra: 1n,
      } as AbiRoot<"spend">),
    ).toThrow();
  });
});

describe("vault candidate shape and trusted identity", () => {
  it("accepts a real shape only with the expected address and exact policy and name", () => {
    expect(inspectVaultCandidate(identity, validLoan).status).toBe("candidate");
    const { [auth]: _, ...withoutAuth } = validLoan.value;
    for (const value of [
      withoutAuth,
      { ...withoutAuth, ["c2".repeat(28) + loan.id]: 1n },
      { ...withoutAuth, [scriptHash + "00".repeat(32)]: 1n },
      { ...validLoan.value, [auth]: 2n },
      { ...validLoan.value, [principal]: 0n },
    ]) {
      expect(
        inspectVaultCandidate(identity, { ...validLoan, value }).status,
      ).toBe("invalid-value");
    }
    expect(
      inspectVaultCandidate(
        { ...identity, scriptHash: "ff".repeat(28) },
        validLoan,
      ).status,
    ).toBe("wrong-address");
    expect(
      inspectVaultCandidate(identity, {
        ...validLoan,
        hasReferenceScript: true,
      }).status,
    ).toBe("invalid-value");
  });

  it("rejects a mismatched reference, credentials, version, reserve balance and oversized datum", () => {
    for (const value of [
      { ...loan, version: 2n },
      { ...loan, id: "ff".repeat(32) },
      {
        ...loan,
        lender: { ...loan.lender, payment_key_hash: "ff".repeat(28) },
      },
      { ...loan, remaining_debt: 1n },
      { ...loan, protectors: [...loan.protectors, ...loan.protectors] },
    ]) {
      const inlineDatum = encodeAbi("datum", { kind: "Agreement", value });
      expect(
        inspectVaultCandidate(identity, { ...validLoan, inlineDatum }).status,
      ).toBe("invalid-datum");
    }
    expect(
      inspectVaultCandidate(identity, {
        ...validLoan,
        inlineDatum: "00".repeat(MAX_DATUM_BYTES + 1),
      }).status,
    ).toBe("invalid-datum");
  });

  it("separates lender and protection offers from authenticated agreements and spots malformed funding", () => {
    const lending = {
      ...validLoan,
      inlineDatum: vector("datum", "lending"),
      value: {
        lovelace: lenderDatum.value.deposit_lovelace,
        [principal]: lenderDatum.value.principal,
      },
    };
    const decoded = decodeAbi("datum", vector("datum", "protection"));
    if (decoded.kind !== "ProtectionOffer")
      throw new Error("Fixture has the wrong protection datum.");
    const protection = {
      ...validLoan,
      inlineDatum: vector("datum", "protection"),
      value: {
        lovelace: decoded.value.deposit_lovelace,
        [principal]: decoded.value.reserve,
      },
    };
    for (const output of [lending, protection]) {
      expect(inspectVaultCandidate(identity, output).status).toBe("candidate");
      expect(
        inspectVaultCandidate(identity, {
          ...output,
          value: { ...output.value, ["f1".repeat(28)]: 1n },
        }).status,
      ).toBe("invalid-value");
      expect(
        inspectVaultCandidate(identity, {
          ...output,
          value: { ...output.value, [principal]: 1n },
        }).status,
      ).toBe("invalid-value");
    }
  });

  it("uses the normalized half-open boundary and rejects empty, inverted or wide ranges", () => {
    const deadline = 1_000_000n;
    expect(
      intervalEligible({ lo: 999_999n, hi: deadline }, deadline, "before"),
    ).toBe(true);
    expect(
      intervalEligible({ lo: 999_999n, hi: deadline + 1n }, deadline, "before"),
    ).toBe(false);
    expect(
      intervalEligible(
        { lo: deadline, hi: deadline + 1n },
        deadline,
        "at-or-after",
      ),
    ).toBe(true);
    expect(
      intervalEligible({ lo: 999_999n, hi: deadline }, deadline, "at-or-after"),
    ).toBe(false);
    for (const interval of [
      { lo: deadline, hi: deadline },
      { lo: deadline, hi: deadline - 1n },
      { lo: deadline, hi: deadline + 120_001n },
      { lo: -1n, hi: 1n },
    ]) {
      expect(intervalEligible(interval, deadline, "at-or-after")).toBe(false);
    }
  });
});
