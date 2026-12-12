import { IdCard } from "lucide-react";
import { Link } from "react-router";
import { Skeleton } from "../../components/ui/primitives";
import { cn } from "../../lib/cn";
import { useCredit } from "../analytics/model";
import { grade } from "../credit/grade";
import { passportPath, shortAddress } from "../leaderboard/board";
import { borrowerFromParams, enterpriseAddress, type Params } from "./board";

/*
 * The borrower check a lender sees before answering a request: the
 * borrower's credit passport in brief (grade, loans repaid and defaulted,
 * active loans) from the public credit endpoint, with a link to the full
 * passport. It is a record of past loans on this protocol, not a rating.
 */

const GOOD = "bg-[#d5f2db] text-[#17702f]";
const WEAK = "bg-[#fdebc9] text-[#8a5200]";
const NEW = "bg-[color:var(--tc-efe6ea)] text-[color:var(--tc-5a464e)]";

export const RECORD_NOTE =
  "A record of past loans on this protocol, not a credit rating.";

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export function BorrowerCheck({
  address,
  compact = false,
}: {
  address: string;
  compact?: boolean;
}) {
  const credit = useCredit(address);
  const b = credit.data?.borrower;
  const g = b ? grade(b.repaid, b.defaulted) : null;
  return (
    <div
      data-testid="borrower-check"
      className={cn(
        "rounded-[12px] bg-white/45 px-[12px] py-[8px] text-[13.5px] text-[color:var(--tc-2a1218)]",
        !compact && "mt-[8px]",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-[10px] gap-y-[4px]">
        <span className="inline-flex items-center gap-[6px] font-semibold text-[color:var(--tc-1e0a10)]">
          <IdCard
            aria-hidden="true"
            strokeWidth={1.9}
            className="size-[16px] text-[color:var(--tc-b3123a)]"
          />
          Borrower record
        </span>
        {credit.isPending ? (
          <span role="status" className="inline-flex items-center">
            <span className="sr-only">Loading the borrower's record</span>
            <Skeleton className="h-[18px] w-[160px]" />
          </span>
        ) : credit.isError || !b || g === null ? (
          <span data-testid="borrower-check-unavailable">
            Record unavailable right now.
          </span>
        ) : (
          <>
            <span
              data-testid="borrower-grade"
              className={cn(
                "figures inline-flex h-[24px] min-w-[40px] items-center justify-center rounded-full px-[10px] text-[13.5px] font-bold",
                g === "New" ? NEW : g === "D" || g === "F" ? WEAK : GOOD,
              )}
            >
              <span className="sr-only">Grade </span>
              {g}
            </span>
            <span data-testid="borrower-counts" className="figures">
              {count(b.repaid, "loan", "loans")} repaid ·{" "}
              {count(b.defaulted, "default", "defaults")} ·{" "}
              {count(b.active, "active loan", "active loans")}
            </span>
          </>
        )}
        <Link
          to={passportPath(address)}
          className="font-semibold text-[color:var(--tc-a3112e)] underline underline-offset-2 hover:text-[color:var(--tc-7a0c22)]"
        >
          Full passport
          <span className="sr-only"> of {shortAddress(address)}</span>
        </Link>
      </div>
      <p className="mt-[2px] text-[12.5px] text-[color:var(--tc-3a2a31)]">
        {RECORD_NOTE}
      </p>
    </div>
  );
}

/**
 * On the create-offer form: where a prefilled private offer came from, and
 * the named borrower's record when the link carries their address.
 */
export function PrivateBorrowerNote({ params }: { params: Params }) {
  const who = borrowerFromParams(params);
  if (!who) return null;
  return (
    <div
      data-testid="private-borrower"
      className="mt-[6px] rounded-[12px] bg-[color:var(--tc-fde8ec)] px-[12px] py-[8px] text-[13.5px] text-[color:var(--tc-8a0f2a)]"
    >
      {who.requestId ? (
        <p data-testid="request-draft">
          <strong className="font-semibold">
            Prefilled from a loan request — review before signing.
          </strong>{" "}
          Interest is the most the borrower allows for the term and collateral
          the most they will lock; you may offer less of either. Private offer:
          only this borrower can accept it. Nothing is sent until you review and
          sign in your wallet.
        </p>
      ) : (
        <p>
          The private borrower {who.key.slice(0, 8)}…{who.key.slice(-6)}:
        </p>
      )}
      <BorrowerCheck address={who.address ?? enterpriseAddress(who.key)} />
    </div>
  );
}
