import {
  CircleCheck,
  EyeOff,
  IdCard,
  Info,
  PenLine,
  ShieldCheck,
  Trophy,
  Wallet,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import creditArt from "../../assets/dashboard/credit-hero.webp";
import { Skeleton } from "../../components/ui/primitives";
import { TICKER } from "../../features/dashboard/parts";
import { isDemo } from "../../features/demo/demo-mode";
import {
  changeOptIn,
  useLeaderboard,
  useOptInStatus,
} from "../../features/leaderboard/api";
import {
  type BorrowerEntry,
  gradeOf,
  type LeaderboardAction,
  leaderboardMessage,
  type ProtectorEntry,
  passportPath,
  recordText,
  shortAddress,
  tokens,
} from "../../features/leaderboard/board";
import { useWallet } from "../../features/wallet/wallet-context";
import { cn } from "../../lib/cn";
import {
  AMBER,
  Card,
  CardTitle,
  Eyebrow,
  GREEN,
  GREY,
  HomeFrame,
} from "./shared";

/**
 * The opt-in public leaderboard: top borrowers by repayment record (the
 * credit passport's grade) and top protectors by premiums earned and loans
 * protected, ranked by the server from indexed data. A wallet appears only
 * after signing a one-time message that proves it controls the address, and
 * leaves the same way. Demo mode shows made-up entries, labelled as such.
 */

const RANK =
  "figures grid size-[34px] shrink-0 place-items-center rounded-full text-[15px] font-bold";
const rankTone = (rank: number) =>
  rank === 1
    ? "bg-[linear-gradient(180deg,var(--tc-c4183d),var(--tc-8f0c26))] text-white"
    : "bg-[color:var(--tc-f5d6df)] text-[color:var(--tc-8a0f2a)]";

function WalletLink({ address }: { address: string }) {
  return (
    <Link
      to={passportPath(address)}
      className="figures truncate text-[15.5px] font-semibold text-[color:var(--tc-2a0d14)] underline-offset-2 hover:underline"
      title={address}
    >
      {shortAddress(address)}
      <span className="sr-only">, open its credit passport</span>
    </Link>
  );
}

function Empty({ children }: { children: string }) {
  return (
    <p className="dash-tile mt-[14px] rounded-[14px] px-[16px] py-[14px] text-[15px] text-[color:var(--tc-3a2a31)]">
      {children}
    </p>
  );
}

function Rows({ loading, count }: { loading: boolean; count: number }) {
  if (!loading || count > 0) return null;
  return (
    <div role="status" className="mt-[14px] flex flex-col gap-2">
      <span className="sr-only">Loading the leaderboard</span>
      <Skeleton className="h-[58px]" />
      <Skeleton className="h-[58px]" />
      <Skeleton className="h-[58px]" />
    </div>
  );
}

function Borrowers({
  rows,
  loading,
}: {
  rows: BorrowerEntry[];
  loading: boolean;
}) {
  return (
    <Card aria-labelledby="top-borrowers" data-testid="leaderboard-borrowers">
      <CardTitle id="top-borrowers">Top borrowers</CardTitle>
      <p className="mt-[4px] text-[15px] text-[color:var(--tc-3a2a31)]">
        By repayment record: the credit passport's grade of closed loans repaid.
      </p>
      <Rows loading={loading} count={rows.length} />
      {!loading && rows.length === 0 ? (
        <Empty>No borrower has opted in yet.</Empty>
      ) : (
        <ol className="mt-[14px] flex flex-col gap-[6px]">
          {rows.map((b) => (
            <li
              key={b.address}
              data-rank={b.rank}
              data-address={b.address}
              className="dash-tile flex min-h-[58px] flex-wrap items-center gap-x-[14px] gap-y-[4px] rounded-[14px] px-[14px] py-[8px]"
            >
              <span className={cn(RANK, rankTone(b.rank))}>
                <span className="sr-only">Rank </span>
                {b.rank}
              </span>
              <div className="min-w-0 flex-1 basis-[180px]">
                <WalletLink address={b.address} />
                <p className="text-[14px] text-[color:var(--tc-3a2a31)]">
                  {recordText(b)}
                  {b.active > 0 ? ` · ${b.active} active` : ""}
                </p>
              </div>
              <span
                className={cn(
                  "figures inline-flex h-[30px] min-w-[52px] items-center justify-center rounded-full px-[12px] text-[15px] font-bold",
                  gradeOf(b) === "F" || gradeOf(b) === "D" ? AMBER : GREEN,
                )}
              >
                <span className="sr-only">Grade </span>
                {gradeOf(b)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function Protectors({
  rows,
  loading,
}: {
  rows: ProtectorEntry[];
  loading: boolean;
}) {
  return (
    <Card aria-labelledby="top-protectors" data-testid="leaderboard-protectors">
      <CardTitle id="top-protectors">Top protectors</CardTitle>
      <p className="mt-[4px] text-[15px] text-[color:var(--tc-3a2a31)]">
        By premiums earned, then loans protected.
      </p>
      <Rows loading={loading} count={rows.length} />
      {!loading && rows.length === 0 ? (
        <Empty>No protector has opted in yet.</Empty>
      ) : (
        <ol className="mt-[14px] flex flex-col gap-[6px]">
          {rows.map((p) => (
            <li
              key={p.address}
              data-rank={p.rank}
              data-address={p.address}
              className="dash-tile flex min-h-[58px] flex-wrap items-center gap-x-[14px] gap-y-[4px] rounded-[14px] px-[14px] py-[8px]"
            >
              <span className={cn(RANK, rankTone(p.rank))}>
                <span className="sr-only">Rank </span>
                {p.rank}
              </span>
              <div className="min-w-0 flex-1 basis-[180px]">
                <WalletLink address={p.address} />
                <p className="text-[14px] text-[color:var(--tc-3a2a31)]">
                  {p.loansProtected.toLocaleString("en-US")}{" "}
                  {p.loansProtected === 1 ? "loan" : "loans"} protected
                  {p.defaulted > 0 ? ` · ${p.defaulted} defaulted` : ""}
                </p>
              </div>
              <p className="figures text-right text-[16px] font-bold whitespace-nowrap text-[color:var(--tc-1e0a10)]">
                {tokens(p.premiumsEarned)} {TICKER}
                <span className="block text-[12.5px] font-medium text-[color:var(--tc-3a2a31)]">
                  premiums earned
                </span>
              </p>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

/** Join or leave the board with a signed one-time message. */
function OptIn({ demo }: { demo: boolean }) {
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const status = useOptInStatus(address);
  const board = useLeaderboard();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const optedIn = status.data?.optedIn ?? false;
  const action: LeaderboardAction = optedIn ? "opt-out" : "opt-in";

  const run = async () => {
    if (wallet.status !== "connected") return;
    setBusy(true);
    setNotice(null);
    try {
      const r = await changeOptIn(wallet.api, wallet.snapshot, action);
      setNotice({
        tone: "ok",
        text: r.optedIn
          ? "Your record is now on the public leaderboard. Nothing moved on chain."
          : "Your record was removed from the public leaderboard.",
      });
      await Promise.all([status.refetch(), board.refetch()]);
    } catch (error) {
      setNotice({
        tone: "error",
        text: (
          (error as { message?: string }).message ?? "The request failed."
        ).slice(0, 200),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card aria-labelledby="opt-in-title" data-testid="leaderboard-optin">
      <CardTitle id="opt-in-title">Your record</CardTitle>
      {!address ? (
        <p className="mt-[8px] flex items-start gap-[10px] text-[15.5px] text-[color:var(--tc-2a0d14)]">
          <Wallet
            aria-hidden
            className="mt-[2px] size-[20px] shrink-0 text-[color:var(--tc-b3123a)]"
          />
          Connect a wallet with the button at the top to show or hide your own
          record. Nobody appears here without signing.
        </p>
      ) : (
        <>
          <p className="mt-[8px] flex flex-wrap items-center gap-[10px] text-[15.5px] text-[color:var(--tc-2a0d14)]">
            <span className="figures font-semibold" title={address}>
              {shortAddress(address)}
            </span>
            <span
              data-testid="leaderboard-status"
              className={cn(
                "inline-flex h-[28px] items-center gap-[6px] rounded-full px-[12px] text-[14px] font-semibold",
                optedIn ? GREEN : GREY,
              )}
            >
              {status.isPending && !demo
                ? "Checking…"
                : optedIn
                  ? "Shown on the leaderboard"
                  : "Not shown"}
            </span>
          </p>
          <p className="mt-[12px] text-[14.5px] leading-[21px] text-[color:var(--tc-3a2a31)]">
            Your wallet will sign this message, with a one-time code from the
            server. It proves you control this address and moves nothing:
          </p>
          <p
            data-testid="leaderboard-message"
            className="figures dash-tile mt-[8px] rounded-[12px] px-[14px] py-[10px] text-[14px] break-words text-[color:var(--tc-1e0a10)]"
          >
            {leaderboardMessage(action, "<one-time code>")}
          </p>
          <button
            type="button"
            onClick={run}
            disabled={busy || demo || (status.isPending && !demo)}
            data-testid="leaderboard-toggle"
            className={cn(
              "mt-[14px] inline-flex h-[48px] items-center gap-[10px] rounded-[14px] px-[20px] text-[16px] font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60 max-sm:w-full max-sm:justify-center",
              optedIn
                ? "border-[1.5px] border-[color:var(--tc-c8102e)] bg-white/70 text-[color:var(--tc-2a0d14)] hover:bg-white"
                : "dash-accent relative",
            )}
          >
            {optedIn ? (
              <EyeOff aria-hidden className="size-[19px]" />
            ) : (
              <PenLine aria-hidden className="size-[19px]" />
            )}
            {busy
              ? "Waiting for your wallet…"
              : optedIn
                ? "Remove my record"
                : "Sign and show my record"}
          </button>
          {demo ? (
            <p className="mt-[8px] text-[14px] text-[color:var(--tc-3a2a31)]">
              Demo mode is read-only: signing is disabled.
            </p>
          ) : null}
        </>
      )}
      <p
        role="status"
        data-testid="leaderboard-notice"
        className={cn(
          "mt-[10px] min-h-[20px] text-[14.5px] font-medium",
          notice?.tone === "error"
            ? "text-[color:var(--tc-c4142f)]"
            : "text-[#17702f]",
        )}
      >
        {notice?.tone === "ok" ? (
          <CircleCheck aria-hidden className="mr-[6px] inline size-[17px]" />
        ) : null}
        {notice?.text ?? ""}
      </p>
    </Card>
  );
}

export default function LeaderboardPage() {
  const demo = isDemo();
  const board = useLeaderboard();
  const data = board.data;
  const loading = board.isPending;
  return (
    <HomeFrame>
      <section aria-labelledby="page-title" className="mt-[34px]">
        <div className="grid gap-[30px] xl:grid-cols-[minmax(0,1fr)_480px]">
          <div className="relative min-w-0 xl:pl-[40px]">
            <img
              src={creditArt}
              alt=""
              aria-hidden="true"
              className="dash-art pointer-events-none absolute top-[-10px] right-0 hidden w-[300px] select-none xl:block"
            />
            <div className="relative flex flex-wrap items-center gap-[12px]">
              <Eyebrow icon={Trophy}>Public • Opt-in • Cardano Preprod</Eyebrow>
              {data?.demo ? (
                <span
                  data-testid="leaderboard-demo"
                  className={cn(
                    "inline-flex h-[34px] items-center rounded-full px-[14px] text-[15px] font-bold",
                    AMBER,
                  )}
                >
                  Demo data: made-up wallets
                </span>
              ) : null}
            </div>
            <h1
              id="page-title"
              className="relative mt-[20px] text-[58px] leading-[62px] font-extrabold tracking-[-0.045em] text-[color:var(--tc-2a0a12)] max-sm:text-[40px] max-sm:leading-[44px]"
            >
              Leaderboard
            </h1>
            <p className="relative mt-[16px] max-w-[640px] text-[20px] leading-[28px] tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:text-[17px] max-sm:leading-[24px]">
              Borrowers with the strongest repayment records and the protectors
              who earned the most premiums, from confirmed chain data. Only
              wallets whose owners signed to be shown appear here.
            </p>
            <ul className="relative mt-[18px] flex flex-wrap gap-[10px] text-[14.5px] text-[color:var(--tc-2a0d14)]">
              <li className="dash-tile inline-flex items-center gap-[8px] rounded-full px-[14px] py-[6px]">
                <ShieldCheck
                  aria-hidden
                  className="size-[17px] text-[color:var(--tc-b3123a)]"
                />
                {demo
                  ? "Demo mode"
                  : `${(data?.optedIn ?? 0).toLocaleString("en-US")} wallets opted in`}
              </li>
              <li className="dash-tile inline-flex items-center gap-[8px] rounded-full px-[14px] py-[6px]">
                <IdCard
                  aria-hidden
                  className="size-[17px] text-[color:var(--tc-b3123a)]"
                />
                Each wallet links to its credit passport
              </li>
            </ul>
          </div>
          <OptIn demo={demo} />
        </div>
      </section>

      {board.isError ? (
        <p
          role="alert"
          className="dash-tile rounded-[14px] px-[16px] py-[12px] text-[15px] text-[color:var(--tc-c4142f)]"
        >
          The leaderboard is unavailable right now. Try again shortly.
        </p>
      ) : null}

      <div className="grid gap-[24px] xl:grid-cols-2">
        <Borrowers rows={data?.borrowers ?? []} loading={loading} />
        <Protectors rows={data?.protectors ?? []} loading={loading} />
      </div>

      {data ? (
        <section
          aria-labelledby="leaderboard-limits"
          className="flex flex-col gap-[8px]"
        >
          <h2
            id="leaderboard-limits"
            className="flex items-center gap-[8px] text-[18px] font-bold text-[color:var(--tc-2a0d14)]"
          >
            <Info
              aria-hidden
              className="size-[19px] text-[color:var(--tc-b3123a)]"
            />
            What this shows
          </h2>
          <ul className="list-disc pl-[22px] text-[15px] leading-[22px] text-[color:var(--tc-3a2a31)]">
            {data.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
            {data.truncated ? (
              <li>Only part of the record was read; figures may be partial.</li>
            ) : null}
          </ul>
        </section>
      ) : null}
    </HomeFrame>
  );
}
