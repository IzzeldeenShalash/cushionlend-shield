import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Box,
  ChartColumn,
  ChevronDown,
  Code,
  Coins,
  FileCode2,
  FileText,
  Gauge,
  HandCoins,
  IdCard,
  Layers,
  LockKeyhole,
  type LucideIcon,
  Network,
  Repeat,
  ScanSearch,
  ShieldCheck,
  Store,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useLocation } from "react-router";
import { BrandMark } from "../../components/brand";
import { Backdrop, NetworkPill } from "../../components/dashboard-shell";
import { GlassFilter } from "../../components/ui/liquid-glass";
import type { Check } from "../../features/status/checks";
import { IndexBadge } from "../../features/status/index-badge";
import { WalletPanel } from "../../features/wallet/wallet-panel";
import { type Translate, useT } from "../../i18n/context";
import type { MessageKey } from "../../i18n/en";
import { LanguagePicker } from "../../i18n/picker";
import { cn } from "../../lib/cn";
import {
  DURATION,
  EASE_OUT,
  REVEALS,
  useReveals,
  useScrollMemory,
} from "../../lib/motion";

/**
 * The public pages' frame (design/home-reference.png): the header with its
 * page nav, the silk backdrop and the footer, plus the pieces the home page
 * and the Features, Documentation, Security and Protocol Status pages share.
 */

export const NAV = [
  { to: "/", label: "Overview" },
  { to: "/features", label: "Features" },
  { to: "/documentation", label: "Documentation" },
  { to: "/security", label: "Security" },
  { to: "/protocol-status", label: "Protocol Status" },
] as const;

/** The catalog keys of the header links, by route. */
export const NAV_KEY: Record<(typeof NAV)[number]["to"], MessageKey> = {
  "/": "public.nav.overview",
  "/features": "public.nav.features",
  "/documentation": "public.nav.documentation",
  "/security": "public.nav.security",
  "/protocol-status": "public.nav.status",
};

export type Feature = {
  icon: LucideIcon;
  title: string;
  body: string;
  to: string;
};

/** Every tool the app offers, as the sidebar lists them. */
export const FEATURES: Feature[] = [
  {
    icon: Coins,
    title: "Lend",
    body: "Post an offer with your principal, rate, term and the protection you require.",
    to: "/app/market/new",
  },
  {
    icon: HandCoins,
    title: "Borrow",
    body: "Lock ADA collateral against an open offer and receive the loan in one transaction.",
    to: "/app/market",
  },
  {
    icon: ShieldCheck,
    title: "Protection",
    body: "Commit a reserve to a specific loan and earn its premium.",
    to: "/app/protection",
  },
  {
    icon: Store,
    title: "Secondary Market",
    body: "List or buy positions in live agreements; the validator moves the rights.",
    to: "/app/positions",
  },
  {
    icon: ChartColumn,
    title: "Risk Lab",
    body: "Stress collateral, rates and defaults against real protocol positions.",
    to: "/app/risk",
  },
  {
    icon: Box,
    title: "3D Explorer",
    body: "Walk the agreements, offers and reserves the chain index holds.",
    to: "/app/explorer",
  },
  {
    icon: ScanSearch,
    title: "X-Ray",
    body: "See what a transaction moves and which rules it meets before you sign.",
    to: "/app/xray",
  },
  {
    icon: LockKeyhole,
    title: "Security Inspector",
    body: "Every requirement, its tests and the attacks the ledger rejected.",
    to: "/app/security",
  },
];

/** The catalog keys of each feature's title and text, by route. */
export const FEATURE_KEY: Record<string, [MessageKey, MessageKey]> = {
  "/app/market/new": ["nav.lend", "public.feature.lend"],
  "/app/market": ["nav.borrow", "public.feature.borrow"],
  "/app/protection": ["nav.protection", "public.feature.protection"],
  "/app/positions": ["nav.secondary", "public.feature.secondary"],
  "/app/risk": ["nav.risk", "public.feature.risk"],
  "/app/explorer": ["nav.explorer", "public.feature.explorer"],
  "/app/xray": ["public.feature.xrayTitle", "public.feature.xray"],
  "/app/security": ["nav.security", "public.feature.security"],
};

/** A feature's title and text in the language on screen. */
export function featureText(t: Translate, f: Feature): [string, string] {
  const keys = FEATURE_KEY[f.to];
  return keys ? [t(keys[0]), t(keys[1])] : [f.title, f.body];
}

export const ROLES = [
  {
    icon: HandCoins,
    title: "Borrowers",
    body: "Lock ADA collateral and receive a stablecoin loan with fixed interest and a fixed term. Repay in full or in part at any time before maturity.",
  },
  {
    icon: Coins,
    title: "Lenders",
    body: "Post an offer with your principal, rate, term and the protection you require. Repayment or the collateral settles directly to you on chain.",
  },
  {
    icon: ShieldCheck,
    title: "Protectors",
    body: "Commit a stablecoin reserve to a specific loan and earn its premium. If the loan defaults, your reserve covers the lender before the collateral settles.",
  },
];

/** ROLES' title and text keys, in the same order. */
export const ROLE_KEYS: [MessageKey, MessageKey][] = [
  ["public.role.borrowers", "public.role.borrowersBody"],
  ["public.role.lenders", "public.role.lendersBody"],
  ["public.role.protectors", "public.role.protectorsBody"],
];

export const FLOW = [
  "The lender posts an offer and protectors commit reserves to it.",
  "The borrower accepts in one transaction: principal and premiums move, collateral and reserves lock under the validator.",
  "Repayment returns collateral and reserves. After maturity without repayment, the lender claims reserves and collateral.",
];

/** FLOW's keys, in the same order. */
export const FLOW_KEYS: MessageKey[] = [
  "public.flow.1",
  "public.flow.2",
  "public.flow.3",
];

export const RISKS = [
  "Smart contracts can contain defects despite testing. This is unaudited testnet software.",
  "Defaults settle in kind. The value of ADA collateral can fall below the debt.",
  "Protectors can lose their committed reserve when a protected loan defaults.",
  "Transactions are final once confirmed. Check every detail before you sign.",
];

/** RISKS' keys, in the same order. */
export const RISK_KEYS: MessageKey[] = [
  "public.risk.1",
  "public.risk.2",
  "public.risk.3",
  "public.risk.4",
];

export const GREEN = "bg-[#d5f2db] text-[#17702f]";
export const AMBER = "bg-[#fdebc9] text-[#8a5200]";
export const RED = "bg-[color:var(--tc-fde8ec)] text-[color:var(--tc-c4142f)]";
export const GREY = "bg-[color:var(--tc-efe6ea)] text-[color:var(--tc-5a464e)]";
export const CHECK_PILL: Record<Check, [string, string]> = {
  healthy: ["Healthy", GREEN],
  degraded: ["Degraded", AMBER],
  down: ["Down", RED],
  checking: ["Checking", GREY],
};

/** CHECK_PILL's label keys. */
export const CHECK_KEY: Record<Check, MessageKey> = {
  healthy: "public.check.healthy",
  degraded: "public.check.degraded",
  down: "public.check.down",
  checking: "public.check.checking",
};

export const n = (x: number) => x.toLocaleString("en-US");
export const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

/* ------------------------------------------------------------- header */

function FeaturesMenu({ current }: { current: boolean }) {
  const [open, setOpen] = useState(false);
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent
          ? e.key === "Escape"
          : !ref.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="features-menu"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-[40px] items-center gap-[8px] rounded-full px-[18px] text-[16.5px] font-medium whitespace-nowrap",
          current
            ? "dash-accent px-[22px]"
            : "text-[color:var(--tc-2a0d14)] hover:bg-white/70",
        )}
      >
        {t("public.nav.features")}
        <ChevronDown
          aria-hidden
          className={cn(
            "size-[18px] transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            id="features-menu"
            variants={REVEALS.down}
            initial="hidden"
            animate="shown"
            exit="hidden"
            transition={{ duration: DURATION.quick, ease: EASE_OUT }}
            className="dash-glass absolute top-[48px] start-0 z-40 w-[290px] rounded-[18px] bg-white/85 p-[8px]"
          >
            <Link
              to="/features"
              onClick={() => setOpen(false)}
              className="relative z-[2] flex w-full items-center gap-[10px] rounded-[12px] px-[10px] py-[8px] text-start text-[15px] font-semibold text-[color:var(--tc-8a0f2a)] hover:bg-[color:var(--tc-f9e1e8)]"
            >
              {t("public.allFeatures")}
              <ArrowRight
                aria-hidden
                className="ms-auto size-4 rtl:-scale-x-100"
              />
            </Link>
            <ul className="relative z-[2]">
              {FEATURES.map((f) => (
                <li key={f.to}>
                  <Link
                    to={f.to}
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-[10px] rounded-[12px] px-[10px] py-[7px] text-[15px] text-[color:var(--tc-2a0d14)] hover:bg-[color:var(--tc-f9e1e8)]"
                  >
                    <f.icon
                      aria-hidden
                      className="size-[18px] text-[color:var(--tc-b3123a)]"
                    />
                    {featureText(t, f)[0]}
                  </Link>
                </li>
              ))}
            </ul>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function Header() {
  const { pathname } = useLocation();
  const t = useT();
  return (
    <header className="relative z-30 flex shrink-0 flex-wrap items-center gap-x-[20px] gap-y-3 pt-[16px] pb-[10px] xl:flex-nowrap">
      <Link
        to="/"
        aria-label={t("shell.home")}
        className="flex shrink-0 items-center gap-[8px] xl:ps-[26px]"
      >
        <BrandMark className="h-[56px] w-[58px] shrink-0" />
        <span className="text-[22px] leading-[25px] font-bold tracking-[-0.02em] text-[color:var(--tc-2a0d14)]">
          CushionLend
          <br />
          Shield
        </span>
      </Link>
      <nav
        aria-label={t("public.nav.site")}
        className="relative order-3 flex min-h-[52px] w-full flex-wrap items-center justify-center gap-[6px] rounded-[26px] px-[12px] py-[6px] xl:order-none xl:ms-[24px] xl:w-auto xl:flex-nowrap xl:gap-[12px] xl:rounded-full xl:px-[22px] xl:py-0"
      >
        {/* The glass is a layer, not the nav: it clips, and the menu must not be. */}
        <span
          aria-hidden="true"
          className="dash-glass pointer-events-none absolute inset-0 rounded-[inherit]"
        />
        {NAV.map(({ to, label }) =>
          to === "/features" ? (
            <div key={to} className="relative z-[5]">
              <FeaturesMenu current={pathname === to} />
            </div>
          ) : (
            <Link
              key={to}
              to={to}
              aria-current={pathname === to ? "page" : undefined}
              className={cn(
                "relative z-[2] flex h-[40px] items-center rounded-full px-[22px] text-[16.5px] font-medium whitespace-nowrap",
                pathname === to
                  ? "dash-accent px-[26px]"
                  : "text-[color:var(--tc-2a0d14)] hover:bg-white/70",
              )}
            >
              {t(NAV_KEY[to]) || label}
            </Link>
          ),
        )}
      </nav>
      <div className="ms-auto flex items-center gap-[28px] max-sm:gap-2">
        <LanguagePicker />
        <NetworkPill />
        <WalletPanel variant="accent" />
      </div>
    </header>
  );
}

/** Header, backdrop and footer around one public page. */
/** Width the public pages are laid out at; narrower laptops zoom it down. */
const DESIGN_WIDTH = 1672;
const LAPTOP = 1280;

const zoomFor = (width: number) =>
  width >= LAPTOP && width < DESIGN_WIDTH ? width / DESIGN_WIDTH : 1;

function useDesignZoom() {
  const [zoom, setZoom] = useState(() =>
    typeof window === "undefined" ? 1 : zoomFor(window.innerWidth),
  );
  useEffect(() => {
    const update = () => setZoom(zoomFor(window.innerWidth));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return zoom;
}

const designZoom = (zoom: number): CSSProperties => ({
  zoom,
  width: DESIGN_WIDTH,
  maxWidth: "none",
});

export function HomeFrame({ children }: { children: ReactNode }) {
  const zoom = useDesignZoom();
  const t = useT();
  // Each page mounts its own frame: it opens at its top, at the #anchor it
  // names, or where it was on Back and Forward. Its sections reveal as
  // they scroll into view.
  const { key, hash } = useLocation();
  const scroller = useRef<HTMLDivElement>(null);
  const restore = useScrollMemory(scroller);
  useEffect(() => {
    void key;
    void hash;
    restore();
  }, [key, hash, restore]);
  useReveals(scroller, "#main > *");
  return (
    <div className="cl-dash cl-app">
      <GlassFilter />
      <Backdrop />
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-white px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("shell.skip")}
      </a>
      {/* The window never scrolls: the header stays and the page below it
          scrolls in its own area. On a laptop the page keeps its designed
          1672 px layout (the references' width) and is drawn smaller, instead of reflowing. */}
      <div
        className="mx-auto flex h-full max-w-[1672px] flex-col px-[20px] max-sm:px-3"
        style={zoom < 1 ? designZoom(zoom) : undefined}
      >
        <Header />
        <div
          ref={scroller}
          className="app-scroll -mx-[20px] min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-[20px] max-sm:-mx-3 max-sm:px-3"
        >
          <main
            id="main"
            tabIndex={-1}
            className="flex flex-col gap-[72px] pb-10 focus:outline-none"
          >
            {children}
          </main>
          <footer className="flex flex-wrap items-center gap-4 border-t border-[color:var(--tc-ead3dc)] py-6">
            <BrandMark className="h-[34px] w-[36px]" />
            <p className="text-[14px] text-[color:var(--tc-5a464e)]">
              {t("public.footer")}
            </p>
            <IndexBadge variant="footer" />
            <nav
              aria-label="More"
              className="ms-auto flex flex-wrap gap-x-[18px] gap-y-2"
            >
              <Link
                to="/business"
                className="text-[14px] font-semibold text-[color:var(--tc-a3112e)] underline underline-offset-2"
              >
                Business model
              </Link>
              <Link
                to="/stories"
                className="text-[14px] font-semibold text-[color:var(--tc-a3112e)] underline underline-offset-2"
              >
                Use-case stories
              </Link>
              <Link
                to="/leaderboard"
                className="text-[14px] font-semibold text-[color:var(--tc-a3112e)] underline underline-offset-2"
              >
                {t("public.leaderboard")}
              </Link>
              <Link
                to="/reserves"
                className="text-[14px] font-semibold text-[color:var(--tc-a3112e)] underline underline-offset-2"
              >
                Proof of reserves
              </Link>
              <Link
                to="/status"
                className="text-[14px] font-semibold text-[color:var(--tc-a3112e)] underline underline-offset-2"
              >
                Service status
              </Link>
            </nav>
          </footer>
        </div>
      </div>
    </div>
  );
}

/** The red-bordered pill above a page or section title. */
export function Eyebrow({
  icon: Icon,
  children,
  className,
}: {
  icon: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "inline-flex h-[38px] items-center gap-[10px] rounded-full border border-[color:var(--tc-efb2c2)] bg-white/70 px-[18px] text-[16.5px] font-semibold text-[color:var(--tc-5c0b1e)]",
        className,
      )}
    >
      <Icon aria-hidden className="size-[20px] text-[color:var(--tc-d0143c)]" />
      {children}
    </p>
  );
}

/**
 * A page's opening: eyebrow, title, lead and actions on the left with its
 * art, a glass card on the right, as the home page's first screen.
 */
export function PageHero({
  eyebrow,
  icon,
  title,
  lead,
  actions,
  art,
  aside,
  tiles,
}: {
  eyebrow: string;
  icon: LucideIcon;
  title: string;
  lead: string;
  actions: ReactNode;
  art: string;
  aside: ReactNode;
  /** Four screens to go on to, as the home page's tiles. */
  tiles?: HeroTile[];
}) {
  return (
    <section
      aria-labelledby="page-title"
      className="mt-[34px] grid gap-[45px] xl:grid-cols-[1030fr_555fr]"
    >
      <div className="relative min-w-0 xl:pl-[40px]">
        <span aria-hidden="true" className="hero-halo max-xl:hidden">
          <span className="hero-orbit" />
          <span className="hero-orbit hero-orbit-2" />
        </span>
        <img
          src={art}
          alt=""
          aria-hidden="true"
          className="dash-art hero-art mx-auto block w-[280px] select-none xl:absolute xl:top-[-4px] xl:right-[-6px] xl:mx-0 xl:w-[44%] xl:max-w-[450px]"
        />
        <div className="relative xl:max-w-[560px]">
          <Eyebrow icon={icon} className="mt-[26px]">
            {eyebrow}
          </Eyebrow>
          <h1
            id="page-title"
            className="mt-[22px] text-[70px] leading-[72px] font-extrabold tracking-[-0.05em] text-[color:var(--tc-2a0a12)] max-sm:text-[48px] max-sm:leading-[52px]"
          >
            {title}
          </h1>
          <p className="mt-[22px] max-w-[500px] text-[21px] leading-[29px] tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:text-[18px] max-sm:leading-[25px]">
            {lead}
          </p>
          <div className="mt-[36px] flex flex-wrap items-center gap-[20px]">
            {actions}
          </div>
        </div>
        {tiles ? <HeroTiles tiles={tiles} /> : null}
      </div>
      {aside}
    </section>
  );
}

export type HeroTile = {
  icon: LucideIcon;
  title: string;
  body: string;
  to: string;
};

/** The row of four screen links under a hero, as on the home page. */
export function HeroTiles({ tiles }: { tiles: HeroTile[] }) {
  return (
    <ul className="relative mt-[34px] grid gap-[17px] sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((t) => (
        <li key={t.title}>
          <Link
            to={t.to}
            className="dash-glass relative flex h-[108px] items-center gap-[14px] rounded-[18px] px-[16px] hover:bg-white/80"
          >
            <t.icon
              aria-hidden
              strokeWidth={2.1}
              className="size-[40px] shrink-0 text-[color:var(--tc-d0143c)]"
            />
            <span className="min-w-0">
              <span className="block text-[17px] leading-[22px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
                {t.title}
              </span>
              <span className="mt-[2px] block text-[14px] leading-[19px] tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
                {t.body}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The screens each public page leads on to; every link is a real route. */
export const HERO_TILES: Record<
  "features" | "documentation" | "security" | "status",
  HeroTile[]
> = {
  features: [
    {
      icon: Layers,
      title: "Lend",
      body: "Post a fixed-term tUSDM offer",
      to: "/app/market/new",
    },
    {
      icon: HandCoins,
      title: "Borrow",
      body: "Accept an offer against ADA",
      to: "/app/market",
    },
    {
      icon: ShieldCheck,
      title: "Protection",
      body: "Lock a reserve, earn a premium",
      to: "/app/protection",
    },
    {
      icon: Repeat,
      title: "Secondary Market",
      body: "Trade lender and protector slots",
      to: "/app/positions",
    },
  ],
  documentation: [
    {
      icon: FileText,
      title: "Protocol Docs",
      body: "Every guide and specification",
      to: "/docs",
    },
    {
      icon: FileCode2,
      title: "Smart Contracts",
      body: "Scripts, hashes and parameters",
      to: "/app/contracts",
    },
    {
      icon: ScanSearch,
      title: "X-Ray",
      body: "Decode any transaction",
      to: "/app/xray",
    },
    {
      icon: Activity,
      title: "Protocol Status",
      body: "Live checks of every service",
      to: "/protocol-status",
    },
  ],
  security: [
    {
      icon: ShieldCheck,
      title: "Security Inspector",
      body: "Requirements and their evidence",
      to: "/app/security",
    },
    {
      icon: Gauge,
      title: "Risk Lab",
      body: "Stress any agreement's terms",
      to: "/app/risk",
    },
    {
      icon: ScanSearch,
      title: "X-Ray",
      body: "Check what a transaction does",
      to: "/app/xray",
    },
    {
      icon: FileCode2,
      title: "Smart Contracts",
      body: "Verify the deployed scripts",
      to: "/app/contracts",
    },
  ],
  status: [
    {
      icon: Activity,
      title: "Full Status",
      body: "Every live check in detail",
      to: "/app/status",
    },
    {
      icon: ChartColumn,
      title: "Analytics",
      body: "Indexed protocol figures",
      to: "/app/analytics",
    },
    {
      icon: Box,
      title: "3D Explorer",
      body: "Agreements as they stand",
      to: "/app/explorer",
    },
    {
      icon: IdCard,
      title: "Credit Passport",
      body: "A wallet's on-chain record",
      to: "/app",
    },
  ],
};

export const accentButton =
  "dash-accent relative flex h-[54px] items-center gap-[12px] rounded-[16px] px-[24px] text-[16.5px] font-semibold whitespace-nowrap";
export const outlineButton =
  "flex h-[48px] items-center gap-[10px] rounded-full border-[1.5px] border-[color:var(--tc-c8102e)] bg-white/70 px-[20px] text-[15.5px] font-semibold whitespace-nowrap text-[color:var(--tc-2a0d14)] hover:bg-white";

/** A glass card with the panels' padding. */
export function Card({
  className,
  children,
  ...rest
}: {
  className?: string;
  children: ReactNode;
} & HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn(
        "dash-glass relative min-w-0 rounded-[22px] px-[24px] pt-[20px] pb-[22px]",
        className,
      )}
      {...rest}
    >
      {children}
    </section>
  );
}

export function CardTitle({
  id,
  children,
}: {
  id?: string;
  children: ReactNode;
}) {
  return (
    <h2
      id={id}
      className="text-[22px] leading-[28px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]"
    >
      {children}
    </h2>
  );
}

export function SectionHead({
  id,
  badge,
  icon: Icon,
  title,
  body,
  link,
}: {
  id: string;
  badge: string;
  icon: LucideIcon;
  title: string;
  body: string;
  link?: { to: string; label: string };
}) {
  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
      <div className="max-w-[820px]">
        <p className="inline-flex h-[34px] items-center gap-[9px] rounded-full border border-[color:var(--tc-efb2c2)] bg-white/70 px-[16px] text-[15px] font-semibold text-[color:var(--tc-5c0b1e)]">
          <Icon
            aria-hidden
            className="size-[18px] text-[color:var(--tc-d0143c)]"
          />
          {badge}
        </p>
        <h2
          id={id}
          className="mt-[14px] text-[44px] leading-[48px] font-extrabold tracking-[-0.035em] text-[color:var(--tc-2a0a12)] max-sm:text-[34px] max-sm:leading-[38px]"
        >
          {title}
        </h2>
        <p className="mt-[10px] text-[19px] leading-[27px] text-[color:var(--tc-2a0d14)]">
          {body}
        </p>
      </div>
      {link ? (
        <Link
          to={link.to}
          className="ml-auto flex h-[48px] items-center gap-[10px] rounded-full border-[1.5px] border-[color:var(--tc-c8102e)] bg-white/70 px-[22px] text-[16px] font-semibold text-[color:var(--tc-2a0d14)] hover:bg-white"
        >
          {link.label}
          <ArrowUpRight
            aria-hidden
            className="size-[18px] text-[color:var(--tc-c8102e)]"
          />
        </Link>
      ) : null}
    </div>
  );
}

export const CATEGORY_ICON: Record<string, LucideIcon> = {
  Guide: BookOpen,
  Technical: FileCode2,
  API: Code,
  Compliance: ShieldCheck,
  Governance: Network,
};
