import docsIndex from "virtual:docs-index";
import {
  Activity,
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  ChartColumn,
  CircleCheck,
  CirclePlay,
  FileCode2,
  FileText,
  Layers,
  type LucideIcon,
  Repeat,
  ScanSearch,
  Search,
  Shield,
  ShieldCheck,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import heroArt from "../assets/dashboard/home-hero.webp";
import { CONTRACTS } from "../features/contracts/contracts-view";
import { InviteBanner } from "../features/credit/invite-banner";
import { startTour } from "../features/demo/tour-session";
import { EarnCalculator } from "../features/earn/earn-calculator";
import { useStatusChecks } from "../features/status/checks";
import { useWallet } from "../features/wallet/wallet-context";
import { openWalletPanel } from "../features/wallet/wallet-panel";
import { useFormat, useT } from "../i18n/context";
import type { MessageKey } from "../i18n/en";
import { cn } from "../lib/cn";
import { reveal } from "../lib/motion";
import {
  AMBER,
  CATEGORY_ICON,
  CHECK_KEY,
  CHECK_PILL,
  FEATURES,
  FLOW_KEYS,
  featureText,
  GREEN,
  GREY,
  HomeFrame,
  RISK_KEYS,
  ROLE_KEYS,
  ROLES,
  SectionHead,
} from "./home/shared";

/**
 * Home (design/home-reference.png): what the protocol is, how to connect,
 * and, below the fold in the same style, its features, documentation,
 * security record and live status. Every figure is read from the build's
 * registries or the server; nothing here is illustrative unless it says so.
 */

type Tile = { icon: LucideIcon; title: MessageKey; body: MessageKey };

/* --------------------------------------------------------------- hero */

/** A small Cardano-style mark of dots for the "Built on Cardano" pill. */
function CardanoDots() {
  const dots: [number, number, number][] = [
    [12, 12, 2.2],
    ...Array.from({ length: 6 }, (_, i): [number, number, number] => {
      const a = (i * Math.PI) / 3;
      return [12 + 5 * Math.cos(a), 12 + 5 * Math.sin(a), 1.35];
    }),
    ...Array.from({ length: 6 }, (_, i): [number, number, number] => {
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      return [12 + 9 * Math.cos(a), 12 + 9 * Math.sin(a), 0.95];
    }),
  ];
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[22px]">
      {dots.map(([cx, cy, r]) => (
        <circle
          key={`${cx.toFixed(2)}-${cy.toFixed(2)}`}
          cx={cx}
          cy={cy}
          r={r}
          fill="var(--tc-c8102e)"
        />
      ))}
    </svg>
  );
}

function Hero() {
  const { state } = useWallet();
  const t = useT();
  const connected = state.status === "connected";
  const creditPath = connected
    ? `/app/credit/${state.snapshot.changeAddress}`
    : "/app/explorer";
  const cards: (Tile & { to: string })[] = [
    {
      icon: Layers,
      title: "nav.lend",
      body: "home.card.lendBody",
      to: "/app/market/new",
    },
    {
      icon: ArrowLeftRight,
      title: "nav.borrow",
      body: "home.card.borrowBody",
      to: "/app/market",
    },
    {
      icon: Shield,
      title: "home.card.protect",
      body: "home.card.protectBody",
      to: "/app/protection",
    },
    {
      icon: ChartColumn,
      title: "home.card.credit",
      body: "home.card.creditBody",
      to: creditPath,
    },
  ];
  return (
    <section
      id="overview"
      aria-labelledby="hero"
      data-testid="home-hero"
      className="scroll-mt-4"
    >
      <div className="mt-[28px] grid items-center gap-[32px] lg:grid-cols-[1.15fr_1fr]">
        <div className="relative min-w-0 lg:ps-[48px]">
          <p
            {...reveal("up", 0)}
            className="inline-flex h-[44px] items-center gap-[10px] rounded-full bg-[color:var(--tc-fde6ec)] px-[18px] text-[17px] font-semibold whitespace-nowrap text-[color:var(--tc-a3112e)] max-sm:h-[38px] max-sm:text-[15px]"
          >
            <CardanoDots />
            {t("home.builtOn")}
          </p>
          <h1
            {...reveal("up", 1)}
            id="hero"
            className="mt-[26px] text-[76px] leading-[80px] font-extrabold tracking-[-0.045em] text-[color:var(--tc-5c0b1e)] max-xl:text-[62px] max-xl:leading-[66px] max-sm:text-[46px] max-sm:leading-[50px]"
          >
            CushionLend Shield
          </h1>
          <p
            {...reveal("up", 2)}
            className="mt-[22px] max-w-[640px] text-[24px] leading-[33px] tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:text-[19px] max-sm:leading-[27px]"
          >
            {t("home.leadShort")}
          </p>
          <div
            {...reveal("up", 3)}
            className="mt-[40px] flex flex-wrap items-center gap-[20px]"
          >
            {connected ? (
              <Link
                to="/app"
                className="dash-accent relative flex h-[66px] items-center gap-[14px] rounded-full px-[40px] text-[21px] font-semibold whitespace-nowrap max-sm:h-[56px] max-sm:px-[26px] max-sm:text-[18px]"
              >
                <Layers aria-hidden className="size-[26px]" />
                {t("home.openDashboard")}
                <ArrowRight
                  aria-hidden
                  className="size-[22px] rtl:-scale-x-100"
                />
              </Link>
            ) : (
              <button
                type="button"
                onClick={openWalletPanel}
                className="dash-accent relative flex h-[66px] items-center gap-[14px] rounded-full px-[40px] text-[21px] font-semibold whitespace-nowrap max-sm:h-[56px] max-sm:px-[26px] max-sm:text-[18px]"
              >
                <Wallet aria-hidden className="size-[26px]" />
                {state.status === "connecting"
                  ? t("wallet.connecting")
                  : t("home.connectWallet")}
                <ArrowRight
                  aria-hidden
                  className="size-[22px] rtl:-scale-x-100"
                />
              </button>
            )}
            <Link
              to="/features"
              className="flex h-[66px] items-center rounded-full border-[1.5px] border-[color:var(--tc-a3112e)] bg-white/70 px-[44px] text-[21px] font-semibold whitespace-nowrap text-[color:var(--tc-a3112e)] hover:bg-white max-sm:h-[56px] max-sm:px-[28px] max-sm:text-[18px]"
            >
              {t("home.learnMore")}
            </Link>
          </div>
          <button
            type="button"
            onClick={startTour}
            {...reveal("up", 4)}
            data-testid="tour-start-home"
            className="mt-[22px] inline-flex items-center gap-[8px] rounded-full px-[4px] py-[6px] text-[15.5px] font-semibold text-[color:var(--tc-a3112e)] underline-offset-4 hover:underline"
          >
            <CirclePlay aria-hidden className="size-[19px]" />
            {t("home.tour")}
            <span className="font-normal text-[color:var(--tc-5a464e)] max-sm:hidden">
              {t("home.tourNote")}
            </span>
          </button>
        </div>
        <div {...reveal("scale", 4)} className="relative flex justify-center">
          <span
            aria-hidden="true"
            className="absolute inset-[8%] rounded-full bg-[radial-gradient(circle,rgb(240_120_150/0.35),transparent_68%)] blur-[20px]"
          />
          <img
            src={heroArt}
            alt=""
            aria-hidden="true"
            className="hero-art pointer-events-none relative block w-[min(460px,80%)] select-none max-lg:w-[200px]"
          />
        </div>
      </div>
      <ul
        {...reveal("fade", 4)}
        className="mt-[56px] grid gap-[20px] sm:grid-cols-2 xl:grid-cols-4"
      >
        {cards.map((card) => (
          <li key={card.title}>
            <Link
              to={card.to}
              className="flex h-full min-h-[150px] items-start gap-[22px] rounded-[24px] bg-white/80 px-[30px] py-[30px] shadow-[0_10px_30px_rgb(160_40_70/0.08)] ring-1 ring-white transition hover:-translate-y-[2px] hover:bg-white"
            >
              <span className="flex size-[64px] shrink-0 items-center justify-center rounded-[18px] bg-[color:var(--tc-fde6ec)]">
                <card.icon
                  aria-hidden
                  strokeWidth={2}
                  className="size-[32px] text-[color:var(--tc-a3112e)]"
                />
              </span>
              <span className="min-w-0">
                <h2 className="text-[24px] leading-[30px] font-bold tracking-[-0.02em] text-[color:var(--tc-2a0d14)]">
                  {t(card.title)}
                </h2>
                <span className="mt-[8px] block text-[16.5px] leading-[24px] tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
                  {t(card.body)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------- check a transaction */

/** Paste a hash and go to the public checker, which validates it. */
function CheckCallout() {
  const navigate = useNavigate();
  const t = useT();
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    navigate(value ? `/check?tx=${encodeURIComponent(value)}` : "/check");
  };
  return (
    <section
      aria-labelledby="check-callout-title"
      data-testid="home-check"
      className="dash-glass relative grid items-center gap-x-[30px] gap-y-[16px] rounded-[28px] px-[30px] py-[26px] max-sm:px-[18px] xl:grid-cols-[minmax(0,520fr)_minmax(0,1000fr)]"
    >
      <div className="flex items-start gap-[18px]">
        <span className="flex size-[56px] shrink-0 items-center justify-center rounded-[16px] bg-[color:var(--tc-fde6ec)]">
          <ScanSearch
            aria-hidden
            className="size-[28px] text-[color:var(--tc-c8102e)]"
          />
        </span>
        <div className="min-w-0">
          <h2
            id="check-callout-title"
            className="text-[26px] leading-[32px] font-bold tracking-[-0.02em] text-[color:var(--tc-2a0d14)]"
          >
            <Link to="/check" className="hover:underline">
              {t("home.check.title")}
            </Link>
          </h2>
          <p className="mt-[4px] text-[16px] leading-[23px] text-[color:var(--tc-2a0d14)]">
            {t("home.check.lead")}
          </p>
        </div>
      </div>
      <form
        aria-label={t("home.check.form")}
        onSubmit={submit}
        className="relative flex flex-col gap-[12px] sm:flex-row"
      >
        <label htmlFor="home-check-hash" className="sr-only">
          {t("home.check.hash")}
        </label>
        <input
          id="home-check-hash"
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          autoComplete="off"
          placeholder={t("home.check.placeholder")}
          className="figures h-[54px] min-w-0 flex-1 rounded-[16px] border border-white bg-white/85 px-[16px] text-[16px] text-[color:var(--tc-1e0a10)] outline-none placeholder:text-[color:var(--tc-5a464e)] focus:outline-2 focus:outline-[color:var(--tc-a3112e)]"
        />
        <button
          type="submit"
          className="dash-accent relative flex h-[54px] items-center justify-center gap-[10px] rounded-[16px] px-[24px] text-[16.5px] font-semibold whitespace-nowrap"
        >
          <Search aria-hidden className="size-[20px]" />
          {t("home.check.submit")}
        </button>
      </form>
    </section>
  );
}

/* ----------------------------------------------------- below the fold */

function Features() {
  const t = useT();
  return (
    <section
      id="features"
      aria-labelledby="features-title"
      className="scroll-mt-6"
    >
      <SectionHead
        id="features-title"
        badge={t("home.features.badge")}
        icon={Layers}
        title={t("public.nav.features")}
        body={t("home.features.body")}
        link={{ to: "/features", label: t("home.features.link") }}
      />
      <ul className="mt-[28px] grid gap-[17px] sm:grid-cols-2 xl:grid-cols-4">
        {FEATURES.map((f) => (
          <li key={f.to}>
            <Link
              to={f.to}
              className="dash-glass group relative flex h-full flex-col rounded-[22px] px-[22px] pt-[22px] pb-[20px] hover:bg-white/80"
            >
              <span className="flex size-[56px] items-center justify-center rounded-[16px] bg-[color:var(--tc-fde6ec)]">
                <f.icon
                  aria-hidden
                  className="size-[28px] text-[color:var(--tc-c8102e)]"
                />
              </span>
              <h3 className="mt-[16px] text-[19px] leading-[25px] font-bold text-[color:var(--tc-2a0d14)]">
                {featureText(t, f)[0]}
              </h3>
              <p className="mt-[6px] flex-1 text-[15.5px] leading-[22px] text-[color:var(--tc-3a2a31)]">
                {featureText(t, f)[1]}
              </p>
              <span className="mt-[14px] flex items-center gap-[6px] text-[15px] font-semibold text-[color:var(--tc-a3112e)]">
                {t("home.open")}
                <ArrowRight
                  aria-hidden
                  className="size-[16px] transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5"
                />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-[22px] grid gap-[17px] xl:grid-cols-[1fr_1fr]">
        <div className="dash-glass relative rounded-[22px] px-[24px] pt-[20px] pb-[22px]">
          <h3
            id="roles"
            className="text-[22px] leading-[28px] font-bold text-[color:var(--tc-2a0d14)]"
          >
            {t("home.roles")}
          </h3>
          <ul className="mt-[14px] flex flex-col gap-[14px]">
            {ROLES.map(({ icon: Icon, title }, i) => (
              <li key={title} className="flex gap-[14px]">
                <span className="flex size-[44px] shrink-0 items-center justify-center rounded-full bg-[color:var(--tc-fde6ec)]">
                  <Icon
                    aria-hidden
                    className="size-[22px] text-[color:var(--tc-c8102e)]"
                  />
                </span>
                <div>
                  <h4 className="text-[17px] leading-[23px] font-bold text-[color:var(--tc-2a0d14)]">
                    {t((ROLE_KEYS[i] as [MessageKey, MessageKey])[0])}
                  </h4>
                  <p className="text-[15px] leading-[21px] text-[color:var(--tc-3a2a31)]">
                    {t((ROLE_KEYS[i] as [MessageKey, MessageKey])[1])}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="dash-glass relative rounded-[22px] px-[24px] pt-[20px] pb-[22px]">
          <h3
            id="flow"
            className="text-[22px] leading-[28px] font-bold text-[color:var(--tc-2a0d14)]"
          >
            {t("home.flow")}
          </h3>
          <p className="text-[14px] text-[color:var(--tc-5a464e)]">
            {t("home.flowNote")}
          </p>
          <ol className="mt-[14px] flex flex-col gap-[12px]">
            {FLOW_KEYS.map((step, i) => (
              <li key={step} className="flex gap-[14px]">
                <span className="dash-accent flex size-[36px] shrink-0 items-center justify-center rounded-full text-[16px] font-bold">
                  {i + 1}
                </span>
                <p className="pt-[6px] text-[15.5px] leading-[22px] text-[color:var(--tc-2a0d14)]">
                  {t(step)}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Documentation() {
  const t = useT();
  const { count: n, date } = useFormat();
  const counts = new Map<string, number>();
  for (const d of docsIndex.docs)
    counts.set(d.category, (counts.get(d.category) ?? 0) + 1);
  const latest = [...docsIndex.docs]
    .sort((a, b) => b.updated.localeCompare(a.updated))
    .slice(0, 8);
  const words = docsIndex.docs.reduce((a, d) => a + d.words, 0);
  return (
    <section
      id="documentation"
      aria-labelledby="documentation-title"
      className="scroll-mt-6"
    >
      <SectionHead
        id="documentation-title"
        badge={t("home.docs.badge")}
        icon={BookOpen}
        title={t("nav.docs")}
        body={t("home.docs.body")}
        link={{ to: "/documentation", label: t("home.docs.link") }}
      />
      <div className="mt-[28px] grid gap-[17px] xl:grid-cols-[520fr_1090fr]">
        <div
          className="dash-glass relative rounded-[22px] px-[24px] pt-[20px] pb-[22px]"
          data-testid="home-docs-summary"
        >
          <div className="grid grid-cols-3 gap-[12px]">
            {[
              [t("home.docs.documents"), n(docsIndex.docs.length)],
              [t("home.docs.words"), n(words)],
              [
                t("home.docs.apiPaths"),
                `${docsIndex.api.described} / ${docsIndex.api.paths}`,
              ],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-[16px] bg-white/60 px-[14px] py-[12px]"
              >
                <p className="text-[14px] text-[color:var(--tc-5a464e)]">
                  {label}
                </p>
                <p className="figures mt-[2px] text-[22px] leading-[30px] font-bold whitespace-nowrap text-[color:var(--tc-2a0d14)]">
                  {value}
                </p>
              </div>
            ))}
          </div>
          <ul className="mt-[16px] flex flex-col">
            {[...counts].map(([category, count]) => {
              const Icon = CATEGORY_ICON[category] ?? FileText;
              return (
                <li
                  key={category}
                  className="flex items-center gap-[12px] border-b border-[color:var(--tc-f0e2e8)] py-[10px] last:border-0"
                >
                  <Icon
                    aria-hidden
                    className="size-[22px] text-[color:var(--tc-c8102e)]"
                  />
                  <span className="text-[16px] font-medium text-[color:var(--tc-2a0d14)]">
                    {category}
                  </span>
                  <span className="figures ms-auto text-[16px] font-semibold text-[color:var(--tc-2a0d14)]">
                    {t("home.docs.count", { count })}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="dash-glass relative rounded-[22px] px-[24px] pt-[20px] pb-[16px]">
          <h3 className="text-[20px] leading-[26px] font-bold text-[color:var(--tc-2a0d14)]">
            {t("home.docs.recent")}
          </h3>
          <ul
            className="mt-[8px] grid gap-x-[24px] md:grid-cols-2"
            data-testid="home-docs-latest"
          >
            {latest.map((d) => {
              const Icon = CATEGORY_ICON[d.category] ?? FileText;
              return (
                <li key={d.id}>
                  <Link
                    to={`/docs?doc=${encodeURIComponent(d.id)}`}
                    className="flex items-center gap-[14px] rounded-[14px] px-[8px] py-[11px] hover:bg-white/70"
                  >
                    <span className="flex size-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[color:var(--tc-fde6ec)]">
                      <Icon
                        aria-hidden
                        className="size-[22px] text-[color:var(--tc-c8102e)]"
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-semibold text-[color:var(--tc-2a0d14)]">
                        {d.title}
                      </span>
                      <span className="block text-[14px] text-[color:var(--tc-5a464e)]">
                        {d.category} · {date(new Date(d.updated), DATE_OPTIONS)}
                      </span>
                    </span>
                    <ArrowRight
                      aria-hidden
                      className="size-[18px] shrink-0 text-[color:var(--tc-a3112e)] rtl:-scale-x-100"
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Security() {
  const { report, verified } = useStatusChecks();
  const t = useT();
  const { count: n } = useFormat();
  const r = report.data;
  const s = r?.summary;
  const run = r?.preprodLedgerRun;
  const stats: {
    icon: LucideIcon;
    label: string;
    value: string;
    sub: string;
  }[] = [
    {
      icon: CircleCheck,
      label: t("home.sec.requirements"),
      value: s ? `${s.pass} / ${s.total}` : "—",
      sub: s
        ? s.fail
          ? t("home.sec.failing", { count: s.fail })
          : t("home.sec.allPass")
        : t("home.sec.report"),
    },
    {
      icon: TriangleAlert,
      label: t("home.sec.findings"),
      value: s ? n(s.unresolvedCriticalOrHigh) : "—",
      sub: t("home.sec.findingsSub"),
    },
    {
      icon: Repeat,
      label: t("home.sec.attacks"),
      value: run ? `${run.rejectedInPhase2} / ${run.attacks}` : "—",
      sub: t("home.sec.attacksSub"),
    },
    {
      icon: Activity,
      label: t("home.sec.tests"),
      value: r?.sources.aikenTests != null ? n(r.sources.aikenTests) : "—",
      sub:
        r?.sources.nodeTests != null
          ? t("home.sec.offChain", { count: n(r.sources.nodeTests) })
          : "Aiken",
    },
    {
      icon: FileCode2,
      label: t("home.sec.scripts"),
      value: `${verified} / ${CONTRACTS.length}`,
      sub: t("home.sec.scriptsSub"),
    },
  ];
  return (
    <section
      id="security"
      aria-labelledby="security-title"
      className="scroll-mt-6"
    >
      <SectionHead
        id="security-title"
        badge={t("home.sec.badge")}
        icon={ShieldCheck}
        title={t("public.nav.security")}
        body={t("home.sec.body")}
        link={{ to: "/security", label: t("home.sec.link") }}
      />
      <ul
        className="mt-[28px] grid gap-[17px] sm:grid-cols-2 xl:grid-cols-5"
        data-testid="home-security"
      >
        {stats.map((x) => (
          <li
            key={x.label}
            className="dash-glass relative rounded-[22px] px-[22px] pt-[18px] pb-[18px]"
          >
            <p className="flex items-center gap-[10px] text-[15.5px] font-medium text-[color:var(--tc-2a0d14)]">
              <x.icon
                aria-hidden
                className="size-[22px] text-[color:var(--tc-c8102e)]"
              />
              {x.label}
            </p>
            <p className="figures mt-[10px] text-[32px] leading-[38px] font-bold text-[color:var(--tc-2a0d14)]">
              {x.value}
            </p>
            <p className="mt-[2px] text-[14.5px] text-[color:var(--tc-5a464e)]">
              {x.sub}
            </p>
          </li>
        ))}
      </ul>
      <div className="dash-glass relative mt-[17px] rounded-[22px] px-[24px] pt-[20px] pb-[22px]">
        <h3
          id="risks"
          className="text-[22px] leading-[28px] font-bold text-[color:var(--tc-2a0d14)]"
        >
          {t("home.risks")}
        </h3>
        <ul className="mt-[12px] grid gap-x-[30px] gap-y-[10px] md:grid-cols-2">
          {RISK_KEYS.map((risk) => (
            <li
              key={risk}
              className="flex gap-[12px] text-[15.5px] leading-[22px] text-[color:var(--tc-2a0d14)]"
            >
              <TriangleAlert
                aria-hidden
                className="mt-[1px] size-[20px] shrink-0 text-[#b45309]"
              />
              {t(risk)}
            </li>
          ))}
        </ul>
        <p className="mt-[16px] rounded-[14px] border border-[#f1d29b] bg-[#fdf3e3] px-[16px] py-[12px] text-[15px] text-[#8a4a06]">
          {t("home.testnetOnly")}
        </p>
      </div>
    </section>
  );
}

function Status() {
  const { checks, issues, checking, lag, tip } = useStatusChecks();
  const t = useT();
  const { count: n } = useFormat();
  const latest = docsIndex.commits[0];
  const overall = checking
    ? t("public.check.checking")
    : issues
      ? t("public.check.degraded")
      : t("home.status.operational");
  const tiles: [string, string, string][] = [
    [
      t("home.status.height"),
      tip.data ? n(tip.data.height) : "—",
      "Cardano Preprod",
    ],
    [
      t("home.status.lag"),
      lag == null ? "—" : t("home.status.blocks", { count: lag, n: n(lag) }),
      lag != null && lag <= 10
        ? t("home.status.inSync")
        : t("home.status.indexed"),
    ],
    [
      t("home.status.commit"),
      latest ? latest.commit : "—",
      t("home.status.repository"),
    ],
    [
      t("home.docs.documents"),
      String(docsIndex.docs.length),
      t("home.status.published"),
    ],
  ];
  return (
    <section id="status" aria-labelledby="status-title" className="scroll-mt-6">
      <SectionHead
        id="status-title"
        badge={t("home.status.badge")}
        icon={Activity}
        title={t("nav.status")}
        body={t("home.status.body")}
        link={{ to: "/protocol-status", label: t("home.status.link") }}
      />
      <div className="mt-[28px] grid gap-[17px] xl:grid-cols-[560fr_1050fr]">
        <div className="dash-glass relative flex flex-col rounded-[22px] px-[24px] pt-[20px] pb-[22px]">
          <p className="text-[16px] font-medium text-[color:var(--tc-2a0d14)]">
            {t("home.status.overall")}
          </p>
          <p
            data-testid="home-overall"
            className="mt-[6px] text-[40px] leading-[46px] font-extrabold tracking-[-0.03em] text-[color:var(--tc-2a0a12)]"
          >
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
              ? t("home.status.running")
              : issues
                ? t("home.status.attention", { count: issues })
                : t("home.status.healthy")}
          </p>
          <dl className="mt-auto grid grid-cols-2 gap-[12px] pt-[20px]">
            {tiles.map(([label, value, sub]) => (
              <div
                key={label}
                className="rounded-[16px] bg-white/60 px-[14px] py-[12px]"
              >
                <dt className="text-[14px] text-[color:var(--tc-5a464e)]">
                  {label}
                </dt>
                <dd className="figures mt-[2px] text-[22px] leading-[28px] font-bold text-[color:var(--tc-2a0d14)]">
                  {value}
                </dd>
                <dd className="text-[13.5px] text-[color:var(--tc-5a464e)]">
                  {sub}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="dash-glass relative rounded-[22px] px-[24px] pt-[20px] pb-[16px]">
          <h3 className="text-[20px] leading-[26px] font-bold text-[color:var(--tc-2a0d14)]">
            {t("home.status.health")}
          </h3>
          <ul
            className="mt-[8px] grid gap-x-[28px] md:grid-cols-2"
            data-testid="home-checks"
          >
            {checks.map((c) => {
              const tone = CHECK_PILL[c.state][1];
              const label = t(CHECK_KEY[c.state]);
              return (
                <li
                  key={c.id}
                  data-state={c.state}
                  className="flex items-center gap-[14px] border-b border-[color:var(--tc-f0e2e8)] py-[13px]"
                >
                  <CircleCheck
                    aria-hidden
                    className={cn(
                      "size-[24px] shrink-0",
                      c.state === "healthy"
                        ? "text-[#1f9d45]"
                        : "text-[#b45309]",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                      {c.label}
                    </span>
                    <span className="block truncate text-[14px] text-[color:var(--tc-5a464e)]">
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
        </div>
      </div>
    </section>
  );
}

const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "2-digit",
  year: "numeric",
  timeZone: "UTC",
};

export default function Landing() {
  return (
    <HomeFrame>
      <div>
        <InviteBanner />
        <Hero />
      </div>
      <CheckCallout />
      <EarnCalculator />
      <Features />
      <Documentation />
      <Security />
      <Status />
    </HomeFrame>
  );
}
