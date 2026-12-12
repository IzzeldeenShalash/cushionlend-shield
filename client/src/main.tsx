import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ComponentType, lazy, StrictMode, Suspense } from "react";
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

/** Every screen's code, fetched ahead once the app is idle (preloadScreens). */
const screenLoaders: (() => Promise<unknown>)[] = [];
/**
 * A lazily loaded screen that is also preloaded, so a click never waits.
 * Once its code has arrived, lazy() is handed it at once (a thenable that
 * answers synchronously), so the screen renders without suspending: a
 * suspended screen is held back by React for up to 300 ms, which showed as
 * a blank moment between screens.
 */
// biome-ignore lint/suspicious/noExplicitAny: React.lazy's own component bound
function screen<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
) {
  let loaded: { default: T } | null = null;
  const fetchCode = () =>
    load().then((module) => {
      loaded = module;
      return module;
    });
  screenLoaders.push(fetchCode);
  return lazy(() => {
    const ready = loaded;
    if (!ready) return fetchCode();
    // biome-ignore lint/suspicious/noThenProperty: a thenable that answers at once is how lazy() skips suspending
    const now = { then: (ok: (m: { default: T }) => void) => ok(ready) };
    return now as unknown as Promise<{ default: T }>;
  });
}

/**
 * Fetches the other screens' code, three at a time, while the browser is
 * idle, so moving between screens never waits on a download.
 */
function preloadScreens() {
  const idle = (next: () => void) => {
    if (typeof window.requestIdleCallback === "function")
      window.requestIdleCallback(next, { timeout: 4000 });
    else window.setTimeout(next, 300);
  };
  const queue = [...screenLoaders];
  const step = () => {
    const load = queue.shift();
    if (!load) return;
    load().then(
      () => idle(step),
      () => idle(step),
    );
  };
  // Shortly after the first screen, three downloads at a time.
  window.setTimeout(() => {
    for (let lane = 0; lane < 3; lane++) idle(step);
  }, 800);
}

// Route-level code splitting (MCP §8.1).
const Landing = screen(() => import("./routes/landing"));
// The public pages beside Home, in its frame (spec/DECISIONS.md).
const PUBLIC = {
  "/features": screen(() => import("./routes/home/features-page")),
  "/documentation": screen(() => import("./routes/home/documentation-page")),
  "/security": screen(() => import("./routes/home/security-page")),
  "/protocol-status": screen(
    () => import("./routes/home/protocol-status-page"),
  ),
  // Check any transaction: public, no wallet needed.
  "/check": screen(() => import("./routes/home/check-page")),
  // Opt-in public leaderboard: public to read, signed to join or leave.
  "/leaderboard": screen(() => import("./routes/home/leaderboard-page")),
  // A hypothetical revenue simulator and three use-case stories.
  "/business": screen(() => import("./routes/home/business-page")),
  "/stories": screen(() => import("./routes/home/stories-page")),
  // Proof of reserves and service status: public, read-only.
  "/reserves": screen(() => import("./routes/home/reserves-page")),
  "/status": screen(() => import("./routes/home/status-page")),
};
const Pending = screen(() => import("./routes/pending"));
const NotFound = screen(() => import("./routes/not-found"));
const Market = screen(() => import("./features/market/market-page"));
const NewOffer = screen(() => import("./features/market/new-offer-page"));
const Protection = screen(
  () => import("./features/protection/protection-page"),
);
const Requests = screen(() => import("./features/requests/requests-page"));
const Borrow = screen(() => import("./features/borrow/borrow-page"));
const Portfolio = screen(() => import("./features/portfolio/portfolio-page"));
const Report = screen(() => import("./features/report/report-page"));
const Loan = screen(() => import("./features/loans/loan-page"));
const Repay = screen(() => import("./features/repayment/repay-page"));
const Refinance = screen(() => import("./features/refinance/refinance-page"));
const Positions = screen(() => import("./features/positions/positions-page"));
const AssignSession = screen(() => import("./features/positions/session-page"));
const Explorer = screen(() => import("./features/explorer/explorer-page"));
const Credit = screen(() => import("./features/credit/credit-page"));
const Analytics = screen(() => import("./features/analytics/analytics-page"));
const Risk = screen(() => import("./features/risk/risk-page"));
const Visualizer = screen(
  () => import("./features/visualizer/visualizer-page"),
);
const Activity = screen(() => import("./features/activity/activity-page"));
const Notifications = screen(
  () => import("./features/activity/notifications-page"),
);
const Digest = screen(() => import("./features/push/digest-page"));
const Settings = screen(() => import("./features/settings/settings-page"));
const Security = screen(() => import("./features/security/security-page"));
const Dashboard = screen(() => import("./features/dashboard/dashboard-page"));
const XRay = screen(() => import("./features/xray/xray-page"));
const Docs = screen(() => import("./features/docs/docs-page"));
const Contracts = screen(() => import("./features/contracts/contracts-page"));
const Status = screen(() => import("./features/status/status-page"));
// The guided demo tour loads only in demo mode, with the demo data.
const DemoTour = screen(() => import("./features/demo/demo-tour"));
const Presenter = screen(() => import("./features/analytics/presenter-page"));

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
  preloadScreens();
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
