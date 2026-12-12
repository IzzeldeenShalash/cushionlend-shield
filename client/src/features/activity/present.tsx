import {
  AlarmClock,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  BellRing,
  CircleCheck,
  CircleDashed,
  HandCoins,
  Layers,
  type LucideIcon,
  RefreshCw,
  ShieldAlert,
  ShieldPlus,
  TriangleAlert,
  Undo2,
  Wallet,
} from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "../../lib/cn";
import type { Credit } from "../analytics/model";
import { ago, isNative, TICKER, tokens } from "../dashboard/parts";
import type { Notification } from "./model";

/*
 * How a notification is presented on the designed pages (Activity and
 * Notifications): its headline, category, icon, amount and status.
 */

export const ROLE: Record<Notification["role"], string> = {
  borrower: "You are the borrower",
  lender: "You are the lender",
  protector: "You are a protector",
  watching: "Watching",
};
export const ROLE_NAME: Record<Notification["role"], string> = {
  borrower: "Borrower",
  lender: "Lender",
  protector: "Protector",
  watching: "Watching only",
};

export const LETTER: Record<Notification["role"], string> = {
  borrower: "B",
  lender: "L",
  protector: "P",
  watching: "A",
};
export const refOf = (n: Notification) =>
  `#${n.kind === "offer" ? "O" : n.kind === "request" ? "R" : LETTER[n.role]}-${n.loanId.slice(0, 4).toUpperCase()}`;

export const utc = (ms: number | null) =>
  ms === null
    ? ""
    : `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/* ------------------------------------------------------------- categories */

export type Category =
  | "opened"
  | "repayment"
  | "default"
  | "refinancing"
  | "transfer"
  | "closed"
  | "updated"
  | "reminder"
  | "offer"
  | "request"
  | "alert"
  | "other";

export const CATEGORY: Record<string, Category> = {
  "Agreement opened": "opened",
  "Partial repayment confirmed": "repayment",
  "Repaid in full": "repayment",
  "Collateral and reserves claimed after maturity": "default",
  "Refinanced into a new agreement": "refinancing",
  "Lender position assigned": "transfer",
  "Position assigned": "transfer",
  "Agreement closed": "closed",
  "Agreement updated": "updated",
};
export const categoryOf = (n: Notification): Category =>
  n.kind === "maturity"
    ? "reminder"
    : n.kind === "offer"
      ? "offer"
      : n.kind === "request"
        ? "request"
        : n.kind === "alert"
          ? "alert"
          : (CATEGORY[n.title] ?? "other");

export const HEADLINE: Record<string, string> = {
  "Partial repayment confirmed": "Partial Repayment",
  "Repaid in full": "Loan Repaid",
  "Collateral and reserves claimed after maturity": "Collateral Claimed",
  "Refinanced into a new agreement": "Position Refinanced",
  "Lender position assigned": "Position Transferred",
  "Position assigned": "Position Transferred",
  "Agreement closed": "Agreement Closed",
  "Agreement updated": "Agreement Updated",
  "Maturity reminder": "Maturity Reminder",
  "Matching offer": "Matching Offer",
  "Matching request": "Matching Loan Request",
  "Collateral health alert": "Collateral Health Alert",
  "Reserve returned": "Reserve Returned",
  "Reserve partly returned": "Reserve Partly Returned",
  "Confirmed transaction": "Confirmed Transaction",
};
export function headline(n: Notification): string {
  if (n.title === "Agreement opened")
    return n.role === "lender"
      ? "Lending Position Opened"
      : n.role === "borrower"
        ? "Loan Received"
        : n.role === "protector"
          ? "Protection Provided"
          : "Agreement Opened";
  return HEADLINE[n.title] ?? n.title;
}

export const TYPE_LABEL: Record<Category, string> = {
  opened: "Agreement opened",
  repayment: "Repayment",
  default: "Claim after maturity",
  refinancing: "Refinancing",
  transfer: "Position transfer",
  closed: "Agreement closed",
  updated: "Agreement updated",
  reminder: "Maturity reminder",
  offer: "Matching offer",
  request: "Matching loan request",
  alert: "Price alert (your assumption)",
  other: "Confirmed transaction",
};

export function iconOf(n: Notification): LucideIcon {
  if (n.kind === "reserve") return Undo2;
  switch (categoryOf(n)) {
    case "opened":
      return n.role === "borrower"
        ? Wallet
        : n.role === "protector"
          ? ShieldPlus
          : Layers;
    case "repayment":
      return n.title === "Repaid in full" ? ArrowDownToLine : CircleDashed;
    case "default":
      return ShieldAlert;
    case "refinancing":
      return ArrowLeftRight;
    case "transfer":
      return ArrowRight;
    case "reminder":
      return AlarmClock;
    case "offer":
      return BellRing;
    case "request":
      return HandCoins;
    case "alert":
      return TriangleAlert;
    case "closed":
      return CircleCheck;
    default:
      return RefreshCw;
  }
}

/* ---------------------------------------------------------------- amounts */

export type Amount = { value: bigint; sign: 1 | -1 };

/**
 * The tUSDM a notification moved for this wallet, where the index states it:
 * the principal when an agreement opened and the amount owed when it was
 * repaid in full. Partial repayments and other steps carry no amount here.
 */
export function amounts(credit: Credit | undefined): Map<string, Amount> {
  const out = new Map<string, Amount>();
  if (!credit) return out;
  const roles = [
    ["borrower", credit.borrower],
    ["lender", credit.lender],
  ] as const;
  for (const [role, history] of roles)
    for (const l of history.loans) {
      if (!isNative(l.asset)) continue;
      const principal = BigInt(l.principal);
      if (l.createdTx)
        out.set(`${l.createdTx}:${l.loanId}`, {
          value: principal,
          sign: role === "borrower" ? 1 : -1,
        });
      if (l.closedTx && l.outcome === "repaid")
        out.set(`${l.closedTx}:${l.loanId}`, {
          value: principal + BigInt(l.interest),
          sign: role === "lender" ? 1 : -1,
        });
    }
  return out;
}

export function AmountText({ amount }: { amount: Amount | undefined }) {
  if (!amount)
    return (
      <span className="text-[color:var(--tc-3a2a31)]">
        <span aria-hidden="true">—</span>
        <span className="sr-only">No amount recorded</span>
      </span>
    );
  return (
    <span
      className={cn(
        "figures font-bold whitespace-nowrap",
        amount.sign > 0 ? "text-[#1b6e31]" : "text-[color:var(--tc-1e0a10)]",
      )}
    >
      {amount.sign > 0 ? "+" : "−"}
      {tokens(amount.value)} {TICKER}
    </span>
  );
}

/* ----------------------------------------------------------------- status */

export const PILL =
  "inline-block rounded-full px-[12px] py-[3px] text-[13px] font-semibold whitespace-nowrap";

export function StatusPill({ n }: { n: Notification }) {
  if (n.rolledBack)
    return (
      <span
        data-testid="rolled-back"
        className={cn(PILL, "bg-[#fde8c8] text-[#7a4005]")}
      >
        Rolled back
      </span>
    );
  if (
    n.kind === "maturity" ||
    n.kind === "offer" ||
    n.kind === "request" ||
    n.kind === "alert"
  )
    return (
      <span
        className={cn(
          PILL,
          "bg-[color:var(--tc-f9dfe7)] text-[color:var(--tc-a3112e)]",
        )}
      >
        {n.kind === "offer"
          ? "Offer match"
          : n.kind === "request"
            ? "Request match"
            : n.kind === "alert"
              ? "Alert"
              : "Reminder"}
      </span>
    );
  return (
    <span className={cn(PILL, "bg-[#dcf1e0] text-[#1b6e31]")}>Confirmed</span>
  );
}

/** The wall clock, ticking for "2 hours ago". */
export function useClock(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/** When a step happened; a reminder states its window instead. */
export function whenOf(n: Notification, now: number): string {
  if (n.kind === "maturity") {
    if (n.id.endsWith(":1h")) return "Within 1h";
    if (n.id.endsWith(":24h")) return "Within 24h";
  }
  return n.atMs === null ? "—" : ago(n.atMs, now);
}
