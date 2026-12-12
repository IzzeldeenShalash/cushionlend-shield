import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { ConfigProvider } from "./app/config-context";
import { SCREENS } from "./app/routes";
import { DashboardShell } from "./components/dashboard-shell";
import { ErrorBoundary } from "./components/error-boundary";
import { Splash } from "./components/splash";
import { type ClientConfig, readClientConfig } from "./config";
import { ActivityProvider } from "./features/activity/activity-context";
import { demoFromUrl, isDemo } from "./features/demo/demo-mode";
import { DemoAutoConnect, DemoBanner } from "./features/demo/demo-ui";
import { OfferWatchProvider } from "./features/market/offer-watch-context";
import { RequestAlertsProvider } from "./features/requests/request-alerts-context";
import { WalletProvider } from "./features/wallet/wallet-context";
import { TranslationNotice } from "./i18n/picker";
import { ChainEventsProvider } from "./lib/chain-events";
import { AppMotion } from "./lib/motion";
import { applyMotion, captureInstallPrompt } from "./lib/preferences";
import { applyTheme } from "./lib/theme";
import ConfigError from "./routes/config-error";
import "./styles/index.css";

// Route-level code splitting (MCP §8.1).
const Landing = lazy(() => import("./routes/landing"));
// The public pages beside Home, in its frame (spec/DECISIONS.md).
const PUBLIC = {
  "/features": lazy(() => import("./routes/home/features-page")),
  "/documentation": lazy(() => import("./routes/home/documentation-page")),
  "/security": lazy(() => import("./routes/home/security-page")),
  "/protocol-status": lazy(() => import("./routes/home/protocol-status-page")),
  // Check any transaction: public, no wallet needed.
  "/check": lazy(() => import("./routes/home/check-page")),
  // Opt-in public leaderboard: public to read, signed to join or leave.
  "/leaderboard": lazy(() => import("./routes/home/leaderboard-page")),
  // A hypothetical revenue simulator and three use-case stories.
  "/business": lazy(() => import("./routes/home/business-page")),
  "/stories": lazy(() => import("./routes/home/stories-page")),
  // Proof of reserves and service status: public, read-only.
  "/reserves": lazy(() => import("./routes/home/reserves-page")),
  "/status": lazy(() => import("./routes/home/status-page")),
};
const Pending = lazy(() => import("./routes/pending"));
const NotFound = lazy(() => import("./routes/not-found"));
const Market = lazy(() => import("./features/market/market-page"));
const NewOffer = lazy(() => import("./features/market/new-offer-page"));
const Protection = lazy(() => import("./features/protection/protection-page"));
const Requests = lazy(() => import("./features/requests/requests-page"));
const Borrow = lazy(() => import("./features/borrow/borrow-page"));
const Portfolio = lazy(() => import("./features/portfolio/portfolio-page"));
const Report = lazy(() => import("./features/report/report-page"));
const Loan = lazy(() => import("./features/loans/loan-page"));
const Repay = lazy(() => import("./features/repayment/repay-page"));
const Refinance = lazy(() => import("./features/refinance/refinance-page"));
const Positions = lazy(() => import("./features/positions/positions-page"));
const AssignSession = lazy(() => import("./features/positions/session-page"));
const Explorer = lazy(() => import("./features/explorer/explorer-page"));
const Credit = lazy(() => import("./features/credit/credit-page"));
const Analytics = lazy(() => import("./features/analytics/analytics-page"));
const Risk = lazy(() => import("./features/risk/risk-page"));
const Visualizer = lazy(() => import("./features/visualizer/visualizer-page"));
const Activity = lazy(() => import("./features/activity/activity-page"));
const Notifications = lazy(
  () => import("./features/activity/notifications-page"),
);
const Digest = lazy(() => import("./features/push/digest-page"));
const Settings = lazy(() => import("./features/settings/settings-page"));
const Security = lazy(() => import("./features/security/security-page"));
const Dashboard = lazy(() => import("./features/dashboard/dashboard-page"));
const XRay = lazy(() => import("./features/xray/xray-page"));
const Docs = lazy(() => import("./features/docs/docs-page"));
const Contracts = lazy(() => import("./features/contracts/contracts-page"));
const Status = lazy(() => import("./features/status/status-page"));
// The guided demo tour loads only in demo mode, with the demo data.
const DemoTour = lazy(() => import("./features/demo/demo-tour"));
const Presenter = lazy(() => import("./features/analytics/presenter-page"));

/**
 * Screens with no design reference of their own, restyled in the designs'
 * frame and language (spec/DECISIONS.md).
 */
const RESTYLED: Record<string, React.ComponentType> = {
  "/app/borrow/:offerRef": Borrow,
  "/app/loans/:id": Loan,
  "/app/loans/:id/repay": Repay,
  "/app/loans/:id/refinance": Refinance,
  "/app/positions/:id": AssignSession,
  "/app/analytics": Analytics,
  "/app/explorer/:id": Visualizer,
  "/app/settings": Settings,
};

/** Screens built to the owner's designs (design/*-reference.png), in their own frame. */
const DESIGNED: Record<string, React.ComponentType> = {
  "/app": Dashboard,
  "/app/portfolio": Portfolio,
  // A print-ready Treasury Desk report of the wallet, in the same frame.
  "/app/report": Report,
  "/app/activity": Activity,
  // Added with the owner's design (spec/DECISIONS.md): the in-app inbox.
  "/app/notifications": Notifications,
  // The weekly digest the phone notification opens, in the same frame.
  "/app/digest": Digest,
  "/app/market/new": NewOffer,
  "/app/market": Market,
  "/app/protection": Protection,
  // The loan request board (spec/DECISIONS.md), in the same frame.
  "/app/requests": Requests,
  "/app/positions": Positions,
  "/app/risk": Risk,
  "/app/explorer": Explorer,
  // Added with the owner's design (spec/DECISIONS.md): Transaction X-Ray.
  "/app/xray": XRay,
  "/app/security": Security,
  "/app/credit/:address": Credit,
  "/docs": Docs,
  // Added with the owner's design (spec/DECISIONS.md): Smart Contracts.
  "/app/contracts": Contracts,
  // Added with the owner's design (spec/DECISIONS.md): Protocol Status.
  "/app/status": Status,
};

/** Listed screens shown full screen, outside the dashboard frame. */
const FRAMELESS: Record<string, React.ComponentType> = {
  // The presenter screen: live protocol totals for a projector.
  "/app/present": Presenter,
};

function buildRouter() {
  const screens = { ...DESIGNED, ...RESTYLED };
  // Any listed screen without a component yet shows its pending page.
  const pending = SCREENS.filter(
    (screen) =>
      screen.path !== "/" &&
      screen.path !== "*" &&
      !(screen.path in screens) &&
      !(screen.path in FRAMELESS),
  );
  return createBrowserRouter([
    {
      path: "/",
      element: (
        <Suspense fallback={null}>
          <Landing />
        </Suspense>
      ),
    },
    ...Object.entries({ ...PUBLIC, ...FRAMELESS }).map(([path, Page]) => ({
      path,
      element: (
        <Suspense fallback={null}>
          <Page />
        </Suspense>
      ),
    })),
    {
      element: <DashboardShell />,
      children: [
        ...Object.entries(screens).map(([path, Screen]) => ({
          path,
          element: (
            <Suspense fallback={null}>
              <Screen />
            </Suspense>
          ),
        })),
        ...pending.map((screen) => ({
          path: screen.path,
          element: <Pending screen={screen} />,
        })),
        {
          path: "*",
          element: (
            <Suspense fallback={null}>
              <NotFound />
            </Suspense>
          ),
        },
      ],
    },
  ]);
}

let config: ClientConfig | undefined;
let configError = "";
try {
  config = readClientConfig(import.meta.env);
} catch (error) {
  configError =
    error instanceof Error ? error.message : "Invalid client configuration.";
}

applyMotion();
applyTheme();
captureInstallPrompt();
// Installable shell (MCP F25): the service worker caches static files only.
if (import.meta.env.PROD && "serviceWorker" in navigator)
  void import("virtual:pwa-register").then(({ registerSW }) =>
    registerSW({ immediate: true }),
  );

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element.");
const container = root;

// Demo mode (a showcase account with made-up data) is chosen in the app or
// with ?demo=1; its data layer loads only when it is on.
demoFromUrl();
const demo = isDemo();
if (demo)
  void import("./features/demo/install")
    .then(({ installDemo }) => installDemo())
    .finally(start);
else start();

function start() {
  const router = buildRouter();
  createRoot(container).render(
    <StrictMode>
      <AppMotion>
        <ErrorBoundary>
          {config ? (
            <ConfigProvider config={config}>
              <QueryClientProvider client={new QueryClient()}>
                <WalletProvider>
                  {demo ? <DemoAutoConnect /> : null}
                  <ChainEventsProvider>
                    <OfferWatchProvider>
                      <RequestAlertsProvider>
                        <ActivityProvider>
                          <Splash />
                          <TranslationNotice />
                          <RouterProvider router={router} />
                          {demo ? <DemoBanner /> : null}
                          {demo ? (
                            <Suspense fallback={null}>
                              <DemoTour router={router} />
                            </Suspense>
                          ) : null}
                        </ActivityProvider>
                      </RequestAlertsProvider>
                    </OfferWatchProvider>
                  </ChainEventsProvider>
                </WalletProvider>
              </QueryClientProvider>
            </ConfigProvider>
          ) : (
            <ConfigError message={configError} />
          )}
        </ErrorBoundary>
      </AppMotion>
    </StrictMode>,
  );
}
