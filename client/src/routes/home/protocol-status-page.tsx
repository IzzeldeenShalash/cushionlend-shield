import docsIndex from "virtual:docs-index";
import {
  Activity,
  ArrowRight,
  CircleCheck,
  Code,
  GitCommitHorizontal,
  Network,
} from "lucide-react";
import { Link } from "react-router";
import art from "../../assets/dashboard/status-hero.webp";
import { useAnalytics } from "../../features/analytics/model";
import { CONTRACTS } from "../../features/contracts/contracts-view";
import { useStatusChecks } from "../../features/status/checks";
import { cn } from "../../lib/cn";
import {
  AMBER,
  accentButton,
  Card,
  CardTitle,
  CHECK_PILL,
  GREEN,
  GREY,
  HERO_TILES,
  HomeFrame,
  n,
  outlineButton,
  PageHero,
  SectionHead,
} from "./shared";

/**
 * Protocol Status: the live checks behind "Operational", the chain and the
 * index, protocol activity, the deployed scripts and the release record.
 */

const short = (x: string, a = 10, b = 6) =>
  x.length > a + b + 1 ? `${x.slice(0, a)}…${x.slice(-b)}` : x;

export default function ProtocolStatusPage() {
  const { checks, issues, checking, lag, tip, info, health, fresh } =
    useStatusChecks();
  const analytics = useAnalytics();
  const a = analytics.data;
  const tx = a?.transactions ?? null;
  const change = tx?.previous.total
    ? ((tx.current.total - tx.previous.total) / tx.previous.total) * 100
    : null;
  const latest = docsIndex.commits[0];
  const overall = checking ? "Checking" : issues ? "Degraded" : "Operational";
  const v = (x: number | undefined | null) =>
    analytics.isPending ? "…" : x == null ? "—" : n(x);
  const tiles: [string, string, string][] = [
    ["Block Height", tip.data ? n(tip.data.height) : "—", "Cardano Preprod"],
    [
      "Index Lag",
      lag == null ? "—" : `${n(lag)} blocks`,
      fresh
        ? fresh.stale
          ? "Behind the chain"
          : "In sync"
        : "Indexed history",
    ],
    ["Latest Commit", latest ? latest.commit : "—", "Repository"],
    ["Documents", String(docsIndex.docs.length), "Published"],
  ];
  const network: [string, string][] = [
    ["Network", "Cardano Preprod"],
    ["Block Height", tip.data ? n(tip.data.height) : "—"],
    ["Block Hash", tip.data ? short(tip.data.hash, 12, 8) : "—"],
    ["Slot", tip.data ? n(Number(tip.data.slot)) : "—"],
    [
      "Indexed Height",
      fresh?.indexedHeight != null ? n(fresh.indexedHeight) : "—",
    ],
    [
      "Indexed Since",
      fresh?.coverageStartHeight != null
        ? `Block ${n(fresh.coverageStartHeight)}`
        : "—",
    ],
    ["Chain Provider", health.data?.provider ?? "—"],
    [
      "Deployment",
      info.data?.deploymentId ? short(info.data.deploymentId, 10, 6) : "—",
    ],
  ];
  const activity: [string, string, string | null][] = [
    ["Agreements Originated", v(a?.agreements.originated), null],
    ["Active Loans", v(a?.agreements.active), null],
    ["Open Offers", v(a?.openOffers), null],
    ["Open Protection", v(a?.openProtection), null],
    [
      `Transactions (${tx?.days ?? 30}D)`,
      v(tx?.current.total),
      change == null
        ? null
        : `${change >= 0 ? "+" : ""}${change.toFixed(1)}% on the previous ${tx?.days ?? 30} days`,
    ],
    ["Repaid", v(a?.agreements.repaid), null],
  ];
  return (
    <HomeFrame>
      <PageHero
        tiles={HERO_TILES.status}
        eyebrow="Live • Preprod"
        icon={Activity}
        title="Protocol Status"
        lead="Live checks of the services the app runs on, the Cardano chain and the protocol's index, read now from the server."
        art={art}
        actions={
          <>
            <Link to="/app/status" className={accentButton}>
              <Activity aria-hidden className="size-[22px]" />
              Open Full Status
              <ArrowRight aria-hidden className="size-[18px]" />
            </Link>
            <Link to="/app/contracts" className={outlineButton}>
              Smart Contracts
            </Link>
          </>
        }
        aside={
          <Card
            aria-labelledby="overall-title"
            data-testid="status-overall"
            className="flex flex-col rounded-[28px] px-[28px] pt-[30px] pb-[26px]"
          >
            <h2
              id="overall-title"
              className="text-[17px] font-medium text-[color:var(--tc-2a0d14)]"
            >
              Overall Status
            </h2>
            <p className="mt-[6px] text-[56px] leading-[62px] font-extrabold tracking-[-0.04em] text-[color:var(--tc-2a0a12)]">
              {overall}
            </p>
            <p
              className={cn(
                "mt-[8px] inline-flex w-fit items-center gap-[8px] rounded-full px-[12px] py-[4px] text-[15px] font-semibold",
                checking ? GREY : issues ? AMBER : GREEN,
              )}
            >
              <CircleCheck aria-hidden className="size-[17px]" />
              {checking
                ? "Running checks"
                : issues
                  ? `${issues} ${issues === 1 ? "check needs" : "checks need"} attention`
                  : "All Systems Healthy"}
            </p>
            <dl className="mt-[22px] grid flex-1 auto-rows-fr grid-cols-2 gap-[14px]">
              {tiles.map(([label, value, sub]) => (
                <div
                  key={label}
                  className="dash-glass relative rounded-[18px] px-[16px] py-[14px]"
                >
                  <dt className="text-[14.5px] text-[color:var(--tc-5a464e)]">
                    {label}
                  </dt>
                  <dd className="figures mt-[2px] text-[24px] leading-[30px] font-bold whitespace-nowrap text-[color:var(--tc-2a0d14)]">
                    {value}
                  </dd>
                  <dd className="text-[13.5px] text-[color:var(--tc-5a464e)]">
                    {sub}
                  </dd>
                </div>
              ))}
            </dl>
            {/* The six live checks at a glance; the list below has detail. */}
            <ul
              aria-label="Live checks"
              className="mt-[16px] grid grid-cols-3 gap-x-[12px] gap-y-[8px]"
            >
              {checks.map((c) => (
                <li
                  key={c.id}
                  className="flex min-w-0 items-center gap-[7px] text-[14px] font-medium text-[color:var(--tc-2a0d14)]"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-[9px] shrink-0 rounded-full",
                      c.state === "healthy"
                        ? "bg-[#1f9d45]"
                        : c.state === "checking"
                          ? "bg-[#a8a1a4]"
                          : "bg-[#d97706]",
                    )}
                  />
                  <span className="truncate">{c.label}</span>
                  <span className="sr-only">: {CHECK_PILL[c.state][0]}</span>
                </li>
              ))}
            </ul>
          </Card>
        }
      />
      <section aria-labelledby="health-title">
        <SectionHead
          id="health-title"
          badge="Six Live Checks"
          icon={CircleCheck}
          title="System Health"
          body="“Operational” means every one of these passes right now."
        />
        <Card className="mt-[28px] pt-[8px] pb-[8px]">
          <ul
            data-testid="status-checks"
            className="grid gap-x-[32px] md:grid-cols-2"
          >
            {checks.map((c) => {
              const [label, tone] = CHECK_PILL[c.state];
              return (
                <li
                  key={c.id}
                  data-check={c.id}
                  data-state={c.state}
                  className="flex items-center gap-[14px] border-b border-[color:var(--tc-f0e2e8)] py-[15px]"
                >
                  <CircleCheck
                    aria-hidden
                    className={cn(
                      "size-[26px] shrink-0",
                      c.state === "healthy"
                        ? "text-[#1f9d45]"
                        : "text-[#b45309]",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[17px] font-semibold text-[color:var(--tc-2a0d14)]">
                      {c.label}
                    </span>
                    <span className="block truncate text-[14.5px] text-[color:var(--tc-5a464e)]">
                      {c.detail}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-[12px] py-[3px] text-[14px] font-semibold",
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
      </section>
      <section aria-labelledby="chain-title">
        <SectionHead
          id="chain-title"
          badge="Chain • Index • Activity"
          icon={Network}
          title="Network and Activity"
          body="The chain tip, how far the protocol's index has read it, and what the protocol is doing."
        />
        <div className="mt-[28px] grid gap-[17px] xl:grid-cols-[1fr_1fr]">
          <Card
            aria-labelledby="network-title"
            data-testid="status-network-card"
          >
            <CardTitle id="network-title">Network</CardTitle>
            <dl className="mt-[8px] flex flex-col">
              {network.map(([label, value]) => (
                <div
                  key={label}
                  className="flex items-center gap-4 border-b border-[color:var(--tc-f0e2e8)] py-[11px] last:border-0"
                >
                  <dt className="text-[15.5px] text-[color:var(--tc-2a0d14)]">
                    {label}
                  </dt>
                  <dd className="figures ml-auto text-[15.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card aria-labelledby="activity-title" data-testid="status-activity">
            <CardTitle id="activity-title">Protocol Activity</CardTitle>
            <dl className="mt-[14px] grid grid-cols-2 gap-[14px]">
              {activity.map(([label, value, sub]) => (
                <div
                  key={label}
                  className="dash-glass relative rounded-[18px] px-[16px] py-[14px]"
                >
                  <dt className="text-[14.5px] text-[color:var(--tc-5a464e)]">
                    {label}
                  </dt>
                  <dd className="figures mt-[2px] text-[26px] leading-[32px] font-bold text-[color:var(--tc-2a0d14)]">
                    {value}
                  </dd>
                  {sub ? (
                    <dd className="text-[13.5px] text-[#17702f]">{sub}</dd>
                  ) : null}
                </div>
              ))}
            </dl>
            {analytics.isError ? (
              <p className="mt-[14px] text-[14.5px] text-[#8a4a06]">
                The chain index is not answering, so protocol activity is
                unavailable.
              </p>
            ) : null}
          </Card>
        </div>
      </section>
      <section aria-labelledby="scripts-title">
        <SectionHead
          id="scripts-title"
          badge={`${CONTRACTS.length} Scripts`}
          icon={Code}
          title="Deployed Scripts"
          body="Every script the protocol uses on Preprod, verified against the blueprint the validators were tested with."
          link={{ to: "/app/contracts", label: "Inspect Contracts" }}
        />
        <div className="mt-[28px] grid gap-[17px] xl:grid-cols-[1050fr_560fr]">
          <Card className="pt-[8px] pb-[8px]">
            <ul
              data-testid="status-scripts"
              className="grid gap-x-[32px] md:grid-cols-2"
            >
              {CONTRACTS.map((c) => (
                <li key={c.id} data-contract={c.id}>
                  <Link
                    to={`/app/contracts?contract=${c.id}`}
                    className="flex items-center gap-[12px] border-b border-[color:var(--tc-f0e2e8)] py-[11px] hover:bg-white/60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                        {c.name}
                      </span>
                      <span className="figures block text-[13.5px] text-[color:var(--tc-5a464e)]">
                        {c.kind} · {short(c.hash, 8, 4)}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-[11px] py-[2px] text-[13.5px] font-semibold",
                        c.verified ? GREEN : AMBER,
                      )}
                    >
                      {c.verified ? "Verified" : "Unverified"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card aria-labelledby="release-title" data-testid="status-release">
            <div className="flex items-center gap-[14px]">
              <span className="flex size-[50px] items-center justify-center rounded-[14px] bg-[color:var(--tc-fde6ec)]">
                <GitCommitHorizontal
                  aria-hidden
                  className="size-[26px] text-[color:var(--tc-c8102e)]"
                />
              </span>
              <div>
                <CardTitle id="release-title">Release</CardTitle>
                <p className="text-[14.5px] text-[color:var(--tc-5a464e)]">
                  Protocol v1 · {docsIndex.docs.length} documents
                </p>
              </div>
            </div>
            <ul className="mt-[10px] flex flex-col">
              {docsIndex.commits.slice(0, 7).map((s) => (
                <li
                  key={s.commit}
                  className="flex items-center gap-[12px] border-b border-[color:var(--tc-f0e2e8)] py-[10px] last:border-0"
                >
                  <CircleCheck
                    aria-hidden
                    className="size-[20px] shrink-0 text-[#1f9d45]"
                  />
                  <span className="min-w-0 flex-1 truncate text-[15.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                    {s.subject}
                  </span>
                  <code className="figures ml-auto text-[13.5px] text-[color:var(--tc-5a464e)]">
                    {s.commit}
                  </code>
                </li>
              ))}
            </ul>
            <Link
              to={`/docs?doc=${encodeURIComponent("spec/release")}`}
              className="mt-[12px] flex items-center gap-[6px] text-[15px] font-semibold text-[color:var(--tc-a3112e)]"
            >
              View Changes
              <ArrowRight aria-hidden className="size-[16px]" />
            </Link>
          </Card>
        </div>
      </section>
    </HomeFrame>
  );
}
