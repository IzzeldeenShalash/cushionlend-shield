import * as Dialog from "@radix-ui/react-dialog";
import { Menu, ShieldHalf, X } from "lucide-react";
import { Suspense, useState } from "react";
import { NavLink, Outlet } from "react-router";
import { NAV_GROUPS, SCREENS } from "../app/routes";
import { useActivity } from "../features/activity/activity-context";
import { WalletPanel } from "../features/wallet/wallet-panel";
import { useOnline } from "../lib/chain-events";
import { cn } from "../lib/cn";
import {
  NetworkBadge,
  NetworkInfoAlert,
  ProviderHealth,
  WrongNetworkBanner,
} from "./status";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/primitives";

function Brand() {
  return (
    <NavLink to="/" className="flex min-h-11 items-center gap-2 font-semibold">
      <ShieldHalf aria-hidden="true" className="size-6 text-accent" />
      <span>CushionLend Shield</span>
    </NavLink>
  );
}

/** Unread notifications next to the Activity link (text, not color alone). */
function UnreadCount() {
  const { unread } = useActivity();
  if (unread === 0) return null;
  return (
    <span
      className="ml-auto rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-white"
      data-testid="nav-unread"
    >
      {unread}
      <span className="sr-only"> unread</span>
    </span>
  );
}

/** Stated whenever the browser is offline; the shell itself still works. */
function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div
      role="status"
      data-testid="offline-banner"
      className="border-b border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning"
    >
      <strong className="font-semibold">You are offline.</strong> Chain data on
      screen may be out of date, and nothing can be built, signed or submitted
      until you reconnect.
    </div>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <>
      {NAV_GROUPS.map((group) => (
        <div key={group} className="flex flex-col gap-1">
          <h2 className="px-3 pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
            {group}
          </h2>
          <ul className="flex flex-col gap-0.5">
            {SCREENS.filter((screen) => screen.nav?.group === group).map(
              ({ path, nav }) =>
                nav && (
                  <li key={path}>
                    <NavLink
                      to={path}
                      end={path === "/app"}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          "flex min-h-11 items-center gap-3 rounded-[var(--radius-control)] px-3 text-sm text-ink hover:bg-accent-soft",
                          isActive &&
                            "bg-accent-soft font-semibold text-accent-strong",
                        )
                      }
                    >
                      <nav.icon aria-hidden="true" className="size-4" />
                      {nav.label}
                      {path === "/app/activity" ? <UnreadCount /> : null}
                    </NavLink>
                  </li>
                ),
            )}
          </ul>
        </div>
      ))}
    </>
  );
}

function MobileNav() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          aria-label="Open navigation"
        >
          <Menu aria-hidden="true" className="size-5" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
        <Dialog.Content className="fixed inset-y-0 left-0 z-50 flex w-80 max-w-[85vw] flex-col overflow-y-auto bg-surface p-4 shadow-xl">
          <div className="flex items-center justify-between">
            <Dialog.Title asChild>
              <span className="font-semibold">Navigation</span>
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close navigation">
                <X aria-hidden="true" className="size-5" />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Main sections of the application.
          </Dialog.Description>
          <nav aria-label="Main">
            <NavLinks onNavigate={() => setOpen(false)} />
          </nav>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function RouteFallback() {
  return (
    <div role="status" className="flex flex-col gap-4">
      <span className="sr-only">Loading screen</span>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

/** Responsive application frame: header, side nav (desktop), sheet nav (mobile). */
export function AppShell() {
  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-surface px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <header className="glass sticky top-0 z-30 border-x-0 border-t-0">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2">
          <MobileNav />
          <Brand />
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <NetworkBadge />
            <ProviderHealth />
            <WalletPanel />
          </div>
        </div>
        <WrongNetworkBanner />
        <OfflineBanner />
      </header>
      <div className="mx-auto grid max-w-7xl gap-8 px-4 lg:grid-cols-[16rem_1fr]">
        <nav aria-label="Main" className="hidden py-6 lg:block">
          <NavLinks />
        </nav>
        <main
          id="main"
          tabIndex={-1}
          className="min-w-0 py-8 focus:outline-none"
        >
          <NetworkInfoAlert />
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <footer className="border-t border-line">
        <p className="mx-auto max-w-7xl px-4 py-6 text-xs text-ink-muted">
          Testnet software. Assets on Preprod have no monetary value. The ledger
          and validators decide every outcome; this interface never holds keys.
        </p>
      </footer>
    </div>
  );
}
