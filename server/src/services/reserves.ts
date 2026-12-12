import { bech32 } from "@scure/base";
import type { Db, Document } from "mongodb";
import type { PublicDeployment } from "../api/read.js";
import { position } from "../indexer/store.js";
import type { ReadScope, ReadService } from "./read.js";
import { decodeCursor, encodeCursor } from "./read.js";

/**
 * Proof of reserves: every output the protocol's scripts hold as the index
 * knows it now (open lending offers, open protection commitments and active
 * agreements), each with its exact value as the indexer read it from the
 * creating transaction. Totals are exact sums of those values; nothing is
 * priced, estimated or filled in, and the ledger stays authoritative.
 */

/** Upper bound on open outputs read per kind; beyond it the reply says so. */
export const MAX_OUTPUTS = 5_000;

export type ReserveKind = "offer" | "protection" | "agreement";
export type AssetClass = "ada" | "principal" | "auth" | "other";

export type ReserveItem = {
  ref: string;
  kind: ReserveKind;
  lane: "native" | "programmable";
  /** The script address the output sits at (the lane's vault). */
  address: string | null;
  /** The agreement it holds, for agreement outputs. */
  loanId: string | null;
  /** The lending offer a commitment protects. */
  offerRef: string | null;
  /** Block and slot of the transaction that created this output. */
  slot: string | null;
  blockHeight: number | null;
  /** Exact output value by unit; null if the index holds no value for it. */
  value: Record<string, string> | null;
  /** Agreement collateral from its datum (lovelace). */
  collateralLovelace: string | null;
  /** Protector reserve held: commitment reserve or agreement remaining reserves. */
  reserve: string | null;
  reserveUnit: string | null;
  /** Lending offer principal from its terms. */
  principal: string | null;
  principalUnit: string | null;
};

type AssetTotal = {
  unit: string;
  class: AssetClass;
  quantity: string;
  outputs: number;
};

type Plain = Record<string, unknown>;
const str = (v: unknown) => String(v);
const big = (v: unknown) => {
  try {
    return BigInt(String(v ?? "0"));
  } catch {
    return 0n;
  }
};
const unitOf = (asset: Plain | undefined) =>
  asset?.policy_id
    ? `${str(asset.policy_id)}${str(asset.asset_name ?? "")}`
    : "lovelace";

/** Classify a unit against the deployment's own policies and assets. */
export function assetClass(
  unit: string,
  scripts: { loanAuthPolicy: string; principalUnit: string | null }[],
): AssetClass {
  if (unit === "lovelace") return "ada";
  if (scripts.some((s) => s.principalUnit === unit)) return "principal";
  if (scripts.some((s) => unit.startsWith(s.loanAuthPolicy))) return "auth";
  return "other";
}

/**
 * Exact totals over reserve items: per asset (agreement auth tokens grouped
 * by policy, as each is a unique token), per kind, and the collateral and
 * protector reserves read from the datums. BigInt throughout.
 */
export function reserveTotals(
  items: readonly ReserveItem[],
  scripts: { loanAuthPolicy: string; principalUnit: string | null }[],
) {
  const keyOf = (unit: string) => {
    const kind = assetClass(unit, scripts);
    return { key: kind === "auth" ? unit.slice(0, 56) : unit, kind };
  };
  const add = (
    into: Map<string, { kind: AssetClass; quantity: bigint; outputs: number }>,
    unit: string,
    quantity: bigint,
  ) => {
    const { key, kind } = keyOf(unit);
    const t = into.get(key) ?? { kind, quantity: 0n, outputs: 0 };
    t.quantity += quantity;
    t.outputs++;
    into.set(key, t);
  };
  const list = (
    m: Map<string, { kind: AssetClass; quantity: bigint; outputs: number }>,
  ): AssetTotal[] =>
    [...m.entries()]
      .sort(([a, x], [b, y]) =>
        x.kind === "ada" ? -1 : y.kind === "ada" ? 1 : a < b ? -1 : 1,
      )
      .map(([unit, t]) => ({
        unit,
        class: t.kind,
        quantity: t.quantity.toString(),
        outputs: t.outputs,
      }));

  const all = new Map<
    string,
    { kind: AssetClass; quantity: bigint; outputs: number }
  >();
  const kinds = new Map<
    ReserveKind,
    {
      outputs: number;
      assets: Map<
        string,
        { kind: AssetClass; quantity: bigint; outputs: number }
      >;
    }
  >();
  let collateral = 0n;
  const reserves = new Map<string, bigint>();
  const principal = new Map<string, bigint>();
  let unvalued = 0;
  for (const item of items) {
    const k = kinds.get(item.kind) ?? { outputs: 0, assets: new Map() };
    k.outputs++;
    kinds.set(item.kind, k);
    if (item.value)
      for (const [unit, q] of Object.entries(item.value)) {
        const quantity = BigInt(q);
        add(all, unit, quantity);
        add(k.assets, unit, quantity);
      }
    else unvalued++;
    if (item.collateralLovelace) collateral += BigInt(item.collateralLovelace);
    if (item.reserve && item.reserveUnit)
      reserves.set(
        item.reserveUnit,
        (reserves.get(item.reserveUnit) ?? 0n) + BigInt(item.reserve),
      );
    if (item.principal && item.principalUnit)
      principal.set(
        item.principalUnit,
        (principal.get(item.principalUnit) ?? 0n) + BigInt(item.principal),
      );
  }
  const order: ReserveKind[] = ["agreement", "protection", "offer"];
  return {
    outputs: items.length,
    unvalued,
    byAsset: list(all),
    byKind: order.map((kind) => {
      const k = kinds.get(kind);
      return {
        kind,
        outputs: k?.outputs ?? 0,
        assets: k ? list(k.assets) : [],
      };
    }),
    collateralLovelace: collateral.toString(),
    reserves: [...reserves.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([unit, q]) => ({ unit, quantity: q.toString() })),
    offeredPrincipal: [...principal.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([unit, q]) => ({ unit, quantity: q.toString() })),
  };
}

/** Payment and stake credentials of a bech32 address (hex), if it decodes. */
export function credentials(address: string) {
  try {
    const bytes = bech32.fromWords(
      bech32.decode(address as `${string}1${string}`, 200).words,
    );
    const type = (bytes[0] ?? 0xff) >> 4;
    const hex = (from: number) =>
      Buffer.from(bytes.slice(from, from + 28)).toString("hex");
    if (type > 7 || bytes.length < 29) return null;
    return {
      paymentScript: (type & 1) === 1,
      payment: hex(1),
      stakeScript: type <= 3 ? (type & 2) === 2 : null,
      stake: type <= 3 && bytes.length >= 57 ? hex(29) : null,
    };
  } catch {
    return null;
  }
}

/** The scripts that hold reserves, from the verified deployment manifest. */
export function reserveScripts(deployment: PublicDeployment | null) {
  return (deployment?.lanes ?? []).map((lane) => {
    const c = credentials(lane.vaultAddress);
    return {
      lane: lane.lane,
      vaultAddress: lane.vaultAddress,
      paymentScriptHash: c?.paymentScript ? c.payment : null,
      stakeCredential: c?.stake ?? null,
      loanAuthPolicy: lane.loanAuthPolicy,
      principalUnit: lane.principalUnit,
    };
  });
}

export class ReservesService {
  constructor(
    readonly db: Db,
    readonly scope: ReadScope,
    readonly read: ReadService,
    readonly deployment: PublicDeployment | null,
  ) {}

  /** Exact output values of these refs, from the transitions that created them. */
  async #values(refs: string[]) {
    const out = new Map<
      string,
      {
        value: Record<string, string> | null;
        slot: string;
        blockHeight: number;
        key: string;
      }
    >();
    for (let i = 0; i < refs.length; i += 1_000) {
      const chunk = refs.slice(i, i + 1_000);
      const hashes = [...new Set(chunk.map((r) => r.split("#")[0]))];
      const docs = await this.db
        .collection("transitions")
        .find(
          {
            ...this.scope,
            txHash: { $in: hashes },
            outputRef: { $in: chunk },
          },
          {
            projection: {
              outputRef: 1,
              value: 1,
              slot: 1,
              txIndex: 1,
              blockHeight: 1,
            },
          },
        )
        .maxTimeMS(5_000)
        .toArray();
      for (const d of docs)
        out.set(str(d.outputRef), {
          value: d.value
            ? Object.fromEntries(
                Object.entries(d.value as Plain).map(([k, v]) => [k, str(v)]),
              )
            : null,
          slot: str(d.slot),
          blockHeight: Number(d.blockHeight),
          key: position({
            slot: str(d.slot),
            txIndex: Number(d.txIndex),
            outputRef: str(d.outputRef),
          }),
        });
    }
    return out;
  }

  /** Every open protocol output, newest first, with exact values. */
  async #items() {
    const lanes = new Map(
      (this.deployment?.lanes ?? []).map((l) => [l.lane, l]),
    );
    const [offers, protection, agreements] = await Promise.all([
      this.db
        .collection("offers")
        .find(
          { ...this.scope, status: "open" },
          {
            projection: {
              ref: 1,
              lane: 1,
              asset: 1,
              "terms.principal": 1,
              position: 1,
            },
          },
        )
        .limit(MAX_OUTPUTS + 1)
        .maxTimeMS(5_000)
        .toArray(),
      this.db
        .collection("protectionOffers")
        .find(
          { ...this.scope, status: "open" },
          {
            projection: {
              ref: 1,
              lane: 1,
              offerRef: 1,
              reserve: 1,
              position: 1,
            },
          },
        )
        .limit(MAX_OUTPUTS + 1)
        .maxTimeMS(5_000)
        .toArray(),
      this.db
        .collection("agreements")
        .find(
          { ...this.scope, status: "active" },
          {
            projection: {
              loanId: 1,
              lane: 1,
              currentRef: 1,
              "datumSnapshot.principal_asset": 1,
              "datumSnapshot.remaining_collateral_ada": 1,
              "datumSnapshot.protectors": 1,
              position: 1,
            },
          },
        )
        .limit(MAX_OUTPUTS + 1)
        .maxTimeMS(5_000)
        .toArray(),
    ]);
    const truncated =
      offers.length > MAX_OUTPUTS ||
      protection.length > MAX_OUTPUTS ||
      agreements.length > MAX_OUTPUTS;
    const laneOf = (d: Document) => d.lane as "native" | "programmable";
    const base = (d: Document, ref: string, kind: ReserveKind) => ({
      ref,
      kind,
      lane: laneOf(d),
      address: lanes.get(laneOf(d))?.vaultAddress ?? null,
      loanId: null as string | null,
      offerRef: null as string | null,
      collateralLovelace: null as string | null,
      reserve: null as string | null,
      reserveUnit: null as string | null,
      principal: null as string | null,
      principalUnit: null as string | null,
      fallbackKey: str(d.position ?? "000000000000:00000:00000"),
    });
    const raw = [
      ...offers.slice(0, MAX_OUTPUTS).map((d) => ({
        ...base(d, str(d.ref), "offer"),
        principal: str((d.terms as Plain | undefined)?.principal ?? "0"),
        principalUnit: str(d.asset ?? "") || "lovelace",
      })),
      ...protection.slice(0, MAX_OUTPUTS).map((d) => ({
        ...base(d, str(d.ref), "protection"),
        offerRef: str(d.offerRef),
        reserve: str(d.reserve),
        reserveUnit: lanes.get(laneOf(d))?.principalUnit ?? null,
      })),
      ...agreements.slice(0, MAX_OUTPUTS).map((d) => {
        const v = (d.datumSnapshot as Plain | undefined) ?? {};
        const shares = (v.protectors as Plain[] | undefined) ?? [];
        return {
          ...base(d, str(d.currentRef), "agreement"),
          loanId: str(d.loanId),
          collateralLovelace: big(v.remaining_collateral_ada).toString(),
          reserve: shares
            .reduce((n, s) => n + big(s.remaining_reserve), 0n)
            .toString(),
          reserveUnit: unitOf(v.principal_asset as Plain | undefined),
        };
      }),
    ];
    const values = await this.#values(raw.map((r) => r.ref));
    const items = raw
      .map(({ fallbackKey, ...r }) => {
        const v = values.get(r.ref);
        return {
          key: v?.key ?? fallbackKey,
          item: {
            ...r,
            slot: v?.slot ?? null,
            blockHeight: v?.blockHeight ?? null,
            value: v?.value ?? null,
          } satisfies ReserveItem,
        };
      })
      .sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? 1 : -1));
    return { items, truncated };
  }

  async reserves(query: {
    kind?: ReserveKind;
    cursor?: string;
    limit: number;
  }) {
    const [freshness, tip, { items, truncated }] = await Promise.all([
      this.read.freshness(),
      this.read.indexTip(),
      this.#items(),
    ]);
    const scripts = reserveScripts(this.deployment);
    const totals = reserveTotals(
      items.map((i) => i.item),
      scripts,
    );
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const listed = items.filter(
      (i) =>
        (!query.kind || i.item.kind === query.kind) &&
        (after === null || i.key < after),
    );
    const page = listed.slice(0, query.limit);
    const last = page.at(-1);
    return {
      asOf: {
        indexedHeight: freshness.indexedHeight,
        tipHeight: freshness.tipHeight,
        slot: tip?.slot ?? null,
        blockHash: tip?.blockHash ?? null,
        stale: freshness.stale,
        staleReason: freshness.staleReason,
        coverageStartHeight: freshness.coverageStartHeight,
      },
      scripts,
      truncated,
      totals,
      items: page.map((i) => i.item),
      nextCursor:
        listed.length > query.limit && last ? encodeCursor(last.key) : null,
    };
  }
}
