import { useQueries } from "@tanstack/react-query";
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
import { type TransitionNotice, useChainNotices } from "../../lib/chain-events";
import { chainKeys } from "../../query-keys";
import { useCredit } from "../analytics/model";
import {
  type LoanDetail,
  type LoanView,
  useChainNow,
  useLoanPositions,
} from "../loans/model";
import { useOfferNotifications } from "../market/offer-watch-context";
import { useRequestNotifications } from "../requests/request-alerts-context";
import { useWallet } from "../wallet/wallet-context";
import {
  type ActivityLoan,
  buildNotifications,
  loadAlerts,
  loadMarks,
  loadReminders,
  loadWatch,
  type Marks,
  mergeNotifications,
  type Notification,
  type ProtectedLoan,
  type Role,
  reserveReturned,
  saveAlerts,
  saveMarks,
  saveReminders,
  saveWatch,
} from "./model";

/** Agreements followed at most, newest first, to bound index reads. */
const MAX_FOLLOWED = 20;
/** Protected agreements read for returned-reserve alerts, at most. */
const MAX_PROTECTED = 12;

type Value = {
  /** Agreement notifications (confirmed steps and reminders). */
  notifications: Notification[];
  /** Everything in the inbox: agreement notifications and offer matches. */
  inbox: Notification[];
  unread: number;
  isRead: (id: string) => boolean;
  markRead: (id: string) => void;
  markAllRead: () => void;
  dismiss: (id: string) => void;
  dismissed: number;
  restoreDismissed: () => void;
  watched: string[];
  watch: (loanId: string) => void;
  unwatch: (loanId: string) => void;
  reminders: boolean;
  setReminders: (on: boolean) => void;
  /**
   * Add a price alert the user's own assumption triggered. An alert with
   * the same ID is kept as it is (with its read mark); a new one replaces
   * the earlier alert for the same agreement and role.
   */
  raiseAlert: (n: Notification) => void;
  followed: number;
  connected: boolean;
  loading: boolean;
  rollbackPending: boolean;
};

const Context = createContext<Value | null>(null);

type LiveEntry = ActivityLoan["transitions"][number] & { loanId: string };

const detailOf = (t: { flows?: Record<string, string> }) =>
  t.flows?.updateAction ?? t.flows?.closeAction ?? null;

export function ActivityProvider({ children }: { children: ReactNode }) {
  const scope = useChainScope();
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const positions = useLoanPositions(address);
  const now = useChainNow();
  const [marks, setMarks] = useState<Marks>(loadMarks);
  const [watched, setWatched] = useState<string[]>(loadWatch);
  const [reminders, setRemindersState] = useState(loadReminders);
  const [alerts, setAlerts] = useState<Notification[]>(loadAlerts);
  const [live, setLive] = useState<LiveEntry[]>([]);
  const [rollback, setRollback] = useState<{
    toHeight: number;
    at: number;
  } | null>(null);

  // Agreements this wallet protects, kept after they close (positions list
  // only active ones), so a repayment that returns the reserve is seen.
  const credit = useCredit(address ?? undefined);
  const [protectedSeen, setProtectedSeen] = useState<string[]>([]);
  const protectingIds = (positions.data?.protecting ?? [])
    .map((l) => l.loanId)
    .join(",");
  useEffect(() => {
    if (!protectingIds) return;
    setProtectedSeen((prev) => {
      const next = [...new Set([...protectingIds.split(","), ...prev])];
      return next.length === prev.length ? prev : next.slice(0, MAX_PROTECTED);
    });
  }, [protectingIds]);
  const protectedIds = useMemo(() => {
    if (!address) return [];
    const repaid = (credit.data?.protector.loans ?? [])
      .filter((l) => l.outcome === "repaid" || l.partialRepayments > 0)
      .map((l) => l.loanId);
    return [...new Set([...protectedSeen, ...repaid])].slice(0, MAX_PROTECTED);
  }, [address, credit.data, protectedSeen]);

  // Party roles first (borrower, lender, protector), then watched IDs.
  const roles = useMemo(() => {
    const m = new Map<string, { role: Role; slot: number; active: boolean }>();
    const put = (list: LoanView[] | undefined, role: Role) => {
      for (const l of list ?? [])
        if (!m.has(l.loanId))
          m.set(l.loanId, {
            role,
            slot: Number(l.confirmedSlot),
            active: l.status === "active",
          });
    };
    put(positions.data?.borrowing, "borrower");
    put(positions.data?.lending, "lender");
    put(positions.data?.protecting, "protector");
    const party = [...m.entries()]
      .sort(
        ([, a], [, b]) =>
          Number(b.active) - Number(a.active) || b.slot - a.slot,
      )
      .slice(0, MAX_FOLLOWED);
    const out = new Map(party.map(([id, v]) => [id, v.role]));
    for (const id of watched)
      if (!out.has(id) && out.size < MAX_FOLLOWED + watched.length)
        out.set(id, "watching");
    return out;
  }, [positions.data, watched]);

  const ids = [...roles.keys()];
  const details = useQueries({
    queries: ids.map((id) => ({
      queryKey: scope ? chainKeys.loan(scope, id) : ["chain", "pending", id],
      enabled: Boolean(scope),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiGet<LoanDetail>(`/api/v1/loans/${encodeURIComponent(id)}`, signal),
      refetchInterval: 15_000,
    })),
  });

  // The same agreement queries as above: one read per agreement.
  const protectedDetails = useQueries({
    queries: protectedIds.map((id) => ({
      queryKey: scope ? chainKeys.loan(scope, id) : ["chain", "pending", id],
      enabled: Boolean(scope),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiGet<LoanDetail>(`/api/v1/loans/${encodeURIComponent(id)}`, signal),
      refetchInterval: 15_000,
    })),
  });

  useChainNotices((n) => {
    if (n.event === "transition") {
      const t = n.data as TransitionNotice;
      const loanId = t.loanId;
      if (loanId && roles.has(loanId))
        setLive((prev) =>
          prev.some((x) => x.eventId === t.eventId)
            ? prev
            : [
                ...prev.slice(-99),
                {
                  eventId: t.eventId,
                  action: t.action,
                  txHash: t.txHash,
                  blockHeight: t.blockHeight,
                  slot: t.slot,
                  newVersion: t.newVersion,
                  detail: detailOf(t),
                  loanId,
                },
              ],
        );
    } else if (n.event === "rollback") {
      setRollback({ toHeight: n.data.toHeight, at: Date.now() });
    } else if (n.event === "resync") {
      setLive([]);
    }
  });

  // Once every followed agreement has been re-read after a rollback, the
  // index is authoritative again: live entries above the point are dropped
  // and re-confirmed transactions appear at their new blocks.
  const updatedAt = details.map((d) => d.dataUpdatedAt);
  useEffect(() => {
    if (!rollback) return;
    if (updatedAt.length > 0 && updatedAt.every((t) => t > rollback.at)) {
      setLive((prev) => prev.filter((x) => x.blockHeight <= rollback.toHeight));
      setRollback(null);
    }
  }, [rollback, updatedAt]);

  const loans: ActivityLoan[] = details.flatMap((d, i) => {
    const id = ids[i] as string;
    const role = roles.get(id);
    if (!d.data || !role) return [];
    return [
      {
        loanId: id,
        role,
        status: d.data.loan.status,
        maturityMs: d.data.loan.maturityMs,
        transitions: d.data.transitions.map((t) => ({
          eventId: t.eventId,
          action: t.action,
          txHash: t.txHash,
          blockHeight: t.blockHeight,
          slot: t.slot,
          newVersion: t.newVersion,
          detail: detailOf(t),
        })),
      },
    ];
  });

  const protectedLoans: ProtectedLoan[] = protectedDetails.flatMap((d) =>
    d.data
      ? [
          {
            ...d.data.loan,
            transitions: d.data.transitions,
          },
        ]
      : [],
  );
  const key = positions.data?.paymentKeyHash ?? credit.data?.paymentKeyHash;
  const all = mergeNotifications(
    buildNotifications(
      loans,
      now.data !== undefined ? Number(now.data) : null,
      rollback,
      live,
      Object.fromEntries(live.map((x) => [x.eventId, x.loanId])),
      reminders,
    ),
    [...alerts, ...(key ? reserveReturned(key, protectedLoans, rollback) : [])],
  );
  const offerMatches = useOfferNotifications();
  const requestMatches = useRequestNotifications();
  const dismissedSet = new Set(marks.dismissed);
  const readSet = new Set(marks.read);
  const notifications = all.filter((n) => !dismissedSet.has(n.id));
  const inbox = [
    ...notifications,
    ...offerMatches.filter((n) => !dismissedSet.has(n.id)),
    ...requestMatches.filter((n) => !dismissedSet.has(n.id)),
  ].sort((a, b) => (b.atMs ?? 0) - (a.atMs ?? 0));

  const raiseAlert = useCallback((n: Notification) => {
    setAlerts((prev) => {
      if (prev.some((x) => x.id === n.id)) return prev;
      const next = [
        ...prev.filter((x) => !(x.loanId === n.loanId && x.role === n.role)),
        n,
      ];
      saveAlerts(next);
      return next;
    });
  }, []);

  const update = useCallback((f: (m: Marks) => Marks) => {
    setMarks((m) => {
      const next = f(m);
      saveMarks(next);
      return next;
    });
  }, []);

  const value: Value = {
    notifications,
    inbox,
    unread: inbox.filter((n) => !readSet.has(n.id)).length,
    isRead: (id) => readSet.has(id),
    markRead: (id) =>
      update((m) =>
        m.read.includes(id) ? m : { ...m, read: [...m.read, id] },
      ),
    markAllRead: () =>
      update((m) => ({
        ...m,
        read: [...new Set([...m.read, ...inbox.map((n) => n.id)])],
      })),
    dismiss: (id) =>
      update((m) => ({
        read: m.read.includes(id) ? m.read : [...m.read, id],
        dismissed: m.dismissed.includes(id)
          ? m.dismissed
          : [...m.dismissed, id],
      })),
    dismissed:
      all.length + offerMatches.length + requestMatches.length - inbox.length,
    restoreDismissed: () => update((m) => ({ ...m, dismissed: [] })),
    watched,
    watch: (loanId) =>
      setWatched((w) => {
        const next = [...new Set([loanId, ...w])];
        saveWatch(next);
        return next;
      }),
    unwatch: (loanId) =>
      setWatched((w) => {
        const next = w.filter((x) => x !== loanId);
        saveWatch(next);
        return next;
      }),
    reminders,
    setReminders: (on) => {
      saveReminders(on);
      setRemindersState(on);
    },
    raiseAlert,
    followed: ids.length,
    connected: Boolean(address),
    loading:
      (Boolean(address) && positions.isPending) ||
      details.some((d) => d.isPending),
    rollbackPending: rollback !== null,
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useActivity(): Value {
  const v = useContext(Context);
  if (!v) throw new Error("useActivity needs ActivityProvider.");
  return v;
}
