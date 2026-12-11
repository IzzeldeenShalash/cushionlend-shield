/**
 * State parity: the 3D scene graph, the 2D diagram and the API's agreement
 * must describe the same state. Expectations are derived here from the API
 * response alone, not from the client's scene model.
 */
import { expect, type Page } from "@playwright/test";

type Api = {
  loan: {
    loanId: string;
    status: "active" | "closed";
    version: string;
    borrower: string;
    lender: string;
    lastTx: string;
    remainingDebt: string;
    remainingCollateralLovelace: string;
    protectors: { protector: string; remainingReserve: string }[];
  };
  transitions: {
    action: string;
    txHash: string;
    flows?: Record<string, string>;
  }[];
};
type FlowRow = {
  id: string;
  from: string;
  to: string;
  asset: string;
  amount: string;
};

export function expectedState(d: Api): string {
  const tagOf = (action: string) =>
    [...d.transitions].reverse().find((t) => t.action === action)?.flows ?? {};
  if (d.loan.status === "closed") {
    const tag = tagOf("agreement-closed").closeAction;
    return tag === "DefaultTag"
      ? "defaulted"
      : tag === "RefinanceTag"
        ? "refinanced"
        : "repaid";
  }
  const tag = tagOf("agreement-updated").updateAction;
  return tag?.startsWith("Assign")
    ? "assigned"
    : tag === "PartialTag"
      ? "partial"
      : "active";
}

export function expectedFlows(d: Api): FlowRow[] {
  const l = d.loan;
  const state = expectedState(d);
  const reserves = (to: (i: number) => string, from: (i: number) => string) =>
    l.protectors.map((p, i) => ({
      id: `reserve-${i + 1}`,
      from: from(i),
      to: to(i),
      asset: "tUSDM",
      amount: p.remainingReserve,
    }));
  if (l.status === "active")
    return [
      {
        id: "collateral",
        from: "borrower",
        to: "agreement",
        asset: "ADA",
        amount: l.remainingCollateralLovelace,
      },
      ...reserves(
        () => "agreement",
        (i) => `protector-${i + 1}`,
      ),
      {
        id: "debt",
        from: "agreement",
        to: "lender",
        asset: "tUSDM",
        amount: l.remainingDebt,
      },
    ];
  if (state === "defaulted")
    return [
      {
        id: "collateral",
        from: "agreement",
        to: "lender",
        asset: "ADA",
        amount: l.remainingCollateralLovelace,
      },
      ...reserves(
        () => "lender",
        () => "agreement",
      ),
    ];
  return [
    {
      id: "debt",
      from: "borrower",
      to: "lender",
      asset: "tUSDM",
      amount: l.remainingDebt,
    },
    {
      id: "collateral",
      from: "agreement",
      to: "borrower",
      asset: "ADA",
      amount: l.remainingCollateralLovelace,
    },
    ...reserves(
      (i) => `protector-${i + 1}`,
      () => "agreement",
    ),
  ];
}

const sortById = <T extends { id: string }>(xs: T[]) =>
  [...xs].sort((a, b) => a.id.localeCompare(b.id));

/** Asserts parity and returns a compact snapshot of what was compared. */
export async function expectParity(page: Page, d: Api, webgl = true) {
  const diagram = page.getByTestId("diagram");
  await expect(diagram).toHaveAttribute("data-version", d.loan.version);
  const state = expectedState(d);
  await expect(diagram).toHaveAttribute("data-state", state);
  const flows2d = await page.locator("[data-flow]").evaluateAll((els) =>
    els.map((e) => ({
      id: e.getAttribute("data-flow") ?? "",
      from: e.getAttribute("data-from") ?? "",
      to: e.getAttribute("data-to") ?? "",
      asset: e.getAttribute("data-asset") ?? "",
      amount: e.getAttribute("data-amount") ?? "",
      kind: e.getAttribute("data-kind") ?? "",
    })),
  );
  const verified2d = flows2d
    .filter((f) => f.kind !== "scenario")
    .map(({ kind: _k, ...f }) => f);
  expect(sortById(verified2d)).toEqual(sortById(expectedFlows(d)));
  const actors2d = await page.locator("[data-actor]").evaluateAll((els) =>
    els.map((e) => ({
      id: e.getAttribute("data-actor") ?? "",
      key: e.getAttribute("data-key") ?? "",
    })),
  );
  const actors = [
    { id: "borrower", key: d.loan.borrower },
    { id: "lender", key: d.loan.lender },
    ...d.loan.protectors.map((p, i) => ({
      id: `protector-${i + 1}`,
      key: p.protector,
    })),
  ];
  expect(sortById(actors2d)).toEqual(sortById(actors));
  await expect(page.locator("[data-timeline]")).toHaveCount(
    d.transitions.length,
  );

  let graph: Record<string, unknown>[] = [];
  if (webgl) {
    // The scene publishes its rendered graph once it has drawn.
    await expect
      .poll(
        async () => {
          graph = JSON.parse(
            (await page
              .locator("[data-scene-graph]")
              .getAttribute("data-scene-graph")) ?? "[]",
          );
          const node = graph.find((g) => g.kind === "state");
          return node ? `${node.state}:${node.version}` : "";
        },
        { timeout: 60_000 },
      )
      .toBe(`${state}:${d.loan.version}`);
    const node = graph.find((g) => g.kind === "state");
    expect(node?.lastTx).toBe(d.loan.lastTx);
    expect(
      sortById(
        graph
          .filter((g) => g.kind === "actor")
          .map((g) => ({ id: String(g.id), key: String(g.key) })),
      ),
    ).toEqual(sortById(actors));
    expect(
      sortById(
        graph
          .filter((g) => g.kind === "flow")
          .map((g) => ({
            id: String(g.id),
            from: String(g.from),
            to: String(g.to),
            asset: String(g.asset),
            amount: String(g.amount),
            kind: String(g.flowKind),
          })),
      ),
    ).toEqual(sortById(flows2d));
  }
  return {
    loanId: d.loan.loanId,
    state,
    version: d.loan.version,
    lastTx: d.loan.lastTx,
    flows: verified2d,
    actors: actors.length,
    transitions: d.transitions.length,
    sceneNodes: graph.length,
  };
}
