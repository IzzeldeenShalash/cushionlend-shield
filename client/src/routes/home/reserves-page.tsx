import {
  AlertTriangle,
  ArrowUpRight,
  Code,
  FileText,
  Handshake,
  Landmark,
  Layers,
  ScanSearch,
  Store,
  Umbrella,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Skeleton } from "../../components/ui/primitives";
import { isDemo } from "../../features/demo/demo-mode";
import { NATIVE_LANE } from "../../features/market/model";
import {
  amountText,
  itemLinks,
  KIND_HOLDS,
  KIND_LABEL,
  KIND_PLURAL,
  knownUnits,
  type ReserveItem,
  type ReserveKind,
  type Reserves,
  scriptLinks,
  shortRef,
  valueEntries,
} from "../../features/reserves/model";
import { useReserves } from "../../features/reserves/use-reserves";
import { useNow } from "../../features/status/index-badge";
import { slotToMs, timeAgo } from "../../features/status/lag";
import { useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { AMBER, Card, CardTitle, Eyebrow, HomeFrame, n } from "./shared";

/**
 * Proof of reserves: every output the protocol's scripts hold as the chain
 * index knows it, with exact totals per asset and per kind, links to each
 * output on Cardanoscan and in the app, and the scripts from the deployment
 * manifest. Figures come from the server's index, as of the block it names.
 */

const KIND_ICON = { agreement: Handshake, protection: Umbrella, offer: Store };
const FILTERS: (ReserveKind | null)[] = [
  null,
  "agreement",
  "protection",
  "offer",
];

const utc = (slot: string) =>
  `${new Date(slotToMs(slot)).toISOString().slice(0, 16).replace("T", " ")} UTC`;

const extLink =
  "inline-flex items-center gap-[4px] font-semibold text-[color:var(--tc-a3112e)] underline-offset-2 hover:underline";

function External({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={extLink}>
      {children}
      <ArrowUpRight aria-hidden className="size-[14px]" />
      <span className="sr-only"> (opens Cardanoscan)</span>
    </a>
  );
}

function useNames(data: Reserves | undefined) {
  const scripts = data?.scripts ?? [];
  const known = knownUnits(scripts, {
    unit: NATIVE_LANE.principalUnit,
    ticker: NATIVE_LANE.ticker,
  });
  const auth = scripts.map((s) => s.loanAuthPolicy);
  return (unit: string, quantity: string) =>
    amountText(unit, quantity, known, auth);
}

function AsOf({ data }: { data: Reserves }) {
  const now = useNow();
  const a = data.asOf;
  return (
    <div className="relative mt-[18px] flex flex-col gap-[8px]">
      <p
        data-testid="reserves-as-of"
        className="figures text-[16px] text-[color:var(--tc-2a0d14)]"
      >
        {a.indexedHeight === null
          ? "The index has not read any block yet."
          : `As of block ${n(a.indexedHeight)}${a.slot ? ` (slot ${n(Number(a.slot))}, ${timeAgo(now - slotToMs(a.slot))})` : ""}.`}
      </p>
      {a.stale || data.truncated || data.totals.unvalued ? (
        <p
          role="status"
          data-testid="reserves-warning"
          className={cn(
            "flex items-start gap-[8px] rounded-[12px] px-[12px] py-[8px] text-[15px] font-medium",
            AMBER,
          )}
        >
          <AlertTriangle
            aria-hidden
            className="mt-[2px] size-[17px] shrink-0"
          />
          <span>
            {a.stale
              ? `The index may be behind the chain (${a.staleReason ?? "unknown reason"}); these figures can be out of date.`
              : data.truncated
                ? "More outputs exist than one answer reads; the totals are partial."
                : `${data.totals.unvalued} outputs have no indexed value and are not in the totals.`}
          </span>
        </p>
      ) : null}
    </div>
  );
}

function Totals({ data }: { data: Reserves }) {
  const name = useNames(data);
  const t = data.totals;
  const ada = t.byAsset.find((a) => a.class === "ada");
  return (
    <Card
      aria-labelledby="totals-title"
      data-testid="reserves-totals"
      className="rounded-[28px] px-[26px] pt-[24px] pb-[24px]"
    >
      <CardTitle id="totals-title">Locked at the scripts</CardTitle>
      <p className="mt-[4px] text-[15px] text-[color:var(--tc-5a464e)]">
        {n(t.outputs)} {t.outputs === 1 ? "output" : "outputs"}, summed exactly.
        Nothing is priced or converted.
      </p>
      <p
        data-testid="reserves-ada"
        className="figures mt-[14px] text-[34px] leading-[40px] font-extrabold tracking-[-0.03em] text-[color:var(--tc-2a0a12)] max-sm:text-[26px]"
      >
        {ada ? name("lovelace", ada.quantity) : "0.000000 ADA"}
      </p>
      <dl className="mt-[14px] flex flex-col">
        {t.byAsset
          .filter((a) => a.class !== "ada")
          .map((a) => (
            <div
              key={a.unit}
              data-reserve-asset={a.unit}
              className="flex items-baseline gap-4 border-b border-[color:var(--tc-f0e2e8)] py-[9px] last:border-0"
            >
              <dt className="text-[15px] text-[color:var(--tc-2a0d14)]">
                {a.class === "auth"
                  ? "Agreement tokens"
                  : a.class === "principal"
                    ? "Settlement asset"
                    : "Other asset"}
                <span className="block text-[13px] text-[color:var(--tc-5a464e)]">
                  in {n(a.outputs)} {a.outputs === 1 ? "output" : "outputs"}
                </span>
              </dt>
              <dd className="figures ml-auto text-right text-[16px] font-bold text-[color:var(--tc-2a0d14)]">
                {name(a.unit, a.quantity)}
              </dd>
            </div>
          ))}
        <div className="flex items-baseline gap-4 border-t border-[color:var(--tc-f0e2e8)] py-[9px]">
          <dt className="text-[15px] text-[color:var(--tc-2a0d14)]">
            Borrower collateral
            <span className="block text-[13px] text-[color:var(--tc-5a464e)]">
              recorded in the agreements
            </span>
          </dt>
          <dd
            data-testid="reserves-collateral"
            className="figures ml-auto text-right text-[16px] font-bold text-[color:var(--tc-2a0d14)]"
          >
            {name("lovelace", t.collateralLovelace)}
          </dd>
        </div>
        {t.reserves.map((r) => (
          <div
            key={r.unit}
            className="flex items-baseline gap-4 border-t border-[color:var(--tc-f0e2e8)] py-[9px]"
          >
            <dt className="text-[15px] text-[color:var(--tc-2a0d14)]">
              Protector reserves
              <span className="block text-[13px] text-[color:var(--tc-5a464e)]">
                committed and in agreements
              </span>
            </dt>
            <dd
              data-testid="reserves-protector"
              className="figures ml-auto text-right text-[16px] font-bold text-[color:var(--tc-2a0d14)]"
            >
              {name(r.unit, r.quantity)}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function ByKind({ data }: { data: Reserves }) {
  const name = useNames(data);
  return (
    <section aria-labelledby="kinds-title">
      <h2
        id="kinds-title"
        className="text-[34px] leading-[40px] font-extrabold tracking-[-0.03em] text-[color:var(--tc-2a0a12)] max-sm:text-[28px]"
      >
        By kind of output
      </h2>
      <ul className="mt-[18px] grid gap-[17px] lg:grid-cols-3">
        {data.totals.byKind.map((k) => {
          const Icon = KIND_ICON[k.kind];
          return (
            <li key={k.kind} data-reserve-kind={k.kind}>
              <Card className="h-full">
                <div className="flex items-center gap-[12px]">
                  <span className="flex size-[44px] shrink-0 items-center justify-center rounded-[13px] bg-[color:var(--tc-fde6ec)]">
                    <Icon
                      aria-hidden
                      className="size-[23px] text-[color:var(--tc-c8102e)]"
                    />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-[19px] font-bold text-[color:var(--tc-2a0d14)]">
                      {KIND_PLURAL[k.kind]}
                    </h3>
                    <p className="figures text-[14.5px] text-[color:var(--tc-5a464e)]">
                      {n(k.outputs)} {k.outputs === 1 ? "output" : "outputs"}
                    </p>
                  </div>
                </div>
                <p className="mt-[10px] text-[14.5px] leading-[20px] text-[color:var(--tc-3a2a31)]">
                  {KIND_HOLDS[k.kind]}
                </p>
                <ul className="figures mt-[10px] flex flex-col gap-[4px] text-[15.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                  {k.assets.length ? (
                    k.assets.map((a) => (
                      <li key={a.unit}>{name(a.unit, a.quantity)}</li>
                    ))
                  ) : (
                    <li className="font-normal text-[color:var(--tc-5a464e)]">
                      Nothing locked
                    </li>
                  )}
                </ul>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Scripts({ data, network }: { data: Reserves; network: string }) {
  return (
    <section aria-labelledby="scripts-title">
      <h2
        id="scripts-title"
        className="flex items-center gap-[10px] text-[34px] leading-[40px] font-extrabold tracking-[-0.03em] text-[color:var(--tc-2a0a12)] max-sm:text-[28px]"
      >
        <Code
          aria-hidden
          className="size-[28px] text-[color:var(--tc-d0143c)]"
        />
        Scripts holding the reserves
      </h2>
      <p className="mt-[8px] text-[17px] text-[color:var(--tc-2a0d14)]">
        From the verified deployment manifest the server and the app both load.
      </p>
      <ul className="mt-[18px] grid gap-[17px] xl:grid-cols-2">
        {data.scripts.map((s) => {
          const links = scriptLinks(s, network);
          const rows: [string, string, string | null][] = [
            ["Vault address", s.vaultAddress, links.address],
            ["Payment script hash", s.paymentScriptHash ?? "—", null],
            ["Stake credential", s.stakeCredential ?? "None", null],
            ["Agreement token policy", s.loanAuthPolicy, links.policy],
            ["Settlement asset", s.principalUnit ?? "—", null],
          ];
          return (
            <li key={s.lane} data-reserve-script={s.lane}>
              <Card className="h-full">
                <CardTitle>
                  {s.lane === "native" ? "Native lane" : "Programmable lane"}
                </CardTitle>
                <dl className="mt-[8px] flex flex-col">
                  {rows.map(([label, value, href]) => (
                    <div
                      key={label}
                      className="border-b border-[color:var(--tc-f0e2e8)] py-[9px] last:border-0"
                    >
                      <dt className="text-[14px] text-[color:var(--tc-5a464e)]">
                        {label}
                      </dt>
                      <dd className="figures text-[14.5px] break-all text-[color:var(--tc-2a0d14)]">
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noreferrer"
                            className="underline-offset-2 hover:underline"
                          >
                            {value}
                            <span className="sr-only">
                              {" "}
                              (opens Cardanoscan)
                            </span>
                          </a>
                        ) : (
                          value
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Row({
  item,
  network,
  name,
}: {
  item: ReserveItem;
  network: string;
  name: (unit: string, quantity: string) => string;
}) {
  const links = itemLinks(item, network);
  const Icon = KIND_ICON[item.kind];
  return (
    <li
      data-reserve-ref={item.ref}
      data-kind={item.kind}
      className="grid gap-x-[18px] gap-y-[6px] border-b border-[color:var(--tc-f0e2e8)] py-[13px] last:border-0 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)]"
    >
      <div className="min-w-0">
        <p className="flex items-center gap-[8px] text-[15.5px] font-semibold text-[color:var(--tc-2a0d14)]">
          <Icon
            aria-hidden
            className="size-[18px] shrink-0 text-[color:var(--tc-c8102e)]"
          />
          {KIND_LABEL[item.kind]}
          <span className="rounded-full bg-[color:var(--tc-efe6ea)] px-[8px] text-[12.5px] font-semibold text-[color:var(--tc-5a464e)]">
            {item.lane}
          </span>
        </p>
        <p className="figures mt-[2px] text-[14px] text-[color:var(--tc-5a464e)]">
          {links.explorer ? (
            <a
              href={links.explorer}
              target="_blank"
              rel="noreferrer"
              className="underline-offset-2 hover:underline"
              data-testid="reserve-explorer"
            >
              {shortRef(item.ref)}
              <span className="sr-only"> on Cardanoscan</span>
            </a>
          ) : (
            shortRef(item.ref)
          )}
        </p>
      </div>
      <ul className="figures min-w-0 text-[15px] text-[color:var(--tc-2a0d14)]">
        {item.value ? (
          valueEntries(item.value).map(([unit, q]) => (
            <li key={unit} className="truncate">
              {name(unit, q)}
            </li>
          ))
        ) : (
          <li className="text-[color:var(--tc-5a464e)]">No indexed value</li>
        )}
      </ul>
      <div className="flex min-w-0 flex-col gap-[3px] text-[14px]">
        <span className="figures text-[color:var(--tc-5a464e)]">
          {item.slot
            ? `Block ${n(item.blockHeight ?? 0)} · ${utc(item.slot)}`
            : "Block unknown"}
        </span>
        <span className="flex flex-wrap gap-x-[14px] gap-y-[2px]">
          {links.agreement ? (
            <Link to={links.agreement} className={extLink}>
              Agreement
            </Link>
          ) : null}
          <Link to={links.xray} className={extLink}>
            <ScanSearch aria-hidden className="size-[14px]" />
            X-Ray
          </Link>
        </span>
      </div>
    </li>
  );
}

function Outputs({ network }: { network: string }) {
  const [kind, setKind] = useState<ReserveKind | null>(null);
  const q = useReserves(kind);
  const pages = q.data?.pages ?? [];
  const items = pages.flatMap((p) => p.items);
  const name = useNames(pages[0]);
  const total =
    pages[0]?.totals.byKind
      .filter((k) => !kind || k.kind === kind)
      .reduce((s, k) => s + k.outputs, 0) ?? 0;
  return (
    <section aria-labelledby="outputs-title">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <h2
            id="outputs-title"
            className="flex items-center gap-[10px] text-[34px] leading-[40px] font-extrabold tracking-[-0.03em] text-[color:var(--tc-2a0a12)] max-sm:text-[28px]"
          >
            <Layers
              aria-hidden
              className="size-[28px] text-[color:var(--tc-d0143c)]"
            />
            Every output
          </h2>
          <p className="mt-[8px] text-[17px] text-[color:var(--tc-2a0d14)]">
            Newest first, each with its exact value as created on chain.
          </p>
        </div>
        <fieldset className="ml-auto flex flex-wrap gap-[8px]">
          <legend className="sr-only">Show</legend>
          {FILTERS.map((f) => (
            <button
              key={f ?? "all"}
              type="button"
              aria-pressed={kind === f}
              onClick={() => setKind(f)}
              className={cn(
                "h-[38px] rounded-full px-[16px] text-[15px] font-semibold",
                kind === f
                  ? "dash-accent relative"
                  : "border border-[color:var(--tc-ead3dc)] bg-white/70 text-[color:var(--tc-2a0d14)] hover:bg-white",
              )}
            >
              {f ? KIND_PLURAL[f] : "All"}
            </button>
          ))}
        </fieldset>
      </div>
      <Card className="mt-[18px] pt-[6px] pb-[10px]">
        {q.isPending ? (
          <div className="flex flex-col gap-3 py-[14px]" aria-busy>
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : q.isError ? (
          <p role="alert" className="py-[14px] text-[15px] text-[#8a4a06]">
            The chain index is not answering, so the outputs cannot be listed.
          </p>
        ) : items.length === 0 ? (
          <p className="py-[14px] text-[15px] text-[color:var(--tc-5a464e)]">
            No outputs of this kind are locked at the scripts.
          </p>
        ) : (
          <ul data-testid="reserves-list" aria-label="Locked outputs">
            {items.map((item) => (
              <Row key={item.ref} item={item} network={network} name={name} />
            ))}
          </ul>
        )}
        {items.length ? (
          <div className="flex flex-wrap items-center gap-4 border-t border-[color:var(--tc-f0e2e8)] pt-[10px]">
            <p
              data-testid="reserves-shown"
              className="figures text-[14px] text-[color:var(--tc-5a464e)]"
            >
              Showing {n(items.length)} of {n(total)}
            </p>
            {q.hasNextPage ? (
              <button
                type="button"
                onClick={() => void q.fetchNextPage()}
                disabled={q.isFetchingNextPage}
                className="ml-auto h-[40px] rounded-full border-[1.5px] border-[color:var(--tc-c8102e)] bg-white/70 px-[18px] text-[15px] font-semibold text-[color:var(--tc-2a0d14)] hover:bg-white disabled:opacity-50"
              >
                {q.isFetchingNextPage ? "Loading…" : "Show more"}
              </button>
            ) : null}
          </div>
        ) : null}
      </Card>
    </section>
  );
}

export default function ReservesPage() {
  const demo = isDemo();
  const info = useNetworkInfo();
  const network = info.data?.network ?? "preprod";
  const first = useReserves(null);
  const data = first.data?.pages[0];
  return (
    <HomeFrame>
      <section aria-labelledby="page-title" className="mt-[34px]">
        <div className="grid gap-[30px] xl:grid-cols-[minmax(0,1fr)_520px]">
          <div className="relative min-w-0 xl:pl-[40px]">
            <div className="relative flex flex-wrap items-center gap-[12px]">
              <Eyebrow icon={Landmark}>
                Public • Read from the chain index
              </Eyebrow>
              {demo ? (
                <span
                  data-testid="reserves-demo"
                  className={cn(
                    "inline-flex h-[34px] items-center rounded-full px-[14px] text-[15px] font-bold",
                    AMBER,
                  )}
                >
                  Demo data: made-up outputs
                </span>
              ) : null}
            </div>
            <h1
              id="page-title"
              className="relative mt-[20px] text-[58px] leading-[62px] font-extrabold tracking-[-0.045em] text-[color:var(--tc-2a0a12)] max-sm:text-[40px] max-sm:leading-[44px]"
            >
              Proof of reserves
            </h1>
            <p className="relative mt-[16px] max-w-[680px] text-[20px] leading-[28px] tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:text-[17px] max-sm:leading-[24px]">
              Everything the protocol's scripts hold right now: borrower
              collateral, protector reserves and open offers, output by output.
              Check any of them on Cardanoscan; the ledger is the authority.
            </p>
            {data ? <AsOf data={data} /> : null}
            <ul className="relative mt-[18px] flex flex-wrap gap-[10px] text-[14.5px] text-[color:var(--tc-2a0d14)]">
              <li className="dash-tile inline-flex items-center gap-[8px] rounded-full px-[14px] py-[6px]">
                <FileText
                  aria-hidden
                  className="size-[17px] text-[color:var(--tc-b3123a)]"
                />
                Exact sums, no prices
              </li>
              <li>
                <Link
                  to="/status"
                  className="dash-tile inline-flex items-center gap-[8px] rounded-full px-[14px] py-[6px] font-semibold hover:bg-white/80"
                >
                  Service status
                  <ArrowUpRight aria-hidden className="size-[15px]" />
                </Link>
              </li>
              {network === "preprod" && data?.scripts[0] ? (
                <li className="inline-flex items-center px-[6px]">
                  <External
                    href={`https://preprod.cardanoscan.io/address/${data.scripts[0].vaultAddress}`}
                  >
                    Vault on Cardanoscan
                  </External>
                </li>
              ) : null}
            </ul>
          </div>
          {data ? (
            <Totals data={data} />
          ) : first.isError ? (
            <Card>
              <p role="alert" className="text-[15.5px] text-[#8a4a06]">
                The chain index is not answering, so no reserve figures are
                shown. Nothing is estimated in its place.
              </p>
            </Card>
          ) : (
            <Card aria-busy>
              <Skeleton className="h-8 w-48" />
              <Skeleton className="mt-4 h-12" />
              <Skeleton className="mt-3 h-24" />
            </Card>
          )}
        </div>
      </section>
      {data ? <ByKind data={data} /> : null}
      <Outputs network={network} />
      {data ? <Scripts data={data} network={network} /> : null}
    </HomeFrame>
  );
}
