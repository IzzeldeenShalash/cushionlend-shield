import {
  AlertTriangle,
  CircleCheck,
  FlaskConical,
  Inbox,
  RefreshCw,
  ServerCrash,
} from "lucide-react";
import type { ReactNode } from "react";
import { useClientConfig } from "../app/config-context";
import { useHealth } from "../app/health";
import { ApiFailure } from "../lib/api";
import { useNetworkInfo } from "../lib/chain";
import { Button } from "./ui/button";
import { Badge, Skeleton } from "./ui/primitives";

const NETWORK_LABEL = { preprod: "Preprod testnet", devnet: "Local devnet" };

/** Explicit test-network badge shown on every screen. */
export function NetworkBadge() {
  const { network } = useClientConfig();
  return (
    <Badge tone="info" data-testid="network-badge">
      <FlaskConical aria-hidden="true" className="size-3.5" />
      {NETWORK_LABEL[network]}
    </Badge>
  );
}

/** Live server/provider status with loading, failure and mismatch states. */
export function ProviderHealth() {
  const { network } = useClientConfig();
  const health = useHealth();
  if (health.isPending)
    return (
      <span className="inline-flex items-center gap-2" role="status">
        <Skeleton className="h-6 w-28" />
        <span className="sr-only">Checking service status</span>
      </span>
    );
  if (health.isError)
    return (
      <Badge tone="danger" role="status" data-testid="provider-health">
        <ServerCrash aria-hidden="true" className="size-3.5" />
        Service unavailable
      </Badge>
    );
  if (health.data.network !== network)
    return (
      <Badge tone="warning" role="status" data-testid="provider-health">
        <AlertTriangle aria-hidden="true" className="size-3.5" />
        Network mismatch
      </Badge>
    );
  return (
    <Badge tone="success" role="status" data-testid="provider-health">
      <CircleCheck aria-hidden="true" className="size-3.5" />
      Service online · {health.data.provider}
    </Badge>
  );
}

/** Full-width banner when the server serves a different network. */
/**
 * Every chain read waits for the server to confirm the network and
 * deployment. If that check fails before it ever succeeded, say so: the pages
 * would otherwise wait forever on queries that cannot start.
 */
export function NetworkInfoAlert() {
  const info = useNetworkInfo();
  if (!info.isError || info.data) return null;
  const error = info.error;
  const code = error instanceof ApiFailure ? error.code : "";
  const message =
    code === "RATE_LIMITED"
      ? "The server is limiting requests from this device. It answers again within a minute."
      : code === "WRONG_NETWORK"
        ? "The server serves another network, so chain data stays hidden."
        : error instanceof ApiFailure
          ? error.message
          : "The service is unreachable.";
  return (
    <div className="mb-6">
      <RetryPanel
        title="Chain data is unavailable"
        message={message}
        onRetry={() => void info.refetch()}
      />
    </div>
  );
}

export function WrongNetworkBanner() {
  const { network } = useClientConfig();
  const health = useHealth();
  if (!health.data || health.data.network === network) return null;
  return (
    <div
      role="alert"
      data-testid="wrong-network"
      className="border-b border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning"
    >
      <strong className="font-semibold">Wrong network.</strong> This app is
      built for {NETWORK_LABEL[network]}, but the server is connected to{" "}
      {NETWORK_LABEL[health.data.network]}. Reading and signing are disabled
      until both match.
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
  icon = <Inbox aria-hidden="true" className="size-6" />,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <section
      aria-labelledby="empty-title"
      className="glass flex flex-col items-start gap-4 rounded-[var(--radius-panel)] p-8"
    >
      <span className="rounded-full bg-accent-soft p-3 text-accent">
        {icon}
      </span>
      <h2 id="empty-title" className="text-lg font-semibold">
        {title}
      </h2>
      <div className="max-w-prose text-sm leading-6 text-ink-muted">
        {children}
      </div>
      {action}
    </section>
  );
}

export function RetryPanel({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-danger/30 bg-danger-soft p-6 text-danger"
    >
      <p className="font-semibold">{title}</p>
      <p className="text-sm">{message}</p>
      <Button variant="secondary" className="self-start" onClick={onRetry}>
        <RefreshCw aria-hidden="true" className="size-4" />
        Try again
      </Button>
    </div>
  );
}
