import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { blake2b, bytesToHex, HexBlob, PlutusData } from "@meshsdk/core-cst";
import {
  agreementId,
  decodeAbi,
  encodeAbi,
  encodeOutputRef,
  termsHash,
} from "../packages/shared/dist/index.js";
import { cases, offer, offerRef } from "../tests/fixtures/abi/samples.mjs";

function aiken(args) {
  const result = spawnSync("aiken", args, { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

function plist(list) {
  return Array.from({ length: list.getLength() }, (_, index) =>
    uplc(list.get(index)),
  ).join(", ");
}

function uplc(data) {
  const constr = data.asConstrPlutusData();
  const list = data.asList();
  const integer = data.asInteger();
  const bytes = data.asBoundedBytes();
  if (constr)
    return `Constr ${constr.getAlternative()} [${plist(constr.getData())}]`;
  if (list) return `List [${plist(list)}]`;
  if (integer !== undefined) return `I ${integer}`;
  if (bytes) return `B #${bytesToHex(bytes)}`;
  throw new Error("Unexpected Plutus data kind.");
}

function evaluate(script, cbor) {
  const args = cbor.map(
    (hex) => `(con data (${uplc(PlutusData.fromCbor(HexBlob(hex)))}))`,
  );
  const result = aiken(["uplc", "eval", "-c", script, ...args]).result;
  return [...result.matchAll(/B #([a-f0-9]+)/g)].map((match) => match[1]);
}

const target = new URL("../tests/fixtures/abi/v1.json", import.meta.url);
const temporary = mkdtempSync(join(tmpdir(), "shield-abi-"));
try {
  const paths = Object.fromEntries(
    ["abi_schema", "abi_hashes", "abi_tag_hash"].map((name) => {
      const path = join(temporary, `${name}.cbor`);
      const exported = aiken([
        "export",
        "-m",
        "shield/types",
        "-n",
        name,
        "on-chain",
      ]);
      writeFileSync(path, exported.compiledCode);
      return [name, path];
    }),
  );
  const samples = Object.entries(cases);
  const defaults = samples.map(([name, entries]) =>
    encodeAbi(name, entries[0][1]),
  );
  const vectors = [];
  for (const [index, [root, entries]] of samples.entries()) {
    for (const [name, value] of entries) {
      const cbor = encodeAbi(root, value);
      const args = defaults.with(index, cbor);
      if (
        !isDeepStrictEqual(evaluate(paths.abi_schema, args), args) ||
        !isDeepStrictEqual(decodeAbi(root, cbor), value)
      ) {
        throw new Error(
          `Canonical serialization disagreement in ${root}.${name}.`,
        );
      }
      vectors.push({ root, name, cbor });
    }
  }
  const encodedRef = encodeOutputRef(offerRef);
  const offerCbor = encodeAbi("datum", { kind: "LendingOffer", value: offer });
  const nakedOffer = PlutusData.fromCbor(HexBlob(offerCbor))
    .asConstrPlutusData()
    .getData()
    .get(0)
    .toCbor();
  const hashes = [agreementId(offerRef), termsHash(offer)];
  if (
    !isDeepStrictEqual(
      evaluate(paths.abi_hashes, [encodedRef, nakedOffer]),
      hashes,
    )
  ) {
    throw new Error("Aiken/TypeScript protocol hash disagreement.");
  }
  const output = `${JSON.stringify({ version: 1, originOfferRef: encodedRef, agreementId: hashes[0], termsHash: hashes[1], vectors }, null, 2)}\n`;
  if (process.argv.includes("--write")) {
    writeFileSync(target, output);
  } else if (readFileSync(target, "utf8").replaceAll("\r\n", "\n") !== output) {
    throw new Error("ABI serialization differs from the committed vectors.");
  }
  console.log(
    `Verified ${vectors.length} exact Mesh/Aiken CBOR vectors and two BLAKE2b-256 hashes.`,
  );
  const tags = vectors
    .filter(({ root }) => root === "tag")
    .map(({ name, cbor }) => {
      const [hash] = evaluate(paths.abi_tag_hash, [cbor]);
      if (hash !== blake2b.hash(HexBlob(cbor), 32))
        throw new Error(`Settlement tag hash disagreement in ${name}.`);
      return { name, cbor, hash };
    });
  const tagFixture = new URL(
    "../tests/fixtures/kernel/tag-hashes.json",
    import.meta.url,
  );
  const tagOutput = `${JSON.stringify(tags, null, 2)}\n`;
  if (process.argv.includes("--write")) writeFileSync(tagFixture, tagOutput);
  else if (
    readFileSync(tagFixture, "utf8").replaceAll("\r\n", "\n") !== tagOutput
  )
    throw new Error("Settlement tag fixture drift.");
  console.log(
    `Verified ${tags.length} canonical Aiken/Mesh settlement tag hashes.`,
  );
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
