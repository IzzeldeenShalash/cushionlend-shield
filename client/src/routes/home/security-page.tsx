import {
  ArrowRight,
  CircleCheck,
  CircleX,
  FlaskConical,
  Gauge,
  KeyRound,
  LockKeyhole,
  type LucideIcon,
  Repeat,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { Link } from "react-router";
import art from "../../assets/dashboard/security-hero.webp";
import { ScrollRegion } from "../../components/ui/primitives";
import {
  CONTRACTS,
  type SecurityReport,
  useSecurityReport,
} from "../../features/contracts/contracts-view";
import { cn } from "../../lib/cn";
import {
  AMBER,
  accentButton,
  Card,
  CardTitle,
  dateFmt,
  GREEN,
  GREY,
  HERO_TILES,
  HomeFrame,
  n,
  outlineButton,
  PageHero,
  RISKS,
  SectionHead,
} from "./shared";

/**
 * Security: the build's security report in full: requirements and their
 * tests, the Preprod ledger attack runs, deployment integrity and budgets,
 * with the protocol's risks. Nothing here is computed in the browser.
 */

type Run = {
  label: string;
  runId: string;
  startedAt: string;
  finishedAt: string;
  attacks: number;
  rejectedInPhase2: number;
};
type Full = SecurityReport & {
  code?: Record<string, boolean | string>;
  tested?: { commit: string; blueprintSha256: string };
  deployment?: { vaultAddress: string; loanAuthPolicy: string };
  preprodLedgerRuns?: Run[];
  budgets: SecurityReport["budgets"] & {
    fees?: { maxTransaction?: string | null };
  };
  tests?: {
    id: string;
    attack: string;
    result: string;
    layers: string[];
    ledgerRejection: boolean;
    acceptance: boolean;
  }[];
};

const LAYERS: [string, string][] = [
  ["aikenTests", "Validator tests (Aiken)"],
  ["nodeTests", "Off-chain tests"],
  ["vitestFiles", "Client test files"],
  ["devnetSections", "Devnet scenarios"],
  ["preprodAttacks", "Preprod attack transactions"],
  ["preprodControls", "Preprod control transactions"],
];

const INTEGRITY: [string, string][] = [
  [
    "contractSourcesUnchangedSinceTested",
    "Validator sources unchanged since tested",
  ],
  ["blueprintMatchesTested", "Blueprint matches the tested build"],
  ["deploymentBlueprintMatchesTested", "Deployed blueprint matches"],
  ["deploymentAbiMatchesTested", "Deployed ABI matches"],
];

const ada = (lovelace: number | null | undefined) =>
  lovelace == null
    ? "—"
    : `${(lovelace / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })} ADA`;
const short = (x: string, a = 10, b = 6) =>
  x.length > a + b + 1 ? `${x.slice(0, a)}…${x.slice(-b)}` : x;
const minutesBetween = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 60_000);

function RecordCard({ r, loading }: { r: Full | undefined; loading: boolean }) {
  const s = r?.summary;
  const runs = r?.preprodLedgerRuns ?? [];
  const attacks = runs.reduce((a, x) => a + x.attacks, 0);
  const rejected = runs.reduce((a, x) => a + x.rejectedInPhase2, 0);
  const verified = CONTRACTS.filter((c) => c.verified).length;
  const rows: [LucideIcon, string, string][] = [
    [
      TriangleAlert,
      "Open critical findings",
      s ? n(s.unresolvedCriticalOrHigh) : "—",
    ],
    [
      Repeat,
      "Ledger attacks rejected",
      runs.length ? `${rejected} / ${attacks}` : "—",
    ],
    [ShieldCheck, "Scripts verified", `${verified} / ${CONTRACTS.length}`],
    [
      FlaskConical,
      "Report generated",
      r ? dateFmt.format(new Date(r.generatedAt)) : "—",
    ],
  ];
  return (
    <Card
      aria-labelledby="record-title"
      data-testid="security-record"
      className="flex flex-col rounded-[28px] px-[28px] pt-[30px] pb-[26px]"
    >
      <div className="flex items-start gap-[20px]">
        <span className="dash-accent flex size-[72px] shrink-0 items-center justify-center rounded-[20px]">
          <ShieldCheck aria-hidden className="size-[36px]" />
        </span>
        <div>
          <h2
            id="record-title"
            className="text-[27px] leading-[34px] font-extrabold tracking-[-0.025em] text-[color:var(--tc-2a0d14)]"
          >
            Security Record
          </h2>
          <p className="mt-[4px] text-[17px] leading-[23px] text-[color:var(--tc-2a0d14)]">
            Requirements that pass every layer they are tested at.
          </p>
        </div>
      </div>
      <p className="figures mt-[22px] text-[64px] leading-[68px] font-extrabold tracking-[-0.04em] text-[color:var(--tc-2a0a12)]">
        {loading ? "…" : s ? `${s.pass} / ${s.total}` : "—"}
      </p>
      <p
        className={cn(
          "mt-[6px] inline-flex w-fit items-center gap-[8px] rounded-full px-[12px] py-[4px] text-[15px] font-semibold",
          !s ? GREY : s.fail ? AMBER : GREEN,
        )}
      >
        <CircleCheck aria-hidden className="size-[17px]" />
        {!s
          ? "Reading the report"
          : s.fail
            ? `${s.fail} failing`
            : "All requirements pass"}
      </p>
      <ul className="mt-[20px] flex flex-col">
        {rows.map(([Icon, label, value]) => (
          <li
            key={label}
            className="flex items-center gap-[12px] border-b border-[color:var(--tc-f0e2e8)] py-[11px] last:border-0"
          >
            <Icon
              aria-hidden
              className="size-[21px] text-[color:var(--tc-c8102e)]"
            />
            <span className="text-[16px] text-[color:var(--tc-2a0d14)]">
              {label}
            </span>
            <span className="figures ml-auto text-[17px] font-bold text-[color:var(--tc-2a0d14)]">
              {value}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function SecurityPage() {
  const report = useSecurityReport();
  const r = report.data as Full | undefined;
  const sources = r?.sources ?? {};
  const max = Math.max(1, ...LAYERS.map(([k]) => sources[k] ?? 0));
  const tests = r?.tests ?? [];
  const fees = r?.budgets.fees;
  return (
    <HomeFrame>
      <PageHero
        tiles={HERO_TILES.security}
        eyebrow="Tested • Verified • Non-Custodial"
        icon={ShieldCheck}
        title="Security"
        lead="Every requirement is tested at several layers, and every attack transaction was sent to the Preprod ledger and rejected. The record ships with the build."
        art={art}
        actions={
          <>
            <Link to="/app/security" className={accentButton}>
              <LockKeyhole aria-hidden className="size-[22px]" />
              Open Security Inspector
              <ArrowRight aria-hidden className="size-[18px]" />
            </Link>
            <Link
              to={`/docs?doc=${encodeURIComponent("spec/threat_model")}`}
              className={outlineButton}
            >
              Threat Model
            </Link>
          </>
        }
        aside={<RecordCard r={r} loading={report.isPending} />}
      />
      {report.isError ? (
        <p
          role="alert"
          className="rounded-[14px] bg-[color:var(--tc-fde8ec)] px-[16px] py-[12px] text-[15px] text-[color:var(--tc-c4142f)]"
        >
          {report.error.message}
        </p>
      ) : null}
      <section aria-labelledby="evidence-title">
        <SectionHead
          id="evidence-title"
          badge="Evidence"
          icon={FlaskConical}
          title="How It Is Tested"
          body="Each requirement is checked in the validator's own tests, on a local devnet and, for attacks, by the Preprod ledger itself."
        />
        <div className="mt-[28px] grid gap-[17px] xl:grid-cols-[1fr_1fr]">
          <Card aria-labelledby="layers-title" data-testid="security-layers">
            <CardTitle id="layers-title">Testing Layers</CardTitle>
            <ul className="mt-[14px] flex flex-col gap-[14px]">
              {LAYERS.map(([key, label]) => {
                const v = sources[key];
                return (
                  <li key={key}>
                    <div className="flex items-baseline gap-3">
                      <span className="text-[15.5px] text-[color:var(--tc-2a0d14)]">
                        {label}
                      </span>
                      <span className="figures ml-auto text-[17px] font-bold text-[color:var(--tc-2a0d14)]">
                        {v == null ? "—" : n(v)}
                      </span>
                    </div>
                    <div className="mt-[6px] h-[8px] rounded-full bg-[color:var(--tc-f6e3ea)]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[color:var(--tc-e5476b)] to-[color:var(--tc-a3112e)]"
                        style={{ width: `${((v ?? 0) / max) * 100}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card aria-labelledby="runs-title" data-testid="security-runs">
            <CardTitle id="runs-title">Preprod Ledger Runs</CardTitle>
            <p className="text-[14.5px] text-[color:var(--tc-5a464e)]">
              Attack transactions submitted to the public testnet; the ledger
              must reject each in script validation.
            </p>
            <ul className="mt-[10px] flex flex-col">
              {(r?.preprodLedgerRuns ?? []).map((run) => (
                <li
                  key={run.runId}
                  className="flex items-start gap-[14px] border-b border-[color:var(--tc-f0e2e8)] py-[12px] last:border-0"
                >
                  <Repeat
                    aria-hidden
                    className="mt-[2px] size-[22px] shrink-0 text-[color:var(--tc-c8102e)]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                      {run.label}
                    </p>
                    <p className="text-[13.5px] text-[color:var(--tc-5a464e)]">
                      {dateFmt.format(new Date(run.startedAt))} ·{" "}
                      {minutesBetween(run.startedAt, run.finishedAt)} min
                    </p>
                  </div>
                  <span
                    className={cn(
                      "figures shrink-0 rounded-full px-[12px] py-[3px] text-[14px] font-semibold",
                      run.rejectedInPhase2 === run.attacks ? GREEN : AMBER,
                    )}
                  >
                    {run.rejectedInPhase2} / {run.attacks} rejected
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <Card
            aria-labelledby="integrity-title"
            data-testid="security-integrity"
          >
            <CardTitle id="integrity-title">Deployment Integrity</CardTitle>
            <ul className="mt-[10px] flex flex-col">
              {INTEGRITY.map(([key, label]) => {
                const ok = r?.code?.[key] === true;
                return (
                  <li
                    key={key}
                    className="flex items-center gap-[12px] border-b border-[color:var(--tc-f0e2e8)] py-[10px]"
                  >
                    {ok ? (
                      <CircleCheck
                        aria-hidden
                        className="size-[21px] text-[#1f9d45]"
                      />
                    ) : (
                      <CircleX
                        aria-hidden
                        className="size-[21px] text-[#b45309]"
                      />
                    )}
                    <span className="text-[15.5px] text-[color:var(--tc-2a0d14)]">
                      {label}
                    </span>
                    <span className="ml-auto text-[14px] font-semibold text-[color:var(--tc-2a0d14)]">
                      {r ? (ok ? "Yes" : "No") : "—"}
                    </span>
                  </li>
                );
              })}
            </ul>
            <dl className="mt-[14px] grid gap-x-6 gap-y-[8px] text-[14.5px] sm:grid-cols-2">
              {(
                [
                  ["Tested commit", r?.tested?.commit.slice(0, 12)],
                  [
                    "Blueprint",
                    r?.tested ? short(r.tested.blueprintSha256) : undefined,
                  ],
                  [
                    "Vault address",
                    r?.deployment
                      ? short(r.deployment.vaultAddress, 10, 6)
                      : undefined,
                  ],
                  [
                    "Loan policy",
                    r?.deployment
                      ? short(r.deployment.loanAuthPolicy)
                      : undefined,
                  ],
                ] as [string, string | undefined][]
              ).map(([label, value]) => (
                <div key={label} className="flex gap-3">
                  <dt className="whitespace-nowrap text-[color:var(--tc-5a464e)]">
                    {label}
                  </dt>
                  <dd className="figures ml-auto font-semibold text-[color:var(--tc-2a0d14)]">
                    {value ?? "—"}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card aria-labelledby="budgets-title" data-testid="security-budgets">
            <CardTitle id="budgets-title">Transaction Budgets</CardTitle>
            <p className="text-[14.5px] text-[color:var(--tc-5a464e)]">
              Fees and execution budgets measured on the protocol's own
              transactions.
            </p>
            <dl className="mt-[14px] grid grid-cols-2 gap-[12px]">
              {(
                [
                  [
                    Gauge,
                    "Highest budget use",
                    r?.budgets.highestShare != null
                      ? `${(r.budgets.highestShare * 100).toFixed(1)}%`
                      : "—",
                  ],
                  [
                    CircleCheck,
                    "Within ledger limits",
                    r ? (r.budgets.withinLimits ? "Yes" : "No") : "—",
                  ],
                  [KeyRound, "Median fee", ada(fees?.medianLovelace)],
                  [TriangleAlert, "Highest fee", ada(fees?.maxLovelace)],
                ] as [LucideIcon, string, string][]
              ).map(([Icon, label, value]) => (
                <div
                  key={label}
                  className="dash-glass relative rounded-[18px] px-[16px] py-[14px]"
                >
                  <dt className="flex items-center gap-[8px] text-[14.5px] text-[color:var(--tc-5a464e)]">
                    <Icon
                      aria-hidden
                      className="size-[17px] text-[color:var(--tc-c8102e)]"
                    />
                    {label}
                  </dt>
                  <dd className="figures mt-[2px] text-[24px] leading-[30px] font-bold whitespace-nowrap text-[color:var(--tc-2a0d14)]">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            {fees?.maxTransaction ? (
              <p className="mt-[10px] text-[14px] text-[color:var(--tc-5a464e)]">
                Highest fee: <code>{fees.maxTransaction}</code>, of{" "}
                {r?.budgets.measured ?? "—"} measured budgets.
              </p>
            ) : null}
          </Card>
        </div>
      </section>
      <section aria-labelledby="catalogue-title">
        <SectionHead
          id="catalogue-title"
          badge={`${tests.length} Requirements`}
          icon={TriangleAlert}
          title="Attack Catalogue"
          body="Each attack the protocol must refuse, the layers it is tested at, and whether the Preprod ledger rejected it."
          link={{ to: "/app/security", label: "Inspect Each Requirement" }}
        />
        <Card className="mt-[28px] px-[10px] pt-[8px] pb-[8px]">
          <ScrollRegion
            label="Attack catalogue"
            className="max-h-[560px] overflow-auto"
          >
            <table
              data-testid="security-catalogue"
              className="w-full min-w-[720px] table-fixed text-left text-[15px]"
            >
              <colgroup>
                <col className="w-[70px]" />
                <col />
                <col className="w-[110px]" />
                <col className="w-[150px]" />
                <col className="w-[100px]" />
              </colgroup>
              <thead className="sticky top-0 z-[3] bg-[color:var(--tc-fbf6f8)] text-[14px] text-[color:var(--tc-5a464e)]">
                <tr>
                  <th className="px-[14px] py-[10px] font-semibold">ID</th>
                  <th className="px-[14px] py-[10px] font-semibold">Attack</th>
                  <th className="px-[14px] py-[10px] font-semibold">Layers</th>
                  <th className="px-[14px] py-[10px] font-semibold">Ledger</th>
                  <th className="px-[14px] py-[10px] font-semibold">Result</th>
                </tr>
              </thead>
              <tbody>
                {tests.map((t) => (
                  <tr
                    key={t.id}
                    data-test={t.id}
                    className="border-t border-[color:var(--tc-f0e2e8)]"
                  >
                    <td className="figures px-[14px] py-[10px] font-semibold text-[color:var(--tc-2a0d14)]">
                      {t.id}
                    </td>
                    <td
                      className="truncate px-[14px] py-[10px] text-[color:var(--tc-2a0d14)]"
                      title={t.attack}
                    >
                      {t.attack}
                    </td>
                    <td className="figures px-[14px] py-[10px] text-[color:var(--tc-2a0d14)]">
                      {t.layers.length}
                    </td>
                    <td className="px-[14px] py-[10px] text-[color:var(--tc-2a0d14)]">
                      {t.ledgerRejection
                        ? "Rejected"
                        : t.acceptance
                          ? "Accepted as expected"
                          : "Not on ledger"}
                    </td>
                    <td className="px-[14px] py-[10px]">
                      <span
                        className={cn(
                          "rounded-full px-[10px] py-[2px] text-[13.5px] font-semibold",
                          t.result === "pass" ? GREEN : AMBER,
                        )}
                      >
                        {t.result === "pass" ? "Pass" : t.result}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </Card>
      </section>
      <section aria-labelledby="custody-title">
        <SectionHead
          id="custody-title"
          badge="Non-Custodial"
          icon={KeyRound}
          title="Your Keys Stay Yours"
          body="The app asks your wallet to sign only after showing what will happen. The validators, not this website, decide every outcome."
        />
        <div className="mt-[28px] grid gap-[17px] xl:grid-cols-[1fr_1fr]">
          <Card>
            <CardTitle>What the app never does</CardTitle>
            <ul className="mt-[12px] flex flex-col gap-[12px]">
              {[
                "Store your private keys or recovery phrase.",
                "Move funds without your wallet's signature.",
                "Hold collateral or reserves: they lock under the validator.",
                "Stand between you and an exit: every party can act on chain directly.",
              ].map((x) => (
                <li
                  key={x}
                  className="flex gap-[12px] text-[15.5px] leading-[22px] text-[color:var(--tc-2a0d14)]"
                >
                  <CircleCheck
                    aria-hidden
                    className="mt-[1px] size-[20px] shrink-0 text-[#1f9d45]"
                  />
                  {x}
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardTitle id="risks">Protocol risks</CardTitle>
            <ul className="mt-[12px] flex flex-col gap-[12px]">
              {RISKS.map((risk) => (
                <li
                  key={risk}
                  className="flex gap-[12px] text-[15.5px] leading-[22px] text-[color:var(--tc-2a0d14)]"
                >
                  <TriangleAlert
                    aria-hidden
                    className="mt-[1px] size-[20px] shrink-0 text-[#b45309]"
                  />
                  {risk}
                </li>
              ))}
            </ul>
            <p className="mt-[16px] rounded-[14px] border border-[#f1d29b] bg-[#fdf3e3] px-[16px] py-[12px] text-[15px] text-[#8a4a06]">
              Testnet only. Preprod assets have no monetary value, and nothing
              here is financial advice.
            </p>
          </Card>
        </div>
      </section>
    </HomeFrame>
  );
}
