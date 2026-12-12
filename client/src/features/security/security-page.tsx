import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, ShieldCheck } from "lucide-react";
import { type HTMLAttributes, type ReactNode, useState } from "react";
import heroArt from "../../assets/dashboard/security-hero.webp";
import { RetryPanel } from "../../components/status";
import { Badge, ScrollRegion, Skeleton } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { Collapse } from "../../lib/motion";
import { prefersReducedMotion } from "../../lib/preferences";
import { Panel } from "../dashboard/parts";
import { InspectorPanels, InspectorStats, SECTIONS } from "./inspector-view";

/** The report's detailed cards, in the designed frame's glass. */
function Card({
  className,
  children,
  ...rest
}: { className?: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return (
    <Panel className={cn("px-[18px] pt-[14px] pb-[16px]", className)} {...rest}>
      {children}
    </Panel>
  );
}

/**
 * Security Inspector (MCP F18): the machine-generated report of the
 * T01–T50 adversarial matrix, read from the exported manifest. Every result
 * here comes from scripts/export-evidence.mjs; this page adds no claim of
 * its own and shows missing or incomplete evidence as such.
 */
type Check = {
  layer: string;
  ref: string;
  result: "pass" | "fail" | "missing" | "not-run" | "skipped";
  detail: Record<string, unknown> | null;
};
type TestRow = {
  id: string;
  attack: string;
  expected: string;
  invariants: string[];
  contractCritical: boolean;
  /** Expects acceptance or an equal result, so no ledger rejection applies. */
  acceptance?: boolean;
  result: "pass" | "fail" | "incomplete" | "missing";
  layers: string[];
  ledgerRejection: boolean;
  checks: Check[];
};
type Report = {
  generatedAt: string;
  tested: {
    commit: string;
    blueprintSha256: string;
    abiSha256: string;
    runLogSha256: string;
    ledgerRunId: string | null;
  };
  code: {
    headCommit: string;
    contractSourcesUnchangedSinceTested: boolean;
    blueprintMatchesTested: boolean | string;
    deploymentBlueprintMatchesTested: boolean;
    deploymentAbiMatchesTested: boolean;
  };
  deployment: {
    vaultAddress: string;
    loanAuthPolicy: string;
    blueprintSha256: string;
  };
  sources: Record<string, number>;
  summary: {
    total: number;
    pass: number;
    fail: number;
    incomplete: number;
    missing: number;
    contractCritical: number;
    contractCriticalWithLedgerRejection: number;
    contractCriticalRejectionTests?: number;
    contractCriticalAcceptanceTests?: string[];
    withoutLedgerRejection?: string[];
    unresolvedCriticalOrHigh: number;
  };
  budgets: {
    measured: number;
    withinLimits: boolean;
    highestShare: number | null;
    fees?: {
      measured: number;
      maxLovelace: number | null;
      maxTransaction: string | null;
      medianLovelace: number | null;
    };
    limits: { maxTxSize: number; maxMem: number; maxSteps: number } | null;
    transactions: {
      transaction: string;
      signedBytes: number;
      mem: number;
      steps: number;
      share: number;
    }[];
  };
  preprodLedgerRun: LedgerRunReport | null;
  /** Every Preprod ledger run behind the report (older reports: absent). */
  preprodLedgerRuns?: LedgerRunReport[];
  findings: { test: string; severity: string; summary: string }[];
  tests: TestRow[];
};

type LedgerRunReport = {
  label?: string;
  runId: string;
  attacks: number;
  rejectedInPhase2: number;
  phase1Contrast: {
    action: string;
    code: number | null;
    message: string;
  } | null;
  controls: { step: string; txHash: string; blockHeight: number | null }[];
  superseded?: {
    id: string;
    bodyHash: string;
    evaluation: number | null;
    submit: number | null;
    supersededBy: string;
    reason: string;
  }[];
  boundaryControl?: { lowerSlot: number; accepted: boolean };
};

const LAYER: Record<string, string> = {
  "aiken-context": "Aiken context",
  "devnet-ledger": "Devnet ledger rejection",
  "devnet-evaluation": "Devnet script evaluation",
  "devnet-acceptance": "Devnet ledger acceptance",
  "devnet-observation": "Devnet on-chain reading",
  "devnet-budget": "Devnet execution budget",
  "offchain-builder": "Off-chain builder refusal",
  "offchain-identity": "Provider identity check",
  "preprod-ledger": "Preprod ledger rejection",
  "offchain-test": "Off-chain test",
  "verified-evidence": "Verified evidence",
};
const RESULT_TONE = {
  pass: "success",
  fail: "danger",
  incomplete: "warning",
  missing: "warning",
  "not-run": "warning",
  skipped: "warning",
} as const;
const RESULT_TEXT: Record<string, string> = {
  pass: "Pass",
  fail: "Fail",
  incomplete: "Incomplete",
  missing: "Missing",
  "not-run": "Not run",
  skipped: "Skipped",
};
const short = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const SCAN = "https://preprod.cardanoscan.io/transaction/";

function useReport() {
  return useQuery({
    queryKey: ["security-manifest"],
    queryFn: async ({ signal }) => {
      const r = await fetch("/security-manifest.json", { signal });
      if (!r.ok)
        throw new Error(
          `The security report is not available (HTTP ${r.status}).`,
        );
      return (await r.json()) as Report;
    },
    staleTime: Number.POSITIVE_INFINITY,
  });
}

function Yes({ ok, children }: { ok: boolean; children: string }) {
  return (
    <Badge tone={ok ? "success" : "danger"}>
      {ok ? "Matches" : "Does not match"}: {children}
    </Badge>
  );
}

function Identity({ r }: { r: Report }) {
  const live = useNetworkInfo().data;
  const lane = live?.lanes.find((l) => l.lane === "native");
  const deploymentLive =
    lane === undefined
      ? null
      : lane.vaultAddress === r.deployment.vaultAddress &&
        lane.loanAuthPolicy === r.deployment.loanAuthPolicy;
  return (
    <Card aria-labelledby="identity-title" className="min-w-0">
      <h2
        id="identity-title"
        className="scroll-mt-[20px] text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
      >
        What was tested
      </h2>
      <dl className="mt-2 grid min-w-0 grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
        <dt className="text-ink-muted">Tested commit</dt>
        <dd className="min-w-0 font-mono break-all" data-testid="tested-commit">
          {r.tested.commit}
        </dd>
        <dt className="text-ink-muted">Blueprint SHA-256</dt>
        <dd
          className="min-w-0 font-mono break-all"
          data-testid="blueprint-digest"
        >
          {r.tested.blueprintSha256}
        </dd>
        <dt className="text-ink-muted">ABI SHA-256</dt>
        <dd className="min-w-0 font-mono break-all">{r.tested.abiSha256}</dd>
        <dt className="text-ink-muted">Regression run</dt>
        <dd className="min-w-0 font-mono break-all">
          log SHA-256 {r.tested.runLogSha256}
        </dd>
        <dt className="text-ink-muted">Preprod ledger run</dt>
        <dd className="min-w-0 font-mono break-all">
          {r.tested.ledgerRunId ?? "not run"}
        </dd>
        <dt className="text-ink-muted">Generated</dt>
        <dd>{r.generatedAt.replace("T", " ").slice(0, 19)} UTC</dd>
      </dl>
      <div className="mt-3 flex flex-wrap gap-2" data-testid="code-match">
        <Yes ok={r.code.contractSourcesUnchangedSinceTested}>
          contract sources since the tested commit
        </Yes>
        <Yes ok={r.code.deploymentBlueprintMatchesTested}>
          deployment blueprint digest
        </Yes>
        <Yes ok={r.code.deploymentAbiMatchesTested}>deployment ABI digest</Yes>
        {deploymentLive === null ? (
          <Badge tone="warning">Live deployment not checked yet</Badge>
        ) : (
          <Yes ok={deploymentLive}>vault and policy this app reads</Yes>
        )}
      </div>
    </Card>
  );
}

function Summary({ r }: { r: Report }) {
  const s = r.summary;
  const items = [
    ["Pass", s.pass, "success"],
    ["Fail", s.fail, s.fail ? "danger" : "neutral"],
    ["Incomplete", s.incomplete, s.incomplete ? "warning" : "neutral"],
    ["Missing", s.missing, s.missing ? "warning" : "neutral"],
  ] as const;
  return (
    <Card aria-labelledby="summary-title" className="min-w-0">
      <h2
        id="summary-title"
        className="scroll-mt-[20px] text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
      >
        Results
      </h2>
      <ul className="mt-2 flex flex-wrap gap-2" data-testid="summary">
        {items.map(([label, n, tone]) => (
          <li key={label}>
            <Badge tone={tone}>
              {label} {n} of {s.total}
            </Badge>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm">
        <span data-testid="ledger-coverage">
          {s.contractCriticalWithLedgerRejection} of{" "}
          {s.contractCriticalRejectionTests ?? s.contractCritical}
        </span>{" "}
        contract-critical rejection tests also have a ledger rejection: a
        submitted transaction refused by the Preprod or devnet ledger, not only
        by the off-chain builder.{" "}
        {s.contractCriticalAcceptanceTests?.length
          ? `${s.contractCriticalAcceptanceTests.join(", ")} expect acceptance or an equal result instead, shown by confirmed transactions and budgets. `
          : ""}
        {s.withoutLedgerRejection?.length
          ? `Without a ledger rejection: ${s.withoutLedgerRejection.join(", ")}. `
          : ""}
        Unresolved critical or high findings:{" "}
        <strong data-testid="unresolved">{s.unresolvedCriticalOrHigh}</strong>.
      </p>
      <p className="mt-1 text-xs text-ink-muted">
        Sources: {r.sources.aikenTests} Aiken tests, {r.sources.nodeTests} node
        tests, {r.sources.vitestFiles} Vitest files, {r.sources.devnetSections}{" "}
        devnet ledger lifecycles, {r.sources.preprodAttacks} Preprod attacks and{" "}
        {r.sources.preprodControls} Preprod controls. Tests prove the cases they
        cover; they are not a formal proof or an audit.
      </p>
      {r.findings.length ? (
        <ul className="mt-3 flex flex-col gap-1 text-sm" data-testid="findings">
          {r.findings.map((f) => (
            <li key={f.test}>
              <Badge tone={f.severity === "medium" ? "warning" : "danger"}>
                {f.severity}
              </Badge>{" "}
              {f.summary}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

function Budgets({ r }: { r: Report }) {
  const b = r.budgets;
  const top = [...b.transactions].sort((x, y) => y.share - x.share).slice(0, 8);
  return (
    <Card aria-labelledby="budget-title" className="min-w-0">
      <h2
        id="budget-title"
        className="scroll-mt-[20px] text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
      >
        Transaction size and execution budgets (T50)
      </h2>
      <p className="mt-1 text-sm" data-testid="budget-summary">
        {b.measured} measured transactions,{" "}
        {b.withinLimits ? "all within" : "NOT all within"} the protocol limits
        {b.limits
          ? ` (${b.limits.maxTxSize.toLocaleString("en-US")} bytes, ${b.limits.maxMem.toLocaleString("en-US")} memory units, ${b.limits.maxSteps.toLocaleString("en-US")} CPU steps)`
          : ""}
        . Highest share of any limit:{" "}
        {b.highestShare === null ? "none" : pct(b.highestShare)}.
      </p>
      {b.fees?.measured ? (
        <p className="mt-1 text-sm" data-testid="fee-summary">
          Fees of {b.fees.measured} confirmed devnet transactions: median{" "}
          {((b.fees.medianLovelace ?? 0) / 1e6).toFixed(6)} ADA, largest{" "}
          {((b.fees.maxLovelace ?? 0) / 1e6).toFixed(6)} ADA (
          {b.fees.maxTransaction}).
        </p>
      ) : null}
      <ScrollRegion
        className="overflow-x-auto"
        label="Largest transactions by share of a limit"
      >
        <table className="figures mt-2 w-full text-sm">
          <caption className="sr-only">
            Largest transactions by share of a limit
          </caption>
          <thead>
            <tr className="text-left text-ink-muted">
              <th scope="col">Transaction</th>
              <th scope="col">Bytes</th>
              <th scope="col">Memory</th>
              <th scope="col">CPU steps</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            {top.map((t) => (
              <tr key={t.transaction} className="border-t border-line">
                <td className="py-1 pr-3">{t.transaction}</td>
                <td className="pr-3">
                  {t.signedBytes.toLocaleString("en-US")}
                </td>
                <td className="pr-3">{t.mem.toLocaleString("en-US")}</td>
                <td className="pr-3">{t.steps.toLocaleString("en-US")}</td>
                <td>{pct(t.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </Card>
  );
}

function LedgerRuns({ r }: { r: Report }) {
  const runs =
    r.preprodLedgerRuns ?? (r.preprodLedgerRun ? [r.preprodLedgerRun] : []);
  if (!runs.length)
    return (
      <Card aria-labelledby="ledger-title-0" className="min-w-0">
        <h2
          id="ledger-title-0"
          className="scroll-mt-[20px] text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
        >
          Preprod ledger run
        </h2>
        <p className="mt-1 text-sm">Not run for this report.</p>
      </Card>
    );
  return (
    <>
      {runs.map((run, i) => (
        <LedgerRun key={run.runId} run={run} index={i} />
      ))}
    </>
  );
}

function LedgerRun({ run, index }: { run: LedgerRunReport; index: number }) {
  return (
    <Card aria-labelledby={`ledger-title-${index}`} className="min-w-0">
      <h2
        id={`ledger-title-${index}`}
        className="scroll-mt-[20px] text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
      >
        Preprod ledger run{run.label ? `: ${run.label}` : ""}
      </h2>
      <p
        className="mt-1 text-sm"
        data-testid={index ? `ledger-summary-${index}` : "ledger-summary"}
      >
        {run.rejectedInPhase2} of {run.attacks} balanced malicious transactions
        were rejected by the validators in phase 2, with the target output still
        live afterwards. Each one was built by this app's server, changed in one
        place, and signed by the would-be beneficiary.
      </p>
      {run.phase1Contrast ? (
        <p className="mt-1 text-sm">
          Phase-1 contrast: {run.phase1Contrast.action} was refused with code{" "}
          {run.phase1Contrast.code} ({run.phase1Contrast.message}).
        </p>
      ) : null}
      {run.superseded?.length ? (
        <div className="mt-2 text-sm" data-testid="superseded">
          <p className="font-semibold">Superseded attempts (not counted)</p>
          <ul className="mt-1 flex flex-col gap-1 [overflow-wrap:anywhere]">
            {run.superseded.map((a) => (
              <li key={a.bodyHash}>
                <Badge tone="warning">Superseded</Badge> {a.id}: evaluation{" "}
                {a.evaluation}, submit {a.submit}. {a.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {run.boundaryControl ? (
        <p className="mt-1 text-sm">
          Maturity boundary: the default claim starting exactly at the first
          slot of maturity ({run.boundaryControl.lowerSlot}) was{" "}
          {run.boundaryControl.accepted
            ? "accepted by the ledger"
            : "not used as the control"}
          .
        </p>
      ) : null}
      <h3 className="mt-3 font-semibold">Valid controls (confirmed)</h3>
      <ul className="mt-1 flex flex-col gap-1 text-sm [overflow-wrap:anywhere]">
        {run.controls.map((c) => (
          <li key={c.txHash}>
            {c.step}:{" "}
            <a
              href={`${SCAN}${c.txHash}`}
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              {short(c.txHash)} on Cardanoscan (Preprod)
              <ExternalLink aria-hidden className="ml-1 inline size-3" />
            </a>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Row({ t }: { t: TestRow }) {
  const [open, setOpen] = useState(false);
  return (
    <li
      className="rounded-[var(--radius-control)] border border-line bg-surface"
      data-tid={t.id}
      data-result={t.result}
    >
      <button
        type="button"
        className="flex min-h-11 w-full flex-wrap items-center gap-2 px-3 py-2 text-left"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="font-mono font-semibold">{t.id}</span>
        <Badge tone={RESULT_TONE[t.result]}>{RESULT_TEXT[t.result]}</Badge>
        {t.contractCritical ? (
          <Badge tone="info">Contract-critical</Badge>
        ) : null}
        <span className="flex-1 text-sm">{t.attack}</span>
        <ChevronDown
          aria-hidden
          className={`size-4 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      <Collapse open={open}>
        <div className="border-t border-line px-3 py-2 text-sm">
          <p>
            <span className="text-ink-muted">Expected:</span> {t.expected}.{" "}
            <span className="text-ink-muted">Invariants:</span>{" "}
            {t.invariants.join(", ")}.
          </p>
          <p className="mt-1">
            <span className="text-ink-muted">Proven at:</span>{" "}
            {t.layers.length
              ? t.layers.map((l) => LAYER[l] ?? l).join(", ")
              : "nothing yet"}
            {t.contractCritical && !t.ledgerRejection && !t.acceptance
              ? " (no ledger rejection yet)"
              : ""}
            .
          </p>
          <ul className="mt-2 flex flex-col gap-1">
            {t.checks.map((c) => (
              <li
                key={`${c.layer}:${c.ref}`}
                className="flex flex-wrap items-baseline gap-2"
              >
                <Badge tone={RESULT_TONE[c.result]}>
                  {RESULT_TEXT[c.result]}
                </Badge>
                <span className="text-ink-muted">
                  {LAYER[c.layer] ?? c.layer}
                </span>
                <span className="break-all font-mono text-xs">{c.ref}</span>
                {typeof c.detail?.bodyHash === "string" ? (
                  <span className="text-xs text-ink-muted">
                    body {short(c.detail.bodyHash)}, evaluation{" "}
                    {String(c.detail.evaluation)}, submit{" "}
                    {String(c.detail.submit)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </Collapse>
    </li>
  );
}

const FILTERS = [
  { id: "all", label: "All" },
  { id: "critical", label: "Contract-critical" },
  { id: "open", label: "Not passing" },
] as const;

function Matrix({ r }: { r: Report }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const rows = r.tests.filter((t) =>
    filter === "critical"
      ? t.contractCritical
      : filter === "open"
        ? t.result !== "pass"
        : true,
  );
  return (
    <section aria-labelledby="matrix-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="matrix-title"
          className="scroll-mt-[20px] text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
        >
          T01–T50 adversarial matrix
        </h2>
        <fieldset className="flex flex-wrap gap-3 text-sm">
          <legend className="sr-only">Show</legend>
          {FILTERS.map((f) => (
            <label key={f.id} className="flex min-h-11 items-center gap-1">
              <input
                type="radio"
                name="matrix-filter"
                checked={filter === f.id}
                onChange={() => setFilter(f.id)}
                className="size-4"
              />
              {f.label}
            </label>
          ))}
        </fieldset>
      </div>
      {rows.length ? (
        <ul className="flex flex-col gap-2" data-testid="matrix">
          {rows.map((t) => (
            <Row key={t.id} t={t} />
          ))}
        </ul>
      ) : (
        <p className="text-sm">Nothing matches this filter.</p>
      )}
    </section>
  );
}

export default function SecurityPage() {
  const report = useReport();
  const [active, setActive] = useState(SECTIONS[0]?.id);
  const jump = (id: string) => {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({
      block: "start",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  };
  return (
    <div className="flex flex-col">
      <div className="grid gap-x-[16px] 2xl:grid-cols-[1089fr_268fr]">
        <div className="min-w-0">
          <header className="pt-[14px]">
            <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
              Security Inspector
              <ShieldCheck
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[32px] text-[color:var(--tc-c4142f)]"
              />
            </h1>
            <p className="mt-[2px] text-[16px] text-[color:var(--tc-3a2a31)]">
              Inspect protocol security, tests, vulnerabilities, and real-time
              threats.
            </p>
          </header>
          {report.data ? <InspectorStats r={report.data} /> : null}
        </div>
        <div aria-hidden="true" className="relative hidden 2xl:block">
          <img
            src={heroArt}
            alt=""
            className="absolute -top-[46px] -right-[10px] h-[286px] w-[300px] max-w-none object-contain"
          />
        </div>
      </div>

      {report.isPending ? (
        <div role="status" className="mt-[16px] flex flex-col gap-3">
          <span className="sr-only">Loading the security report</span>
          <Skeleton className="h-32" />
          <Skeleton className="h-64" />
        </div>
      ) : report.isError ? (
        <div className="mt-[16px]">
          <RetryPanel
            title="Security report unavailable"
            message={report.error.message}
            onRetry={() => void report.refetch()}
          />
        </div>
      ) : (
        <>
          <nav
            aria-label="Security sections"
            className="mt-[17px] flex max-w-full flex-wrap gap-[10px] pb-[2px] 2xl:flex-nowrap 2xl:gap-[12px]"
          >
            {SECTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-current={active === t.id ? "true" : undefined}
                onClick={() => jump(t.id)}
                className={cn(
                  "relative flex h-[38px] shrink-0 items-center gap-[10px] rounded-[16px] px-[22px] text-[15px] font-medium whitespace-nowrap shadow-[0_3px_12px_color-mix(in_oklab,var(--tc-a0143c)_8%,transparent)]",
                  active === t.id
                    ? "dash-accent px-[36px] text-white"
                    : "dash-glass text-[color:var(--tc-1e0a10)] hover:bg-white/80",
                )}
              >
                {t.icon && active !== t.id ? (
                  <t.icon
                    aria-hidden="true"
                    strokeWidth={1.9}
                    className="size-[22px] text-[color:var(--tc-c4142f)]"
                  />
                ) : null}
                {t.label}
              </button>
            ))}
          </nav>
          <InspectorPanels r={report.data} />
          <div className="mt-[22px] grid gap-[17px] lg:grid-cols-2">
            <Identity r={report.data} />
            <Summary r={report.data} />
            <LedgerRuns r={report.data} />
            <Budgets r={report.data} />
          </div>
          <div className="mt-[17px]">
            <Matrix r={report.data} />
          </div>
        </>
      )}
    </div>
  );
}
