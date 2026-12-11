import contractsIndex from "virtual:contracts-index";
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleX,
  Clock,
  CodeXml,
  Cpu,
  ExternalLink,
  FileCheck,
  Layers,
  Link2,
  type LucideIcon,
  Network,
  Rocket,
  ShieldCheck,
  Target,
  Workflow,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { useSearchParams } from "react-router";
import heroArt from "../../assets/dashboard/contracts-hero.webp";
import { ScrollRegion } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { prefersReducedMotion } from "../../lib/preferences";
import { explorerLink, useAnalytics } from "../analytics/model";
import { DAY, Panel, StatCard } from "../dashboard/parts";
import {
  CONTRACTS,
  ContractActivity,
  ContractDetails,
  ContractExplorer,
  fmtDate,
  Head,
  Pill,
  QuickActions,
  SecurityPanel,
  short,
  TestInteraction,
  useCreated,
  useSecurityReport,
} from "./contracts-view";

/**
 * Smart Contracts (design/contracts-reference.png): the sixteen scripts of
 * the Preprod deployment, verified, inspected and test-encoded in place.
 */

const SECTIONS: { id: string; label: string; icon?: LucideIcon }[] = [
  { id: "contracts-explorer", label: "Contract Explorer" },
  { id: "contracts-verification", label: "Verification", icon: FileCheck },
  { id: "contracts-security", label: "Security", icon: ShieldCheck },
  { id: "contracts-interaction", label: "Interactions", icon: Link2 },
  { id: "contracts-coverage", label: "Coverage", icon: Target },
  { id: "contracts-deployment", label: "Deployment", icon: Rocket },
];

const FIRST = CONTRACTS[0] as (typeof CONTRACTS)[number];
const BY_ID = new Map(CONTRACTS.map((c) => [c.id, c]));

function Check({ ok, children }: { ok: boolean | null; children: ReactNode }) {
  return (
    <li className="flex gap-[12px] py-[7px]">
      {ok === false ? (
        <CircleX
          aria-hidden="true"
          strokeWidth={2}
          className="mt-[1px] size-[21px] shrink-0 text-[color:var(--tc-c4142f)]"
        />
      ) : (
        <CircleCheck
          aria-hidden="true"
          strokeWidth={2}
          className={cn(
            "mt-[1px] size-[21px] shrink-0",
            ok ? "text-[#1b8a3a]" : "text-[color:var(--tc-b9a5ad)]",
          )}
        />
      )}
      <div className="min-w-0 text-[14px] leading-[20px] text-[color:var(--tc-1e0a10)]">
        {children}
      </div>
    </li>
  );
}

export default function ContractsPage() {
  const [params, setParams] = useSearchParams();
  const selected = BY_ID.get(params.get("contract") ?? "") ?? FIRST;
  const select = (id: string) =>
    setParams(id === FIRST.id ? {} : { contract: id }, {
      preventScrollReset: true,
      replace: true,
    });
  const [active, setActive] = useState(SECTIONS[0]?.id);
  const jump = (id: string) => {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({
      block: "start",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  };

  const created = useCreated();
  const analytics = useAnalytics();
  const report = useSecurityReport();
  const network = useNetworkInfo().data?.network;
  const now = Date.now();
  const recent = CONTRACTS.filter((c) => {
    const at = created.get(c.origin);
    return at != null && now - at < 30 * DAY;
  }).length;
  const verified = CONTRACTS.filter((c) => c.verified).length;
  const published = CONTRACTS.filter((c) => c.reference).length;
  const tx = analytics.data?.transactions ?? null;
  const change = tx?.previous.total
    ? ((tx.current.total - tx.previous.total) / tx.previous.total) * 100
    : null;
  const shares = report.data?.budgets.transactions.map((t) => t.share) ?? [];
  const avgShare = shares.length
    ? shares.reduce((a, b) => a + b, 0) / shares.length
    : null;
  const release = contractsIndex.release;
  const d = contractsIndex.digests;

  const stat = "px-[16px] pt-[12px] 2xl:h-[130px]";
  const green = "bg-[#d5f2db] text-[#17702f]";
  return (
    <div className="flex flex-col">
      <div className="grid gap-x-[16px] 2xl:grid-cols-[1030fr_330fr]">
        <div className="min-w-0">
          <header className="pt-[14px]">
            <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
              Smart Contracts
              <CodeXml
                aria-hidden="true"
                strokeWidth={2}
                className="size-[34px] text-[color:var(--tc-c4142f)]"
              />
            </h1>
            <p className="mt-[2px] text-[16px] text-[color:var(--tc-3a2a31)]">
              Explore, verify, analyze, and test the protocol's smart contracts
              on Cardano.
            </p>
          </header>
          <div className="stat-grid mt-[14px] grid gap-[16px] sm:grid-cols-2 2xl:grid-cols-[240fr_168fr_180fr_188fr_188fr] lg:grid-cols-6 five-tiles">
            <StatCard
              icon={Layers}
              label="Total Contracts"
              variant="activity"
              className={stat}
              compact
              wide
              unit={null}
              loading={false}
              value={String(CONTRACTS.length)}
              sub={
                <span>
                  <span className="font-bold text-[#1b6e31]">+{recent}</span>{" "}
                  deployed in 30 days
                </span>
              }
            />
            <StatCard
              icon={ShieldCheck}
              label="Verified"
              variant="activity"
              className={stat}
              compact
              unit={null}
              loading={false}
              value={String(verified)}
              sub={
                <Pill
                  className={
                    verified === CONTRACTS.length
                      ? green
                      : "bg-[#fdebc9] text-[#8a5200]"
                  }
                >
                  {Math.floor((100 * verified) / CONTRACTS.length)}%
                </Pill>
              }
            />
            <StatCard
              icon={Network}
              label="Published"
              variant="activity"
              className={stat}
              compact
              unit={null}
              loading={false}
              value={String(published)}
              sub={<Pill className={green}>On-chain</Pill>}
            />
            <StatCard
              icon={Workflow}
              label="On-Chain Calls"
              variant="activity"
              className={stat}
              compact
              unit={null}
              loading={analytics.isPending}
              value={tx ? tx.current.total.toLocaleString("en-US") : "—"}
              sub={
                change == null ? (
                  <span>last {tx?.days ?? 30} days</span>
                ) : (
                  <span
                    className={cn(
                      "inline-flex items-center gap-[4px] font-bold",
                      change >= 0
                        ? "text-[#1b6e31]"
                        : "text-[color:var(--tc-c4142f)]",
                    )}
                  >
                    {change >= 0 ? (
                      <ArrowUp
                        aria-hidden="true"
                        strokeWidth={2.4}
                        className="size-[15px]"
                      />
                    ) : (
                      <ArrowDown
                        aria-hidden="true"
                        strokeWidth={2.4}
                        className="size-[15px]"
                      />
                    )}
                    {change >= 0 ? "+" : ""}
                    {change.toFixed(1)}%
                    <span className="sr-only">
                      {" "}
                      protocol transactions versus the prior {tx?.days} days
                    </span>
                  </span>
                )
              }
            />
            <StatCard
              icon={Clock}
              label="Avg. Budget Use"
              variant="activity"
              className={stat}
              compact
              unit={null}
              loading={report.isPending}
              value={avgShare == null ? "—" : `${(avgShare * 100).toFixed(1)}%`}
              sub={
                report.data ? (
                  <Pill
                    className={
                      report.data.budgets.withinLimits
                        ? green
                        : "bg-[color:var(--tc-fde8ec)] text-[color:var(--tc-c4142f)]"
                    }
                  >
                    {report.data.budgets.withinLimits
                      ? "Within limits"
                      : "Over a limit"}
                  </Pill>
                ) : null
              }
            />
          </div>
        </div>
        <div aria-hidden="true" className="relative hidden 2xl:block">
          <img
            src={heroArt}
            alt=""
            className="absolute -top-[6px] right-[14px] h-[262px] w-[325px] max-w-none object-contain"
          />
        </div>
      </div>

      <nav
        aria-label="Contract sections"
        className="mt-[18px] flex max-w-full flex-wrap gap-[10px] pb-[2px] 2xl:flex-nowrap 2xl:gap-[12px]"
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
                ? "dash-accent px-[32px] text-white"
                : "dash-glass text-[color:var(--tc-1e0a10)] hover:bg-white/80",
            )}
          >
            {t.icon && active !== t.id ? (
              <t.icon
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[21px] text-[color:var(--tc-c4142f)]"
              />
            ) : null}
            {t.label}
          </button>
        ))}
      </nav>

      <div className="mt-[14px] grid gap-[16px] 2xl:grid-cols-[544fr_516fr_282fr]">
        <ContractExplorer
          selected={selected}
          select={select}
          created={created}
        />
        <ContractDetails c={selected} created={created} />
        <QuickActions c={selected} jump={jump} />
      </div>
      <div className="mt-[16px] grid gap-[16px] 2xl:grid-cols-[334fr_530fr_480fr]">
        <SecurityPanel />
        <ContractActivity />
        <TestInteraction />
      </div>

      <div className="mt-[16px] grid gap-[16px] 2xl:grid-cols-2">
        <Panel
          id="contracts-verification"
          aria-labelledby="verification-title"
          data-testid="contracts-verification"
          className="scroll-mt-[20px] px-[18px] pt-[14px] pb-[12px]"
        >
          <Head
            id="verification-title"
            icon={FileCheck}
            sub="How the deployed scripts are tied to the code in this repository."
          >
            Verification
          </Head>
          <ul className="mt-[8px] divide-y divide-[color:var(--tc-ecdfe6)]">
            <Check ok={d.blueprint}>
              <p className="font-medium">
                Shield blueprint matches the deployment
              </p>
              <p className="text-[color:var(--tc-3a2a31)]">
                {d.blueprint == null
                  ? "blueprint/plutus.json is not built in this checkout."
                  : "The SHA-256 of blueprint/plutus.json equals the digest recorded in deployments/preprod.json."}
              </p>
            </Check>
            <Check ok={d.abi}>
              <p className="font-medium">Shield ABI matches the deployment</p>
              <p className="text-[color:var(--tc-3a2a31)]">
                The redeemer and datum shapes used below are the recorded ones.
              </p>
            </Check>
            <Check ok={d.cip113}>
              <p className="font-medium">
                CIP-113 core matches its pinned digest
              </p>
              <p className="text-[color:var(--tc-3a2a31)]">
                {contractsIndex.cip113?.commit
                  ? `Pinned at commit ${contractsIndex.cip113.commit.slice(0, 7)} of the CIP-113 reference implementation.`
                  : "The pinned CIP-113 blueprint."}
              </p>
            </Check>
            <Check ok={release ? release.passed : null}>
              <p className="font-medium">
                Every hash recomputed and found on Preprod
              </p>
              <p className="text-[color:var(--tc-3a2a31)]">
                {release ? (
                  <>
                    <code className="text-[13px]">{release.command}</code>{" "}
                    passed in the release run of commit {release.commit}:
                    applied hashes derived from the blueprints and the recorded
                    configuration, reference scripts and vault addresses read
                    from the live ledger.
                  </>
                ) : (
                  "No release run has recorded the live check yet."
                )}
              </p>
            </Check>
            <Check ok={Boolean(contractsIndex.compiler)}>
              <p className="font-medium">
                {contractsIndex.compiler
                  ? `${contractsIndex.compiler.name} ${contractsIndex.compiler.version}`
                  : "Compiler unknown"}
                {contractsIndex.plutusVersion
                  ? ` · Plutus ${contractsIndex.plutusVersion.toUpperCase()}`
                  : ""}
              </p>
              <p className="text-[color:var(--tc-3a2a31)]">
                The compiler recorded in the Shield blueprint.
              </p>
            </Check>
          </ul>
        </Panel>

        <Panel
          id="contracts-coverage"
          aria-labelledby="coverage-title"
          data-testid="contracts-coverage"
          className="scroll-mt-[20px] px-[18px] pt-[14px] pb-[14px]"
        >
          <Head
            id="coverage-title"
            icon={Target}
            sub="The checks behind the scripts, from the security report."
          >
            Coverage
          </Head>
          {report.data ? (
            <>
              <dl className="mt-[12px] grid grid-cols-2 gap-[10px] sm:grid-cols-3">
                {(
                  [
                    ["Aiken tests", report.data.sources.aikenTests],
                    ["Node tests", report.data.sources.nodeTests],
                    ["Vitest files", report.data.sources.vitestFiles],
                    ["Devnet sections", report.data.sources.devnetSections],
                    ["Preprod attacks", report.data.sources.preprodAttacks],
                    ["Preprod controls", report.data.sources.preprodControls],
                  ] as [string, number | undefined][]
                ).map(([label, n]) => (
                  <div
                    key={label}
                    className="dash-tile relative rounded-[12px] px-[12px] py-[9px]"
                  >
                    <dt className="text-[13px] text-[color:var(--tc-3a2a31)]">
                      {label}
                    </dt>
                    <dd className="figures text-[22px] leading-[28px] font-bold text-[color:var(--tc-1e0a10)]">
                      {n ?? "—"}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="mt-[12px] flex flex-wrap items-center gap-[10px] text-[14px] text-[color:var(--tc-1e0a10)]">
                <Cpu
                  aria-hidden="true"
                  strokeWidth={2}
                  className="size-[19px] text-[color:var(--tc-c4142f)]"
                />
                <span>
                  {report.data.budgets.measured} transactions measured; the
                  heaviest uses{" "}
                  <strong>
                    {report.data.budgets.highestShare == null
                      ? "—"
                      : `${(report.data.budgets.highestShare * 100).toFixed(1)}%`}
                  </strong>{" "}
                  of a transaction's limits.
                </span>
                <Pill
                  className={
                    report.data.summary.fail
                      ? "bg-[color:var(--tc-fde8ec)] text-[color:var(--tc-c4142f)]"
                      : green
                  }
                >
                  {report.data.summary.pass} / {report.data.summary.total}{" "}
                  requirements pass
                </Pill>
              </div>
            </>
          ) : (
            <p className="mt-[12px] text-[14px] text-[color:var(--tc-3a2a31)]">
              {report.isError
                ? "The security report is not available."
                : "Loading the security report…"}
            </p>
          )}
        </Panel>
      </div>

      <Panel
        id="contracts-deployment"
        aria-labelledby="deployment-title"
        data-testid="contracts-deployment"
        className="mt-[16px] scroll-mt-[20px] px-[18px] pt-[14px] pb-[12px]"
      >
        <Head
          id="deployment-title"
          icon={Rocket}
          sub="The Preprod outputs the deployment rests on, from deployments/preprod.json."
        >
          Deployment
        </Head>
        <ScrollRegion
          label="Deployment outputs"
          className="mt-[10px] overflow-x-auto"
        >
          <table className="w-full min-w-[640px] text-[14px] text-[color:var(--tc-1e0a10)]">
            <thead className="text-left text-[13px]">
              <tr>
                <th scope="col" className="pb-[6px] pl-[6px] font-medium">
                  Output
                </th>
                <th scope="col" className="pb-[6px] font-medium">
                  Holds
                </th>
                <th scope="col" className="pb-[6px] font-medium">
                  Created
                </th>
                <th
                  scope="col"
                  className="pb-[6px] pr-[6px] text-right font-medium"
                >
                  Explorer
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--tc-ecdfe6)]">
              {[
                {
                  ref: contractsIndex.nativeAnchor,
                  holds: "Native-lane deployment anchor",
                },
                ...CONTRACTS.filter((c) => c.reference).map((c) => ({
                  ref: c.reference as NonNullable<typeof c.reference>,
                  holds: `Reference script: ${c.name}`,
                })),
                ...(contractsIndex.genesis
                  ? (
                      ["params", "registry", "template", "issuance"] as const
                    ).map((k) => ({
                      ref: (
                        contractsIndex.genesis as NonNullable<
                          typeof contractsIndex.genesis
                        >
                      )[k],
                      holds: `CIP-113 genesis input: ${k}`,
                    }))
                  : []),
              ].map(({ ref, holds }) => {
                const link = explorerLink(network, "transaction", ref.txHash);
                const at = created.get(ref.txHash);
                return (
                  <tr
                    key={`${ref.txHash}#${ref.outputIndex}:${holds}`}
                    className="h-[34px]"
                  >
                    <td
                      className="figures pl-[6px]"
                      title={`${ref.txHash}#${ref.outputIndex}`}
                    >
                      {short(ref.txHash, 10, 6)}#{ref.outputIndex}
                    </td>
                    <td>{holds}</td>
                    <td className="whitespace-nowrap">
                      {at ? fmtDate(at) : "—"}
                    </td>
                    <td className="pr-[6px] text-right">
                      {link ? (
                        <a
                          href={link}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-[5px] font-medium text-[color:var(--tc-a3112e)] hover:underline"
                        >
                          View
                          <ExternalLink
                            aria-hidden="true"
                            className="size-[14px]"
                          />
                          <span className="sr-only">
                            {" "}
                            {ref.txHash} on the explorer (opens in a new tab)
                          </span>
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
      </Panel>
    </div>
  );
}
