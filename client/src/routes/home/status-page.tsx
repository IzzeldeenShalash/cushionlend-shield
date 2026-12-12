import contractsIndex from "virtual:contracts-index";
import docsIndex from "virtual:docs-index";
import {
  Activity,
  ArrowUpRight,
  CircleCheck,
  Code,
  Database,
  GitCommitHorizontal,
  Landmark,
  Network,
  Receipt,
  Server,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ACTION_LABEL } from "../../features/analytics/model";
import { CONTRACTS } from "../../features/contracts/contracts-view";
import { isDemo } from "../../features/demo/demo-mode";
import { useStatusChecks } from "../../features/status/checks";
import { useIndexLag, useNow } from "../../features/status/index-badge";
import {
  asOfText,
  LAG_BLOCKS,
  LAG_MS,
  slotToMs,
  timeAgo,
} from "../../features/status/lag";
import { cn } from "../../lib/cn";
import {
  AMBER,
  Card,
  CardTitle,
  CHECK_PILL,
  Eyebrow,
  GREEN,
  GREY,
  HomeFrame,
  n,
} from "./shared";

/**
 * Service status: is the API answering, how far behind the chain the index
 * is, which network and deployment the server serves, whether every
 * deployed script matches the blueprint it was tested as, the newest
 * protocol transaction the index confirmed, and which build this is.
 * Read-only; it shows nothing secret.
 */

const SCAN = "https://preprod.cardanoscan.io/transaction/";
const short = (x: string, a = 10, b = 6) =>
  x.length > a + b + 1 ? `${x.slice(0, a)}…${x.slice(-b)}` : x;
const utc = (ms: number) =>
  `${new Date(ms).toISOString().slice(0, 19).replace("T", " ")} UTC`;

function Pill({ ok, children }: { ok: boolean | null; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-[12px] py-[3px] text-[14px] font-semibold",
        ok === null ? GREY : ok ? GREEN : AMBER,
      )}
    >
      {children}
    </span>
  );
}

function Panel({
  id,
  icon: Icon,
  title,
  pill,
  children,
  note,
  testId,
}: {
  id: string;
  icon: typeof Server;
  title: string;
  pill: ReactNode;
  children?: ReactNode;
  /** Text or links below the facts (outside the definition list). */
  note?: ReactNode;
  testId: string;
}) {
  return (
    <Card aria-labelledby={id} data-testid={testId} className="h-full">
      <div className="flex items-center gap-[12px]">
        <span className="flex size-[44px] shrink-0 items-center justify-center rounded-[13px] bg-[color:var(--tc-fde6ec)]">
          <Icon
            aria-hidden
            className="size-[23px] text-[color:var(--tc-c8102e)]"
          />
        </span>
        <CardTitle id={id}>{title}</CardTitle>
        <span className="ml-auto">{pill}</span>
      </div>
      {children ? (
        <dl className="mt-[10px] flex flex-col">{children}</dl>
      ) : null}
      {note}
    </Card>
  );
}

function Fact({
  label,
  children,
  testId,
}: {
  label: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 border-b border-[color:var(--tc-f0e2e8)] py-[9px] last:border-0">
      <dt className="text-[15px] text-[color:var(--tc-5a464e)]">{label}</dt>
      <dd
        data-testid={testId}
        className="figures ml-auto min-w-0 text-right text-[15.5px] font-semibold break-all text-[color:var(--tc-2a0d14)]"
      >
        {children}
      </dd>
    </div>
  );
}

export default function StatusPage() {
  const demo = isDemo();
  const { checks, issues, checking, health, info, tip, verified } =
    useStatusChecks();
  const { lag } = useIndexLag();
  const now = useNow();
  const last = info.data?.index?.lastTransition ?? null;
  const commit = docsIndex.commits[0];
  const overall = checking ? "Checking" : issues ? "Degraded" : "Operational";
  const network = info.data?.network ?? health.data?.network ?? null;
  const unverified = CONTRACTS.filter((c) => !c.verified);
  return (
    <HomeFrame>
      <section aria-labelledby="page-title" className="mt-[34px]">
        <div className="grid gap-[30px] xl:grid-cols-[minmax(0,1fr)_460px]">
          <div className="min-w-0 xl:pl-[40px]">
            <div className="flex flex-wrap items-center gap-[12px]">
              <Eyebrow icon={Activity}>Public • Live • Read-only</Eyebrow>
              {demo ? (
                <span
                  data-testid="status-demo"
                  className={cn(
                    "inline-flex h-[34px] items-center rounded-full px-[14px] text-[15px] font-bold",
                    AMBER,
                  )}
                >
                  Demo data: a made-up chain
                </span>
              ) : null}
            </div>
            <h1
              id="page-title"
              className="mt-[20px] text-[58px] leading-[62px] font-extrabold tracking-[-0.045em] text-[color:var(--tc-2a0a12)] max-sm:text-[40px] max-sm:leading-[44px]"
            >
              Service status
            </h1>
            <p className="mt-[16px] max-w-[680px] text-[20px] leading-[28px] tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:text-[17px] max-sm:leading-[24px]">
              Whether the app's server answers, how current its chain data is,
              and whether the scripts it uses are the ones that were tested.
              Checked live from this page.
            </p>
            <p className="mt-[18px] flex flex-wrap gap-[10px]">
              <Link
                to="/reserves"
                className="dash-tile inline-flex items-center gap-[8px] rounded-full px-[14px] py-[6px] text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)] hover:bg-white/80"
              >
                <Landmark
                  aria-hidden
                  className="size-[16px] text-[color:var(--tc-b3123a)]"
                />
                Proof of reserves
              </Link>
              <Link
                to="/protocol-status"
                className="dash-tile inline-flex items-center gap-[8px] rounded-full px-[14px] py-[6px] text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)] hover:bg-white/80"
              >
                Protocol activity
                <ArrowUpRight aria-hidden className="size-[15px]" />
              </Link>
            </p>
          </div>
          <Card
            aria-labelledby="overall-title"
            data-testid="service-overall"
            className="rounded-[28px] px-[28px] pt-[26px] pb-[24px]"
          >
            <h2
              id="overall-title"
              className="text-[17px] font-medium text-[color:var(--tc-2a0d14)]"
            >
              Overall
            </h2>
            <p className="mt-[4px] text-[48px] leading-[54px] font-extrabold tracking-[-0.04em] text-[color:var(--tc-2a0a12)] max-sm:text-[38px]">
              {overall}
            </p>
            <ul aria-label="Live checks" className="mt-[14px] flex flex-col">
              {checks.map((c) => {
                const [label, tone] = CHECK_PILL[c.state];
                return (
                  <li
                    key={c.id}
                    data-service-check={c.id}
                    data-state={c.state}
                    className="flex items-center gap-[10px] border-b border-[color:var(--tc-f0e2e8)] py-[8px] last:border-0"
                  >
                    <CircleCheck
                      aria-hidden
                      className={cn(
                        "size-[20px] shrink-0",
                        c.state === "healthy"
                          ? "text-[#1f9d45]"
                          : "text-[#b45309]",
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate text-[15.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                      {c.label}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-[10px] py-[2px] text-[13px] font-semibold",
                        tone,
                      )}
                    >
                      {label}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </section>

      <div className="grid gap-[17px] lg:grid-cols-2">
        <Panel
          id="api-title"
          icon={Server}
          title="API"
          testId="service-api"
          pill={
            <Pill ok={health.isPending ? null : Boolean(health.data)}>
              {health.isPending
                ? "Checking"
                : health.data
                  ? "Answering"
                  : "Down"}
            </Pill>
          }
        >
          <Fact label="Health">
            {health.data
              ? `${health.data.status} · serving ${health.data.network}`
              : health.isError
                ? "Not answering"
                : "…"}
          </Fact>
          <Fact label="Chain provider">{health.data?.provider ?? "—"}</Fact>
          <Fact label="Chain tip">
            {tip.data ? `Block ${n(tip.data.height)}` : "—"}
          </Fact>
        </Panel>

        <Panel
          id="index-title"
          icon={Database}
          title="Chain index"
          testId="service-index"
          note={
            <p
              data-testid="service-index-reason"
              className="pt-[8px] text-[14.5px] text-[color:var(--tc-3a2a31)]"
            >
              {lag?.reason ?? "Reading the index…"} A warning shows beyond{" "}
              {LAG_BLOCKS} blocks or {LAG_MS / 60_000} minutes.
            </p>
          }
          pill={
            <Pill ok={lag ? !lag.warning : null}>
              {lag ? (lag.warning ? lag.label : "Current") : "Checking"}
            </Pill>
          }
        >
          <Fact label="Data as of" testId="service-as-of">
            {lag ? asOfText(lag).replace(/^Data as of /, "") : "…"}
          </Fact>
          <Fact label="Behind the chain tip" testId="service-lag">
            {lag?.blocksBehind == null
              ? "—"
              : `${n(lag.blocksBehind)} ${lag.blocksBehind === 1 ? "block" : "blocks"}`}
          </Fact>
          <Fact label="Indexed since">
            {info.data?.freshness.coverageStartHeight != null
              ? `Block ${n(info.data.freshness.coverageStartHeight)}`
              : "—"}
          </Fact>
        </Panel>

        <Panel
          id="network-title"
          icon={Network}
          title="Network"
          testId="service-network"
          pill={
            <Pill ok={info.isPending ? null : Boolean(info.data)}>
              {network === "preprod"
                ? "Cardano Preprod"
                : network === "devnet"
                  ? "Local devnet"
                  : "Unknown"}
            </Pill>
          }
        >
          <Fact label="Deployment">
            {info.data ? short(info.data.deploymentId) : "—"}
          </Fact>
          <Fact label="Lanes">
            {info.data ? info.data.lanes.map((l) => l.lane).join(", ") : "—"}
          </Fact>
          <Fact label="Protocol version">
            {`v${contractsIndex.protocolVersion}`}
          </Fact>
        </Panel>

        <Panel
          id="scripts-title"
          icon={Code}
          title="Deployed scripts"
          testId="service-scripts"
          note={
            <p className="pt-[8px]">
              <Link
                to="/app/contracts"
                className="inline-flex items-center gap-[6px] text-[15px] font-semibold text-[color:var(--tc-a3112e)] underline-offset-2 hover:underline"
              >
                Inspect each script
                <ArrowUpRight aria-hidden className="size-[15px]" />
              </Link>
            </p>
          }
          pill={
            <Pill ok={verified === CONTRACTS.length}>
              {`${verified} / ${CONTRACTS.length} verified`}
            </Pill>
          }
        >
          <Fact label="Checked against" testId="service-scripts-count">
            {`${verified} of ${CONTRACTS.length} scripts match the blueprint and manifest`}
          </Fact>
          <Fact label="Release check">
            {contractsIndex.release
              ? `${contractsIndex.release.passed ? "Passed" : "Failed"} at ${contractsIndex.release.commit.slice(0, 7)}`
              : "—"}
          </Fact>
          {unverified.length ? (
            <Fact label="Unverified">
              {unverified.map((c) => c.name).join(", ")}
            </Fact>
          ) : null}
        </Panel>

        <Panel
          id="last-title"
          icon={Receipt}
          title="Last protocol transaction"
          testId="service-last-tx"
          note={
            last ? null : (
              <p className="pt-[6px] text-[15px] text-[color:var(--tc-5a464e)]">
                {info.data
                  ? "The index holds no protocol transaction yet, or this server does not report it."
                  : "Reading the index…"}
              </p>
            )
          }
          pill={
            <Pill ok={last ? true : null}>
              {last ? "Confirmed" : "None yet"}
            </Pill>
          }
        >
          {last ? (
            <>
              <Fact label="Event">
                {ACTION_LABEL[last.action] ?? last.action}
              </Fact>
              <Fact label="When" testId="service-last-when">
                {`${utc(slotToMs(last.slot))} · ${timeAgo(now - slotToMs(last.slot))}`}
              </Fact>
              <Fact label="Block">{n(last.blockHeight)}</Fact>
              <Fact label="Transaction">
                <span className="inline-flex flex-wrap justify-end gap-x-[12px]">
                  <Link
                    to={`/app/xray?tx=${last.txHash}`}
                    className="text-[color:var(--tc-a3112e)] underline-offset-2 hover:underline"
                  >
                    {short(last.txHash, 8, 6)}
                    <span className="sr-only">, open in the X-Ray</span>
                  </Link>
                  {network === "preprod" ? (
                    <a
                      href={`${SCAN}${last.txHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[color:var(--tc-a3112e)] underline-offset-2 hover:underline"
                    >
                      Cardanoscan
                      <span className="sr-only"> (opens a new tab)</span>
                    </a>
                  ) : null}
                </span>
              </Fact>
              {last.loanId ? (
                <Fact label="Agreement">
                  <Link
                    to={`/app/loans/${last.loanId}`}
                    className="text-[color:var(--tc-a3112e)] underline-offset-2 hover:underline"
                  >
                    {short(last.loanId, 8, 6)}
                  </Link>
                </Fact>
              ) : null}
            </>
          ) : null}
        </Panel>

        <Panel
          id="build-title"
          icon={GitCommitHorizontal}
          title="This build"
          testId="service-build"
          pill={
            <Pill ok={null}>Protocol v{contractsIndex.protocolVersion}</Pill>
          }
        >
          <Fact label="Commit" testId="service-commit">
            {commit ? commit.commit : "—"}
          </Fact>
          <Fact label="Change">{commit ? commit.subject : "—"}</Fact>
          <Fact label="Documents">{String(docsIndex.docs.length)}</Fact>
        </Panel>
      </div>
    </HomeFrame>
  );
}
