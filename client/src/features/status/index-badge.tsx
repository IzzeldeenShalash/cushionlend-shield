import { AlertTriangle, Database } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { asOfText, classifyLag, type Lag } from "./lag";

/** Wall-clock now, refreshed every 15 s, so "time ago" keeps moving. */
export function useNow(everyMs = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(id);
  }, [everyMs]);
  return now;
}

/** The index lag from the network info the app already polls. */
export function useIndexLag(): { lag: Lag | null; pending: boolean } {
  const info = useNetworkInfo();
  const now = useNow();
  const fresh = info.data?.freshness;
  if (!fresh)
    return {
      lag: info.isError
        ? classifyLag(
            {
              indexedHeight: null,
              tipHeight: null,
              stale: true,
              staleReason: "The server is not answering.",
            },
            now,
          )
        : null,
      pending: info.isPending,
    };
  return {
    lag: classifyLag(
      { ...fresh, indexedSlot: info.data?.index?.slot ?? null },
      now,
    ),
    pending: false,
  };
}

/**
 * "Data as of block N · time ago": the block the chain index has read up
 * to. It turns amber with a warning icon and label when the index lags.
 * It links to the public status page.
 */
export function IndexBadge({
  variant = "header",
  className,
}: {
  variant?: "header" | "footer";
  className?: string;
}) {
  const { lag } = useIndexLag();
  if (!lag) return null;
  const text = asOfText(lag);
  const Icon = lag.warning ? AlertTriangle : Database;
  return (
    <Link
      to="/status"
      data-testid="index-badge"
      data-state={lag.state}
      title={lag.reason}
      className={cn(
        "relative inline-flex shrink-0 items-center gap-[7px] font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tc-c4142f)]",
        variant === "header"
          ? "dash-glass h-[46px] rounded-[16px] px-[13px] text-[13.5px] hover:bg-white/80"
          : "h-[30px] rounded-full border px-[11px] text-[13px]",
        lag.warning
          ? "bg-[#fdebc9]! text-[#8a5200]"
          : "text-[color:var(--tc-2a0d14)]",
        variant === "footer" &&
          (lag.warning
            ? "border-[#f2c879]"
            : "border-[color:var(--tc-ead3dc)] bg-white/60"),
        className,
      )}
    >
      <Icon
        aria-hidden="true"
        strokeWidth={2.1}
        className={cn(
          "size-[16px] shrink-0",
          lag.warning ? "text-[#b45309]" : "text-[color:var(--tc-c4142f)]",
        )}
      />
      {/* In the header below wide screens only the icon shows (a warning
          keeps its words), leaving the search box room; the words stay for
          screen readers. */}
      <span
        className={cn(
          variant === "header" && !lag.warning && "max-2xl:sr-only",
          variant === "header" && lag.warning && "max-xl:sr-only",
        )}
      >
        {text}
        {lag.warning ? (
          <>
            <span aria-hidden="true"> · </span>
            <span data-testid="index-badge-warning">{lag.label}</span>
          </>
        ) : null}
      </span>
      <span className="sr-only">, open the status page</span>
    </Link>
  );
}
