import type { LoanDetail, Transition } from "../loans/model";

/**
 * One pure scene model feeds both the 3D scene and the 2D diagram, so they
 * can only differ in drawing. "verified" content comes from the decoded,
 * indexed agreement and its confirmed transitions; "scenario" content is a
 * labelled what-if computed from the same state and never shown as chain
 * fact.
 */
export type VisualState =
  | "active"
  | "partial"
  | "assigned"
  | "repaid"
  | "defaulted"
  | "refinanced";

export type ActorId = "borrower" | "lender" | `protector-${number}`;
export type Actor = {
  id: ActorId;
  role: "borrower" | "lender" | "protector";
  label: string;
  /** Payment key hash. */
  key: string;
  /** Scene position; the 2D diagram uses x and y. */
  position: [number, number, number];
};
export type Flow = {
  id: string;
  from: ActorId | "agreement";
  to: ActorId | "agreement";
  asset: "ADA" | "tUSDM";
  /** Base units (lovelace or tUSDM units), exact. */
  amount: string;
  label: string;
  kind: "locked" | "owed" | "settled" | "scenario";
};
export type TimelineEntry = {
  action: string;
  detail: string | null;
  label: string;
  txHash: string;
  blockHeight: number;
  slot: string;
  version: string | null;
};
export type SceneModel = {
  mode: "verified" | "scenario";
  loanId: string;
  state: VisualState;
  status: "active" | "closed";
  version: string;
  lastTx: string;
  confirmedSlot: string;
  remainingDebt: string;
  collateralLovelace: string;
  reserves: string;
  actors: Actor[];
  flows: Flow[];
  timeline: TimelineEntry[];
  successor: string | null;
  refinanceFrom: string | null;
  /** Why a scenario is not offered, when it is not. */
  scenarioUnavailable: string | null;
};

const DETAIL_LABEL: Record<string, string> = {
  PartialTag: "Partial repayment",
  AssignLenderTag: "Lender position assigned",
  AssignProtectorTag: "Protector position assigned",
  RepayTag: "Repaid in full",
  DefaultTag: "Defaulted; collateral and reserves claimed",
  RefinanceTag: "Refinanced into a new agreement",
};

type Flows = { flows?: Record<string, string> };
const detailOf = (t: Transition & Flows) =>
  t.flows?.closeAction ?? t.flows?.updateAction ?? null;

export function visualState(detail: LoanDetail): VisualState {
  const ts = detail.transitions as (Transition & Flows)[];
  if (detail.loan.status === "closed") {
    const close = [...ts]
      .reverse()
      .find((t) => t.action === "agreement-closed");
    const tag = close ? detailOf(close) : null;
    if (tag === "DefaultTag") return "defaulted";
    if (tag === "RefinanceTag") return "refinanced";
    return "repaid";
  }
  const update = [...ts]
    .reverse()
    .find((t) => t.action === "agreement-updated");
  const tag = update ? detailOf(update) : null;
  if (tag === "AssignLenderTag" || tag === "AssignProtectorTag")
    return "assigned";
  if (tag === "PartialTag") return "partial";
  return "active";
}

const add = (xs: string[]) => xs.reduce((s, x) => s + BigInt(x), 0n).toString();

export function sceneModel(
  detail: LoanDetail,
  mode: "verified" | "scenario" = "verified",
): SceneModel {
  const { loan } = detail;
  const state = visualState(detail);
  const spread = loan.protectors.length;
  const actors: Actor[] = [
    {
      id: "borrower",
      role: "borrower",
      label: "Borrower",
      key: loan.borrower,
      position: [-4.1, 0, 0],
    },
    {
      id: "lender",
      role: "lender",
      label: "Lender",
      key: loan.lender,
      position: [4.1, 0, 0],
    },
    ...loan.protectors.map(
      (p, i): Actor => ({
        id: `protector-${i + 1}`,
        role: "protector",
        label: `Protector ${i + 1}`,
        key: p.protector,
        position: [(i - (spread - 1) / 2) * 2.5, 2.75, 0],
      }),
    ),
  ];
  const reserves = add(loan.protectors.map((p) => p.remainingReserve));
  const flows: Flow[] = [];
  const open = loan.status === "active";
  if (open) {
    flows.push({
      id: "collateral",
      from: "borrower",
      to: "agreement",
      asset: "ADA",
      amount: loan.remainingCollateralLovelace,
      label: "Collateral locked",
      kind: "locked",
    });
    loan.protectors.forEach((p, i) => {
      flows.push({
        id: `reserve-${i + 1}`,
        from: `protector-${i + 1}`,
        to: "agreement",
        asset: "tUSDM",
        amount: p.remainingReserve,
        label: `Reserve ${i + 1} locked`,
        kind: "locked",
      });
    });
    flows.push({
      id: "debt",
      from: "agreement",
      to: "lender",
      asset: "tUSDM",
      amount: loan.remainingDebt,
      label: "Debt owed to the lender",
      kind: "owed",
    });
  } else if (state === "defaulted") {
    flows.push(
      {
        id: "collateral",
        from: "agreement",
        to: "lender",
        asset: "ADA",
        amount: loan.remainingCollateralLovelace,
        label: "Collateral claimed by the lender",
        kind: "settled",
      },
      ...loan.protectors.map(
        (p, i): Flow => ({
          id: `reserve-${i + 1}`,
          from: "agreement",
          to: "lender",
          asset: "tUSDM",
          amount: p.remainingReserve,
          label: `Reserve ${i + 1} claimed by the lender`,
          kind: "settled",
        }),
      ),
    );
  } else {
    // Repaid, or refinanced: the old lender is paid the remaining debt and
    // collateral and reserves leave the agreement.
    flows.push(
      {
        id: "debt",
        from: "borrower",
        to: "lender",
        asset: "tUSDM",
        amount: loan.remainingDebt,
        label:
          state === "refinanced"
            ? "Debt repaid from the new agreement"
            : "Debt repaid to the lender",
        kind: "settled",
      },
      {
        id: "collateral",
        from: "agreement",
        to: "borrower",
        asset: "ADA",
        amount: loan.remainingCollateralLovelace,
        label:
          state === "refinanced"
            ? "Collateral moved to the new agreement"
            : "Collateral returned to the borrower",
        kind: "settled",
      },
      ...loan.protectors.map(
        (p, i): Flow => ({
          id: `reserve-${i + 1}`,
          from: "agreement",
          to: `protector-${i + 1}`,
          asset: "tUSDM",
          amount: p.remainingReserve,
          label: `Reserve ${i + 1} released`,
          kind: "settled",
        }),
      ),
    );
  }
  const scenarioUnavailable = open
    ? null
    : "This agreement is closed, so there is no default scenario to show.";
  if (mode === "scenario" && open) {
    flows.push(
      {
        id: "scenario-collateral",
        from: "agreement",
        to: "lender",
        asset: "ADA",
        amount: loan.remainingCollateralLovelace,
        label: "If defaulted: collateral to the lender",
        kind: "scenario",
      },
      ...loan.protectors.map(
        (p, i): Flow => ({
          id: `scenario-reserve-${i + 1}`,
          from: "agreement",
          to: "lender",
          asset: "tUSDM",
          amount: p.remainingReserve,
          label: `If defaulted: reserve ${i + 1} to the lender`,
          kind: "scenario",
        }),
      ),
    );
  }
  return {
    mode: mode === "scenario" && open ? "scenario" : "verified",
    loanId: loan.loanId,
    state,
    status: loan.status,
    version: loan.version,
    lastTx: loan.lastTx,
    confirmedSlot: loan.confirmedSlot,
    remainingDebt: loan.remainingDebt,
    collateralLovelace: loan.remainingCollateralLovelace,
    reserves,
    actors,
    flows,
    timeline: (detail.transitions as (Transition & Flows)[]).map((t) => {
      const d = detailOf(t);
      return {
        action: t.action,
        detail: d,
        label:
          (d && DETAIL_LABEL[d]) ??
          (t.action === "agreement-created"
            ? "Agreement opened"
            : t.action === "agreement-closed"
              ? "Agreement closed"
              : "Agreement updated"),
        txHash: t.txHash,
        blockHeight: t.blockHeight,
        slot: t.slot,
        version: t.newVersion,
      };
    }),
    successor: detail.successor,
    refinanceFrom: loan.refinanceFrom,
    scenarioUnavailable,
  };
}

export const STATE_LABEL: Record<VisualState, string> = {
  active: "Active",
  partial: "Active, partly repaid",
  assigned: "Active, position assigned",
  repaid: "Repaid",
  defaulted: "Defaulted",
  refinanced: "Refinanced",
};
export const STATE_COLOR: Record<VisualState, string> = {
  active: "#1d4ed8",
  partial: "#0e7490",
  assigned: "#6d28d9",
  repaid: "#15803d",
  defaulted: "#b91c1c",
  refinanced: "#a16207",
};
export const ACTOR_COLOR = {
  borrower: "#c2410c",
  lender: "#1d4ed8",
  protector: "#15803d",
} as const;

export function amountText(flow: Pick<Flow, "asset" | "amount">): string {
  if (flow.asset === "ADA") {
    const v = BigInt(flow.amount);
    return `${(v / 1_000_000n).toLocaleString("en-US")}.${(v % 1_000_000n).toString().padStart(6, "0")} ADA`;
  }
  return `${BigInt(flow.amount).toLocaleString("en-US")} tUSDM`;
}

/** Position of a flow endpoint: an actor or the agreement at the origin. */
export function endpoint(
  model: SceneModel,
  id: ActorId | "agreement",
): [number, number, number] {
  return id === "agreement"
    ? [0, 0, 0]
    : (model.actors.find((a) => a.id === id)?.position ?? [0, 0, 0]);
}

let webglProbe: boolean | undefined;

/**
 * WebGL support, without keeping the probe context. Probed once per page:
 * every probe creates a GPU context, and browsers cap how many may exist.
 */
export function webglAvailable(): boolean {
  webglProbe ??= probeWebgl();
  return webglProbe;
}

function probeWebgl(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ??
      canvas.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}
