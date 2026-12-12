import { useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useId, useState } from "react";
import { apiGet } from "../../lib/api";
import { useChainScope, useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { chainKeys } from "../../query-keys";
import { useCredit } from "../analytics/model";
import { isNative, TICKER } from "../dashboard/parts";
import type { LoanDetail } from "../loans/model";
import { useWallet } from "../wallet/wallet-context";
import { type AgreementDetail, accountingRows, toCsv } from "./accounting";

/** Agreements read at once while preparing the export. */
const PARALLEL = 6;

/** Each agreement's indexed detail; null where it could not be read. */
async function readDetails(
  ids: string[],
  read: (id: string) => Promise<AgreementDetail>,
) {
  const out = new Map<string, AgreementDetail | null>();
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++] as string;
      out.set(id, await read(id).catch(() => null));
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, ids.length) }, worker),
  );
  return out;
}

export const assetName = (unit: string) => (isNative(unit) ? TICKER : unit);

/**
 * "Download CSV": the connected wallet's accounting events, one row each,
 * from its indexed history and each agreement's confirmed transitions.
 */
export function AccountingExport({ className }: { className?: string }) {
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const credit = useCredit(address ?? undefined);
  const scope = useChainScope();
  const network = useNetworkInfo().data?.network ?? "preprod";
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const hint = useId();
  const history = address ? credit.data : undefined;
  const ready = Boolean(history && scope) && !busy;

  const run = async () => {
    if (!history || !scope || !address) return;
    setBusy(true);
    setNote("Reading your agreements…");
    try {
      const ids = [
        ...new Set(
          [history.borrower, history.lender, history.protector].flatMap((r) =>
            r.loans.map((l) => l.loanId),
          ),
        ),
      ];
      const details = await readDetails(ids, (id) =>
        client.fetchQuery({
          queryKey: chainKeys.loan(scope, id),
          queryFn: ({ signal }) =>
            apiGet<LoanDetail>(
              `/api/v1/loans/${encodeURIComponent(id)}`,
              signal,
            ),
          staleTime: 15_000,
          retry: false,
        }),
      );
      const rows = accountingRows(history, details, {
        paymentKeyHash: history.paymentKeyHash,
        assetName,
      });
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
    <div className={cn("flex flex-col items-start gap-1", className)}>
      <button
        type="button"
        onClick={() => void run()}
        disabled={!ready}
        aria-describedby={hint}
        className="dash-tile inline-flex min-h-11 items-center gap-2 rounded-[12px] px-4 text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/70 disabled:opacity-50"
      >
        <Download aria-hidden="true" strokeWidth={2} className="size-[17px]" />
        {busy ? "Preparing CSV…" : "Download CSV"}
      </button>
      <p
        id={hint}
        role="status"
        className="text-[12.5px] text-[color:var(--tc-3a2a31)]"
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
