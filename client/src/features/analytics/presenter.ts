/**
 * The presenter screen's figures, read from the protocol analytics the app
 * already loads (GET /api/v1/analytics). Every tile is a figure the server
 * returned or an exact ratio of two of them; a figure the answer does not
 * carry leaves its tile out rather than showing a guess or a zero.
 *
 * Self-contained (no imports), so it compiles on its own for unit tests.
 */

export type PresenterAsset = {
  unit: string;
  originated: number;
  active: number;
  originatedPrincipal: string;
  outstandingDebt: string;
  activeReserves: string;
  reserveCoverageBps: string | null;
};

export type PresenterRecent = {
  txHash: string;
  action: string;
  detail: string | null;
  loanId: string | null;
  blockHeight: number;
  slot: string;
};

/** The fields of the analytics answer the screen reads; all may be missing. */
export type PresenterAnalytics = {
  truncated?: boolean;
  agreements?: Partial<{
    originated: number;
    active: number;
    closed: number;
    repaid: number;
    defaulted: number;
    refinanced: number;
  }>;
  assets?: PresenterAsset[];
  activeCollateralLovelace?: string;
  transactions?: {
    days: number;
    current: { total: number; verified: number };
  } | null;
  openOffers?: number;
  openProtection?: number;
  recent?: PresenterRecent[];
};

export type Tile = {
  id:
    | "loans"
    | "lent"
    | "protected"
    | "outcomes"
    | "active"
    | "collateral"
    | "protection"
    | "offers"
    | "transactions";
  label: string;
  value: string;
  /** Unit shown smaller beside the value. */
  unit?: string;
  /** One line under the value. */
  sub?: string;
};

const isCount = (x: unknown): x is number =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
const isAmount = (x: unknown): x is string =>
  typeof x === "string" && /^\d{1,40}$/.test(x);

/** 1234567 → "1,234,567", digit grouping by hand so it never rounds. */
export function grouped(value: bigint | number): string {
  const digits = (value < 0 ? -BigInt(value) : BigInt(value)).toString();
  const parts: string[] = [];
  for (let end = digits.length; end > 0; end -= 3)
    parts.unshift(digits.slice(Math.max(0, end - 3), end));
  return `${value < 0 ? "-" : ""}${parts.join(",")}`;
}

/** Lovelace as ADA, rounded down to two decimals, trailing zeros dropped. */
export function adaText(lovelace: string): string {
  const l = BigInt(lovelace);
  const whole = l / 1_000_000n;
  const cents = (l % 1_000_000n) / 10_000n;
  const frac = cents.toString().padStart(2, "0").replace(/0+$/, "");
  return `${grouped(whole)}${frac ? `.${frac}` : ""}`;
}

/** Basis points as a percentage with two decimals, from exact integers. */
export function bpsText(bps: bigint): string {
  return `${bps / 100n}.${(bps % 100n).toString().padStart(2, "0")}%`;
}

/** Share of repaid among loans that were either repaid or defaulted, in bps. */
export function repaidShareBps(
  repaid: number,
  defaulted: number,
): bigint | null {
  const settled = BigInt(repaid) + BigInt(defaulted);
  return settled > 0n ? (BigInt(repaid) * 10_000n) / settled : null;
}

const plural = (n: number, one: string, many: string) =>
  `${grouped(n)} ${n === 1 ? one : many}`;

/**
 * The tiles, in reading order. Value lent and value protected count the
 * settlement asset of the native lane only (`principalUnit`), named by
 * `ticker`; other assets are not added in.
 */
export function presenterTiles(
  a: PresenterAnalytics,
  principalUnit: string,
  ticker: string,
): Tile[] {
  const tiles: Tile[] = [];
  const g = a.agreements ?? {};
  const asset = (a.assets ?? []).find((x) => x.unit === principalUnit);

  if (isCount(g.originated))
    tiles.push({
      id: "loans",
      label: "Loans opened",
      value: grouped(g.originated),
      sub: isCount(g.closed) ? `${grouped(g.closed)} closed` : undefined,
    });

  if (asset && isAmount(asset.originatedPrincipal))
    tiles.push({
      id: "lent",
      label: "Value lent",
      value: grouped(BigInt(asset.originatedPrincipal)),
      unit: ticker,
      sub: isCount(asset.originated)
        ? `Principal of ${plural(asset.originated, "loan", "loans")}`
        : undefined,
    });

  if (asset && isAmount(asset.activeReserves)) {
    const bps =
      asset.reserveCoverageBps !== null && isAmount(asset.reserveCoverageBps)
        ? BigInt(asset.reserveCoverageBps)
        : null;
    tiles.push({
      id: "protected",
      label: "Value protected",
      value: grouped(BigInt(asset.activeReserves)),
      unit: ticker,
      sub:
        bps !== null
          ? `Protector reserves: ${bpsText(bps)} of outstanding debt`
          : "Protector reserves on active loans",
    });
  }

  if (isCount(g.repaid) && isCount(g.defaulted)) {
    const share = repaidShareBps(g.repaid, g.defaulted);
    tiles.push({
      id: "outcomes",
      label: "Repaid vs defaulted",
      value: `${grouped(g.repaid)} / ${grouped(g.defaulted)}`,
      sub:
        share !== null
          ? `${bpsText(share)} of repaid or defaulted loans were repaid`
          : "No loan has been repaid or defaulted yet",
    });
  }

  if (isCount(g.active))
    tiles.push({
      id: "active",
      label: "Active agreements",
      value: grouped(g.active),
      sub:
        asset && isAmount(asset.outstandingDebt)
          ? `${grouped(BigInt(asset.outstandingDebt))} ${ticker} outstanding`
          : undefined,
    });

  if (isAmount(a.activeCollateralLovelace))
    tiles.push({
      id: "collateral",
      label: "Collateral locked",
      value: adaText(a.activeCollateralLovelace),
      unit: "ADA",
      sub: "ADA held by active agreements",
    });

  if (isCount(a.openProtection))
    tiles.push({
      id: "protection",
      label: "Protector commitments",
      value: grouped(a.openProtection),
      sub: "Open reserves waiting to cover a loan",
    });

  if (isCount(a.openOffers))
    tiles.push({
      id: "offers",
      label: "Open lending offers",
      value: grouped(a.openOffers),
      sub: "Ready for a borrower to accept",
    });

  const tx = a.transactions;
  if (tx && isCount(tx.days) && tx.days > 0 && isCount(tx.current?.total))
    tiles.push({
      id: "transactions",
      label: `Transactions, last ${plural(tx.days, "day", "days")}`,
      value: grouped(tx.current.total),
      sub: isCount(tx.current.verified)
        ? `${grouped(tx.current.verified)} verified against the protocol rules`
        : undefined,
    });

  return tiles;
}

/** The newest confirmed transactions first, one entry per transaction and action. */
export function tickerItems(
  recent: readonly PresenterRecent[] | undefined,
  max = 8,
): PresenterRecent[] {
  const seen = new Set<string>();
  const out: PresenterRecent[] = [];
  const sorted = [...(recent ?? [])].sort(
    (x, y) => y.blockHeight - x.blockHeight,
  );
  for (const r of sorted) {
    const key = `${r.txHash}|${r.action}|${r.detail ?? ""}|${r.loanId ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
    if (out.length >= max) break;
  }
  return out;
}
