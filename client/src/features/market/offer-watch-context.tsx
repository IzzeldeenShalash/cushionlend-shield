import { useQuery } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { apiGet } from "../../lib/api";
import { type Freshness, useChainScope } from "../../lib/chain";
import { chainKeys } from "../../query-keys";
import type { Notification } from "../activity/notifications";
import { isDemo } from "../demo/demo-mode";
import { useChainNow } from "../loans/model";
import { paymentKeyHash } from "../transactions/flow";
import { useWallet } from "../wallet/wallet-context";
import { NATIVE_LANE, type OfferView } from "./model";
import {
  alertNotification,
  emptyState,
  findNewMatches,
  MAX_WATCHES,
  matchesWatch,
  type OfferAlert,
  parseState,
  recordMatches,
  storageKey,
  type Watch,
  type WatchState,
} from "./offer-watch";

/*
 * Offer watches of the connected wallet (kept in this browser, per network
 * and address), checked against the open offers each time they refresh.
 * New matches become in-app notifications through the activity inbox.
 */

type Criteria = Omit<Watch, "id" | "createdAt">;

type Value = {
  /** A wallet is connected and the network is known. */
  ready: boolean;
  watches: Watch[];
  alerts: OfferAlert[];
  notifications: Notification[];
  /** Open offers that match each watch now, by watch ID. */
  matching: Record<string, number>;
  /** The open offers were read at least once for the current watches. */
  checked: boolean;
  /** The open offers could not be read (the query keeps retrying). */
  failed: boolean;
  add: (c: Criteria) => void;
  update: (id: string, c: Criteria) => void;
  remove: (id: string) => void;
};

const Context = createContext<Value | null>(null);

/** Offers read per refresh: the API's largest page. */
const LIMIT = "100";
const DAY_MS = 86_400_000n;

/** A watch the demo account starts with, so a match shows at once. */
const demoWatch = (): Watch => ({
  id: "demo",
  asset: NATIVE_LANE.principalUnit,
  minPrincipal: "2000",
  maxRatePct: "5",
  maxTermDays: "30",
  minProtection: null,
  createdAt: 0,
});

function load(key: string | null): WatchState {
  if (!key) return emptyState();
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null)
      return isDemo()
        ? { ...emptyState(), watches: [demoWatch()] }
        : emptyState();
    return parseState(JSON.parse(raw));
  } catch {
    return emptyState();
  }
}

function save(key: string | null, state: WatchState) {
  if (!key) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Storage is optional; watches then last for the session.
  }
}

/** Server filters that cover every watch (the exact rule runs here). */
function coverOf(watches: Watch[]) {
  if (watches.length === 0) return null;
  const assets = new Set(watches.map((w) => w.asset));
  const minPrincipal = watches.reduce(
    (m, w) => (BigInt(w.minPrincipal) < m ? BigInt(w.minPrincipal) : m),
    BigInt(watches[0]?.minPrincipal ?? "0"),
  );
  const maxDays = watches.reduce(
    (m, w) => (BigInt(w.maxTermDays) > m ? BigInt(w.maxTermDays) : m),
    0n,
  );
  return {
    ...(assets.size === 1 ? { asset: [...assets][0] as string } : {}),
    minPrincipal: minPrincipal.toString(),
    maxDurationMs: (maxDays * DAY_MS).toString(),
    limit: LIMIT,
  };
}

let counter = 0;
const newId = () =>
  `w${Date.now().toString(36)}${(counter++).toString(36)}`.slice(0, 40);

export function OfferWatchProvider({ children }: { children: ReactNode }) {
  const scope = useChainScope();
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const viewer =
    wallet.status === "connected"
      ? paymentKeyHash(wallet.snapshot.changeAddressHex)
      : null;
  const key = scope && address ? storageKey(scope.network, address) : null;
  const [store, setStore] = useState<{ key: string | null; state: WatchState }>(
    () => ({ key, state: load(key) }),
  );
  // Another wallet or network: its own watches.
  const current = store.key === key ? store : { key, state: load(key) };
  if (store.key !== key) setStore(current);
  const state = current.state;

  const change = useCallback(
    (f: (s: WatchState) => WatchState) =>
      setStore((s) => {
        const next = f(s.state);
        if (next === s.state) return s;
        save(s.key, next);
        return { key: s.key, state: next };
      }),
    [],
  );

  const cover = coverOf(state.watches);
  const offers = useQuery({
    queryKey:
      scope && cover
        ? [...chainKeys.all(scope), "offer-watch", cover]
        : ["chain", "pending", "offer-watch"],
    enabled: Boolean(scope && key && cover),
    queryFn: ({ signal }) =>
      apiGet<{ items: OfferView[]; freshness: Freshness }>(
        `/api/v1/offers?${new URLSearchParams(cover ?? {})}`,
        signal,
      ),
    // The market's own refresh interval.
    refetchInterval: 30_000,
  });
  const now = useChainNow();
  const nowMs = now.data !== undefined ? Number(now.data) : null;

  // Each refresh (and each change of the watches): offers that match and
  // never notified before notify now.
  const items = offers.data?.items;
  const watches = state.watches;
  useEffect(() => {
    if (!items || !key) return;
    const at = nowMs ?? Date.now();
    // Seen offers come from the latest state, so nothing notifies twice.
    change((s) =>
      recordMatches(
        s,
        findNewMatches(items, watches, s.seen, { viewer, nowMs: at }),
        Date.now(),
      ),
    );
  }, [items, key, nowMs, viewer, change, watches]);

  const matching = useMemo(() => {
    const out: Record<string, number> = {};
    const at = nowMs ?? Date.now();
    for (const w of state.watches)
      out[w.id] = (items ?? []).filter((o) =>
        matchesWatch(o, w, { viewer, nowMs: at }),
      ).length;
    return out;
  }, [items, state.watches, viewer, nowMs]);

  const notifications = useMemo(
    () => state.alerts.map((a) => alertNotification(a, NATIVE_LANE.ticker)),
    [state.alerts],
  );

  const value: Value = {
    ready: Boolean(key),
    watches: state.watches,
    alerts: state.alerts,
    notifications,
    matching,
    checked: Boolean(items),
    failed: offers.isError && !items,
    add: (c) =>
      change((s) =>
        s.watches.length >= MAX_WATCHES
          ? s
          : {
              ...s,
              watches: [
                ...s.watches,
                { ...c, id: newId(), createdAt: Date.now() },
              ],
            },
      ),
    update: (id, c) =>
      change((s) => ({
        ...s,
        watches: s.watches.map((w) => (w.id === id ? { ...w, ...c } : w)),
      })),
    remove: (id) =>
      change((s) => ({
        ...s,
        watches: s.watches.filter((w) => w.id !== id),
      })),
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useOfferWatch(): Value {
  const v = useContext(Context);
  if (!v) throw new Error("useOfferWatch needs OfferWatchProvider.");
  return v;
}

/** Offer-match notifications, or none outside the provider. */
export function useOfferNotifications(): Notification[] {
  return useContext(Context)?.notifications ?? [];
}
