import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type ApiUtxos, apiGet } from "../../lib/api";
import {
  type Cip30Api,
  type DiscoveredWallet,
  discoverWallets,
  providerFor,
  WalletError,
  walletError,
  withTimeout,
} from "./cip30";
import {
  type Readiness,
  readiness,
  readSnapshot,
  type WalletSnapshot,
} from "./proof";

export type WalletState =
  | { status: "disconnected"; error?: WalletError }
  | { status: "connecting"; key: string }
  | {
      status: "connected";
      key: string;
      name: string;
      api: Cip30Api;
      snapshot: WalletSnapshot;
      readiness: Readiness;
      /** Increments on every account or network change; approvals carry it. */
      session: number;
    };

type WalletContextValue = {
  state: WalletState;
  wallets: DiscoveredWallet[];
  connect(key: string): Promise<void>;
  disconnect(): void;
  refresh(): Promise<void>;
};

const WalletContext = createContext<WalletContextValue | null>(null);
const POLL_MS = 4_000;

async function providerRefs(address: string) {
  try {
    const data = await apiGet<ApiUtxos>(
      `/api/v1/utxos/${encodeURIComponent(address)}`,
    );
    return {
      refs: new Set(data.utxos.map((u) => `${u.txHash}#${u.outputIndex}`)),
    };
  } catch {
    return null;
  }
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<WalletState>({ status: "disconnected" });
  const [wallets, setWallets] = useState<DiscoveredWallet[]>(() =>
    discoverWallets(),
  );
  const session = useRef(0);
  const current = useRef(state);
  current.current = state;

  // Extensions inject asynchronously; look again briefly after load.
  useEffect(() => {
    const timers = [300, 1000, 2500].map((ms) =>
      setTimeout(() => setWallets(discoverWallets()), ms),
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  const clearScope = useCallback(() => {
    // Balances, positions and approvals are wallet-scoped; drop them all.
    queryClient.removeQueries({ queryKey: ["wallet"] });
  }, [queryClient]);

  const load = useCallback(
    async (key: string, name: string, api: Cip30Api, bump: boolean) => {
      const snapshot = await readSnapshot(api);
      // Mainnet and non-test wallets are decided from wallet data alone. An
      // empty testnet wallet is still checked: Preprod outputs at its address
      // that it cannot see mean it is on another testnet.
      const decided =
        snapshot.networkId !== 0 ||
        !snapshot.changeAddress.startsWith("addr_test1");
      const proof = decided ? null : await providerRefs(snapshot.changeAddress);
      if (bump) session.current += 1;
      setState({
        status: "connected",
        key,
        name,
        api,
        snapshot,
        readiness: readiness(snapshot, proof),
        session: session.current,
      });
    },
    [],
  );

  const connect = useCallback(
    async (key: string) => {
      setState({ status: "connecting", key });
      try {
        const provider = providerFor(key);
        const api = await withTimeout(
          provider.enable(),
          120_000,
          "the connection request",
        ).catch((error) => {
          throw walletError(error, "enable");
        });
        clearScope();
        const name = wallets.find((w) => w.key === key)?.name ?? key;
        await load(key, name, api, true);
      } catch (error) {
        setState({
          status: "disconnected",
          error: walletError(error, "enable"),
        });
      }
    },
    [clearScope, load, wallets],
  );

  const disconnect = useCallback(() => {
    session.current += 1;
    clearScope();
    setState({ status: "disconnected" });
  }, [clearScope]);

  const refresh = useCallback(async () => {
    const now = current.current;
    if (now.status !== "connected") return;
    try {
      await load(now.key, now.name, now.api, false);
    } catch (error) {
      setState({ status: "disconnected", error: walletError(error, "read") });
    }
  }, [load]);

  // Detect account or network switches: CIP-30 has no standard event.
  useEffect(() => {
    if (state.status !== "connected") return;
    const { api, key, name } = state;
    const before = `${state.snapshot.networkId}:${state.snapshot.changeAddressHex}`;
    const timer = setInterval(async () => {
      try {
        const [networkId, change] = await withTimeout(
          Promise.all([api.getNetworkId(), api.getChangeAddress()]),
          10_000,
          "an account check",
        );
        if (`${networkId}:${String(change).toLowerCase()}` !== before) {
          clearScope();
          await load(key, name, api, true);
        } else if (state.readiness.state === "unverified") {
          // The Preprod lookup failed or is not settled yet: ask again, so a
          // provider blip does not leave the wallet unverified until reconnect.
          await load(key, name, api, false);
        }
      } catch (error) {
        const mapped = walletError(error, "read");
        if (mapped.code === "ACCOUNT_CHANGED" || mapped.code === "REFUSED") {
          session.current += 1;
          clearScope();
          setState({ status: "disconnected", error: mapped });
        }
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [state, clearScope, load]);

  const value = useMemo(
    () => ({ state, wallets, connect, disconnect, refresh }),
    [state, wallets, connect, disconnect, refresh],
  );
  return (
    <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
  );
}

export function useWallet() {
  const value = useContext(WalletContext);
  if (!value) throw new Error("WalletProvider is missing.");
  return value;
}

export { WalletError };
