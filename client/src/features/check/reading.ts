/**
 * "Check any transaction": the pure parts of the public checker. Reading a
 * pasted hash, the share link, and a plain-words account of what one
 * transaction does, from its decoded body alone. The account describes;
 * it never calls a transaction safe, and for a transaction this protocol's
 * index does not know it says only what the body shows.
 */

/** A Cardano transaction hash: 32 bytes, lower-case hex. */
export const TX_HASH = /^[0-9a-f]{64}$/;

/**
 * The transaction hash in what someone pasted, or null. Accepts the bare
 * hash in either case, with a "tx:" prefix, or an explorer link that ends
 * in the hash (".../transaction/<hash>" or "...?tx=<hash>").
 */
export function parseTxHash(input: string): string | null {
  const text = input
    .trim()
    .replace(/^tx:\s*/i, "")
    .trim();
  const bare = text.toLowerCase();
  if (TX_HASH.test(bare)) return bare;
  if (!/^https?:\/\//i.test(text)) return null;
  // An explorer or share link: the hash is the last path segment or the tx
  // parameter, and nothing else may be mistaken for it.
  const found = text.match(/(?:\/|[?&]tx=)([0-9a-fA-F]{64})(?:[/?#&]|$)/);
  return found?.[1] ? found[1].toLowerCase() : null;
}

/** The public link that opens the checker on one transaction. */
export function shareLink(origin: string, hash: string): string {
  return `${origin.replace(/\/+$/, "")}/check?tx=${hash}`;
}

/* ------------------------------------------------------------- the facts */

export type TxAsset = { unit: string; quantity: string };

export type TxOutputFacts = {
  address: string;
  lovelace: string;
  assets: TxAsset[];
  /** The payment credential is a script. */
  script: boolean;
  /** The address is one of this deployment's vaults. */
  vault: boolean;
};

/** What the reading needs from a decoded transaction body. */
export type TxFacts = {
  /** False when the ledger failed the transaction's scripts. */
  valid: boolean;
  inputs: number;
  referenceInputs: number;
  outputs: TxOutputFacts[];
  /** Lovelace. */
  fee: string;
  /** Lovelace taken as collateral if the scripts fail, when stated. */
  totalCollateral?: string;
  mint: TxAsset[];
  withdrawals: number;
  certificates: number;
  governanceActions: number;
  requiredSigners: number;
  /** A script data hash is present: Plutus scripts had to approve it. */
  scripts: boolean;
  metadata: boolean;
  /** This protocol's index recorded events in it; null when it did not. */
  protocol: { kind: string; events: number } | null;
};

export type Reading = {
  /** True when this protocol's index knows the transaction. */
  protocol: boolean;
  headline: string;
  lines: string[];
  caveat: string;
};

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Lovelace as ADA, exact, without trailing zeros: "1,234.5 ADA". */
export function adaText(lovelace: string | bigint): string {
  const l = BigInt(lovelace);
  const sign = l < 0n ? "−" : "";
  const abs = l < 0n ? -l : l;
  const whole = (abs / 1_000_000n).toLocaleString("en-US");
  const frac = (abs % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${sign}${whole}${frac ? `.${frac}` : ""} ADA`;
}

/**
 * A token's name for people: a known name by unit or by policy, else its
 * printable asset name with its policy's start, else the policy alone.
 */
export function assetLabel(
  unit: string,
  names: Record<string, string> = {},
): string {
  const known = names[unit] ?? names[unit.slice(0, 56)];
  if (known) return known;
  const policy = unit.slice(0, 56);
  // A CIP-67 label (e.g. 0014df10 for CIP-68 fungible tokens) is not text.
  const nameHex = unit
    .slice(56)
    .replace(/^0[0-9a-f]{6}0(?=(?:[0-9a-f]{2})+$)/, "");
  let name = "";
  for (let i = 0; i + 1 < nameHex.length; i += 2) {
    const c = Number.parseInt(nameHex.slice(i, i + 2), 16);
    if (c < 0x20 || c > 0x7e) {
      name = "";
      break;
    }
    name += String.fromCharCode(c);
  }
  const short = `${policy.slice(0, 8)}…${policy.slice(-4)}`;
  return name ? `${name} (policy ${short})` : `token of policy ${short}`;
}

const KIND_WORDS: Record<string, string> = {
  Borrow: "loan opening",
  Repay: "repayment",
  Lend: "lending offer",
  Protect: "protection commitment",
  Default: "default claim",
  Refinance: "refinancing",
  Transfer: "position transfer",
  Withdraw: "offer withdrawal",
  Update: "agreement update",
};

const CAVEAT =
  "This is what the transaction does, read from its body on chain. It is not a verdict that the transaction, or any address in it, is safe.";

/** What a transaction does, in plain sentences, from its body alone. */
export function describeTransaction(
  facts: TxFacts,
  names: Record<string, string> = {},
): Reading {
  const known = facts.protocol !== null && facts.protocol.events > 0;
  const word = known ? KIND_WORDS[facts.protocol?.kind ?? ""] : undefined;
  const headline = known
    ? `This is a CushionLend Shield ${word ?? "protocol"} transaction, recorded by the protocol's index.`
    : "This protocol's index has no record of this transaction. This is what the transaction does.";

  const lines: string[] = [];
  if (!facts.valid) {
    lines.push(
      `The ledger failed its scripts, so its inputs were not spent and its outputs were not created; ${
        facts.totalCollateral
          ? `${adaText(facts.totalCollateral)} of collateral was taken instead.`
          : "its collateral was taken instead."
      }`,
    );
  }
  const spend = facts.valid ? "It spends" : "It would have spent";
  lines.push(
    `${spend} ${plural(facts.inputs, "input")}${
      facts.referenceInputs
        ? ` and reads ${plural(facts.referenceInputs, "reference input")} without spending ${facts.referenceInputs === 1 ? "it" : "them"}`
        : ""
    }.`,
  );

  const outputs = facts.outputs;
  const wallets = outputs.filter((o) => !o.script).length;
  const scripts = outputs.length - wallets;
  const to = (n: number, what: string) =>
    n === 1 ? `1 to a ${what} address` : `${n} to ${what} addresses`;
  const create = facts.valid ? "It creates" : "It would have created";
  lines.push(
    outputs.length === 0
      ? `${create} no outputs.`
      : outputs.length === 1
        ? `${create} 1 output, to a ${scripts ? "script" : "wallet"} address.`
        : `${create} ${plural(outputs.length, "output")}: ${[
            wallets ? to(wallets, "wallet") : "",
            scripts ? to(scripts, "script") : "",
          ]
            .filter(Boolean)
            .join(" and ")}.`,
  );
  if (outputs.length) {
    const total = outputs.reduce((s, o) => s + BigInt(o.lovelace), 0n);
    const tokens = new Map<string, bigint>();
    for (const o of outputs)
      for (const a of o.assets)
        tokens.set(a.unit, (tokens.get(a.unit) ?? 0n) + BigInt(a.quantity));
    const list = [...tokens].map(
      ([unit, q]) => `${q.toLocaleString("en-US")} ${assetLabel(unit, names)}`,
    );
    lines.push(
      `Together the outputs hold ${adaText(total)}${
        list.length ? ` and ${list.join(", ")}` : ""
      }.`,
    );
  }
  const vaults = outputs.filter((o) => o.vault).length;
  if (vaults)
    lines.push(
      `${vaults === 1 ? "One output is" : `${vaults} outputs are`} at this protocol's vault, where only the protocol's validator can release it.`,
    );

  lines.push(
    facts.scripts
      ? "It carries script data, so at least one Plutus smart-contract script had to approve it."
      : "It carries no script data, so no Plutus smart-contract script ran.",
  );

  const minted = facts.mint.filter((m) => BigInt(m.quantity) > 0n);
  const burned = facts.mint.filter((m) => BigInt(m.quantity) < 0n);
  const amounts = (xs: TxAsset[]) =>
    xs
      .map((m) => {
        const q = BigInt(m.quantity);
        return `${(q < 0n ? -q : q).toLocaleString("en-US")} ${assetLabel(m.unit, names)}`;
      })
      .join(", ");
  if (minted.length) lines.push(`It mints ${amounts(minted)}.`);
  if (burned.length) lines.push(`It burns ${amounts(burned)}.`);
  if (!minted.length && !burned.length)
    lines.push("It mints and burns no tokens.");

  if (facts.withdrawals)
    lines.push(
      `It withdraws staking rewards from ${plural(facts.withdrawals, "account")}.`,
    );
  if (facts.certificates)
    lines.push(
      `It carries ${plural(facts.certificates, "certificate")} (stake registration, delegation or similar).`,
    );
  if (facts.governanceActions)
    lines.push(
      `It carries ${plural(facts.governanceActions, "governance vote or proposal", "governance votes or proposals")}.`,
    );
  if (facts.requiredSigners)
    lines.push(
      `It names ${plural(facts.requiredSigners, "key")} that had to sign it.`,
    );
  if (facts.metadata) lines.push("It carries metadata.");
  lines.push(
    facts.valid
      ? `It paid a network fee of ${adaText(facts.fee)}.`
      : `Its stated network fee was ${adaText(facts.fee)}.`,
  );

  return { protocol: known, headline, lines, caveat: CAVEAT };
}
