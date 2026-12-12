import {
  ArrowRight,
  CircleCheck,
  Copy,
  ExternalLink,
  FileText,
  Info,
  Layers,
  MoveDown,
  MoveRight,
  ScanSearch,
  Search,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router";
import heroArt from "../../assets/dashboard/xray-hero.webp";
import { Skeleton } from "../../components/ui/primitives";
import { explorerLink } from "../../features/analytics/model";
import {
  assetLabel,
  describeTransaction,
  adaText as fmtAda,
  parseTxHash,
  shareLink,
  type TxFacts,
} from "../../features/check/reading";
import { slotMs, TICKER } from "../../features/dashboard/parts";
import { short } from "../../features/loans/model";
import { QrCodeBlock } from "../../features/share/qr-code";
import {
  type Analysis,
  analyze,
  payment,
  shortAddress,
  useRawTx,
} from "../../features/xray/model";
import { type NetworkInfo, useNetworkInfo } from "../../lib/chain";
import { cn } from "../../lib/cn";
import {
  AMBER,
  accentButton,
  Card,
  CardTitle,
  Eyebrow,
  GREEN,
  GREY,
  HomeFrame,
  outlineButton,
} from "./shared";

/**
 * Check any transaction (public, no wallet): paste a Cardano Preprod
 * transaction hash and read what it does in plain words, where its value
 * goes, and a link to share the same reading. The reading comes from the
 * transaction's own body on chain; it describes and never judges a
 * transaction safe. Protocol transactions open in the full X-Ray as well.
 */

const ROSE = "bg-[color:var(--tc-fbd9e3)] text-[color:var(--tc-a3112e)]";
const BLUE = "bg-[#dfe3fb] text-[#33409c]";

function Pill({ tone, children }: { tone: string; children: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[28px] items-center rounded-full px-[13px] text-[14px] font-semibold whitespace-nowrap",
        tone,
      )}
    >
      {children}
    </span>
  );
}

/** Token names this deployment knows, by unit or by policy. */
function namesOf(info: NetworkInfo | undefined): Record<string, string> {
  const names: Record<string, string> = {};
  for (const l of info?.lanes ?? []) {
    if (l.principalUnit)
      names[l.principalUnit] =
        l.lane === "native" ? TICKER : `${TICKER} (CIP-113 lane)`;
    names[l.loanAuthPolicy] = "CushionLend agreement token";
  }
  return names;
}

/** The decoded body as the reading needs it. */
function factsOf(a: Analysis, info: NetworkInfo | undefined): TxFacts | null {
  const x = a.xray;
  if (!x) return null;
  const vaults = new Set(
    (info?.lanes ?? []).map((l) => payment(l.vaultAddress)?.hash),
  );
  return {
    valid: x.isValid,
    inputs: x.inputs.length,
    referenceInputs: x.referenceInputs.length,
    outputs: x.outputs.map((o) => {
      const p = payment(o.address);
      return {
        address: o.address,
        lovelace: o.lovelace,
        assets: o.assets,
        script: Boolean(p?.script),
        vault: Boolean(p?.script && vaults.has(p.hash)),
      };
    }),
    fee: x.fee,
    totalCollateral: x.totalCollateral,
    mint: x.mint,
    withdrawals: x.withdrawals.length,
    certificates: x.certificates,
    governanceActions: x.governanceActions,
    requiredSigners: x.requiredSigners.length,
    scripts: Boolean(x.scriptDataHash),
    metadata: x.hasAuxiliaryData,
    protocol: a.events ? { kind: a.kind, events: a.events } : null,
  };
}

const utc = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/* --------------------------------------------------------------- share */

function ShareLink({ hash }: { hash: string }) {
  const link = shareLink(window.location.origin, hash);
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const id = useId();
  const copy = () => {
    const done = () => setState("copied");
    const manual = () => {
      setState("manual");
      (document.getElementById(id) as HTMLInputElement | null)?.select();
    };
    if (!navigator.clipboard) return manual();
    navigator.clipboard.writeText(link).then(done, manual);
  };
  return (
    <div className="mt-[18px] flex flex-col gap-[6px]">
      <label
        htmlFor={id}
        className="text-[14px] font-semibold text-[color:var(--tc-2a0d14)]"
      >
        Share link
      </label>
      <div className="flex flex-wrap gap-[10px]">
        <input
          id={id}
          readOnly
          value={link}
          data-testid="share-link"
          onFocus={(e) => e.currentTarget.select()}
          className="figures h-[44px] min-w-0 flex-1 basis-[280px] rounded-[14px] border border-white bg-white/80 px-[12px] text-[14px] text-[color:var(--tc-1e0a10)] outline-none focus:outline-2 focus:outline-[color:var(--tc-a3112e)]"
        />
        <button
          type="button"
          onClick={copy}
          className="dash-accent relative inline-flex h-[44px] items-center justify-center gap-[8px] rounded-[14px] px-[18px] text-[15px] font-semibold whitespace-nowrap max-sm:w-full"
        >
          {state === "copied" ? (
            <CircleCheck aria-hidden="true" className="size-[18px]" />
          ) : (
            <Copy aria-hidden="true" className="size-[18px]" />
          )}
          Copy share link
        </button>
      </div>
      <p
        role="status"
        data-testid="share-status"
        className="min-h-[20px] text-[13.5px] text-[color:var(--tc-5a464e)]"
      >
        {state === "copied"
          ? "Link copied. Anyone who opens it sees the same check."
          : state === "manual"
            ? "Copying is blocked here; the link is selected so you can copy it."
            : ""}
      </p>
      <QrCodeBlock
        value={link}
        what="share link"
        file={`cushionlend-check-${hash.slice(0, 10)}`}
        className="bg-white/70"
        testId="check-qr"
      />
    </div>
  );
}

/* ---------------------------------------------------------------- flow */

function Arrow() {
  return (
    <span aria-hidden="true" className="grid place-items-center">
      <MoveRight
        strokeWidth={1.7}
        className="hidden size-[40px] text-[color:var(--tc-c4142f)] xl:block"
      />
      <MoveDown
        strokeWidth={1.7}
        className="size-[30px] text-[color:var(--tc-c4142f)] xl:hidden"
      />
    </span>
  );
}

function Flow({
  a,
  facts,
  names,
}: {
  a: Analysis;
  facts: TxFacts;
  names: Record<string, string>;
}) {
  const x = a.xray;
  if (!x) return null;
  const refs = x.inputs.slice(0, 6);
  return (
    <Card aria-labelledby="flow-title" data-testid="check-flow">
      <CardTitle id="flow-title">Where the value goes</CardTitle>
      <p className="mt-[4px] text-[15px] text-[color:var(--tc-3a2a31)]">
        Inputs are shown by the output they spend; the addresses that held them
        are not read here.
      </p>
      <div className="mt-[16px] grid items-start gap-[12px] xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,0.8fr)_auto_minmax(0,1.5fr)]">
        <section
          aria-label="Inputs"
          className="rounded-[18px] bg-white/70 px-[16px] py-[14px] shadow-[0_2px_10px_color-mix(in_oklab,var(--tc-a0143c)_6%,transparent)]"
        >
          <p className="text-[16px] font-bold text-[color:var(--tc-1e0a10)]">
            {x.inputs.length} {x.inputs.length === 1 ? "input" : "inputs"} spent
          </p>
          <ul className="figures mt-[6px] flex flex-col gap-[2px] text-[13.5px] text-[color:var(--tc-3a2a31)]">
            {refs.map((r) => (
              <li key={`${r.txHash}#${r.outputIndex}`}>
                {short(r.txHash)}#{r.outputIndex}
              </li>
            ))}
            {x.inputs.length > refs.length ? (
              <li>and {x.inputs.length - refs.length} more</li>
            ) : null}
          </ul>
          {x.referenceInputs.length ? (
            <p className="mt-[8px] text-[13.5px] text-[color:var(--tc-3a2a31)]">
              Reads {x.referenceInputs.length} reference{" "}
              {x.referenceInputs.length === 1 ? "input" : "inputs"} without
              spending {x.referenceInputs.length === 1 ? "it" : "them"}.
            </p>
          ) : null}
        </section>
        <Arrow />
        <section
          aria-label="Transaction"
          className="rounded-[18px] border border-[color:var(--tc-f5a8bb)] bg-[linear-gradient(180deg,var(--tc-ffe7ed),var(--tc-ffd3de))] px-[16px] py-[14px] shadow-[0_0_20px_color-mix(in_oklab,var(--tc-f03c6e)_25%,transparent)]"
        >
          <p className="flex items-center gap-[8px] text-[16px] font-bold text-[color:var(--tc-1e0a10)]">
            <Layers
              aria-hidden="true"
              className="size-[22px] text-[color:var(--tc-b3123a)]"
            />
            Transaction
          </p>
          <dl className="figures mt-[6px] grid grid-cols-[auto_1fr] gap-x-[10px] gap-y-[2px] text-[14px] text-[color:var(--tc-2a1218)]">
            <dt>Fee</dt>
            <dd className="font-semibold">{fmtAda(x.fee)}</dd>
            <dt>Scripts</dt>
            <dd className="font-semibold">
              {x.scriptDataHash ? "Plutus" : "None"}
            </dd>
            <dt>Mints</dt>
            <dd className="font-semibold">
              {x.mint.length
                ? `${x.mint.length} ${x.mint.length === 1 ? "token" : "tokens"}`
                : "None"}
            </dd>
          </dl>
        </section>
        <Arrow />
        <section aria-label="Outputs">
          <ol className="flex flex-col gap-[8px]">
            {facts.outputs.map((o, i) => (
              <li
                // Outputs are positional: the index is their identity.
                // biome-ignore lint/suspicious/noArrayIndexKey: output index
                key={i}
                data-output={i}
                data-kind={o.vault ? "vault" : o.script ? "script" : "wallet"}
                className="flex flex-wrap items-center gap-x-[10px] gap-y-[4px] rounded-[16px] bg-white/80 px-[12px] py-[9px] shadow-[0_2px_10px_color-mix(in_oklab,var(--tc-a0143c)_6%,transparent)]"
              >
                <span className="grid size-[32px] shrink-0 place-items-center rounded-[10px] bg-[color:var(--tc-fbe4ea)]">
                  {o.script ? (
                    <FileText
                      aria-hidden="true"
                      className="size-[18px] text-[color:var(--tc-8a0f2a)]"
                    />
                  ) : (
                    <Wallet
                      aria-hidden="true"
                      className="size-[18px] text-[color:var(--tc-8a0f2a)]"
                    />
                  )}
                </span>
                <span className="figures min-w-0 text-[14.5px] font-semibold text-[color:var(--tc-1e0a10)]">
                  #{i} {shortAddress(o.address)}
                </span>
                <Pill tone={o.vault ? ROSE : o.script ? BLUE : GREY}>
                  {o.vault ? "Protocol vault" : o.script ? "Script" : "Wallet"}
                </Pill>
                <span className="figures ml-auto text-right text-[14.5px] text-[color:var(--tc-1e0a10)]">
                  <span className="font-semibold">{fmtAda(o.lovelace)}</span>
                  {o.assets.map((t) => (
                    <span
                      key={t.unit}
                      className="block text-[13px] text-[color:var(--tc-3a2a31)]"
                    >
                      + {BigInt(t.quantity).toLocaleString("en-US")}{" "}
                      {assetLabel(t.unit, names)}
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------- result */

function Result({
  hash,
  info,
  offline,
  retry,
}: {
  hash: string;
  info: NetworkInfo | undefined;
  /** The server's network details could not be read. */
  offline: boolean;
  retry: () => void;
}) {
  const raw = useRawTx(hash);
  const ctx = useMemo(() => ({ info, analytics: undefined }), [info]);
  const a = useMemo(
    () => (raw.data ? analyze(hash, raw.data, ctx) : null),
    [hash, raw.data, ctx],
  );
  const facts = useMemo(() => (a ? factsOf(a, info) : null), [a, info]);
  const names = useMemo(() => namesOf(info), [info]);
  const reading = useMemo(
    () => (facts ? describeTransaction(facts, names) : null),
    [facts, names],
  );
  const loading = !info || raw.isPending;
  const external = explorerLink(info?.network, "transaction", hash);

  let body: ReactNode;
  if (offline)
    body = (
      <div data-state="offline" className="flex flex-col gap-[12px]">
        <p className="text-[16px] text-[color:var(--tc-2a0d14)]">
          The server could not be reached, so the transaction cannot be read
          right now.
        </p>
        <button
          type="button"
          onClick={retry}
          className={cn(outlineButton, "w-fit")}
        >
          Try again
        </button>
      </div>
    );
  else if (loading)
    body = (
      <div aria-busy="true" className="flex flex-col gap-[12px]">
        <p className="text-[15px] text-[color:var(--tc-3a2a31)]">
          Reading the transaction from Cardano Preprod…
        </p>
        <Skeleton className="h-[120px]" />
      </div>
    );
  else if (!a?.confirmed)
    body = (
      <div data-state="not-found" className="flex flex-col gap-[12px]">
        <p className="flex items-start gap-[10px] text-[16px] text-[color:var(--tc-2a0d14)]">
          <TriangleAlert
            aria-hidden="true"
            className="mt-[2px] size-[20px] shrink-0 text-[#b26a00]"
          />
          No confirmed transaction with this hash was found on Cardano Preprod,
          or the provider could not be reached. Check the hash, or try again
          once the transaction is confirmed.
        </p>
        <button
          type="button"
          onClick={() => void raw.refetch()}
          className={cn(outlineButton, "w-fit")}
        >
          Try again
        </button>
      </div>
    );
  else if (!reading || !facts)
    body = (
      <p
        data-state="no-body"
        className="text-[16px] text-[color:var(--tc-2a0d14)]"
      >
        The transaction is confirmed, but the provider served no body for it, so
        there is nothing to read here.
      </p>
    );
  else {
    const at = slotMs(a.slot);
    body = (
      <div data-state="read">
        <div className="flex flex-wrap items-center gap-[10px]">
          <Pill tone={reading.protocol ? ROSE : GREY}>
            {reading.protocol
              ? "CushionLend Shield transaction"
              : "Not known to this protocol"}
          </Pill>
          <Pill tone={facts.valid ? GREEN : AMBER}>
            {facts.valid ? "Confirmed" : "Failed its scripts"}
          </Pill>
          {reading.protocol ? <Pill tone={ROSE}>{a.kind}</Pill> : null}
        </div>
        <p
          data-testid="check-headline"
          className="mt-[14px] text-[19px] leading-[27px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]"
        >
          {reading.headline}
        </p>
        <ul
          data-testid="check-lines"
          className="mt-[10px] flex list-disc flex-col gap-[4px] pl-[22px] text-[16px] leading-[24px] text-[color:var(--tc-2a0d14)] marker:text-[color:var(--tc-c4142f)]"
        >
          {reading.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p
          role="note"
          data-testid="check-caveat"
          className="mt-[14px] flex items-start gap-[10px] rounded-[14px] bg-white/70 px-[14px] py-[10px] text-[14.5px] leading-[21px] text-[color:var(--tc-3a2a31)]"
        >
          <Info
            aria-hidden="true"
            className="mt-[1px] size-[18px] shrink-0 text-[color:var(--tc-c4142f)]"
          />
          {reading.caveat}
        </p>
        <dl className="figures mt-[16px] grid grid-cols-[auto_1fr] gap-x-[18px] gap-y-[4px] text-[15px] text-[color:var(--tc-2a0d14)] sm:grid-cols-[auto_1fr_auto_1fr]">
          <dt className="text-[color:var(--tc-5a464e)]">Block</dt>
          <dd className="font-semibold">
            {a.blockHeight?.toLocaleString("en-US") ?? "—"}
          </dd>
          <dt className="text-[color:var(--tc-5a464e)]">Confirmations</dt>
          <dd className="font-semibold">
            {a.confirmations?.toLocaleString("en-US") ?? "—"}
          </dd>
          <dt className="text-[color:var(--tc-5a464e)]">Time</dt>
          <dd className="font-semibold">
            {at !== null ? `${utc.format(at)} UTC` : "—"}
          </dd>
          <dt className="text-[color:var(--tc-5a464e)]">Network</dt>
          <dd className="font-semibold">Cardano Preprod</dd>
        </dl>
        <div className="mt-[16px] flex flex-wrap gap-[12px]">
          <Link
            to={`/app/xray?tx=${hash}`}
            className={outlineButton}
            data-testid="open-xray"
          >
            <ScanSearch
              aria-hidden="true"
              className="size-[18px] text-[color:var(--tc-c8102e)]"
            />
            Open in Transaction X-Ray
          </Link>
          {a.loanId ? (
            <Link to={`/app/loans/${a.loanId}`} className={outlineButton}>
              Agreement {short(a.loanId)}
              <ArrowRight
                aria-hidden="true"
                className="size-[18px] text-[color:var(--tc-c8102e)]"
              />
            </Link>
          ) : null}
          {external ? (
            <a
              href={external}
              target="_blank"
              rel="noreferrer"
              className={outlineButton}
            >
              Cardanoscan
              <ExternalLink
                aria-hidden="true"
                className="size-[17px] text-[color:var(--tc-c8102e)]"
              />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : null}
        </div>
        <ShareLink key={hash} hash={hash} />
      </div>
    );
  }

  return (
    <>
      <Card
        aria-labelledby="check-result-title"
        data-testid="check-result"
        data-tx={hash}
        data-protocol={reading ? String(reading.protocol) : ""}
        className="rounded-[26px] px-[28px] pt-[24px] pb-[24px] max-sm:px-[18px]"
      >
        <CardTitle id="check-result-title">What it does</CardTitle>
        <p className="figures mt-[2px] mb-[14px] text-[14px] break-all text-[color:var(--tc-5a464e)]">
          {hash}
        </p>
        {body}
      </Card>
      {a && facts && reading ? (
        <Flow a={a} facts={facts} names={names} />
      ) : null}
    </>
  );
}

/* ---------------------------------------------------------------- page */

export default function CheckPage() {
  const [search, setSearch] = useSearchParams();
  const param = search.get("tx") ?? "";
  const hash = parseTxHash(param);
  const network = useNetworkInfo();
  const info = network.data;
  const [text, setText] = useState(hash ?? param);
  const [invalid, setInvalid] = useState(Boolean(param) && !hash);
  useEffect(() => {
    setText(hash ?? param);
    setInvalid(Boolean(param) && !hash);
  }, [hash, param]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const value = parseTxHash(text);
    if (!value) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setSearch({ tx: value });
  };

  return (
    <HomeFrame>
      <section aria-labelledby="page-title" className="mt-[34px]">
        <div className="grid gap-[30px] xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className="min-w-0 xl:pl-[40px]">
            <Eyebrow icon={ScanSearch}>
              Public • No wallet needed • Cardano Preprod
            </Eyebrow>
            <h1
              id="page-title"
              className="mt-[20px] text-[58px] leading-[62px] font-extrabold tracking-[-0.045em] text-[color:var(--tc-2a0a12)] max-sm:text-[40px] max-sm:leading-[44px]"
            >
              Check any transaction
            </h1>
            <p className="mt-[16px] max-w-[720px] text-[20px] leading-[28px] tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:text-[17px] max-sm:leading-[24px]">
              Paste a transaction hash to read what it does in plain words: what
              it spends, where the value goes, which scripts ran and what it
              mints. Then share the reading with a link.
            </p>
            <Card className="mt-[26px] rounded-[26px] px-[26px] pt-[22px] pb-[22px] max-sm:px-[16px]">
              <form
                aria-label="Check a transaction"
                onSubmit={submit}
                noValidate
              >
                <label
                  htmlFor="check-hash"
                  className="text-[17px] font-bold text-[color:var(--tc-2a0d14)]"
                >
                  Transaction hash
                </label>
                <p
                  id="check-hash-help"
                  className="mt-[2px] text-[14.5px] text-[color:var(--tc-3a2a31)]"
                >
                  64 hexadecimal characters, or an explorer link that ends in
                  one.
                </p>
                <div className="mt-[12px] flex flex-col gap-[12px] lg:flex-row lg:items-stretch">
                  <textarea
                    id="check-hash"
                    name="tx"
                    rows={2}
                    value={text}
                    spellCheck={false}
                    autoComplete="off"
                    autoCapitalize="off"
                    aria-invalid={invalid || undefined}
                    aria-describedby={
                      invalid
                        ? "check-hash-help check-hash-error"
                        : "check-hash-help"
                    }
                    placeholder="e.g. 3fa54ac0c48a4cd1cfdab9d8a5cbca5f479c70869bde8bc71afd767090ece9b0"
                    onChange={(e) => {
                      setText(e.target.value);
                      setInvalid(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        submit();
                      }
                    }}
                    className="figures min-h-[76px] min-w-0 flex-1 resize-none rounded-[16px] border border-white bg-white/85 px-[14px] py-[12px] text-[16px] leading-[24px] break-all text-[color:var(--tc-1e0a10)] shadow-[0_2px_10px_color-mix(in_oklab,var(--tc-a0143c)_6%,transparent)] outline-none placeholder:text-[color:var(--tc-5a464e)] focus:outline-2 focus:outline-[color:var(--tc-a3112e)] aria-[invalid]:border-[color:var(--tc-c4142f)]"
                  />
                  <button
                    type="submit"
                    className={cn(accentButton, "justify-center lg:h-auto")}
                  >
                    <Search aria-hidden="true" className="size-[20px]" />
                    Check transaction
                  </button>
                </div>
                {invalid ? (
                  <p
                    id="check-hash-error"
                    role="alert"
                    className="mt-[8px] text-[14.5px] font-semibold text-[color:var(--tc-c4142f)]"
                  >
                    That is not a transaction hash. Enter the 64-character hash,
                    for example from your wallet's history.
                  </p>
                ) : null}
              </form>
            </Card>
          </div>
          <div aria-hidden="true" className="relative hidden xl:block">
            <img
              src={heroArt}
              alt=""
              className="dash-art pointer-events-none absolute top-[10px] right-0 w-[420px] max-w-none object-contain select-none"
            />
          </div>
        </div>
      </section>

      {hash ? (
        <section
          aria-label="Reading"
          className="-mt-[40px] flex flex-col gap-[22px] xl:px-[40px]"
        >
          <Result
            hash={hash}
            info={info}
            offline={!info && network.isError}
            retry={() => void network.refetch()}
          />
        </section>
      ) : (
        <section
          aria-labelledby="check-how-title"
          className="-mt-[40px] xl:px-[40px]"
        >
          <Card className="rounded-[26px]">
            <CardTitle id="check-how-title">What the check reads</CardTitle>
            <ul className="mt-[10px] flex list-disc flex-col gap-[4px] pl-[22px] text-[16px] leading-[24px] text-[color:var(--tc-2a0d14)] marker:text-[color:var(--tc-c4142f)]">
              <li>
                The transaction's own body, as confirmed on Cardano Preprod.
              </li>
              <li>
                Whether this protocol's index recorded it, and if so, which loan
                action it was.
              </li>
              <li>
                For any other transaction, only what it does: inputs, outputs,
                scripts, mints and fee. The check does not judge whether it is
                safe.
              </li>
            </ul>
          </Card>
        </section>
      )}
    </HomeFrame>
  );
}
