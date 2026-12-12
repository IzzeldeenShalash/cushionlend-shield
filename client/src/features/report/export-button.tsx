import { Download } from "lucide-react";
import { useId, useState } from "react";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { toCsv } from "./accounting";
import { useAccountingSource } from "./use-accounting";

export { assetName } from "./use-accounting";

/**
 * "Download CSV": the connected wallet's accounting events, one row each,
 * from its indexed history and each agreement's confirmed transitions.
 */
export function AccountingExport({ className }: { className?: string }) {
  const { address, credit, scope, history, load } = useAccountingSource();
  const network = useNetworkInfo().data?.network ?? "preprod";
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const hint = useId();
  const ready = Boolean(history && scope) && !busy;

  const run = async () => {
    if (!history || !scope || !address) return;
    setBusy(true);
    setNote("Reading your agreements…");
    try {
      const rows = await load();
      const blob = new Blob([toCsv(rows)], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `cushionlend-${network}-accounting-${address.slice(-8)}.csv`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
      setNote(
        `Exported ${rows.length} ${rows.length === 1 ? "event" : "events"}.`,
      );
    } catch {
      setNote("The export could not be prepared. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-[14px] gap-y-[8px]",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => void run()}
        disabled={!ready}
        aria-describedby={hint}
        className="dash-tile relative inline-flex min-h-11 shrink-0 items-center gap-[9px] rounded-[13px] px-[18px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] transition-[background-color,transform,box-shadow] duration-300 hover:bg-white/75 disabled:opacity-50"
      >
        <Download aria-hidden="true" strokeWidth={2} className="size-[17px]" />
        {busy ? "Preparing CSV…" : "Download CSV"}
      </button>
      <p
        id={hint}
        role="status"
        className="max-w-[440px] text-[12.5px] leading-[18px] text-[color:var(--tc-5a464e)]"
      >
        {note ||
          (address
            ? history
              ? "Accounting events: one row each, UTC dates, signed amounts."
              : credit.isError
                ? "Your history could not be read, so there is nothing to export."
                : "Reading your history…"
            : "Connect a wallet to export its accounting events.")}
      </p>
    </div>
  );
}
