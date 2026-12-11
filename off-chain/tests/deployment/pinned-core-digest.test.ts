// The Preprod manifest's CIP-113 core digest is reproducible from any
// checkout: Git stores the pinned blueprint with LF, a Windows checkout may
// hold it with CRLF, and both give the recorded digest.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pinnedCoreDigest } from "../../src/deployment/preprod.js";

const root = new URL("../../../", import.meta.url);
const manifest = JSON.parse(
  readFileSync(new URL("deployments/preprod.json", root), "utf8"),
) as { sha256: { cip113: string } };
const text = readFileSync(new URL("blueprint/cip113-core.json", root), "utf8");
const lf = text.replace(/\r\n/g, "\n");

describe("pinned CIP-113 core digest", () => {
  it("matches the manifest from LF and CRLF checkouts", () => {
    expect(pinnedCoreDigest(Buffer.from(lf))).toBe(manifest.sha256.cip113);
    expect(pinnedCoreDigest(Buffer.from(lf.replace(/\n/g, "\r\n")))).toBe(
      manifest.sha256.cip113,
    );
  });
  it("still detects a changed byte", () => {
    expect(pinnedCoreDigest(Buffer.from(lf.replace("{", "{ ")))).not.toBe(
      manifest.sha256.cip113,
    );
  });
});
