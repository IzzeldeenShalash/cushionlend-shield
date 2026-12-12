import * as Dialog from "@radix-ui/react-dialog";
import {
  Bell,
  Box,
  ChartColumnIncreasing,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  CodeXml,
  FileText,
  HandCoins,
  House,
  Layers,
  type LucideIcon,
  Menu,
  NotebookText,
  Search,
  Settings,
  ShieldCheck,
  ShieldPlus,
  SlidersHorizontal,
  SquareActivity,
  Wallet,
  WavesHorizontal,
  X,
} from "lucide-react";
import { type FormEvent, Suspense, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useClientConfig } from "../app/config-context";
import { useHealth } from "../app/health";
import ribbon from "../assets/dashboard/ribbon.webp";
import sideWave from "../assets/dashboard/side-wave.webp";
import { useActivity } from "../features/activity/activity-context";
import { AssistantDock } from "../features/assistant/assistant-dock";
import {
  CommandPalette,
  PaletteButton,
} from "../features/palette/command-palette";
import { IndexBadge } from "../features/status/index-badge";
import { useWallet } from "../features/wallet/wallet-context";
import { openWalletPanel, WalletPanel } from "../features/wallet/wallet-panel";
import { useT } from "../i18n/context";
import type { MessageKey } from "../i18n/en";
import { LanguagePicker } from "../i18n/picker";
import { useOnline } from "../lib/chain-events";
import { cn } from "../lib/cn";
import { BrandMark } from "./brand";
import { NetworkInfoAlert, WrongNetworkBanner } from "./status";
import { GlassFilter } from "./ui/liquid-glass";
import { Skeleton } from "./ui/primitives";

/*
 * The dashboard's own frame (design/dashboard-reference.png). Only /app uses
 * it; every other screen keeps the application shell.
 */

type NavItem = {
  label: MessageKey;
  icon: LucideIcon;
  /** Route; absent for an item that opens a panel instead. */
  to?: string;
  current: (path: string) => boolean;
  unread?: boolean;
};

const at = (route: string) => (path: string) => path === route;

function sections(
  creditPath: string,
): { title: MessageKey; items: NavItem[] }[] {
  return [
    {
      title: "nav.section.main",
      items: [
        {
          label: "nav.dashboard",
          icon: House,
          to: "/app",
          current: at("/app"),
        },
        {
          label: "nav.portfolio",
          icon: Wallet,
          to: "/app/portfolio",
          current: at("/app/portfolio"),
        },
        {
          label: "nav.activity",
          icon: WavesHorizontal,
          to: "/app/activity",
          current: at("/app/activity"),
        },
        {
          label: "nav.notifications",
          icon: Bell,
          to: "/app/notifications",
          current: at("/app/notifications"),
          unread: true,
        },
      ],
    },
    {
      title: "nav.section.markets",
      items: [
        {
          label: "nav.lend",
          icon: Layers,
          to: "/app/market/new",
          current: at("/app/market/new"),
        },
        {
          label: "nav.borrow",
          icon: Wallet,
          to: "/app/market",
          current: at("/app/market"),
        },
        {
          label: "nav.requests",
          icon: HandCoins,
          to: "/app/requests",
          current: at("/app/requests"),
        },
        {
          label: "nav.protection",
          icon: ShieldPlus,
          to: "/app/protection",
          current: at("/app/protection"),
        },
        {
          label: "nav.secondary",
          icon: SlidersHorizontal,
          to: "/app/positions",
          current: at("/app/positions"),
        },
      ],
    },
    {
      title: "nav.section.tools",
      items: [
        {
          label: "nav.risk",
          icon: ChartColumnIncreasing,
          to: "/app/risk",
          current: at("/app/risk"),
        },
        {
          label: "nav.explorer",
          icon: Box,
          to: "/app/explorer",
          current: at("/app/explorer"),
        },
        {
          label: "nav.xray",
          icon: SquareActivity,
          to: "/app/xray",
          current: at("/app/xray"),
        },
        {
          label: "nav.security",
          icon: ShieldCheck,
          to: "/app/security",
          current: at("/app/security"),
        },
        {
          label: "nav.credit",
          icon: NotebookText,
          to: creditPath,
          current: (path: string) => path.startsWith("/app/credit/"),
        },
      ],
    },
    {
      title: "nav.section.developer",
      items: [
        {
          label: "nav.docs",
          icon: FileText,
          to: "/docs",
          current: at("/docs"),
        },
        {
          label: "nav.contracts",
          icon: CodeXml,
          to: "/app/contracts",
          current: at("/app/contracts"),
        },
        {
          label: "nav.status",
          icon: Settings,
          to: "/app/status",
          current: at("/app/status"),
        },
      ],
    },
  ];
}

/** Section label and row spacing, measured from the reference design. */
const SECTION_SPACING = [
  "pt-[17px] pb-[9px]",
  "pt-[18px] pb-[8px]",
  "pt-[13px] pb-[2px]",
  "pt-[12px] pb-[2px]",
];
const ITEM_HEIGHT = ["h-[34px]", "h-[30px]", "h-[29.5px]", "h-[29px]"];

/** Unread notifications next to the Notifications link (text, not color alone). */
function UnreadCount() {
  const { unread } = useActivity();
  const t = useT();
  if (unread === 0) return null;
  return (
    <span
      className="ms-auto grid size-6 place-items-center rounded-full bg-[color:var(--tc-a01834)] text-[13px] font-semibold text-white shadow-[0_3px_8px_color-mix(in_oklab,var(--tc-a01834)_35%,transparent)]"
      data-testid="nav-unread"
    >
      {unread}
      <span className="sr-only"> {t("shell.unread")}</span>
    </span>
  );
}

function OfflineBanner() {
  const online = useOnline();
  const t = useT();
  if (online) return null;
  return (
    <div
      role="status"
      data-testid="offline-banner"
      className="mt-3 rounded-[var(--radius-control)] border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning"
    >
      <strong className="font-semibold">{t("shell.offlineTitle")}</strong>{" "}
      {t("shell.offlineBody")}
    </div>
  );
}

function NavLinks({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { pathname } = useLocation();
  const { state } = useWallet();
  const t = useT();
  const creditPath =
    state.status === "connected"
      ? `/app/credit/${state.snapshot.changeAddress}`
      : "/app/explorer";
  return (
    <>
      {sections(creditPath).map((section, index) => (
        <div key={section.title} className="flex flex-col">
          <h2
            className={cn(
              "px-[15px] text-[14px] leading-[17px] font-normal text-[color:var(--tc-3a2a31)]",
              SECTION_SPACING[index],
              collapsed && "sr-only",
            )}
          >
            {t(section.title)}
          </h2>
          <ul className="flex flex-col">
            {section.items.map((item, row) => {
              const current = item.current(pathname);
              const style = cn(
                "flex w-full items-center gap-[21px] rounded-[12px] px-[23px] text-[15px] transition",
                ITEM_HEIGHT[index],
                index === 0 && row === 0 && "mb-[5px]",
                collapsed && "justify-center px-0",
                current
                  ? "dash-accent font-semibold text-white"
                  : "text-[color:var(--tc-2a1218)] hover:bg-white/70",
              );
              const inner = (
                <>
                  <item.icon
                    aria-hidden="true"
                    strokeWidth={1.6}
                    className={cn(
                      "size-[19px] shrink-0",
                      current ? "text-white" : "text-[color:var(--tc-5c1626)]",
                    )}
                  />
                  <span
                    title={collapsed ? undefined : t(item.label)}
                    className={cn("min-w-0 truncate", collapsed && "sr-only")}
                  >
                    {t(item.label)}
                  </span>
                  {item.unread && !collapsed ? <UnreadCount /> : null}
                </>
              );
              return (
                <li key={item.label}>
                  {item.to ? (
                    <NavLink
                      to={item.to}
                      end
                      onClick={onNavigate}
                      title={collapsed ? t(item.label) : undefined}
                      aria-current={current ? "page" : undefined}
                      className={() => style}
                    >
                      {inner}
                    </NavLink>
                  ) : (
                    <button
                      type="button"
                      className={style}
                      title={collapsed ? t(item.label) : undefined}
                      onClick={() => {
                        onNavigate?.();
                        openWalletPanel();
                      }}
                    >
                      {inner}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </>
  );
}

function ProtocolCard() {
  const { network } = useClientConfig();
  const t = useT();
  return (
    <div
      className="dash-glass relative mt-auto h-[140px] shrink-0 overflow-hidden rounded-[18px] px-[21px] pt-[80px]"
      // Glass inside glass: no second tint, only the rim and the blur.
      style={{ background: "rgb(255 255 255 / 0.03)" }}
    >
      <img
        src={sideWave}
        alt=""
        className="pointer-events-none absolute inset-x-0 top-0 h-[84px] w-full object-cover mix-blend-multiply [mask-image:linear-gradient(to_bottom,transparent,#000_40%,#000_62%,transparent)]"
      />
      <p className="relative text-[15.5px] font-bold text-ink">
        {t("shell.protocolVersion")}
      </p>
      <p className="relative mt-[6px] flex items-center gap-[10px] text-[14px] text-ink">
        <span
          aria-hidden="true"
          className="live-dot size-[10px] rounded-full bg-[#1f9d45] text-[#1f9d45] shadow-[0_0_0_3px_rgb(31_157_69/0.15)]"
        />
        {network === "preprod"
          ? t("shell.preprodNetwork")
          : t("shell.localDevnet")}
      </p>
    </div>
  );
}

function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const t = useT();
  return (
    <aside
      className={cn(
        "dash-glass mt-2 hidden h-[calc(100dvh-24px)] shrink-0 flex-col rounded-[22px] px-[9px] pt-[14px] pb-[15px] lg:flex",
        collapsed ? "w-[84px]" : "w-[240px]",
      )}
    >
      <div
        className={cn(
          "flex items-center pr-[6px] pl-[7px]",
          collapsed ? "flex-col gap-2 pr-0 pl-0" : "justify-between",
        )}
      >
        <Link
          to="/"
          aria-label={t("shell.home")}
          className="flex items-center gap-[6px]"
        >
          <BrandMark className="h-[50px] w-[54px] shrink-0" />
          {collapsed ? null : (
            <span className="text-[19px] leading-[22px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
              CushionLend
              <br />
              Shield
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={
            collapsed ? t("shell.expandSidebar") : t("shell.collapseSidebar")
          }
          aria-expanded={!collapsed}
          className="grid size-9 place-items-center rounded-full text-[color:var(--tc-2a1218)] hover:bg-white/70"
        >
          {collapsed ? (
            <ChevronsRight
              aria-hidden="true"
              className="size-[22px] rtl:-scale-x-100"
            />
          ) : (
            <ChevronsLeft
              aria-hidden="true"
              className="size-[22px] rtl:-scale-x-100"
            />
          )}
        </button>
      </div>
      <nav
        aria-label={t("shell.navMain")}
        className="mt-[6px] min-h-0 flex-1 overflow-y-auto"
      >
        <NavLinks collapsed={collapsed} />
      </nav>
      {collapsed ? null : <ProtocolCard />}
    </aside>
  );
}

function MobileNav() {
  const [open, setOpen] = useState(false);
  const t = useT();
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="dash-glass relative grid size-[46px] shrink-0 place-items-center rounded-full text-ink lg:hidden"
          aria-label={t("shell.openNav")}
        >
          <Menu aria-hidden="true" className="size-5" />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[color:var(--tc-2a0d14)]/30 backdrop-blur-sm" />
        <Dialog.Content className="cl-dash fixed inset-y-0 start-0 z-50 flex w-[270px] max-w-[85vw] flex-col overflow-y-auto p-3 shadow-xl">
          <div className="flex items-center justify-between">
            <Dialog.Title asChild>
              <span className="px-2 font-semibold">{t("shell.navTitle")}</span>
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                className="grid size-11 place-items-center rounded-full hover:bg-white/70"
                aria-label={t("shell.closeNav")}
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            {t("shell.navDescription")}
          </Dialog.Description>
          <nav aria-label={t("shell.navMain")}>
            <NavLinks onNavigate={() => setOpen(false)} />
          </nav>
          <div className="mt-4">
            <ProtocolCard />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SearchBar() {
  const navigate = useNavigate();
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  // Ctrl+K / Cmd+K opens the command palette (CommandPalette).
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = input.current?.value.trim() ?? "";
    navigate(q ? `/app/explorer?q=${encodeURIComponent(q)}` : "/app/explorer");
  };
  return (
    <search className="flex min-w-0 flex-1">
      <form
        onSubmit={submit}
        className="dash-glass relative flex h-[46px] min-w-0 flex-1 items-center gap-[13px] rounded-[16px] pe-[13px] ps-[18px] focus-within:ring-2 focus-within:ring-accent/40"
      >
        <Search
          aria-hidden="true"
          strokeWidth={2.2}
          className="size-[21px] shrink-0 text-[color:var(--tc-b3123a)]"
        />
        <label htmlFor="dash-search" className="sr-only">
          {t("shell.searchLabel")}
        </label>
        <input
          ref={input}
          id="dash-search"
          type="search"
          placeholder={t("shell.searchPlaceholder")}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-[color:var(--tc-3d2a31)] focus:outline-none"
        />
        <PaletteButton />
      </form>
    </search>
  );
}

const NETWORK_NAME = {
  preprod: "shell.networkPreprod",
  devnet: "shell.localDevnet",
} as const;

/** Network and live service state; the status element carries the reading. */
export function NetworkPill() {
  const { network } = useClientConfig();
  const health = useHealth();
  const t = useT();
  const state = health.isPending
    ? "checking"
    : health.isError
      ? "down"
      : health.data.network !== network
        ? "mismatch"
        : "online";
  const status =
    state === "checking"
      ? t("shell.statusChecking")
      : state === "down"
        ? t("shell.statusDown")
        : state === "mismatch"
          ? t("shell.statusMismatch")
          : t("shell.statusOnline", {
              provider: String(health.data?.provider),
            });
  const visible =
    state === "online" || state === "checking"
      ? t(NETWORK_NAME[network])
      : status;
  return (
    <Link
      to="/app/settings"
      className="dash-glass relative flex h-[46px] items-center gap-[9px] rounded-[16px] pr-[11px] pl-[13px] text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)] hover:bg-white/80"
      aria-label={t("shell.networkSettings", { status: visible })}
    >
      {state === "checking" ? (
        <Skeleton className="size-[11px] rounded-full" />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "size-[11px] rounded-full",
            state === "online" &&
              "live-dot bg-[#1f9d45] text-[#1f9d45] shadow-[0_0_0_3px_rgb(31_157_69/0.16)]",
            state === "down" && "bg-danger",
            state === "mismatch" && "bg-warning",
          )}
        />
      )}
      <span aria-hidden="true" className="hidden whitespace-nowrap sm:inline">
        {visible}
      </span>
      <output
        className="sr-only"
        data-testid={state === "checking" ? undefined : "provider-health"}
      >
        {status}
      </output>
      <ChevronDown
        aria-hidden="true"
        strokeWidth={2.2}
        className="ml-[2px] hidden size-[17px] sm:block"
      />
    </Link>
  );
}

function BellLink() {
  const { unread } = useActivity();
  const t = useT();
  return (
    <Link
      to="/app/notifications"
      aria-label={
        unread ? t("shell.bellUnread", { count: unread }) : t("shell.bellNone")
      }
      className="dash-glass relative grid size-[47px] shrink-0 place-items-center rounded-full text-[color:var(--tc-2a1218)] hover:bg-white/80"
    >
      <Bell aria-hidden="true" strokeWidth={1.8} className="size-[21px]" />
      {unread ? (
        <span
          aria-hidden="true"
          className="absolute top-[5px] end-[6px] size-[11px] rounded-full bg-[color:var(--tc-e0102f)] ring-2 ring-white"
        />
      ) : null}
    </Link>
  );
}

const silk =
  "absolute max-w-none mix-blend-multiply [mask-image:radial-gradient(closest-side,#000_55%,transparent)]";

/**
 * What the glass sits on: silk ribbons and soft glows from the design. It is
 * fixed to the window, so long screens scroll over a still backdrop that
 * always shows the design's own arrangement.
 */
export function Backdrop() {
  usePointerLight();
  const art = silk;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      <div className="absolute inset-0">
        {/* A slow aurora turns under everything. */}
        <div className="bg-aurora" />
        <div className="blob-float absolute top-[38%] left-[2%] size-[34rem] rounded-full bg-[color:var(--tc-f3c2d2)]/60 blur-3xl" />
        <div className="blob-float absolute right-[-6%] bottom-[-10%] size-[40rem] rounded-full bg-[color:var(--tc-efbfd0)]/55 blur-3xl" />
        <div className="blob-float absolute top-[18%] right-[22%] size-[26rem] rounded-full bg-[color:var(--tc-f6d3df)]/60 blur-3xl" />
        <img
          src={ribbon}
          alt=""
          className={`${art} silk-drift top-[44%] left-[16%] w-[52rem] -rotate-6 opacity-45`}
        />
        {/* behind the sidebar */}
        <div className="absolute top-[8%] left-[-6rem] h-[34rem] w-[22rem] rounded-full bg-[color:var(--tc-eeb3c6)]/60 blur-3xl" />
        <img
          src={ribbon}
          alt=""
          className={`${art} top-[2%] left-[-15rem] w-[38rem] rotate-[64deg] opacity-50`}
        />
        <img
          src={ribbon}
          alt=""
          className={`${art} silk-drift top-[52%] left-[-12rem] w-[34rem] -scale-x-100 rotate-[-58deg] opacity-45`}
        />
        {/* behind the Protocol card */}
        <img
          src={ribbon}
          alt=""
          className={`${art} bottom-[1%] left-[-6rem] w-[30rem] rotate-[-14deg] opacity-55`}
        />
        <img
          src={ribbon}
          alt=""
          className={`${art} silk-drift top-[14%] right-[-8%] w-[46rem] -scale-x-100 rotate-12 opacity-40`}
        />
        <img
          src={ribbon}
          alt=""
          className={`${art} silk-drift bottom-[-14%] left-[48%] w-[40rem] rotate-[18deg] opacity-35`}
        />
        {/* Light sweeps across now and then; small glints rise. */}
        <div className="bg-sheen" />
        {SPARKS.map(([left, size, delay, duration]) => (
          <span
            key={`${left}-${delay}`}
            className="bg-spark"
            style={{
              left: `${left}%`,
              width: size,
              height: size,
              animationDelay: `${delay}s`,
              animationDuration: `${duration}s`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

/** Rising glints: left (%), size (px), delay (s), duration (s). */
const SPARKS: [number, number, number, number][] = [
  [6, 6, 0, 19],
  [14, 4, 7, 23],
  [23, 7, 3, 21],
  [31, 5, 11, 26],
  [42, 6, 5, 20],
  [51, 4, 14, 24],
  [58, 8, 2, 22],
  [66, 5, 9, 27],
  [74, 6, 16, 21],
  [82, 4, 4, 25],
  [89, 7, 12, 20],
  [95, 5, 8, 23],
];

/**
 * A soft light follows the pointer across glass cards: the card under the
 * pointer gets its position as --mx and --my (see .dash-glass in motion.css).
 */
export function usePointerLight() {
  useEffect(() => {
    let frame = 0;
    let last: PointerEvent | null = null;
    const paint = () => {
      frame = 0;
      const e = last;
      if (!e || !(e.target instanceof Element)) return;
      const card = e.target.closest<HTMLElement>(".dash-glass, .dash-tile");
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${e.clientX - r.left}px`);
      card.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    const move = (e: PointerEvent) => {
      last = e;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    document.addEventListener("pointermove", move, { passive: true });
    return () => {
      document.removeEventListener("pointermove", move);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
}

/** Each page enters with its panels rising into place (see .route-enter). */
function RouteEnter() {
  const { pathname } = useLocation();
  // The content area is the scroller: each screen opens at its top.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each new screen
  useEffect(() => {
    document.getElementById("main")?.scrollTo(0, 0);
  }, [pathname]);
  return (
    <div key={pathname} className="route-enter">
      <Outlet />
    </div>
  );
}

function RouteFallback() {
  const t = useT();
  return (
    <div role="status" className="flex flex-col gap-4">
      <span className="sr-only">{t("shell.loading")}</span>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

export function DashboardShell() {
  const t = useT();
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
      {/* The window never scrolls: the sidebar and the top bar stay put and
          only the content area below the bar scrolls. */}
      <div className="mx-auto flex h-full max-w-[1920px] gap-[28px] pr-[17px] pl-[10px] max-lg:px-3">
        <Sidebar />
        <div className="relative flex h-full min-w-0 flex-1 flex-col">
          <img
            src={ribbon}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-[41%] -z-10 hidden w-[22.5%] mix-blend-multiply [mask-image:linear-gradient(to_right,transparent,#000_22%,#000_70%,transparent),linear-gradient(to_bottom,#000_60%,transparent)] [mask-composite:intersect] lg:block"
          />
          <header className="relative z-30 shrink-0 pt-3 pb-2">
            <div className="flex items-center gap-3">
              <MobileNav />
              <Link
                to="/"
                aria-label={t("shell.home")}
                className="shrink-0 lg:hidden"
              >
                <BrandMark className="h-10 w-11" />
              </Link>
              <div className="hidden min-w-0 flex-1 md:flex md:max-w-[552px]">
                <SearchBar />
              </div>
              <div className="ms-auto flex items-center gap-[28px] lg:pe-[10px] max-md:gap-2">
                <IndexBadge className="max-md:hidden" />
                <LanguagePicker />
                <NetworkPill />
                <BellLink />
                <WalletPanel variant="pill" />
              </div>
            </div>
            <div className="mt-2 flex items-center gap-2 md:hidden">
              <div className="min-w-0 flex-1">
                <SearchBar />
              </div>
              <IndexBadge />
            </div>
            <WrongNetworkBanner />
            <OfflineBanner />
          </header>
          <main
            id="main"
            // The content area scrolls on its own, so the keyboard must be
            // able to reach it even on a screen with nothing else to focus.
            // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region (axe scrollable-region-focusable)
            tabIndex={0}
            className="app-scroll -mx-[14px] min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-[14px] pb-[92px] focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--tc-c4142f)]"
          >
            <NetworkInfoAlert />
            <Suspense fallback={<RouteFallback />}>
              <RouteEnter />
            </Suspense>
          </main>
        </div>
      </div>
      <AssistantDock />
      <CommandPalette />
    </div>
  );
}
