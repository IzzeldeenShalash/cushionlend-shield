import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { chainKeys, networkKey } from "../query-keys";
import { useChainScope } from "./chain";

/**
 * One server-sent event stream for the whole app (index notices, not chain
 * consensus). Chain queries are invalidated on a transition, rollback or
 * resync; listeners (activity) get every notice. The browser reconnects by
 * itself with Last-Event-ID; queries also refetch on their own interval,
 * which is the fallback when streaming is unavailable.
 */
export type StreamStatus =
  | "idle"
  | "connecting"
  | "live"
  | "reconnecting"
  | "unsupported";

export type ChainNotice =
  | { event: "transition"; data: TransitionNotice }
  | { event: "rollback"; data: { toHeight: number; toHash: string } }
  | { event: "resync"; data: { reason?: string } }
  | { event: "status"; data: { height: number; hash: string } };

export type TransitionNotice = {
  eventId: string;
  action: string;
  kind: string;
  loanId: string | null;
  txHash: string;
  blockHeight: number;
  blockHash: string;
  slot: string;
  newVersion: string | null;
  flows: Record<string, string>;
};

type Listener = (notice: ChainNotice) => void;
type Value = {
  status: StreamStatus;
  lastNoticeAt: number | null;
  subscribe: (listener: Listener) => () => void;
};

const Context = createContext<Value>({
  status: "idle",
  lastNoticeAt: null,
  subscribe: () => () => undefined,
});

export function ChainEventsProvider({ children }: { children: ReactNode }) {
  const scope = useChainScope();
  const queryClient = useQueryClient();
  const listeners = useRef(new Set<Listener>());
  const [status, setStatus] = useState<StreamStatus>("idle");
  const [lastNoticeAt, setLastNoticeAt] = useState<number | null>(null);
  const network = scope?.network;
  const deploymentId = scope?.deploymentId;

  useEffect(() => {
    if (!network || !deploymentId) return;
    if (typeof EventSource === "undefined") {
      setStatus("unsupported");
      return;
    }
    const key = chainKeys.all({ network, deploymentId });
    const source = new EventSource("/api/v1/events");
    setStatus("connecting");
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: networkKey(network) });
    };
    const handle = (event: ChainNotice["event"]) => (e: MessageEvent) => {
      let data: unknown;
      try {
        data = JSON.parse(String(e.data));
      } catch {
        return;
      }
      setLastNoticeAt(Date.now());
      if (event !== "status") refresh();
      for (const l of listeners.current)
        l({ event, data } as unknown as ChainNotice);
    };
    source.onopen = () => setStatus("live");
    // EventSource retries by itself (with Last-Event-ID); CLOSED means the
    // server refused the stream, and interval refetches carry on.
    source.onerror = () =>
      setStatus(
        source.readyState === EventSource.CLOSED
          ? "unsupported"
          : "reconnecting",
      );
    const events = ["transition", "rollback", "resync", "status"] as const;
    const handlers = events.map((name) => [name, handle(name)] as const);
    for (const [name, h] of handlers) source.addEventListener(name, h);
    return () => {
      for (const [name, h] of handlers) source.removeEventListener(name, h);
      source.close();
      setStatus("idle");
    };
  }, [queryClient, network, deploymentId]);

  const value = useRef<Value["subscribe"]>((listener) => {
    listeners.current.add(listener);
    return () => listeners.current.delete(listener);
  }).current;

  return (
    <Context.Provider value={{ status, lastNoticeAt, subscribe: value }}>
      {children}
    </Context.Provider>
  );
}

export function useStreamStatus() {
  const { status, lastNoticeAt } = useContext(Context);
  return { status, lastNoticeAt };
}

/** Calls `listener` for every notice while mounted. */
export function useChainNotices(listener: Listener) {
  const { subscribe } = useContext(Context);
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(() => subscribe((n) => latest.current(n)), [subscribe]);
}

/** Browser connectivity (navigator.onLine and its events). */
export function useOnline() {
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}
