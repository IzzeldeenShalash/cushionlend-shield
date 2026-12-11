import {
  approvalCovers,
  attachWitnesses,
  checkLoanTx,
  combineWitnessSets,
  decodeTransaction,
  type LoanExpectation,
  type Mismatch,
  paymentKeyOf,
  verifyWitnessSet,
  type XRay,
} from "@cushionlend/shared/xray";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  Box,
  CalendarClock,
  ChevronRight,
  Coins,
  ExternalLink,
  FileText,
  Handshake,
  Layers,
  ListChecks,
  PenLine,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  Tag,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import {
  accentAction,
  Figure,
  GlassPanel,
  PanelHead,
  quietAction,
  StatusPill,
  type Tone,
} from "../../components/screen";
import { RetryPanel } from "../../components/status";
import { Button } from "../../components/ui/button";
import { Skeleton } from "../../components/ui/primitives";
import {
  ApiFailure,
  type ApiParams,
  type ApiTx,
  apiGet,
  apiPost,
} from "../../lib/api";
import { useChainScope, useNetworkInfo } from "../../lib/chain";
import { chainKeys } from "../../query-keys";
import { explorerLink } from "../analytics/model";
import { ref } from "../dashboard/parts";
import {
  type LoanView,
  live,
  loanCommon,
  loanTarget,
  short,
  useLoan,
} from "../loans/model";
import {
  type BuildResult,
  NATIVE_LANE,
  ownerOf,
  units,
  walletPlan,
} from "../market/model";
import { XRayReview } from "../transactions/xray-review";
import { HEX, WalletError, walletError, withTimeout } from "../wallet/cip30";
import type { WalletSnapshot } from "../wallet/proof";
import { useWallet } from "../wallet/wallet-context";
import {
  checkWitness,
  decodePacket,
  encodePacket,
  type Listing,
  type Packet,
  useListing,
  witnessText,
} from "./model";

const SIGN_MS = 300_000;
/** A body without an upper bound never reaches review; 0 reads as expired. */
const upperOf = (x: XRay) => x.validity.upperSlot ?? 0;

type Stored = {
  listingId: string;
  buyer: string;
  cbor: string;
  bodyHash: string;
  upperSlot: number;
  witnesses: Record<string, string>;
};

const storeKey = (listingId: string) => `shield-assign-${listingId}`;
function loadStored(listingId: string): Stored | null {
  try {
    const raw = sessionStorage.getItem(storeKey(listingId));
    const s = raw ? (JSON.parse(raw) as Stored) : null;
    return s && s.listingId === listingId ? s : null;
  } catch {
    return null;
  }
}
const saveStored = (s: Stored | null, listingId: string) =>
  s
    ? sessionStorage.setItem(storeKey(listingId), JSON.stringify(s))
    : sessionStorage.removeItem(storeKey(listingId));

/** The position a listing names, as the builder and the X-Ray state it. */
const positionOf = (l: Listing) =>
  l.role === "lender"
    ? ({ kind: "lender" } as const)
    : ({ kind: "protector", index: l.index ?? 0 } as const);

/** What every party independently demands of the shared body. */
function expectation(
  snapshot: WalletSnapshot,
  loan: LoanView,
  listing: Listing,
  buyer: string,
  funder: boolean,
): LoanExpectation {
  return {
    ...loanCommon(snapshot),
    changeAddress: buyer,
    action: "assign",
    loan: live(loan),
    position: positionOf(listing),
    buyerAddress: buyer,
    purchase: BigInt(listing.price),
    funder,
  };
}

/** The three required signers, named by role. */
function signersOf(loan: LoanView, listing: Listing, buyerKey: string) {
  const seller =
    listing.role === "lender"
      ? loan.lender
      : (loan.protectors[listing.index ?? 0]?.protector ?? "");
  return [
    { role: "borrower", key: loan.borrower },
    { role: "seller", key: seller },
    { role: "buyer", key: buyerKey },
  ] as const;
}

function useTipSlot() {
  const scope = useChainScope();
  return useQuery({
    queryKey: scope ? [...chainKeys.all(scope), "tip"] : ["chain", "pending"],
    enabled: Boolean(scope),
    queryFn: async () =>
      Number((await apiGet<ApiParams>("/api/v1/protocol-parameters")).tip.slot),
    refetchInterval: 3_000,
  });
}

function Deadline({
  upperSlot,
  tip,
}: {
  upperSlot: number;
  tip: number | undefined;
}) {
  if (tip === undefined) return null;
  const left = upperSlot - tip;
  return left > 0 ? (
    <p
      role="status"
      data-testid="deadline"
      data-seconds-left={left}
      className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning"
    >
      All three signatures must be collected and submitted within about {left} s
      (by slot {upperSlot}). After that the ledger refuses this body and a new
      one must be built and signed.
    </p>
  ) : (
    <p
      role="alert"
      data-testid="deadline"
      data-seconds-left={0}
      className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger"
    >
      This body's validity window has closed (slot {upperSlot}). Its signatures
      are useless now; build a new one.
    </p>
  );
}

function Failure({ code, message }: { code: string; message: string }) {
  return (
    <div
      role="alert"
      data-error-code={code}
      className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger"
    >
      {message}
    </div>
  );
}

const failureOf = (error: unknown) =>
  error instanceof WalletError || error instanceof ApiFailure
    ? { code: error.code, message: error.message }
    : {
        code: "INTERNAL",
        message: "Something went wrong preparing this step. Nothing was sent.",
      };

/** One position sale: three parties inspect and sign the same exact body. */
export default function SessionPage() {
  const { id } = useParams();
  const location = useLocation();
  const listing = useListing(id);
  const detail = useLoan(listing.data?.loanId);
  const { state: wallet } = useWallet();
  const network = useNetworkInfo().data?.network;
  const packet = useMemo(
    () =>
      location.hash.startsWith("#p=")
        ? decodePacket(location.hash.slice(3))
        : null,
    [location.hash],
  );

  if (listing.isPending || (listing.data && detail.isPending))
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64" />
      </div>
    );
  if (listing.isError || !listing.data)
    return (
      <RetryPanel
        title="This listing could not be loaded"
        message={listing.error?.message ?? "Not found."}
        onRetry={() => void listing.refetch()}
      />
    );
  const l = listing.data;
  const loan = detail.data?.loan;
  const me = wallet.status === "connected" ? ownerOf(wallet.snapshot) : null;
  const consenting =
    packet !== null && me !== null && paymentKeyOf(packet.buyer) !== me;

  const position =
    l.role === "lender" ? "Lender position" : `Protector slot ${l.index}`;
  const code = ref(l.role === "lender" ? "Lend" : "Protect", l.loanId);
  const scan = explorerLink(
    network,
    "transaction",
    l.currentRef.split("#")[0] ?? "",
  );
  const refresh = () => {
    void listing.refetch();
    void detail.refetch();
  };

  return (
    <div className="flex flex-col gap-[14px] pb-[8px]">
      <nav aria-label="Breadcrumb" className="pt-[12px]">
        <ol className="flex items-center gap-[8px] text-[14.5px] font-medium text-[color:var(--tc-2a0d14)]">
          <li>
            <Link
              to="/app/positions"
              className="inline-flex items-center gap-[7px] hover:text-[color:var(--tc-c4142f)]"
            >
              <Layers
                aria-hidden
                className="size-[17px] text-[color:var(--tc-c4142f)]"
              />
              Secondary Market
            </Link>
          </li>
          <li aria-hidden>
            <ChevronRight className="size-[15px] text-[color:var(--tc-8a6f79)]" />
          </li>
          <li aria-current="page">Listing Session</li>
        </ol>
      </nav>

      <header className="flex flex-wrap items-start gap-x-[18px] gap-y-3">
        <span className="dash-accent grid size-[58px] shrink-0 place-items-center rounded-[16px]">
          <Layers aria-hidden className="size-[30px] text-white" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[32px] leading-[38px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:text-[26px]">
            Listing Session
          </h1>
          <p className="mt-[2px] text-[15.5px] text-[color:var(--tc-3a2a31)]">
            {position} in agreement{" "}
            <Link
              to={`/app/loans/${l.loanId}`}
              className="figures font-semibold underline decoration-[color:var(--tc-c4142f)]/40 underline-offset-2"
            >
              {short(l.loanId)}
            </Link>{" "}
            · asking <span className="figures">{units(l.price)}</span> · listed
            until {utc(l.expiresAtMs)}
          </p>
          <p className="mt-[2px] text-[13.5px] text-[color:var(--tc-5a464e)]">
            Buyer, seller and borrower each check and sign the same transaction.
            The listing itself holds no funds.
          </p>
        </div>
        <div className="flex flex-wrap gap-[10px]">
          <button type="button" onClick={refresh} className={quietAction}>
            <RefreshCw aria-hidden className="size-[17px]" />
            Refresh
          </button>
          <Link to={`/app/loans/${l.loanId}`} className={accentAction}>
            <FileText aria-hidden className="size-[17px]" />
            Agreement Page
          </Link>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-[12px] md:grid-cols-3 xl:grid-cols-5">
        <Figure
          icon={Tag}
          label="Asking Price"
          value={units(l.price)}
          sub={code}
        />
        <Figure
          icon={l.role === "lender" ? Handshake : ShieldCheck}
          label="Position"
          value={
            l.role === "lender" ? "Lender" : `Protector ${(l.index ?? 0) + 1}`
          }
          sub={`Agreement version ${l.stateVersion}`}
        />
        <Figure
          icon={Coins}
          label="Debt Still Owed"
          value={loan ? units(loan.remainingDebt) : "—"}
          sub="Owed to the lender position"
        />
        <Figure
          icon={CalendarClock}
          label="Listed Until"
          value={utc(l.expiresAtMs).slice(0, 10)}
          sub={`${utc(l.expiresAtMs).slice(11)} (ledger time)`}
        />
        <Figure
          icon={BadgeCheck}
          label="Status"
          value={
            <StatusPill
              tone={VALIDITY_TONE[l.validity]}
              className="text-[15px]"
            >
              {l.validity === "valid" ? "Tradable" : l.validity}
            </StatusPill>
          }
          sub="Signed by the seller"
        />
      </div>

      <div className="grid items-start gap-[14px] xl:grid-cols-[minmax(0,1fr)_370px]">
        <div className="flex min-w-0 flex-col gap-[14px]">
          <GlassPanel aria-labelledby="steps-title">
            <PanelHead id="steps-title" icon={ListChecks}>
              How a sale works
            </PanelHead>
            <ol className="mt-[10px] flex flex-col">
              {STEPS.map((step, i) => (
                <li
                  key={step.who}
                  className="grid grid-cols-[34px_minmax(0,1fr)] items-center gap-x-[12px] border-b border-[color:var(--tc-f0e2e8)] py-[9px] last:border-0 md:grid-cols-[34px_minmax(0,1fr)_170px]"
                >
                  <span className="dash-tile grid size-[30px] place-items-center rounded-[9px] text-[14px] font-bold text-[color:var(--tc-c4142f)]">
                    {i + 1}
                  </span>
                  <span className="text-[14.5px] leading-[20px] text-[color:var(--tc-2a0d14)]">
                    {step.text}
                  </span>
                  <span className="col-start-2 md:col-start-3 md:justify-self-end">
                    <StatusPill tone="rose" className="text-[13px] normal-case">
                      {step.who}
                    </StatusPill>
                  </span>
                </li>
              ))}
            </ol>
          </GlassPanel>

          {l.validity !== "valid" ? (
            <Failure
              code="LISTING_INVALID"
              message={
                l.validity === "stale"
                  ? "This listing is stale: the agreement changed after it was signed, so it cannot be used. Ask the seller to list again."
                  : `This listing is ${l.validity}. It cannot be used.`
              }
            />
          ) : null}

          {!loan ? null : wallet.status !== "connected" ? (
            <GlassPanel>
              <p className="text-[15px] text-[color:var(--tc-2a0d14)]">
                Connect a wallet to take part.
              </p>
            </GlassPanel>
          ) : consenting && packet ? (
            <Consent listing={l} loan={loan} packet={packet} />
          ) : (
            <Buyer listing={l} loan={loan} />
          )}
        </div>

        <GlassPanel
          aria-labelledby="detail-title"
          className="xl:sticky xl:top-0"
        >
          <PanelHead id="detail-title" icon={Layers}>
            Listing Detail
          </PanelHead>
          <div className="dash-tile mt-[12px] flex items-center gap-[12px] rounded-[14px] px-[12px] py-[10px]">
            <span className="dash-accent grid size-[42px] shrink-0 place-items-center rounded-[12px]">
              {l.role === "lender" ? (
                <Layers aria-hidden className="size-[22px] text-white" />
              ) : (
                <ShieldCheck aria-hidden className="size-[22px] text-white" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="figures block text-[17px] font-bold text-[color:var(--tc-2a0d14)]">
                {code}
              </span>
              <span className="block text-[13.5px] text-[color:var(--tc-5a464e)]">
                {position}
              </span>
            </span>
            <StatusPill
              tone={VALIDITY_TONE[l.validity]}
              className="text-[13px]"
            >
              {l.validity === "valid" ? "Tradable" : l.validity}
            </StatusPill>
          </div>
          <dl className="figures mt-[8px] flex flex-col">
            {[
              ["Asset", assetName(l.asset)],
              ["Asking price", units(l.price)],
              ["Debt still owed", loan ? units(loan.remainingDebt) : "—"],
              ["Agreement", short(l.loanId)],
              ["Seller", short(l.seller)],
              ["Listed", utc(String(Date.parse(l.createdAt)))],
              ["Expires", utc(l.expiresAtMs)],
              ["Current output", short(l.currentRef)],
              ["Holds funds", "No"],
            ].map(([k, v]) => (
              <div
                key={k}
                className="flex min-h-[32px] items-center justify-between gap-3 border-b border-[color:var(--tc-f0e2e8)] py-[5px] last:border-0"
              >
                <dt className="text-[14px] whitespace-nowrap text-[color:var(--tc-5a464e)]">
                  {k}
                </dt>
                <dd className="min-w-0 truncate text-right text-[14px] font-semibold text-[color:var(--tc-2a0d14)]">
                  {v}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-[12px] flex flex-col gap-[10px]">
            {scan ? (
              <a
                href={scan}
                target="_blank"
                rel="noreferrer"
                className={accentAction}
              >
                View on Cardanoscan
                <ExternalLink aria-hidden className="size-[16px]" />
              </a>
            ) : null}
            <Link to={`/app/explorer/${l.loanId}`} className={quietAction}>
              <Box aria-hidden className="size-[17px]" />
              View agreement in 3D
            </Link>
          </div>
        </GlassPanel>
      </div>
    </div>
  );
}

/** Ledger time to the minute, as the agreement screens show it. */
const utc = (ms: string) =>
  `${new Date(Number(ms)).toISOString().slice(0, 16).replace("T", " ")} UTC`;

const STEPS = [
  {
    who: "Buyer",
    text: "The buyer builds the exact transaction and signs it.",
  },
  {
    who: "Seller and borrower",
    text: "The buyer shares the session link with the seller and the borrower. Each checks the same body in their own browser and signs it.",
  },
  {
    who: "Buyer submits",
    text: "Each pastes their signature back to the buyer, who submits once all three are present. The server never sees a signature.",
  },
];

const VALIDITY_TONE: Record<Listing["validity"], Tone> = {
  valid: "green",
  stale: "amber",
  closed: "grey",
  expired: "grey",
  withdrawn: "grey",
  filled: "rose",
};

const assetName = (unit: string) =>
  unit === NATIVE_LANE.principalUnit || unit.endsWith("745553444d")
    ? "tUSDM"
    : short(unit);

function Consent({
  listing,
  loan,
  packet,
}: {
  listing: Listing;
  loan: LoanView;
  packet: Packet;
}) {
  const { state: wallet } = useWallet();
  const tip = useTipSlot();
  const [state, setState] = useState<
    | { step: "review" }
    | { step: "signing" }
    | { step: "signed"; text: string }
    | { step: "failed"; code: string; message: string }
  >({ step: "review" });
  const check = useMemo(() => {
    if (wallet.status !== "connected") return null;
    try {
      const xray = decodeTransaction(packet.cbor);
      const mismatches: Mismatch[] = checkLoanTx(
        xray,
        expectation(wallet.snapshot, loan, listing, packet.buyer, false),
      );
      if (packet.listingId !== listing.listingId)
        mismatches.push({
          field: "listing",
          expected: listing.listingId,
          actual: packet.listingId,
        });
      if (packet.purchase !== listing.price)
        mismatches.push({
          field: "purchase",
          expected: listing.price,
          actual: packet.purchase,
        });
      return { xray, mismatches };
    } catch {
      return null;
    }
  }, [wallet, packet, loan, listing]);
  if (wallet.status !== "connected") return null;
  const me = ownerOf(wallet.snapshot);
  const signers = signersOf(loan, listing, paymentKeyOf(packet.buyer));
  const mine = signers.find((s) => s.key === me);
  if (!check)
    return (
      <Failure
        code="TX_BODY_MISMATCH"
        message="The shared transaction cannot be read. Do not sign it."
      />
    );
  const expired = tip.data !== undefined && tip.data >= upperOf(check.xray);

  const sign = async () => {
    setState({ step: "signing" });
    try {
      const fresh = decodeTransaction(packet.cbor);
      if (fresh.bodyHash !== check.xray.bodyHash) throw new Error("changed");
      let witness: unknown;
      try {
        witness = await withTimeout(
          wallet.api.signTx(packet.cbor, true),
          SIGN_MS,
          "the signing request",
        );
      } catch (error) {
        throw walletError(error, "sign");
      }
      if (typeof witness !== "string" || !HEX.test(witness))
        throw new WalletError(
          "INVALID_RESPONSE",
          "The wallet returned an invalid signature.",
        );
      const keys = verifyWitnessSet(witness.toLowerCase(), fresh.bodyHash).map(
        (w) => w.keyHash,
      );
      if (!keys.includes(me))
        return setState({
          step: "failed",
          code: "INVALID_WITNESS",
          message: "The wallet did not sign with your key. Nothing was shared.",
        });
      setState({
        step: "signed",
        text: witnessText(me, witness.toLowerCase()),
      });
    } catch (error) {
      if (error instanceof WalletError)
        return setState({
          step: "failed",
          code: error.code,
          message: error.message,
        });
      setState({
        step: "failed",
        code: "INVALID_WITNESS",
        message:
          "The wallet's signature does not match this transaction. It was discarded.",
      });
    }
  };

  return (
    <GlassPanel aria-labelledby="consent-title" data-testid="consent">
      <PanelHead id="consent-title" icon={PenLine}>
        {mine
          ? `Review and sign as the ${mine.role}`
          : "You are not a party to this sale"}
      </PanelHead>
      <p className="mt-[6px] text-[14.5px] text-[color:var(--tc-2a0d14)]">
        Buyer {short(paymentKeyOf(packet.buyer))} pays{" "}
        <span className="figures">{units(listing.price)}</span> to the seller.
        Afterwards the buyer holds the position; nothing else in the agreement
        changes. None of your own outputs are spent.
      </p>
      <Deadline upperSlot={upperOf(check.xray)} tip={tip.data} />
      <XRayReview
        xray={check.xray}
        mismatches={check.mismatches}
        ownAddress={wallet.snapshot.changeAddress}
      />
      {check.mismatches.length ? (
        <ul
          className="mt-2 space-y-1 text-xs text-danger"
          data-testid="mismatches"
        >
          {check.mismatches.map((m) => (
            <li key={m.field}>
              {m.field}: expected {m.expected}, found {m.actual}
            </li>
          ))}
        </ul>
      ) : null}
      {state.step === "failed" ? (
        <Failure code={state.code} message={state.message} />
      ) : null}
      {state.step === "signed" ? (
        <div className="mt-3 flex flex-col gap-2">
          <p role="status" className="text-sm text-success">
            Signed. Send this signature to the buyer; it is useless for any
            other transaction.
          </p>
          <textarea
            readOnly
            data-testid="my-witness"
            aria-label="Your signature for the buyer"
            value={state.text}
            className="h-24 w-full break-all rounded-lg border border-line bg-canvas p-2 font-mono text-xs"
          />
          <Button
            variant="secondary"
            onClick={() => void navigator.clipboard?.writeText(state.text)}
          >
            Copy signature
          </Button>
        </div>
      ) : (
        <div className="mt-3">
          <Button
            disabled={
              !mine ||
              mine.role === "buyer" ||
              check.mismatches.length > 0 ||
              expired ||
              state.step === "signing"
            }
            onClick={() => void sign()}
          >
            {state.step === "signing"
              ? "Waiting for your wallet…"
              : "Approve and sign in wallet"}
          </Button>
        </div>
      )}
    </GlassPanel>
  );
}

function Buyer({ listing, loan }: { listing: Listing; loan: LoanView }) {
  const { state: wallet, refresh } = useWallet();
  const tip = useTipSlot();
  const scope = useChainScope();
  const queryClient = useQueryClient();
  const [stored, setStoredState] = useState<Stored | null>(() =>
    loadStored(listing.listingId),
  );
  const [review, setReview] = useState<{
    xray: XRay;
    mismatches: Mismatch[];
    cbor: string;
  } | null>(null);
  const [step, setStep] = useState<
    | "idle"
    | "building"
    | "review"
    | "signing"
    | "collect"
    | "submitting"
    | "pending"
    | "confirmed"
  >(stored ? "collect" : "idle");
  const [failure, setFailure] = useState<{
    code: string;
    message: string;
  } | null>(null);
  const [paste, setPaste] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [pendingUpper, setPendingUpper] = useState<number | null>(null);

  const setStored = useCallback(
    (s: Stored | null) => {
      saveStored(s, listing.listingId);
      setStoredState(s);
    },
    [listing.listingId],
  );

  // Track the submitted transaction until the ledger confirms it.
  useEffect(() => {
    if (step !== "pending" || !txHash) return;
    const timer = setInterval(async () => {
      try {
        const tx = await apiGet<ApiTx>(`/api/v1/tx/${txHash}`);
        if (tx.status === "confirmed") {
          setStep("confirmed");
          setStored(null);
          void refresh();
          if (scope)
            void queryClient.invalidateQueries({
              queryKey: chainKeys.all(scope),
            });
          return;
        }
        // Past its window (with a margin for indexing) it can never land.
        const tip = Number(
          (await apiGet<ApiParams>("/api/v1/protocol-parameters")).tip.slot,
        );
        if (pendingUpper !== null && tip > pendingUpper + 60) {
          setFailure({
            code: "TX_EXPIRED",
            message:
              "The network did not include the sale before its validity window closed, so nothing changed. Build it again.",
          });
          setStored(null);
          setStep("idle");
        }
      } catch {
        // Keep polling.
      }
    }, 5_000);
    return () => clearInterval(timer);
  }, [step, txHash, pendingUpper, refresh, scope, queryClient, setStored]);

  if (wallet.status !== "connected") return null;
  const me = ownerOf(wallet.snapshot);
  const buyer = wallet.snapshot.changeAddress;
  const signers = signersOf(loan, listing, me);
  // Only before a sale starts: once it confirms, the buyer is the lender.
  if (
    step === "idle" &&
    !stored &&
    signers.some((s, i) => s.key === me && i < 2)
  )
    return (
      <p
        className="dash-glass relative rounded-[18px] px-[20px] py-[16px] text-[14.5px]"
        data-testid="not-buyer"
      >
        You are already a party to this agreement, so you cannot buy this
        position. If you are the seller or the borrower, open the link the buyer
        shares with you.
      </p>
    );
  const ready = wallet.readiness.state === "ready";
  const expired =
    stored !== null && tip.data !== undefined && tip.data >= stored.upperSlot;

  const build = async () => {
    setFailure(null);
    setStored(null);
    setStep("building");
    try {
      const result = await apiPost<BuildResult>("/api/v1/build/assign", {
        wallet: walletPlan(wallet.snapshot),
        loan: loanTarget(loan),
        position: positionOf(listing),
        purchase: listing.price,
      });
      if (
        result.vaultAddress !== NATIVE_LANE.vaultAddress ||
        result.principalUnit !== NATIVE_LANE.principalUnit
      )
        throw new ApiFailure(
          409,
          "WRONG_NETWORK",
          "The server built for a different deployment.",
          false,
        );
      const xray = decodeTransaction(result.cbor);
      const mismatches = checkLoanTx(
        xray,
        expectation(wallet.snapshot, loan, listing, buyer, true),
      );
      setReview({ xray, mismatches, cbor: result.cbor });
      setStep("review");
    } catch (error) {
      setFailure(failureOf(error));
      setStep("idle");
    }
  };

  const signOwn = async () => {
    if (!review) return;
    setStep("signing");
    try {
      const fresh = decodeTransaction(review.cbor);
      if (
        checkLoanTx(
          fresh,
          expectation(wallet.snapshot, loan, listing, buyer, true),
        ).length
      )
        throw new Error("mismatch");
      let witness: unknown;
      try {
        witness = await withTimeout(
          wallet.api.signTx(review.cbor, true),
          SIGN_MS,
          "the signing request",
        );
      } catch (error) {
        throw walletError(error, "sign");
      }
      if (typeof witness !== "string" || !HEX.test(witness))
        throw new WalletError(
          "INVALID_RESPONSE",
          "The wallet returned an invalid signature.",
        );
      const check = checkWitness(
        witnessText(me, witness.toLowerCase()),
        fresh.bodyHash,
        fresh.requiredSigners,
      );
      if (!check.ok)
        throw new WalletError(
          "INVALID_RESPONSE",
          "The wallet did not sign this body with your key.",
        );
      setStored({
        listingId: listing.listingId,
        buyer,
        cbor: review.cbor,
        bodyHash: fresh.bodyHash,
        upperSlot: upperOf(fresh),
        witnesses: { [me]: check.witness },
      });
      setReview(null);
      setStep("collect");
    } catch (error) {
      setFailure(failureOf(error));
      setStep("review");
    }
  };

  const addWitnesses = () => {
    if (!stored) return;
    setPasteError(null);
    const lines = paste.split(/\s+/).filter(Boolean);
    const next = { ...stored.witnesses };
    for (const line of lines) {
      const check = checkWitness(
        line,
        stored.bodyHash,
        signers.map((s) => s.key),
      );
      if (!check.ok) {
        setPasteError(check.reason);
        return;
      }
      next[check.keyHash] = check.witness;
    }
    setStored({ ...stored, witnesses: next });
    setPaste("");
  };

  const submit = async () => {
    if (!stored) return;
    setFailure(null);
    setStep("submitting");
    try {
      const xray = decodeTransaction(stored.cbor);
      const sets = signers.map((s) => stored.witnesses[s.key]);
      if (sets.some((w) => !w) || xray.bodyHash !== stored.bodyHash)
        throw new Error("incomplete");
      const signed = attachWitnesses(
        stored.cbor,
        combineWitnessSets(sets as string[]),
      );
      if (
        !approvalCovers(
          { bodyHash: stored.bodyHash, approvedAt: 0 },
          decodeTransaction(signed),
        )
      )
        throw new Error("body changed");
      let submitted: unknown;
      try {
        submitted = await withTimeout(
          wallet.api.submitTx(signed),
          60_000,
          "the submission",
        );
      } catch (error) {
        throw walletError(error, "submit");
      }
      if (submitted !== stored.bodyHash)
        throw new WalletError(
          "INVALID_RESPONSE",
          "The wallet reported a different transaction ID.",
        );
      setTxHash(stored.bodyHash);
      setPendingUpper(stored.upperSlot);
      setStep("pending");
    } catch (error) {
      setFailure(failureOf(error));
      setStep("collect");
    }
  };

  const link = stored
    ? `${window.location.origin}/app/positions/${listing.listingId}#p=${encodePacket(
        {
          v: 1,
          listingId: listing.listingId,
          buyer: stored.buyer,
          purchase: listing.price,
          cbor: stored.cbor,
        },
      )}`
    : null;
  const have = stored ? signers.filter((s) => stored.witnesses[s.key]) : [];

  return (
    <GlassPanel
      aria-labelledby="buyer-title"
      data-testid="buyer"
      data-step={step}
    >
      <PanelHead id="buyer-title" icon={ShoppingCart}>
        Buy this position
      </PanelHead>
      <p className="mt-[6px] text-[14.5px] text-[color:var(--tc-2a0d14)]">
        You pay <span className="figures">{units(listing.price)}</span> to the
        seller and take over the position's remaining rights and duties. The
        position's prior premium is not yours.
      </p>
      {failure ? (
        <Failure code={failure.code} message={failure.message} />
      ) : null}

      {step === "idle" || step === "building" ? (
        <Button
          className="mt-3"
          disabled={
            !ready ||
            listing.validity !== "valid" ||
            step === "building" ||
            wallet.snapshot.collateral.length === 0
          }
          onClick={() => void build()}
        >
          {step === "building" ? "Building…" : "Build the sale"}
        </Button>
      ) : null}

      {review && (step === "review" || step === "signing") ? (
        <div className="mt-3">
          <Deadline upperSlot={upperOf(review.xray)} tip={tip.data} />
          <XRayReview
            xray={review.xray}
            mismatches={review.mismatches}
            ownAddress={buyer}
          />
          <div className="mt-3 flex gap-2">
            <Button
              disabled={step !== "review" || review.mismatches.length > 0}
              onClick={() => void signOwn()}
            >
              {step === "signing"
                ? "Waiting for your wallet…"
                : "Approve and sign in wallet"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setReview(null);
                setStep("idle");
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {stored && (step === "collect" || step === "submitting") ? (
        <div className="mt-3 flex flex-col gap-3">
          <Deadline upperSlot={stored.upperSlot} tip={tip.data} />
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">
              Share this link with the seller and the borrower
            </span>
            <input
              readOnly
              data-testid="share-link"
              value={link ?? ""}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs"
            />
          </label>
          <ul className="text-sm" data-testid="signers">
            {signers.map((s) => (
              <li
                key={s.role}
                data-signer={s.role}
                data-signed={Boolean(stored.witnesses[s.key])}
              >
                {stored.witnesses[s.key] ? "✓" : "○"} {s.role} {short(s.key)}
              </li>
            ))}
          </ul>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">
              Paste the signatures you received
            </span>
            <textarea
              name="witnesses"
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              className="h-24 w-full rounded-lg border border-line bg-canvas p-2 font-mono text-xs"
            />
          </label>
          {pasteError ? (
            <Failure code="INVALID_WITNESS" message={pasteError} />
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={!paste.trim() || expired}
              onClick={addWitnesses}
            >
              Add signatures
            </Button>
            <Button
              disabled={have.length !== 3 || expired || step === "submitting"}
              onClick={() => void submit()}
            >
              {step === "submitting"
                ? "Submitting…"
                : `Submit (${have.length} of 3 signatures)`}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setStored(null);
                setStep("idle");
              }}
            >
              Discard and start over
            </Button>
          </div>
        </div>
      ) : null}

      {step === "pending" && txHash ? (
        <div
          role="status"
          data-tx-state="pending"
          className="mt-3 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning"
        >
          <p className="font-medium">Submitted, not yet confirmed</p>
          <p className="figures break-all text-xs" data-testid="tx-hash">
            {txHash}
          </p>
        </div>
      ) : null}
      {step === "confirmed" && txHash ? (
        <div
          role="status"
          data-tx-state="confirmed"
          className="mt-3 rounded-lg bg-success-soft px-3 py-2 text-sm text-success"
        >
          <p className="font-medium">
            Confirmed on Preprod. The position is yours.
          </p>
          <p className="figures break-all text-xs" data-testid="tx-hash">
            {txHash}
          </p>
        </div>
      ) : null}
    </GlassPanel>
  );
}
