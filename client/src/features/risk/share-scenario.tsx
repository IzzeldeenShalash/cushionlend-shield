import { Copy, Link2, Share2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { cn } from "../../lib/cn";
import { Collapse } from "../../lib/motion";
import type { Inputs } from "./model";
import { encodeScenario } from "./scenario-link";

/** The scenario's link: this page with the scenario in its query. */
function scenarioUrl(params: URLSearchParams) {
  const url = new URL(window.location.href);
  url.search = params.toString();
  url.hash = "";
  return url.toString();
}

/**
 * "Share this scenario": puts the Lab's inputs and custom price shocks in
 * the address and offers the link to copy; opening it shows the same
 * results.
 */
export function ShareScenario({
  inputs,
  shocks,
  invalid,
}: {
  inputs: Inputs;
  shocks: number[];
  /** True while an input fails its check: such a link would not reopen. */
  invalid: boolean;
}) {
  const [search, setSearch] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const hint = useId();
  const fieldId = useId();
  const params = new URLSearchParams(encodeScenario(inputs, shocks));
  const loan = search.get("loan");
  if (loan) params.set("loan", loan);
  const link = open ? scenarioUrl(params) : "";

  const publish = () =>
    setSearch(params, { replace: true, preventScrollReset: true });

  const share = () => {
    publish();
    setOpen(true);
    setStatus("Link ready: copy it to share this scenario.");
  };

  const copy = async () => {
    publish();
    try {
      await navigator.clipboard.writeText(link);
      setStatus("Link copied.");
    } catch {
      field.current?.select();
      setStatus(
        "Copying was blocked, so the link is selected: copy it from the field.",
      );
    }
  };

  return (
    <div className="flex flex-col items-end gap-2" data-testid="share-scenario">
      <button
        type="button"
        onClick={share}
        disabled={invalid}
        aria-describedby={invalid ? hint : undefined}
        aria-expanded={open}
        className="dash-tile inline-flex min-h-11 items-center gap-2 rounded-[12px] px-4 text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/70 disabled:opacity-50"
      >
        <Share2 aria-hidden="true" strokeWidth={2} className="size-[17px]" />
        Share this scenario
      </button>
      {invalid ? (
        <p id={hint} className="text-[12.5px] text-[color:var(--tc-3a2a31)]">
          Fix the highlighted inputs to share this scenario.
        </p>
      ) : null}
      <Collapse
        open={open && !invalid}
        className="w-full max-w-[560px] sm:min-w-[420px]"
      >
        <div className="dash-tile flex w-full flex-col gap-2 rounded-[14px] p-3">
          <label
            htmlFor={fieldId}
            className="flex items-center gap-2 text-[13.5px] font-semibold text-[color:var(--tc-2a0d14)]"
          >
            <Link2
              aria-hidden="true"
              strokeWidth={2}
              className="size-[16px] text-[color:var(--tc-c4142f)]"
            />
            Scenario link
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={fieldId}
              ref={field}
              readOnly
              value={link}
              data-testid="scenario-link"
              onFocus={(e) => e.currentTarget.select()}
              className="figures min-h-11 min-w-0 flex-1 rounded-[10px] border border-[color:var(--tc-dcc8d2)] bg-white/80 px-3 text-[13px] text-[color:var(--tc-1e0a10)]"
            />
            <button
              type="button"
              onClick={() => void copy()}
              className={cn(
                "dash-accent inline-flex min-h-11 items-center gap-2 rounded-[12px] px-4 text-[14px] font-semibold text-white",
              )}
            >
              <Copy
                aria-hidden="true"
                strokeWidth={2}
                className="size-[16px]"
              />
              Copy link
            </button>
          </div>
          <p
            role="status"
            className="text-[12.5px] text-[color:var(--tc-3a2a31)]"
          >
            {status}
          </p>
          <p className="text-[12px] text-[color:var(--tc-3a2a31)]">
            The link holds your assumptions and price shocks, not your wallet:
            whoever opens it sees the same model results, and their own
            positions if they connect a wallet.
          </p>
        </div>
      </Collapse>
    </div>
  );
}
