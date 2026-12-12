import {
  Download,
  LogOut,
  Network as NetworkIcon,
  Radio,
  Server,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Wallet,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useClientConfig } from "../../app/config-context";
import { useHealth } from "../../app/health";
import art from "../../assets/dashboard/wallet-hero.webp";
import {
  Figure,
  GlassPanel,
  PanelHead,
  ScreenHeader,
  ScreenTop,
} from "../../components/screen";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/primitives";
import { useNetworkInfo } from "../../lib/chain";
import { useOnline, useStreamStatus } from "../../lib/chain-events";
import {
  clearLocalData,
  installAvailable,
  LOCAL_KEYS,
  loadMotion,
  type MotionPref,
  onInstallChange,
  promptInstall,
  runningInstalled,
  saveMotion,
  saveSplash,
  splashEnabled,
} from "../../lib/preferences";
import { useActivity } from "../activity/activity-context";
import { LabelsPanel } from "../labels/labels-panel";
import { short } from "../loans/model";
import { PREF_KEY as AI_KEY } from "../risk/assistant/model";
import { useWallet } from "../wallet/wallet-context";
import { ThemePanel } from "./theme-panel";

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-[color:var(--tc-f0e2e8)] py-[9px] text-[15px] sm:flex-row sm:justify-between sm:gap-4">
      <dt className="text-[color:var(--tc-5a464e)]">{label}</dt>
      <dd className="font-semibold break-all text-[color:var(--tc-2a0d14)] sm:text-right">
        {children}
      </dd>
    </div>
  );
}

function NetworkStatus() {
  const { network } = useClientConfig();
  const health = useHealth();
  const info = useNetworkInfo();
  const online = useOnline();
  const { status } = useStreamStatus();
  const f = info.data?.freshness;
  return (
    <GlassPanel aria-labelledby="net-title">
      <PanelHead id="net-title" icon={NetworkIcon}>
        Network status
      </PanelHead>
      <dl className="mt-2" data-testid="network-status">
        <Row label="App network">
          {network === "preprod" ? "Preprod testnet" : "Local devnet"}
        </Row>
        <Row label="Connection">{online ? "Online" : "Offline"}</Row>
        <Row label="Service">
          {health.isPending
            ? "Checking…"
            : health.isError
              ? "Unavailable"
              : `Online (${health.data.provider})`}
        </Row>
        <Row label="Deployment">
          {info.data ? short(info.data.deploymentId) : "Not loaded"}
        </Row>
        <Row label="Index">
          {f?.indexedHeight != null
            ? `Block ${f.indexedHeight.toLocaleString("en-US")}${
                f.tipHeight != null
                  ? ` of ${f.tipHeight.toLocaleString("en-US")}`
                  : ""
              }${f.stale ? " (stale)" : ""}`
            : "Not available"}
        </Row>
        <Row label="Live updates">
          {status === "live"
            ? "Connected"
            : status === "reconnecting"
              ? "Reconnecting"
              : status === "unsupported"
                ? "Unavailable (polling)"
                : "Connecting"}
        </Row>
      </dl>
    </GlassPanel>
  );
}

function ProviderSetup() {
  return (
    <GlassPanel aria-labelledby="provider-title">
      <PanelHead id="provider-title" icon={Server}>
        Provider setup
      </PanelHead>
      <p className="mt-2 text-sm">
        The browser never talks to a chain provider or holds its keys. The
        server reads Preprod through the provider set in its own{" "}
        <code>.env</code>:
      </p>
      <ul className="mt-2 list-disc pl-5 text-sm">
        <li>
          <code>PROVIDER=koios</code> for public Koios, with an optional Koios
          token kept on the server.
        </li>
        <li>
          <code>PROVIDER=gateway</code> with the URL of a loopback gateway in
          front of your own relay.
        </li>
      </ul>
      <p className="mt-2 text-sm">
        Check the configuration with <code>just check-env</code>. The variable
        names and the self-hosted relay are described in{" "}
        <code>docs/operations/environment.md</code>.
      </p>
    </GlassPanel>
  );
}

function Preferences() {
  const id = useId();
  const activity = useActivity();
  const [motion, setMotion] = useState<MotionPref>(loadMotion);
  const [splash, setSplash] = useState(splashEnabled);
  const [ai, setAi] = useState(() => {
    try {
      return window.localStorage.getItem(AI_KEY) !== "false";
    } catch {
      return true;
    }
  });
  return (
    <GlassPanel aria-labelledby="prefs-title">
      <PanelHead id="prefs-title" icon={SlidersHorizontal}>
        Preferences
      </PanelHead>
      <p className="mt-[2px] text-[14px] text-[color:var(--tc-5a464e)]">
        Stored only in this browser.
      </p>
      <fieldset className="mt-3">
        <legend className="text-sm font-medium">Motion</legend>
        <div className="mt-1 flex flex-wrap gap-4">
          {(
            [
              ["system", "Match system setting"],
              ["reduce", "Reduce motion"],
              ["allow", "Allow motion"],
            ] as const
          ).map(([v, label]) => (
            <label key={v} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-motion`}
                value={v}
                checked={motion === v}
                onChange={() => {
                  setMotion(v);
                  saveMotion(v);
                }}
                className="size-4"
                data-testid={`motion-${v}`}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={ai}
          onChange={(e) => {
            setAi(e.target.checked);
            try {
              window.localStorage.setItem(AI_KEY, String(e.target.checked));
            } catch {
              // Preferences are optional.
            }
          }}
          className="size-4"
          data-testid="pref-ai"
        />
        Use the local AI model for the Shield Assistant and the Risk Lab (off:
        the rule-based guides only)
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={activity.reminders}
          onChange={(e) => activity.setReminders(e.target.checked)}
          className="size-4"
          data-testid="pref-reminders"
        />
        Show maturity reminders in Activity
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={splash}
          onChange={(e) => {
            setSplash(e.target.checked);
            saveSplash(e.target.checked);
          }}
          className="size-4"
          data-testid="pref-splash"
        />
        Play the start-up animation when the app opens
      </label>
    </GlassPanel>
  );
}

function WalletSection() {
  const { state, disconnect } = useWallet();
  return (
    <GlassPanel aria-labelledby="wallet-title">
      <PanelHead id="wallet-title" icon={Wallet}>
        Wallet
      </PanelHead>
      {state.status === "connected" ? (
        <div className="mt-2 flex flex-col gap-2 text-sm">
          <p>
            Connected to {state.name} ·{" "}
            <span className="font-mono">
              {short(state.snapshot.changeAddress)}
            </span>
          </p>
          <Button
            variant="secondary"
            onClick={disconnect}
            className="self-start"
          >
            <LogOut aria-hidden className="size-4" />
            Disconnect wallet
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-sm">No wallet connected.</p>
      )}
    </GlassPanel>
  );
}

function AppSection() {
  const [, rerender] = useState(0);
  useEffect(() => onInstallChange(() => rerender((n) => n + 1)), []);
  const [cleared, setCleared] = useState(false);
  const stored = (() => {
    try {
      return Object.keys(window.localStorage).filter((k) =>
        k.startsWith("shield."),
      );
    } catch {
      return [];
    }
  })();
  return (
    <GlassPanel aria-labelledby="app-title">
      <PanelHead id="app-title" icon={Smartphone}>
        App and local data
      </PanelHead>
      <p className="mt-2 text-sm">
        The installed app caches only static files (the app shell, scripts,
        styles and icons). Chain data, the assistant and every transaction
        always need the network.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {runningInstalled() ? (
          <Badge tone="success">Running as an installed app</Badge>
        ) : installAvailable() ? (
          <Button onClick={() => void promptInstall()} data-testid="install">
            <Download aria-hidden className="size-4" />
            Install app
          </Button>
        ) : (
          <span className="text-sm text-ink-muted" data-testid="install-hint">
            To install, use your browser's "Install app" or "Add to Home Screen"
            option.
          </span>
        )}
      </div>
      <p className="mt-4 text-sm" data-testid="local-keys">
        Stored here: {stored.length ? stored.join(", ") : "nothing"}. This app
        may store only {LOCAL_KEYS.join(", ")}: never keys, seed phrases,
        provider tokens or transaction data.
      </p>
      <Button
        variant="secondary"
        className="mt-2"
        onClick={() => {
          clearLocalData();
          setCleared(true);
          window.setTimeout(() => window.location.reload(), 300);
        }}
        data-testid="clear-local"
      >
        <Trash2 aria-hidden className="size-4" />
        Clear local data
      </Button>
      {cleared ? (
        <p role="status" className="mt-2 text-sm">
          Local data cleared. Reloading…
        </p>
      ) : null}
    </GlassPanel>
  );
}

export default function SettingsPage() {
  const { network } = useClientConfig();
  const health = useHealth();
  const online = useOnline();
  const { status } = useStreamStatus();
  const { state } = useWallet();
  return (
    <div className="flex flex-col">
      <ScreenTop art={art}>
        <ScreenHeader
          title="Settings"
          icon={Settings}
          subtitle="Network status, provider setup, local preferences and your wallet connection."
        />
        <div className="mt-[14px] grid grid-cols-2 gap-[10px] sm:gap-[16px] xl:grid-cols-4">
          <Figure
            icon={NetworkIcon}
            label="Network"
            value={network === "preprod" ? "Preprod" : "Devnet"}
            sub={online ? "This device is online" : "This device is offline"}
          />
          <Figure
            icon={Server}
            label="Service"
            value={
              health.isPending
                ? "Checking"
                : health.isError
                  ? "Unavailable"
                  : "Online"
            }
            sub={
              health.data
                ? `Provider ${health.data.provider}`
                : "The app's server"
            }
          />
          <Figure
            icon={Radio}
            label="Live Updates"
            value={
              status === "live"
                ? "Connected"
                : status === "unsupported"
                  ? "Polling"
                  : status === "reconnecting"
                    ? "Reconnecting"
                    : "Connecting"
            }
            sub="Chain notices from the server"
          />
          <Figure
            icon={Wallet}
            label="Wallet"
            value={state.status === "connected" ? state.name : "Not connected"}
            sub={
              state.status === "connected"
                ? short(state.snapshot.changeAddress)
                : "Connect from the top bar"
            }
          />
        </div>
      </ScreenTop>
      <div className="mt-[16px] grid items-start gap-[16px] lg:grid-cols-2">
        <ThemePanel />
        <NetworkStatus />
        <Preferences />
        <WalletSection />
        <LabelsPanel />
        <AppSection />
        <ProviderSetup />
      </div>
    </div>
  );
}
