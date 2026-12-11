import {
  Activity,
  ArrowRight,
  Bell,
  BookOpen,
  Box,
  ChartColumn,
  Code,
  Coins,
  FileText,
  HandCoins,
  House,
  Layers,
  LockKeyhole,
  type LucideIcon,
  PieChart,
  ScanSearch,
  Settings,
  ShieldCheck,
  Store,
  Waves,
} from "lucide-react";
import { Link } from "react-router";
import art from "../../assets/dashboard/lend-hero.webp";
import { useAnalytics } from "../../features/analytics/model";
import { useWallet } from "../../features/wallet/wallet-context";
import {
  accentButton,
  Card,
  CardTitle,
  FLOW,
  HERO_TILES,
  HomeFrame,
  n,
  outlineButton,
  PageHero,
  ROLES,
  SectionHead,
} from "./shared";

/**
 * Features: every screen of the app, grouped as the sidebar groups them, the
 * three roles and how funds move, and the protocol's live figures.
 */

type Tool = { icon: LucideIcon; title: string; body: string; to: string };

function groups(creditPath: string): {
  id: string;
  title: string;
  body: string;
  tools: Tool[];
}[] {
  return [
    {
      id: "markets",
      title: "Markets",
      body: "Where agreements are made, protected and traded.",
      tools: [
        {
          icon: Coins,
          title: "Lend",
          body: "Post an offer with your principal, rate, term and the protection you require. Repayment or the collateral settles directly to you.",
          to: "/app/market/new",
        },
        {
          icon: HandCoins,
          title: "Borrow",
          body: "Choose an open offer and lock ADA collateral; principal and premiums move in the same transaction. Repay in part or in full, or refinance.",
          to: "/app/market",
        },
        {
          icon: ShieldCheck,
          title: "Protection",
          body: "Commit a stablecoin reserve to a specific loan and earn its premium. On default your reserve covers the lender first.",
          to: "/app/protection",
        },
        {
          icon: Store,
          title: "Secondary Market",
          body: "List a position in a live agreement or buy one; the validator moves the position's rights to the buyer.",
          to: "/app/positions",
        },
      ],
    },
    {
      id: "tools",
      title: "Tools",
      body: "Check the risk of every position and transaction before you sign.",
      tools: [
        {
          icon: ChartColumn,
          title: "Risk Lab",
          body: "Stress collateral prices, rates and defaults against the protocol's real positions.",
          to: "/app/risk",
        },
        {
          icon: Box,
          title: "3D Explorer",
          body: "Walk the agreements, offers and reserves the chain index holds, and open any of them.",
          to: "/app/explorer",
        },
        {
          icon: ScanSearch,
          title: "Transaction X-Ray",
          body: "See what a transaction moves and which protocol rules it meets before your wallet signs it.",
          to: "/app/xray",
        },
        {
          icon: LockKeyhole,
          title: "Security Inspector",
          body: "Every requirement, the tests behind it and the attacks the Preprod ledger rejected.",
          to: "/app/security",
        },
        {
          icon: FileText,
          title: "Credit Passport",
          body: "An address's lending, borrowing and protection record, read from the chain.",
          to: creditPath,
        },
      ],
    },
    {
      id: "account",
      title: "Your Account",
      body: "Your wallet is your account: no registration, no password.",
      tools: [
        {
          icon: House,
          title: "Dashboard",
          body: "Your positions, what is due and the protocol's figures at a glance.",
          to: "/app",
        },
        {
          icon: PieChart,
          title: "Portfolio",
          body: "Everything you lend, borrow and protect, with its value and state.",
          to: "/app/portfolio",
        },
        {
          icon: Waves,
          title: "Activity",
          body: "Every on-chain step of the agreements you take part in.",
          to: "/app/activity",
        },
        {
          icon: Bell,
          title: "Notifications",
          body: "Maturities, repayments and changes to your agreements as they happen.",
          to: "/app/notifications",
        },
      ],
    },
    {
      id: "developer",
      title: "Developer",
      body: "The specification, the deployed scripts and their live state.",
      tools: [
        {
          icon: BookOpen,
          title: "Documentation",
          body: "Guides, the API reference and the specification the protocol is reviewed against.",
          to: "/docs",
        },
        {
          icon: Code,
          title: "Smart Contracts",
          body: "The deployed scripts, verified against the blueprint, with a redeemer encoder.",
          to: "/app/contracts",
        },
        {
          icon: Settings,
          title: "Protocol Status",
          body: "Live checks of the services, the chain and the index behind the app.",
          to: "/app/status",
        },
      ],
    },
  ];
}

/** The protocol's live figures from the chain index. */
function LiveCard() {
  const analytics = useAnalytics();
  const a = analytics.data;
  const v = (x: number | undefined) =>
    analytics.isPending ? "…" : x == null ? "—" : n(x);
  const rows: [string, string][] = [
    ["Agreements Originated", v(a?.agreements.originated)],
    ["Active Loans", v(a?.agreements.active)],
    ["Repaid", v(a?.agreements.repaid)],
    ["Open Offers", v(a?.openOffers)],
    ["Open Protection", v(a?.openProtection)],
    [
      "Collateral Locked",
      a
        ? `${n(Number(BigInt(a.activeCollateralLovelace) / 1_000_000n))} ADA`
        : v(undefined),
    ],
  ];
  return (
    <Card
      aria-labelledby="live-title"
      data-testid="features-live"
      className="flex flex-col rounded-[28px] px-[28px] pt-[30px] pb-[26px]"
    >
      <div className="flex items-start gap-[20px]">
        <span className="dash-accent flex size-[72px] shrink-0 items-center justify-center rounded-[20px]">
          <Activity aria-hidden className="size-[36px]" />
        </span>
        <div>
          <h2
            id="live-title"
            className="text-[27px] leading-[34px] font-extrabold tracking-[-0.025em] text-[color:var(--tc-2a0d14)]"
          >
            The Protocol Right Now
          </h2>
          <p className="mt-[4px] text-[17px] leading-[23px] text-[color:var(--tc-2a0d14)]">
            Live from the chain index on Cardano Preprod.
          </p>
        </div>
      </div>
      <dl className="mt-[24px] grid grid-cols-2 gap-[14px]">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="dash-glass relative rounded-[18px] px-[16px] py-[14px]"
          >
            <dt className="text-[14.5px] text-[color:var(--tc-5a464e)]">
              {label}
            </dt>
            <dd className="figures mt-[2px] text-[26px] leading-[32px] font-bold whitespace-nowrap text-[color:var(--tc-2a0d14)]">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {analytics.isError ? (
        <p className="mt-[14px] text-[14.5px] text-[#8a4a06]">
          The chain index is not answering, so live figures are unavailable.
        </p>
      ) : null}
      <Link
        to="/app"
        className="dash-accent relative mt-auto flex h-[58px] items-center justify-center gap-[12px] rounded-[20px] pt-0 text-[19px] font-semibold max-xl:mt-[22px] xl:mt-[24px]"
      >
        <Layers aria-hidden className="size-[24px]" />
        Open Dashboard
      </Link>
    </Card>
  );
}

export default function FeaturesPage() {
  const { state } = useWallet();
  const creditPath =
    state.status === "connected"
      ? `/app/credit/${state.snapshot.changeAddress}`
      : "/app/explorer";
  return (
    <HomeFrame>
      <PageHero
        tiles={HERO_TILES.features}
        eyebrow="Lend • Borrow • Protect • Inspect"
        icon={Layers}
        title="Features"
        lead="Lending, borrowing and protection in one Cardano agreement, with the tools to check every risk before you sign."
        art={art}
        actions={
          <>
            <Link to="/app" className={accentButton}>
              <Layers aria-hidden className="size-[22px]" />
              Open the App
              <ArrowRight aria-hidden className="size-[18px]" />
            </Link>
            <Link to="#how" className={outlineButton}>
              How It Works
            </Link>
          </>
        }
        aside={<LiveCard />}
      />
      {groups(creditPath).map((g) => (
        <section key={g.id} aria-labelledby={`group-${g.id}`}>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-1">
            <h2
              id={`group-${g.id}`}
              className="text-[34px] leading-[40px] font-extrabold tracking-[-0.03em] text-[color:var(--tc-2a0a12)]"
            >
              {g.title}
            </h2>
            <p className="pb-[4px] text-[17px] text-[color:var(--tc-3a2a31)]">
              {g.body}
            </p>
          </div>
          <ul
            data-testid={`features-${g.id}`}
            className="mt-[18px] grid gap-[17px] sm:grid-cols-2 xl:grid-cols-4"
          >
            {g.tools.map((t) => (
              <li key={t.title}>
                <Link
                  to={t.to}
                  className="dash-glass group relative flex h-full flex-col rounded-[22px] px-[22px] pt-[22px] pb-[20px] hover:bg-white/80"
                >
                  <span className="flex size-[56px] items-center justify-center rounded-[16px] bg-[color:var(--tc-fde6ec)]">
                    <t.icon
                      aria-hidden
                      className="size-[28px] text-[color:var(--tc-c8102e)]"
                    />
                  </span>
                  <h3 className="mt-[16px] text-[19px] leading-[25px] font-bold text-[color:var(--tc-2a0d14)]">
                    {t.title}
                  </h3>
                  <p className="mt-[6px] flex-1 text-[15.5px] leading-[22px] text-[color:var(--tc-3a2a31)]">
                    {t.body}
                  </p>
                  <span className="mt-[14px] flex items-center gap-[6px] text-[15px] font-semibold text-[color:var(--tc-a3112e)]">
                    Open {t.title}
                    <ArrowRight
                      aria-hidden
                      className="size-[16px] transition-transform group-hover:translate-x-0.5"
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section id="how" aria-labelledby="how-title" className="scroll-mt-6">
        <SectionHead
          id="how-title"
          badge="One Agreement"
          icon={HandCoins}
          title="How It Works"
          body="One Cardano agreement links a lender, a borrower and up to three protectors. Every term is enforced by the validator, and every party can exit without this website."
          link={{
            to: "/docs?doc=docs%2Foperations%2Fdirect-exit",
            label: "Direct Exit Guide",
          }}
        />
        <div className="mt-[28px] grid gap-[17px] xl:grid-cols-2">
          <Card>
            <CardTitle id="roles">Three roles, one agreement</CardTitle>
            <ul className="mt-[14px] flex flex-col gap-[16px]">
              {ROLES.map(({ icon: Icon, title, body }) => (
                <li key={title} className="flex gap-[14px]">
                  <span className="flex size-[48px] shrink-0 items-center justify-center rounded-full bg-[color:var(--tc-fde6ec)]">
                    <Icon
                      aria-hidden
                      className="size-[24px] text-[color:var(--tc-c8102e)]"
                    />
                  </span>
                  <div>
                    <h3 className="text-[17.5px] leading-[24px] font-bold text-[color:var(--tc-2a0d14)]">
                      {title}
                    </h3>
                    <p className="text-[15.5px] leading-[22px] text-[color:var(--tc-3a2a31)]">
                      {body}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardTitle id="flow">How funds move</CardTitle>
            <p className="text-[14px] text-[color:var(--tc-5a464e)]">
              Illustrative sequence, not live data.
            </p>
            <ol className="mt-[16px] flex flex-col gap-[16px]">
              {FLOW.map((step, i) => (
                <li key={step} className="flex gap-[14px]">
                  <span className="dash-accent flex size-[40px] shrink-0 items-center justify-center rounded-full text-[17px] font-bold">
                    {i + 1}
                  </span>
                  <p className="pt-[8px] text-[16px] leading-[23px] text-[color:var(--tc-2a0d14)]">
                    {step}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </section>
    </HomeFrame>
  );
}
