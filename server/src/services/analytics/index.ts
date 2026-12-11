import type { Db, Document } from "mongodb";
import type { Freshness } from "../../api/schemas.js";
import type { ReadScope, ReadService } from "../read.js";
import { creditSummary } from "./credit-summary.js";

/**
 * Aggregates recomputed from the derived index on every request (MCP F12,
 * F17, F20). Every figure is a sum or count of confirmed, indexed chain
 * events inside the stated coverage; nothing is estimated, extrapolated or
 * filled in. The ledger stays authoritative.
 */

/** Upper bound on documents one aggregate reads; beyond it the reply says so. */
export const MAX_DOCS = 5_000;
/** The transaction counts' window, in days of chain time. */
const WINDOW_DAYS = 30;
/** Days in the daily series of protocol transactions. */
const SERIES_DAYS = 365;
/** Hours in the hourly series (the 1D view). */
const SERIES_HOURS = 24;

type Plain = Record<string, unknown>;
const big = (v: unknown) => {
  try {
    return BigInt(String(v ?? "0"));
  } catch {
    return 0n;
  }
};
const unitOf = (asset: Plain | undefined) =>
  asset?.policy_id
    ? `${String(asset.policy_id)}${String(asset.asset_name ?? "")}`
    : "lovelace";

export type Coverage = Freshness & {
  /** True only when the index is current; otherwise figures are partial. */
  complete: boolean;
  rollbacks: number;
  lastRollback: { height: number; rejoinHeight: number } | null;
  label: string;
};

export type Outcome =
  | "active"
  | "repaid"
  | "defaulted"
  | "refinanced"
  | "closed-unclassified";

const OUTCOME: Record<string, Outcome> = {
  RepayTag: "repaid",
  DefaultTag: "defaulted",
  RefinanceTag: "refinanced",
};

export class AnalyticsService {
  constructor(
    readonly db: Db,
    readonly scope: ReadScope,
    readonly read: ReadService,
  ) {}

  async coverage(): Promise<Coverage> {
    const freshness = await this.read.freshness();
    const checkpoint = await this.db
      .collection("indexerCheckpoints")
      .findOne(this.scope, { projection: { orphaned: 1 } });
    const orphaned = (checkpoint?.orphaned as Plain[] | undefined) ?? [];
    const last = orphaned.at(-1);
    const complete = !freshness.stale;
    const range =
      freshness.coverageStartHeight === null
        ? "no indexed blocks"
        : `blocks ${freshness.coverageStartHeight}–${freshness.indexedHeight ?? "?"}`;
    return {
      ...freshness,
      complete,
      rollbacks: orphaned.length,
      lastRollback: last
        ? {
            height: Number(last.height),
            rejoinHeight: Number(last.rejoinHeight),
          }
        : null,
      label: complete
        ? `Complete for this deployment over ${range}.`
        : `Incomplete: ${freshness.staleReason ?? "the index is behind the chain."} Figures cover ${range} only.`,
    };
  }

  /**
   * Protocol transactions in the 30 days of chain time before the indexed
   * cursor, and in the 30 days before those. A transaction is flagged when a
   * settlement tag could not classify one of its agreement events, high-risk
   * when it settles a default, and verified otherwise.
   */
  async #activity() {
    const [checkpoint, rows] = await Promise.all([
      this.db
        .collection("indexerCheckpoints")
        .findOne(this.scope, { projection: { slot: 1 } }),
      this.db
        .collection("transitions")
        .find(this.scope, {
          projection: {
            txHash: 1,
            slot: 1,
            "flows.closeAction": 1,
            "flows.updateAction": 1,
          },
        })
        .sort({ blockHeight: -1, seq: -1 })
        .limit(MAX_DOCS + 1)
        .toArray(),
    ]);
    const truncated = rows.length > MAX_DOCS;
    if (checkpoint?.slot == null) return { truncated, windows: null };
    const end = BigInt(String(checkpoint.slot));
    const span = BigInt(WINDOW_DAYS * 86_400);
    const txs = new Map<
      string,
      { slot: bigint; flagged: boolean; highRisk: boolean }
    >();
    for (const row of rows.slice(0, MAX_DOCS)) {
      const hash = String(row.txHash);
      const flows = (row.flows as Plain | undefined) ?? {};
      const tag = flows.closeAction ?? flows.updateAction;
      const t = txs.get(hash) ?? {
        slot: BigInt(String(row.slot)),
        flagged: false,
        highRisk: false,
      };
      if (tag === "unknown") t.flagged = true;
      if (tag === "DefaultTag") t.highRisk = true;
      txs.set(hash, t);
    }
    const count = (from: bigint, to: bigint) => {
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
    // Per day of chain time, oldest first, ending with the cursor's day.
    const daily = Array.from({ length: SERIES_DAYS }, () => ({
      total: 0,
      flagged: 0,
      highRisk: 0,
    }));
    for (const t of txs.values()) {
      const back = Number((end - t.slot) / 86_400n);
      if (t.slot > end || back >= SERIES_DAYS) continue;
      const d = daily[SERIES_DAYS - 1 - back] as (typeof daily)[number];
      d.total++;
      if (t.flagged) d.flagged++;
      if (t.highRisk) d.highRisk++;
    }
    // Per hour of chain time for the last day, oldest first.
    const hourly = Array.from({ length: SERIES_HOURS }, () => ({
      total: 0,
      flagged: 0,
      highRisk: 0,
    }));
    for (const t of txs.values()) {
      const back = Number((end - t.slot) / 3_600n);
      if (t.slot > end || back >= SERIES_HOURS) continue;
      const h = hourly[SERIES_HOURS - 1 - back] as (typeof hourly)[number];
      h.total++;
      if (t.flagged) h.flagged++;
      if (t.highRisk) h.highRisk++;
    }
    return {
      truncated,
      windows: {
        days: WINDOW_DAYS,
        current: count(end - span, end),
        previous: count(end - 2n * span, end - span),
        endSlot: end.toString(),
        daily,
        hourly,
      },
    };
  }

  /** Close outcome per agreement, from the indexed close transition's tag. */
  async #outcomes(loanIds?: string[]) {
    const closes = await this.db
      .collection("transitions")
      .find(
        {
          ...this.scope,
          action: "agreement-closed",
          ...(loanIds ? { loanId: { $in: loanIds } } : {}),
        },
        {
          projection: {
            loanId: 1,
            txHash: 1,
            slot: 1,
            blockHeight: 1,
            flows: 1,
          },
        },
      )
      .limit(MAX_DOCS)
      .toArray();
    return new Map(
      closes.map((c) => [
        String(c.loanId),
        {
          outcome:
            OUTCOME[String((c.flows as Plain | undefined)?.closeAction)] ??
            ("closed-unclassified" as Outcome),
          txHash: String(c.txHash),
          slot: String(c.slot),
          blockHeight: Number(c.blockHeight),
          flows: (c.flows as Record<string, string>) ?? {},
        },
      ]),
    );
  }

  async overview() {
    const [
      coverage,
      agreements,
      updates,
      closes,
      offers,
      protection,
      recent,
      activity,
    ] = await Promise.all([
      this.coverage(),
      this.db
        .collection("agreements")
        .find(this.scope, {
          projection: { loanId: 1, status: 1, datumSnapshot: 1 },
        })
        .limit(MAX_DOCS + 1)
        .toArray(),
      this.db
        .collection("transitions")
        .find(
          { ...this.scope, action: "agreement-updated" },
          { projection: { flows: 1 } },
        )
        .limit(MAX_DOCS + 1)
        .toArray(),
      this.#outcomes(),
      this.db
        .collection("offers")
        .countDocuments({ ...this.scope, status: "open" }),
      this.db
        .collection("protectionOffers")
        .countDocuments({ ...this.scope, status: "open" }),
      this.db
        .collection("transitions")
        .find(
          { ...this.scope, kind: "Agreement" },
          {
            projection: {
              txHash: 1,
              action: 1,
              loanId: 1,
              blockHeight: 1,
              slot: 1,
              flows: 1,
              newVersion: 1,
            },
          },
        )
        .sort({ blockHeight: -1, seq: -1 })
        .limit(20)
        .toArray(),
      this.#activity(),
    ]);
    const truncated =
      activity.truncated ||
      agreements.length > MAX_DOCS ||
      updates.length > MAX_DOCS ||
      closes.size >= MAX_DOCS;
    const assets = new Map<
      string,
      {
        originatedPrincipal: bigint;
        outstandingDebt: bigint;
        activeReserves: bigint;
        originated: number;
        active: number;
      }
    >();
    let activeCollateral = 0n;
    let active = 0;
    for (const doc of agreements.slice(0, MAX_DOCS)) {
      const v = (doc.datumSnapshot as Plain | undefined) ?? {};
      const unit = unitOf(v.principal_asset as Plain | undefined);
      const a = assets.get(unit) ?? {
        originatedPrincipal: 0n,
        outstandingDebt: 0n,
        activeReserves: 0n,
        originated: 0,
        active: 0,
      };
      a.originated++;
      a.originatedPrincipal += big(v.original_principal);
      if (doc.status === "active") {
        active++;
        a.active++;
        a.outstandingDebt += big(v.remaining_debt);
        activeCollateral += big(v.remaining_collateral_ada);
        for (const share of (v.protectors as Plain[] | undefined) ?? [])
          a.activeReserves += big(share.remaining_reserve);
      }
      assets.set(unit, a);
    }
    const outcomes = {
      repaid: 0,
      defaulted: 0,
      refinanced: 0,
      unclassified: 0,
    };
    for (const c of closes.values())
      if (c.outcome === "closed-unclassified") outcomes.unclassified++;
      else outcomes[c.outcome as "repaid" | "defaulted" | "refinanced"]++;
    let partial = 0;
    let assigned = 0;
    for (const u of updates.slice(0, MAX_DOCS)) {
      const action = (u.flows as Plain | undefined)?.updateAction;
      if (action === "PartialTag") partial++;
      else if (action === "AssignLenderTag" || action === "AssignProtectorTag")
        assigned++;
    }
    return {
      coverage,
      truncated,
      agreements: {
        originated: Math.min(agreements.length, MAX_DOCS),
        active,
        closed: closes.size,
        ...outcomes,
        partialRepayments: partial,
        assignments: assigned,
      },
      assets: [...assets.entries()]
        .sort(([x], [y]) => (x < y ? -1 : 1))
        .map(([unit, a]) => ({
          unit,
          originated: a.originated,
          active: a.active,
          originatedPrincipal: a.originatedPrincipal.toString(),
          outstandingDebt: a.outstandingDebt.toString(),
          activeReserves: a.activeReserves.toString(),
          // Reserves per unit of outstanding debt, in basis points (floor);
          // null when nothing is outstanding.
          reserveCoverageBps:
            a.outstandingDebt > 0n
              ? ((a.activeReserves * 10_000n) / a.outstandingDebt).toString()
              : null,
        })),
      activeCollateralLovelace: activeCollateral.toString(),
      transactions: activity.windows,
      openOffers: offers,
      openProtection: protection,
      recent: recent.map((t) => ({
        txHash: String(t.txHash),
        action: String(t.action),
        detail:
          ((t.flows as Plain | undefined)?.closeAction as string | undefined) ??
          ((t.flows as Plain | undefined)?.updateAction as
            | string
            | undefined) ??
          null,
        loanId: t.loanId ? String(t.loanId) : null,
        newVersion: t.newVersion ? String(t.newVersion) : null,
        blockHeight: Number(t.blockHeight),
        slot: String(t.slot),
      })),
    };
  }

  /**
   * Chain-derived history of one payment credential by role. It counts what
   * the index holds since coverage start; it is not an identity, a rating
   * or a prediction.
   */
  async credit(credential: string) {
    const [coverage, docs] = await Promise.all([
      this.coverage(),
      this.db
        .collection("agreements")
        .find(
          {
            ...this.scope,
            $or: [
              { borrower: credential },
              { lender: credential },
              { protectors: credential },
            ],
          },
          {
            projection: {
              loanId: 1,
              status: 1,
              borrower: 1,
              lender: 1,
              protectors: 1,
              datumSnapshot: 1,
            },
          },
        )
        .limit(501)
        .toArray(),
    ]);
    const ids = docs.slice(0, 500).map((d) => String(d.loanId));
    const [outcomes, created, updates] = await Promise.all([
      this.#outcomes(ids),
      this.db
        .collection("transitions")
        .find(
          { ...this.scope, action: "agreement-created", loanId: { $in: ids } },
          { projection: { loanId: 1, txHash: 1, slot: 1, blockHeight: 1 } },
        )
        .toArray(),
      this.db
        .collection("transitions")
        .find(
          { ...this.scope, action: "agreement-updated", loanId: { $in: ids } },
          { projection: { loanId: 1, flows: 1, blockHeight: 1 } },
        )
        .toArray(),
    ]);
    const createdBy = new Map(created.map((c) => [String(c.loanId), c]));
    const partials = new Map<string, number>();
    for (const u of updates)
      if ((u.flows as Plain | undefined)?.updateAction === "PartialTag")
        partials.set(
          String(u.loanId),
          (partials.get(String(u.loanId)) ?? 0) + 1,
        );

    const role = (r: "borrower" | "lender" | "protector") => {
      const mine = docs
        .slice(0, 500)
        .filter((d) =>
          r === "protector"
            ? (d.protectors as string[] | undefined)?.includes(credential)
            : d[r] === credential,
        );
      const count = {
        agreements: mine.length,
        active: 0,
        repaid: 0,
        defaulted: 0,
        refinanced: 0,
        unclassified: 0,
      };
      const loans = mine.map((d) => {
        const v = (d.datumSnapshot as Plain | undefined) ?? {};
        const close = outcomes.get(String(d.loanId));
        const outcome: Outcome =
          d.status === "active"
            ? "active"
            : (close?.outcome ?? "closed-unclassified");
        if (outcome === "active") count.active++;
        else if (outcome === "closed-unclassified") count.unclassified++;
        else count[outcome]++;
        const open = createdBy.get(String(d.loanId));
        return {
          loanId: String(d.loanId),
          outcome,
          asset: unitOf(v.principal_asset as Plain | undefined),
          principal: big(v.original_principal).toString(),
          interest: big(v.original_interest).toString(),
          partialRepayments: partials.get(String(d.loanId)) ?? 0,
          createdTx: open ? String(open.txHash) : null,
          createdSlot: open ? String(open.slot) : null,
          closedTx: close?.txHash ?? null,
          closedSlot: close?.slot ?? null,
        };
      });
      loans.sort((a, b) =>
        Number(big(b.createdSlot ?? 0) - big(a.createdSlot ?? 0)),
      );
      const slots = loans
        .flatMap((l) => [l.createdSlot, l.closedSlot])
        .filter((s): s is string => s !== null)
        .map(big);
      return {
        ...count,
        firstSlot: slots.length
          ? slots.reduce((a, b) => (a < b ? a : b)).toString()
          : null,
        lastSlot: slots.length
          ? slots.reduce((a, b) => (a > b ? a : b)).toString()
          : null,
        loans: loans.slice(0, 100),
      };
    };
    return {
      paymentKeyHash: credential,
      coverage,
      truncated: docs.length > 500,
      borrower: role("borrower"),
      lender: role("lender"),
      protector: role("protector"),
      summary: creditSummary({
        credential,
        docs: docs.slice(0, 500),
        outcomes,
        partials,
        blocks: [
          ...created.map((c) => Number(c.blockHeight)),
          ...updates.map((u) => Number(u.blockHeight)),
          ...[...outcomes.values()].map((c) => c.blockHeight),
        ].filter(Number.isSafeInteger),
      }),
      limitations: [
        "Counts only agreements of this deployment that the index holds since its coverage start.",
        "An address or payment key is not an identity: one person can use many keys, and a key can be shared.",
        "Lender and protector counts follow the current position holder; a position sold to someone else leaves this history.",
        "This is a record of past chain events, not a credit score, rating or prediction.",
      ],
    };
  }

  /** Indexed protocol events in one transaction (explorer). */
  async tx(hash: string) {
    const events = await this.db
      .collection("transitions")
      .find(
        { ...this.scope, txHash: hash },
        {
          projection: {
            _id: 0,
            network: 0,
            deploymentId: 0,
            schemaVersion: 0,
            createdAt: 0,
            updatedAt: 0,
            datumCbor: 0,
          },
        },
      )
      .sort({ seq: 1 })
      .limit(50)
      .toArray();
    return events.map((e: Document) => ({
      eventId: String(e.eventId),
      kind: String(e.kind),
      action: String(e.action),
      lane: String(e.lane),
      blockHeight: Number(e.blockHeight),
      slot: String(e.slot),
      inputRef: e.inputRef ? String(e.inputRef) : null,
      outputRef: e.outputRef ? String(e.outputRef) : null,
      loanId: e.loanId ? String(e.loanId) : null,
      priorVersion: e.priorVersion ? String(e.priorVersion) : null,
      newVersion: e.newVersion ? String(e.newVersion) : null,
      flows: (e.flows as Record<string, string>) ?? {},
    }));
  }
}
