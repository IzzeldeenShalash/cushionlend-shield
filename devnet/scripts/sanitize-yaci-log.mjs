import { createInterface } from "node:readline";
import { stripVTControlCharacters } from "node:util";

const sensitive =
  /\b(?:mnemonic|seed phrase|payment key|staking key|private key|signing key|cbor|witness)\b|\bed25519\w*_sk1|\bxprv1|\b[0-9a-f]{128,}\b/i;

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const rawLine of lines) {
  const line = stripVTControlCharacters(rawLine);
  if (!sensitive.test(line)) process.stdout.write(`${line}\n`);
}
