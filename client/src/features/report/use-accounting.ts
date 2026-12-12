import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { apiGet } from "../../lib/api";
import { useChainScope } from "../../lib/chain";
import { type ChainScope, chainKeys } from "../../query-keys";
import { type Credit, useCredit } from "../analytics/model";
import { isNative, TICKER } from "../dashboard/parts";
import type { LoanDetail } from "../loans/model";
import { useWallet } from "../wallet/wallet-context";
import {
  type AccountingRow,
  type AgreementDetail,
  accountingRows,
} from "./accounting";

/** Agreements read at once while preparing the rows. */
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

/** The wallet's accounting rows: its history plus each agreement's detail. */
export async function loadAccountingRows(
  client: QueryClient,
  scope: ChainScope,
  history: Credit,
): Promise<AccountingRow[]> {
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
        apiGet<LoanDetail>(`/api/v1/loans/${encodeURIComponent(id)}`, signal),
      staleTime: 15_000,
      retry: false,
    }),
  );
  return accountingRows(history, details, {
    paymentKeyHash: history.paymentKeyHash,
    assetName,
  });
}

/**
 * The connected wallet's history and what reading its accounting rows
 * needs; shared by the CSV export and the Portfolio's monthly chart.
 */
export function useAccountingSource() {
  const { state: wallet } = useWallet();
  const address =
    wallet.status === "connected" ? wallet.snapshot.changeAddress : null;
  const credit = useCredit(address ?? undefined);
  const scope = useChainScope();
  const client = useQueryClient();
  const history = address ? credit.data : undefined;
  const load = () =>
    history && scope
      ? loadAccountingRows(client, scope, history)
      : Promise.reject(new Error("No wallet history to read."));
  return { address, credit, scope, history, load };
}

/**
 * The connected wallet's accounting rows, read once its history is in and
 * `requested` is true: reading them fetches every agreement's detail, so it
 * waits for the user to ask.
 */
export function useAccountingRows(requested: boolean) {
  const source = useAccountingSource();
  const { address, scope, history, credit } = source;
  const rows = useQuery({
    queryKey:
      scope && address
        ? [...chainKeys.all(scope), "accounting", address, credit.dataUpdatedAt]
        : ["chain", "pending"],
    enabled: requested && Boolean(scope && address && history),
    queryFn: source.load,
    retry: false,
  });
  return { ...source, rows };
}
