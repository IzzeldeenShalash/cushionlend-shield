import { readAbi } from "@cushionlend/shared/xray";
import { useQuery } from "@tanstack/react-query";
import { Box } from "lucide-react";
import {
  type FormEvent,
  type HTMLAttributes,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router";
import heroArt from "../../assets/dashboard/explorer-hero.webp";
import { ScrollRegion, Skeleton } from "../../components/ui/primitives";
import { ApiFailure, type ApiTx, apiGet } from "../../lib/api";
import { useChainScope, useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { chainKeys } from "../../query-keys";
import { CoverageNote } from "../analytics/coverage";
import {
  ACTION_LABEL,
  type ExplorerTx,
  explorerLink,
  slotDate,
  useAnalytics,
} from "../analytics/model";
import { Panel } from "../dashboard/parts";
import { type LoanDetail, short } from "../loans/model";
import { type OfferView, units, when } from "../market/model";
import { ExplorerView } from "./explorer-view";

/** The search results' cards, in the designed frame's glass. */
function Card({
  className,
  children,
  ...rest
}: { className?: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return (
    <Panel className={cn("px-[18px] pt-[14px] pb-[16px]", className)} {...rest}>
      {children}
    </Panel>
  );
}

type Kind = "hash" | "ref" | "address" | "invalid" | "empty";

export function classify(q: string): Kind {
  if (!q) return "empty";
  if (/^[0-9a-f]{64}$/.test(q)) return "hash";
  if (/^[0-9a-f]{64}#\d{1,5}$/.test(q)) return "ref";
  if (/^addr_test1[02-9ac-hj-np-z]{20,200}$/.test(q)) return "address";
  return "invalid";
}

/** JSON-safe text of a decoded datum (bigints as decimal strings). */
function datumText(cbor: string): string {
  try {
    return JSON.stringify(
      readAbi("datum", cbor),
      (_k, v) => (typeof v === "bigint" ? v.toString() : v),
      2,
    );
  } catch {
    return "This datum does not decode with the protocol ABI.";
  }
}

function External({
  network,
  kind,
  id,
}: {
  network?: string;
  kind: "transaction" | "address" | "tokenPolicy";
  id: string;
}) {
  const href = explorerLink(network, kind, id);
  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="underline"
      data-external={kind}
    >
      Cardanoscan (Preprod)
    </a>
  ) : null;
}

function Datum({ cbor }: { cbor: string }) {
  return (
    <details className="mt-2" data-testid="datum">
      <summary className="cursor-pointer text-sm font-medium">
        Decoded on-chain datum (protocol ABI)
      </summary>
      <ScrollRegion
        className="mt-1 max-h-96 overflow-auto bg-canvas"
        label="Decoded datum"
      >
        <pre className="figures p-2 text-xs">{datumText(cbor)}</pre>
      </ScrollRegion>
    </details>
  );
}

/** A 64-hex query: an agreement ID first, else a transaction hash. */
function HashResult({ q, network }: { q: string; network?: string }) {
  const scope = useChainScope();
  const result = useQuery({
    queryKey: scope
      ? [...chainKeys.all(scope), "explore", q]
      : ["chain", "pending"],
    enabled: Boolean(scope),
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        return {
          kind: "loan" as const,
          loan: await apiGet<LoanDetail>(`/api/v1/loans/${q}`, signal),
        };
      } catch (error) {
        if (!(error instanceof ApiFailure) || error.status !== 404) throw error;
      }
      const [chain, indexed] = await Promise.all([
        apiGet<ApiTx>(`/api/v1/tx/${q}`, signal).catch(() => null),
        apiGet<ExplorerTx>(`/api/v1/explorer/tx/${q}`, signal),
      ]);
      return { kind: "tx" as const, chain, indexed };
    },
  });
  if (result.isPending) return <Skeleton className="h-40" />;
  if (result.isError)
    return (
      <p role="alert" className="text-sm text-danger">
        {result.error.message}
      </p>
    );
  if (result.data.kind === "loan") {
    const { loan, transitions, successor } = result.data.loan;
    return (
      <Card data-testid="loan-result" data-loan={loan.loanId}>
        <h2 className="text-lg font-semibold">
          Agreement {short(loan.loanId)}
        </h2>
        <p className="figures text-sm">
          {loan.status} · version {loan.version} · debt{" "}
          {units(loan.remainingDebt)} · matures {when(loan.maturityMs)} · output{" "}
          {loan.currentRef}
        </p>
        <p className="text-sm">
          <Link to={`/app/loans/${loan.loanId}`} className="underline">
            Agreement page
          </Link>
          {loan.refinanceFrom ? (
            <>
              {" "}
              · refinanced from{" "}
              <Link
                to={`/app/explorer?q=${loan.refinanceFrom}`}
                className="underline"
              >
                {short(loan.refinanceFrom)}
              </Link>
            </>
          ) : null}
          {successor ? (
            <>
              {" "}
              · refinanced into{" "}
              <Link to={`/app/explorer?q=${successor}`} className="underline">
                {short(successor)}
              </Link>
            </>
          ) : null}
        </p>
        <h3 className="mt-3 font-medium">Confirmed lifecycle</h3>
        <ol className="flex flex-col gap-1 text-sm" data-testid="lifecycle">
          {transitions.map((t) => (
            <li key={t.eventId} data-transition={t.txHash}>
              <span className="figures">block {t.blockHeight}</span> ·{" "}
              {slotDate(t.slot)} · {ACTION_LABEL[t.action] ?? t.action}
              {t.newVersion ? ` → v${t.newVersion}` : ""} ·{" "}
              <Link to={`/app/explorer?q=${t.txHash}`} className="underline">
                {short(t.txHash)}
              </Link>{" "}
              · <External network={network} kind="transaction" id={t.txHash} />
            </li>
          ))}
        </ol>
        <Datum cbor={loan.datumCbor} />
      </Card>
    );
  }
  const { chain, indexed } = result.data;
  return (
    <Card data-testid="tx-result" data-tx={q}>
      <h2 className="text-lg font-semibold">Transaction {short(q)}</h2>
      <p className="text-sm" data-testid="tx-status">
        {chain
          ? chain.status === "confirmed"
            ? `Confirmed on chain${chain.confirmations ? ` · ${chain.confirmations} block(s)` : ""}.`
            : `Chain status: ${chain.status}.`
          : "The chain provider could not say."}{" "}
        <External network={network} kind="transaction" id={q} />
      </p>
      {indexed.events.length ? (
        <ul
          className="mt-2 flex flex-col gap-1 text-sm"
          data-testid="tx-events"
        >
          {indexed.events.map((e) => (
            <li key={e.eventId}>
              {ACTION_LABEL[e.action] ?? e.action}
              {e.flows.closeAction
                ? ` (${ACTION_LABEL[e.flows.closeAction]})`
                : ""}
              {e.flows.updateAction
                ? ` (${ACTION_LABEL[e.flows.updateAction]})`
                : ""}
              {e.loanId ? (
                <>
                  {" "}
                  ·{" "}
                  <Link
                    to={`/app/explorer?q=${e.loanId}`}
                    className="underline"
                  >
                    agreement {short(e.loanId)}
                  </Link>
                </>
              ) : null}
              {e.outputRef ? ` · output ${e.outputRef}` : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm">
          No protocol event of this deployment is indexed for this transaction.
        </p>
      )}
    </Card>
  );
}

function RefResult({ q }: { q: string }) {
  const scope = useChainScope();
  const offer = useQuery({
    queryKey: scope
      ? [...chainKeys.all(scope), "explore-ref", q]
      : ["chain", "pending"],
    enabled: Boolean(scope),
    retry: false,
    queryFn: ({ signal }) =>
      // The server answers { offer, live }: the indexed offer and whether
      // its output still exists on chain.
      apiGet<{ offer: OfferView & { datumCbor?: string } }>(
        `/api/v1/offers/${encodeURIComponent(q)}`,
        signal,
      ).then((r) => r.offer),
  });
  if (offer.isPending) return <Skeleton className="h-24" />;
  if (offer.isError)
    return (
      <p className="text-sm" data-testid="ref-missing">
        No open lending offer is indexed at {q}. Search its transaction hash to
        see what happened to it.
      </p>
    );
  const o = offer.data;
  return (
    <Card data-testid="offer-result">
      <h2 className="text-lg font-semibold">Lending offer {short(o.ref)}</h2>
      <p className="figures text-sm">
        {units(o.principal)} + {units(o.interest)} interest · collateral{" "}
        {Number(o.collateralLovelace) / 1e6} ADA · expires {when(o.expiryMs)}
      </p>
      <Link
        to={`/app/borrow/${encodeURIComponent(o.ref)}`}
        className="text-sm underline"
      >
        Borrow from this offer
      </Link>
      {o.datumCbor ? <Datum cbor={o.datumCbor} /> : null}
    </Card>
  );
}

/** Search live protocol state: agreements, transactions, offers, addresses. */
export default function ExplorerPage() {
  const [search, setSearch] = useSearchParams();
  const q = (search.get("q") ?? "").trim().toLowerCase();
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  const info = useNetworkInfo().data;
  const analytics = useAnalytics();
  const kind = classify(q);
  const results = useRef<HTMLElement>(null);
  useEffect(() => {
    if (q) results.current?.scrollIntoView({ block: "start" });
  }, [q]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    setSearch(value ? { q: value } : {});
  };
  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="grid gap-x-[22px] 2xl:grid-cols-[1016fr_340fr]">
          <div className="min-w-0">
            <header className="pt-[16px]">
              <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
                3D Explorer
                <Box
                  aria-hidden="true"
                  strokeWidth={1.9}
                  className="size-[30px] text-[color:var(--tc-c4142f)]"
                />
              </h1>
              <p className="mt-[4px] text-[16px] text-[color:var(--tc-3a2a31)]">
                Explore your portfolio, positions, and market data in an
                interactive 3D view.
              </p>
            </header>
            <ExplorerView part="stats" />
          </div>
          <div aria-hidden="true" className="relative hidden 2xl:block">
            <img
              src={heroArt}
              alt=""
              className="absolute top-[0px] -right-[4px] h-[260px] w-[330px] max-w-none object-contain"
            />
          </div>
        </div>
        <ExplorerView part="panels" />
      </div>

      <section
        ref={results}
        aria-labelledby="search-title"
        className="dash-glass relative flex scroll-mt-[20px] flex-col gap-4 rounded-[22px] px-[18px] pt-[14px] pb-[16px]"
      >
        <h2
          id="search-title"
          className="text-[20px] leading-[26px] font-bold text-[color:var(--tc-2a0d14)]"
        >
          Protocol Explorer
        </h2>
        <p className="-mt-3 text-[14px] text-[color:var(--tc-2a1218)]">
          Live contract state from the chain index of this deployment, with the
          decoded datum and links to an independent Preprod explorer.
        </p>
        <form
          aria-label="Search the protocol"
          onSubmit={submit}
          className="flex flex-wrap gap-2"
        >
          <label className="flex min-w-80 flex-1 flex-col gap-1 text-sm">
            <span className="font-medium">
              Transaction hash, agreement ID, offer output (hash#index) or
              address
            </span>
            <input
              name="q"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="figures h-[42px] rounded-[12px] bg-white/75 px-3 text-[15px] outline-none focus-visible:outline-2 focus-visible:outline-[color:var(--tc-a3112e)]"
            />
          </label>
          <button
            type="submit"
            className="dash-accent min-h-[42px] self-end rounded-[12px] px-6 font-semibold text-white"
          >
            Search
          </button>
        </form>

        {kind === "invalid" ? (
          <p
            role="alert"
            className="text-sm text-danger"
            data-testid="search-invalid"
          >
            Enter a 64-character hex hash, a hash#index output or an addr_test1
            address.
          </p>
        ) : null}
        {kind === "hash" ? <HashResult q={q} network={info?.network} /> : null}
        {kind === "ref" ? <RefResult q={q} /> : null}
        {kind === "address" ? (
          <Card data-testid="address-result">
            <h2 className="text-lg font-semibold">Address</h2>
            <p className="figures break-all text-sm">{q}</p>
            <p className="text-sm">
              <Link to={`/app/credit/${q}`} className="underline">
                Credit passport for this address
              </Link>{" "}
              · <External network={info?.network} kind="address" id={q} />
            </p>
          </Card>
        ) : null}
      </section>

      {info ? (
        <Card aria-labelledby="deployment-title" data-testid="deployment">
          <h2
            id="deployment-title"
            className="text-[20px] leading-[26px] font-bold text-[color:var(--tc-2a0d14)]"
          >
            Deployment
          </h2>
          <p className="figures break-all text-sm">
            Network {info.network} · deployment {info.deploymentId}
          </p>
          <ul className="mt-2 flex flex-col gap-2 text-sm">
            {info.lanes.map((l) => (
              <li key={l.lane} className="figures break-all">
                <span className="font-medium">{l.lane} lane</span> · vault{" "}
                {l.vaultAddress}{" "}
                <External
                  network={info.network}
                  kind="address"
                  id={l.vaultAddress}
                />{" "}
                · loan authentication policy {l.loanAuthPolicy}{" "}
                <External
                  network={info.network}
                  kind="tokenPolicy"
                  id={l.loanAuthPolicy}
                />
                {l.principalUnit ? ` · principal asset ${l.principalUnit}` : ""}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {analytics.data ? (
        <Card aria-labelledby="activity-title">
          <h2
            id="activity-title"
            className="text-[20px] leading-[26px] font-bold text-[color:var(--tc-2a0d14)]"
          >
            Latest confirmed activity
          </h2>
          <CoverageNote coverage={analytics.data.coverage} />
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {analytics.data.recent.slice(0, 10).map((t) => (
              <li key={`${t.txHash}-${t.action}-${t.loanId}`}>
                <span className="figures">block {t.blockHeight}</span> ·{" "}
                {ACTION_LABEL[t.action] ?? t.action}
                {t.detail ? ` (${ACTION_LABEL[t.detail] ?? t.detail})` : ""} ·{" "}
                <Link to={`/app/explorer?q=${t.txHash}`} className="underline">
                  {short(t.txHash)}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
