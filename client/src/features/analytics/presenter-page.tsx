import { ArrowLeft, Maximize2, Minimize2, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { BrandMark } from "../../components/brand";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { isDemo } from "../demo/demo-mode";
import { short } from "../loans/model";
import { NATIVE_LANE } from "../market/model";
import { ACTION_LABEL, slotDate, useAnalytics } from "./model";
import { presenterTiles, tickerItems } from "./presenter";

/*
 * The presenter screen: the protocol's live totals in large type for a
 * projector. Every figure is read from the analytics the app already loads
 * and refreshes with it; a figure the server does not return has no tile.
 */

const BACK = "/app/analytics";
const timeFmt = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "UTC",
});

const control =
  "inline-flex h-[44px] items-center gap-[8px] rounded-full px-[18px] text-[15px] font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#3a0713]";

/** Full screen on the presenter's own element; Esc leaves it, then the screen. */
function useFullscreen(target: React.RefObject<HTMLElement | null>) {
  const navigate = useNavigate();
  const [full, setFull] = useState(false);
  const [failed, setFailed] = useState(false);
  const leftAt = useRef(0);
  // Full screen as last reported by the browser's change event.
  const shown = useRef(false);
  const supported =
    typeof document !== "undefined" && document.fullscreenEnabled === true;
  useEffect(() => {
    const change = () => {
      const now = document.fullscreenElement === target.current;
      if (shown.current && !now) leftAt.current = Date.now();
      shown.current = now;
      setFull(now);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
        return;
      }
      // The browser's own Esc is leaving, or just left, full screen: stay.
      if (shown.current || Date.now() - leftAt.current < 600) return;
      navigate(BACK);
    };
    document.addEventListener("fullscreenchange", change);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("fullscreenchange", change);
      document.removeEventListener("keydown", key);
      if (document.fullscreenElement === target.current)
        void document.exitFullscreen().catch(() => undefined);
    };
  }, [navigate, target]);
  const toggle = async () => {
    setFailed(false);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await target.current?.requestFullscreen();
    } catch {
      setFailed(true);
    }
  };
  return { full, failed, supported, toggle };
}

function Shell({
  rootRef,
  children,
}: {
  rootRef: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
}) {
  return (
    <div
      ref={rootRef}
      data-testid="presenter"
      className="flex min-h-dvh flex-col gap-[clamp(14px,2.4vh,28px)] overflow-y-auto px-[clamp(16px,3vw,56px)] py-[clamp(16px,3vh,40px)]"
      style={{
        fontFamily:
          '"Inter Dash", "Segoe UI", ui-sans-serif, system-ui, sans-serif',
        color: "#fff",
        backgroundColor: "#32060f",
        backgroundImage:
          "radial-gradient(60rem 30rem at 85% -10%, rgb(196 20 47 / 0.35), transparent 70%), radial-gradient(50rem 30rem at 0% 110%, rgb(163 17 46 / 0.3), transparent 70%), linear-gradient(160deg, #3a0713 0%, #2a0510 100%)",
      }}
    >
      {children}
    </div>
  );
}

export default function PresenterPage() {
  const root = useRef<HTMLDivElement>(null);
  const analytics = useAnalytics();
  const network = useNetworkInfo().data?.network;
  const screen = useFullscreen(root);
  const demo = isDemo();
  const a = analytics.data;
  const tiles = useMemo(
    () =>
      a ? presenterTiles(a, NATIVE_LANE.principalUnit, NATIVE_LANE.ticker) : [],
    [a],
  );
  const ticker = useMemo(() => tickerItems(a?.recent, 6), [a]);
  const c = a?.coverage;
  const updated = analytics.dataUpdatedAt
    ? `${timeFmt.format(analytics.dataUpdatedAt)} UTC`
    : null;

  return (
    <Shell rootRef={root}>
      <header className="flex flex-wrap items-center justify-between gap-[14px]">
        <div className="flex min-w-0 items-center gap-[14px]">
          <BrandMark className="size-[clamp(40px,4vw,64px)]" />
          <div className="min-w-0">
            <h1 className="text-[clamp(24px,2.6vw,44px)] leading-[1.1] font-bold tracking-[-0.02em]">
              CushionLend Shield
            </h1>
            <p className="text-[clamp(14px,1.3vw,22px)] text-[#f7d3de]">
              Peer-to-peer lending with protectors, live protocol figures
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-[10px]">
          <p
            data-testid="presenter-updated"
            className="flex items-center gap-[8px] text-[clamp(13px,1vw,17px)] text-[#f7d3de]"
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-[10px] rounded-full",
                analytics.isError ? "bg-[#ffb35c]" : "bg-[#5fe08a]",
              )}
            />
            {analytics.isError
              ? "Not updating"
              : updated
                ? `Updated ${updated} · refreshes every 30 seconds`
                : "Loading"}
          </p>
          {screen.supported ? (
            <button
              type="button"
              onClick={() => void screen.toggle()}
              aria-pressed={screen.full}
              data-testid="presenter-fullscreen"
              className={cn(
                control,
                "bg-white text-[color:var(--tc-7c0a23)] hover:bg-[#fde4ec]",
              )}
            >
              {screen.full ? (
                <Minimize2 aria-hidden className="size-[18px]" />
              ) : (
                <Maximize2 aria-hidden className="size-[18px]" />
              )}
              {screen.full ? "Exit full screen" : "Full screen"}
            </button>
          ) : null}
          {screen.full ? null : (
            <Link
              to={BACK}
              className={cn(
                control,
                "border border-white/40 text-white hover:bg-white/10",
              )}
            >
              <ArrowLeft aria-hidden className="size-[18px]" />
              Back to analytics
            </Link>
          )}
        </div>
      </header>
      {screen.failed ? (
        <p role="alert" className="text-[15px] text-[#ffd59c]">
          This browser did not allow full screen. Use its own full-screen key
          (often F11) instead.
        </p>
      ) : null}

      {analytics.isPending ? (
        <div role="status" className="flex flex-1 items-center justify-center">
          <p className="text-[clamp(20px,2vw,32px)] text-[#f7d3de]">
            Loading live protocol figures…
          </p>
        </div>
      ) : analytics.isError ? (
        <div
          role="alert"
          className="flex flex-1 flex-col items-center justify-center gap-[16px] text-center"
        >
          <p className="text-[clamp(22px,2.2vw,36px)] font-semibold">
            Live figures are unavailable
          </p>
          <p className="max-w-[48ch] text-[clamp(15px,1.2vw,20px)] text-[#f7d3de]">
            {analytics.error.message} No figures are shown without the chain
            index.
          </p>
          <button
            type="button"
            onClick={() => void analytics.refetch()}
            className={cn(
              control,
              "bg-white text-[color:var(--tc-7c0a23)] hover:bg-[#fde4ec]",
            )}
          >
            <RefreshCw aria-hidden className="size-[18px]" />
            Try again
          </button>
        </div>
      ) : (
        <>
          {c && (!c.complete || c.stale) ? (
            <p
              role="note"
              className="rounded-[14px] bg-[#ffd59c]/15 px-[16px] py-[10px] text-[clamp(14px,1.1vw,18px)] text-[#ffe2b8]"
            >
              {c.stale
                ? "The chain index is behind the tip; figures may be out of date."
                : c.label}
            </p>
          ) : null}
          {a?.truncated ? (
            <p
              role="note"
              className="rounded-[14px] bg-[#ffd59c]/15 px-[16px] py-[10px] text-[clamp(14px,1.1vw,18px)] text-[#ffe2b8]"
            >
              More records exist than one page reads; the figures are partial.
            </p>
          ) : null}
          {tiles.length === 0 ? (
            <p className="text-[clamp(18px,1.6vw,28px)] text-[#f7d3de]">
              The index returned no protocol figures yet.
            </p>
          ) : null}
          <dl
            data-testid="presenter-tiles"
            className="grid flex-1 auto-rows-fr gap-[clamp(12px,1.6vw,24px)] sm:grid-cols-2 xl:grid-cols-3"
          >
            {tiles.map((t) => (
              <div
                key={t.id}
                data-tile={t.id}
                className="flex min-w-0 flex-col justify-center rounded-[clamp(16px,1.6vw,28px)] bg-white/[0.07] px-[clamp(16px,1.8vw,32px)] py-[clamp(14px,2vh,28px)] ring-1 ring-white/15"
              >
                <dt className="text-[clamp(15px,1.35vw,24px)] font-semibold text-[#f7d3de]">
                  {t.label}
                </dt>
                <dd className="mt-[4px] flex min-w-0 flex-wrap items-baseline gap-x-[10px]">
                  <span
                    data-figure={t.id}
                    className="figures text-[clamp(38px,4.6vw,84px)] leading-[1.05] font-bold tracking-[-0.02em] break-all"
                  >
                    {t.value}
                  </span>
                  {t.unit ? (
                    <span className="text-[clamp(16px,1.6vw,28px)] font-semibold text-[#f7d3de]">
                      {t.unit}
                    </span>
                  ) : null}
                </dd>
                {t.sub ? (
                  <dd className="mt-[6px] text-[clamp(13px,1.05vw,18px)] text-white/85">
                    {t.sub}
                  </dd>
                ) : null}
              </div>
            ))}
          </dl>
          {ticker.length ? (
            <section aria-labelledby="presenter-ticker-title">
              <h2
                id="presenter-ticker-title"
                className="text-[clamp(15px,1.3vw,22px)] font-semibold text-[#f7d3de]"
              >
                Latest confirmed transactions
              </h2>
              <ol
                data-testid="presenter-ticker"
                className="mt-[8px] grid gap-[10px] sm:grid-cols-2 xl:grid-cols-3"
              >
                {ticker.map((r) => (
                  <li
                    key={`${r.txHash}-${r.action}-${r.detail}-${r.loanId}`}
                    data-ticker={r.txHash}
                    className="figures min-w-0 rounded-[14px] bg-white/[0.06] px-[14px] py-[10px] ring-1 ring-white/10"
                  >
                    <p className="truncate text-[clamp(14px,1.15vw,20px)] font-semibold">
                      {ACTION_LABEL[r.action] ?? r.action}
                      {r.detail
                        ? ` (${ACTION_LABEL[r.detail] ?? r.detail})`
                        : ""}
                    </p>
                    <p className="truncate text-[clamp(12px,0.95vw,16px)] text-white/80">
                      Block {r.blockHeight.toLocaleString("en-US")} ·{" "}
                      {slotDate(r.slot)} UTC · {short(r.txHash)}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </>
      )}

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-x-[18px] gap-y-[6px] border-t border-white/15 pt-[12px] text-[clamp(13px,1vw,17px)] text-[#f7d3de]">
        <p data-testid="presenter-source">
          {demo
            ? "Demo mode · made-up showcase data, not chain events"
            : `${network === "devnet" ? "Local devnet" : "Preprod testnet"} · live from confirmed chain events`}
        </p>
        <p className="figures">
          {c?.indexedHeight != null
            ? `Indexed to block ${c.indexedHeight.toLocaleString("en-US")}`
            : ""}
          {screen.full
            ? " · Esc leaves full screen"
            : " · Esc returns to analytics"}
        </p>
      </footer>
    </Shell>
  );
}
