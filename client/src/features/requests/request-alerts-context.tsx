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
import { useChainScope } from "../../lib/chain";
import type { Notification } from "../activity/notifications";
import { isDemo } from "../demo/demo-mode";
import { NATIVE_LANE } from "../market/model";
import { paymentKeyHash } from "../transactions/flow";
import { useWallet } from "../wallet/wallet-context";
import { requestsKey } from "./api";
import type { RequestsPage } from "./board";
import {
  type AlertState,
  alertStorageKey,
  emptyAlerts,
  findNewRequestMatches,
  MAX_ALERTS,
  matchesAlert,
  parseAlertState,
  type RequestAlert,
  type RequestMatch,
  recordRequestMatches,
  requestNotification,
} from "./request-alerts";

/*
 * Request alerts of the connected wallet (kept in this browser, per network
 * and address), checked against the open loan requests each time they
 * refresh. New matches become in-app notifications through the activity
 * inbox, under their own kind ("request"), separate from offer watches.
 */

type Criteria = Omit<RequestAlert, "id" | "createdAt">;

type Value = {
  /** A wallet is connected and the network is known. */
  ready: boolean;
  alerts: RequestAlert[];
  matches: RequestMatch[];
  notifications: Notification[];
  /** Open requests that match each alert now, by alert ID. */
  matching: Record<string, number>;
  /** The open requests were read at least once for the current alerts. */
  checked: boolean;
  /** The open requests could not be read (the query keeps retrying). */
  failed: boolean;
  add: (c: Criteria) => void;
  update: (id: string, c: Criteria) => void;
  remove: (id: string) => void;
};

const Context = createContext<Value | null>(null);

/** Requests read per refresh: the API's largest page. */
const LIMIT = "100";

/** An alert the demo account starts with, so a match shows at once. */
const demoAlert = (): RequestAlert => ({
  id: "demo",
  minPrincipal: "1000",
  maxPrincipal: null,
  maxTermDays: "60",
  minRatePct: "3",
  createdAt: 0,
});

function load(key: string | null): AlertState {
  if (!key) return emptyAlerts();
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null)
      return isDemo()
        ? { ...emptyAlerts(), alerts: [demoAlert()] }
        : emptyAlerts();
    return parseAlertState(JSON.parse(raw));
  } catch {
    return emptyAlerts();
  }
}

function save(key: string | null, state: AlertState) {
  if (!key) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Storage is optional; alerts then last for the session.
  }
}

/** Server filters that cover every alert (the exact rule runs here). */
function coverOf(alerts: RequestAlert[]) {
  if (alerts.length === 0) return null;
  const minPrincipal = alerts.reduce(
    (m, a) => (BigInt(a.minPrincipal) < m ? BigInt(a.minPrincipal) : m),
    BigInt(alerts[0]?.minPrincipal ?? "0"),
  );
  const maxDays = Math.max(1, ...alerts.map((a) => Number(a.maxTermDays)));
  return {
    minPrincipal: minPrincipal.toString(),
    maxTermDays: String(maxDays),
    limit: LIMIT,
  };
}

let counter = 0;
const newId = () =>
  `r${Date.now().toString(36)}${(counter++).toString(36)}`.slice(0, 40);

export function RequestAlertsProvider({ children }: { children: ReactNode }) {
  const scope = useChainScope();
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const viewer =
    wallet.status === "connected"
      ? paymentKeyHash(wallet.snapshot.changeAddressHex)
      : null;
  const key = scope && address ? alertStorageKey(scope.network, address) : null;
  const [store, setStore] = useState<{ key: string | null; state: AlertState }>(
    () => ({ key, state: load(key) }),
  );
  // Another wallet or network: its own alerts.
  const current = store.key === key ? store : { key, state: load(key) };
  if (store.key !== key) setStore(current);
  const state = current.state;

  const change = useCallback(
    (f: (s: AlertState) => AlertState) =>
      setStore((s) => {
        const next = f(s.state);
        if (next === s.state) return s;
        save(s.key, next);
        return { key: s.key, state: next };
      }),
    [],
  );

  const cover = coverOf(state.alerts);
  const requests = useQuery({
    queryKey:
      scope && cover
        ? [...requestsKey(scope), "alerts", cover]
        : ["chain", "pending", "request-alerts"],
    enabled: Boolean(scope && key && cover),
    queryFn: ({ signal }) =>
      apiGet<RequestsPage>(
        `/api/v1/requests?${new URLSearchParams(cover ?? {})}`,
        signal,
      ),
    refetchInterval: 30_000,
  });

  // Each refresh (and each change of the alerts): requests that match and
  // never notified before notify now.
  const items = requests.data?.items;
  const alerts = state.alerts;
  useEffect(() => {
    if (!items || !key) return;
    change((s) =>
      recordRequestMatches(
        s,
        findNewRequestMatches(items, alerts, s.seen, {
          viewer,
          nowMs: Date.now(),
        }),
        Date.now(),
      ),
    );
  }, [items, key, viewer, change, alerts]);

  const matching = useMemo(() => {
    const out: Record<string, number> = {};
    const now = Date.now();
    for (const a of state.alerts)
      out[a.id] = (items ?? []).filter((r) =>
        matchesAlert(r, a, { viewer, nowMs: now }),
      ).length;
    return out;
  }, [items, state.alerts, viewer]);

  const notifications = useMemo(
    () => state.matches.map((m) => requestNotification(m, NATIVE_LANE.ticker)),
    [state.matches],
  );

  const value: Value = {
    ready: Boolean(key),
    alerts: state.alerts,
    matches: state.matches,
    notifications,
    matching,
    checked: Boolean(items),
    failed: requests.isError && !items,
    add: (c) =>
      change((s) =>
        s.alerts.length >= MAX_ALERTS
          ? s
          : {
              ...s,
              alerts: [
                ...s.alerts,
                { ...c, id: newId(), createdAt: Date.now() },
              ],
            },
      ),
    update: (id, c) =>
      change((s) => ({
        ...s,
        alerts: s.alerts.map((a) => (a.id === id ? { ...a, ...c } : a)),
      })),
    remove: (id) =>
      change((s) => ({
        ...s,
        alerts: s.alerts.filter((a) => a.id !== id),
      })),
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useRequestAlerts(): Value {
  const v = useContext(Context);
  if (!v) throw new Error("useRequestAlerts needs RequestAlertsProvider.");
  return v;
}

/** Request-match notifications, or none outside the provider. */
export function useRequestNotifications(): Notification[] {
  return useContext(Context)?.notifications ?? [];
}
