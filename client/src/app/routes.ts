import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Boxes,
  Briefcase,
  FlaskConical,
  Gauge,
  HandCoins,
  Handshake,
  LayoutDashboard,
  type LucideIcon,
  Search,
  Settings,
  ShieldCheck,
  Store,
  Umbrella,
} from "lucide-react";

export type NavGroup = "Markets" | "Positions" | "Insight" | "System";

export type ScreenRoute = {
  path: string;
  title: string;
  summary: string;
  /** Build stage (MCP §13.2) that connects the screen to verified data. */
  stage: number;
  nav?: { group: NavGroup; label: string; icon: LucideIcon };
};

/** The 22 routes of MCP §8.1. Public read-only screens need no wallet. */
export const SCREENS: readonly ScreenRoute[] = [
  {
    path: "/",
    title: "CushionLend Shield",
    summary: "Protocol overview.",
    stage: 23,
  },
  {
    path: "/app",
    title: "Overview",
    summary: "Your positions, upcoming deadlines and confirmed activity.",
    stage: 28,
    nav: { group: "Markets", label: "Overview", icon: LayoutDashboard },
  },
  {
    path: "/app/market",
    title: "Lending market",
    summary: "Browse valid lending offers with their full cost.",
    stage: 27,
    nav: { group: "Markets", label: "Lending market", icon: Store },
  },
  {
    path: "/app/market/new",
    title: "Create a lending offer",
    summary: "Set principal, interest, term, collateral and protection.",
    stage: 27,
  },
  {
    path: "/app/protection",
    title: "Protection market",
    summary: "Commit a reserve to a loan offer and earn its premium.",
    stage: 27,
    nav: { group: "Markets", label: "Protection market", icon: Umbrella },
  },
  {
    path: "/app/requests",
    title: "Loan requests",
    summary:
      "Borrowers post nonbinding requests; lenders answer with a private offer.",
    stage: 27,
    nav: { group: "Markets", label: "Loan requests", icon: HandCoins },
  },
  {
    path: "/app/borrow/:offerRef",
    title: "Borrow",
    summary: "Accept an offer with up to three protectors.",
    stage: 28,
  },
  {
    path: "/app/portfolio",
    title: "Portfolio",
    summary: "Borrowing, lending and protection positions.",
    stage: 28,
    nav: { group: "Positions", label: "Portfolio", icon: Briefcase },
  },
  {
    path: "/app/report",
    title: "Treasury Desk report",
    summary: "A print-ready statement of the wallet's agreements and risk.",
    stage: 36,
  },
  {
    path: "/app/loans/:id",
    title: "Agreement",
    summary: "Exact terms, current state and allowed actions.",
    stage: 28,
  },
  {
    path: "/app/loans/:id/repay",
    title: "Repay",
    summary: "Full or partial repayment with returned collateral.",
    stage: 29,
  },
  {
    path: "/app/loans/:id/refinance",
    title: "Refinance",
    summary: "Replace a loan with a fresh offer in one transaction.",
    stage: 30,
  },
  {
    path: "/app/positions",
    title: "Secondary market",
    summary: "List and assign lender or protector positions.",
    stage: 31,
    nav: {
      group: "Positions",
      label: "Secondary market",
      icon: ArrowLeftRight,
    },
  },
  {
    path: "/app/positions/:id",
    title: "Assignment session",
    summary: "Coordinate consent for one position assignment.",
    stage: 31,
  },
  {
    path: "/app/risk",
    title: "Risk Lab",
    summary: "Scenario analysis for lenders, borrowers and protectors.",
    stage: 33,
    nav: { group: "Insight", label: "Risk Lab", icon: FlaskConical },
  },
  {
    path: "/app/explorer",
    title: "Protocol explorer",
    summary: "Search transactions, loans, offers and addresses.",
    stage: 32,
    nav: { group: "Insight", label: "Explorer", icon: Search },
  },
  {
    path: "/app/explorer/:id",
    title: "Contract visualizer",
    summary: "One agreement's state, flows and history.",
    stage: 34,
  },
  {
    path: "/app/security",
    title: "Security Inspector",
    summary: "Verified test results, budgets and invariants.",
    stage: 37,
    nav: { group: "System", label: "Security", icon: ShieldCheck },
  },
  {
    path: "/app/credit/:address",
    title: "Credit passport",
    summary: "Public repayment history derived from the chain.",
    stage: 32,
  },
  {
    path: "/app/analytics",
    title: "Analytics",
    summary: "Indexed protocol totals with their coverage.",
    stage: 32,
    nav: { group: "Insight", label: "Analytics", icon: BarChart3 },
  },
  {
    // Full screen, outside the dashboard frame, for a projector.
    path: "/app/present",
    title: "Presenter screen",
    summary: "The protocol's live totals in large type.",
    stage: 32,
  },
  {
    path: "/app/activity",
    title: "Activity",
    summary: "Transaction confirmations and reminders.",
    stage: 36,
    nav: { group: "Positions", label: "Activity", icon: Activity },
  },
  {
    path: "/app/settings",
    title: "Settings",
    summary: "Network status and local preferences.",
    stage: 36,
    nav: { group: "System", label: "Settings", icon: Settings },
  },
  {
    path: "/docs",
    title: "Protocol & developer docs",
    summary: "Architecture, contracts, manifest and independent exits.",
    stage: 37,
    nav: { group: "System", label: "Docs", icon: BookOpen },
  },
  { path: "*", title: "Page not found", summary: "Recovery.", stage: 23 },
];

export const NAV_GROUPS: readonly NavGroup[] = [
  "Markets",
  "Positions",
  "Insight",
  "System",
];

export const BRAND_ICONS = { Boxes, Gauge, Handshake };
