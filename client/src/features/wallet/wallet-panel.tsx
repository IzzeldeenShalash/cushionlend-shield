import * as Dialog from "@radix-ui/react-dialog";
import {
  ChevronDown,
  CircleAlert,
  FlaskConical,
  LogOut,
  Wallet,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/primitives";
import { type Translate, useT } from "../../i18n/context";
import type { MessageKey } from "../../i18n/en";
import { ada } from "../../lib/format";
import { enterDemo, isDemo } from "../demo/demo-mode";

const PaymentFlow = lazy(() => import("../transactions/payment-flow"));

import type { Readiness } from "./proof";
import { useWallet } from "./wallet-context";

const READINESS_TEXT: Record<Readiness["state"], MessageKey> = {
  ready: "wallet.ready",
  "wrong-network": "wallet.wrongNetwork",
  empty: "wallet.empty",
  unverified: "wallet.unverified",
};

function readinessDetail(r: Readiness, t: Translate): string {
  if (r.state === "ready") return t("wallet.readyDetail");
  if (r.state === "empty") return t("wallet.emptyDetail");
  if (r.state === "unverified") return t("wallet.unverifiedDetail");
  if (r.reason === "mainnet") return t("wallet.mainnetDetail");
  if (r.reason === "other-testnet") return t("wallet.otherTestnetDetail");
  return t("wallet.notTestDetail");
}

function shortAddr(a: string) {
  return `${a.slice(0, 14)}…${a.slice(-8)}`;
}

const OPEN_EVENT = "shield:open-wallet";

/** Opens the wallet panel, home of the Transaction X-Ray review. */
export function openWalletPanel() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

/** A ring of dots derived from the address: a recognisable, non-secret mark. */
export function AddressMark({ address }: { address: string }) {
  let h = 2166136261;
  for (const c of address) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const dots = Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2;
    const big = (h >>> i) & 1;
    return {
      key: i,
      x: 12 + Math.cos(a) * 8.6,
      y: 12 + Math.sin(a) * 8.6,
      r: big ? 1.55 : 1.05,
    };
  });
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-8 shrink-0">
      {dots.map((d) => (
        <circle key={d.key} cx={d.x} cy={d.y} r={d.r} fill="var(--tc-b3123a)" />
      ))}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <circle
          key={`in-${i}`}
          cx={12 + Math.cos((i / 6) * Math.PI * 2 + 0.5) * 4.6}
          cy={12 + Math.sin((i / 6) * Math.PI * 2 + 0.5) * 4.6}
          r={(h >>> (i + 14)) & 1 ? 1.3 : 0.9}
          fill="var(--tc-d2546f)"
        />
      ))}
    </svg>
  );
}

/** Header control: discovery, consent, proof, collateral and the X-Ray flow. */
export function WalletPanel({
  variant = "default",
}: {
  /**
   * "pill": the dashboard's address pill; "accent": the home page's red
   * Connect Wallet button, the pill once connected. Others keep the default.
   */
  variant?: "default" | "pill" | "accent";
} = {}) {
  const { state, wallets, connect, disconnect } = useWallet();
  const t = useT();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);
  const label =
    state.status === "connected"
      ? shortAddr(state.snapshot.changeAddress)
      : state.status === "connecting"
        ? t("wallet.connecting")
        : t("wallet.connect");
  const idle = state.status === "disconnected";
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        {variant === "accent" && state.status !== "connected" ? (
          <button
            type="button"
            data-testid="wallet-button"
            aria-label={idle ? t("wallet.connectTitle") : label}
            className="dash-accent relative flex h-[48px] items-center gap-[12px] rounded-[16px] px-[22px] text-[16px] font-semibold text-white"
          >
            <Wallet aria-hidden className="size-[22px]" />
            {idle ? t("wallet.connectTitle") : label}
          </button>
        ) : variant === "pill" || variant === "accent" ? (
          <button
            type="button"
            data-testid="wallet-button"
            aria-label={
              state.status === "connected"
                ? t("wallet.named", {
                    address: `${state.snapshot.changeAddress.slice(0, 7)}…${state.snapshot.changeAddress.slice(-4)}`,
                  })
                : label
            }
            className="dash-glass relative flex h-[46px] items-center gap-2.5 rounded-[16px] px-3.5 text-[15px] font-semibold text-ink hover:bg-white/80"
          >
            {state.status === "connected" ? (
              <AddressMark address={state.snapshot.changeAddress} />
            ) : (
              <Wallet aria-hidden className="size-5 text-accent" />
            )}
            <span className="figures hidden sm:inline">
              {state.status === "connected"
                ? `${state.snapshot.changeAddress.slice(0, 7)}…${state.snapshot.changeAddress.slice(-4)}`
                : label}
            </span>
            {state.status === "connected" &&
            state.readiness.state !== "ready" ? (
              <CircleAlert aria-hidden className="size-4 text-warning" />
            ) : null}
            <ChevronDown aria-hidden className="hidden size-4 sm:block" />
          </button>
        ) : (
          <Button
            variant="secondary"
            data-testid="wallet-button"
            aria-label={
              state.status === "connected"
                ? t("wallet.named", { address: label })
                : label
            }
          >
            <Wallet aria-hidden className="size-4" />
            <span className="hidden sm:inline figures">{label}</span>
            {state.status === "connected" &&
            state.readiness.state !== "ready" ? (
              <CircleAlert aria-hidden className="size-4 text-warning" />
            ) : null}
          </Button>
        )}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
        <Dialog.Content className="fixed right-0 top-0 z-50 h-full w-full max-w-md overflow-y-auto bg-surface p-5 shadow-xl focus:outline-none">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-lg font-medium">
              {t("wallet.title")}
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("wallet.close")}
              >
                <X aria-hidden className="size-5" />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-1 text-sm text-ink-muted">
            {t("wallet.description")}
          </Dialog.Description>

          {state.status !== "connected" ? (
            <div className="mt-4">
              {state.status === "disconnected" && state.error ? (
                <p
                  role="alert"
                  data-error-code={state.error.code}
                  className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger"
                >
                  {state.error.message}
                </p>
              ) : null}
              {wallets.length ? (
                <ul className="space-y-2">
                  {wallets.map((w) => (
                    <li key={w.key}>
                      <Button
                        variant="secondary"
                        className="w-full justify-start"
                        disabled={state.status === "connecting"}
                        onClick={() => void connect(w.key)}
                      >
                        {w.icon ? (
                          <img src={w.icon} alt="" className="size-5" />
                        ) : (
                          <Wallet aria-hidden className="size-5" />
                        )}
                        {state.status === "connecting" && state.key === w.key
                          ? t("wallet.waiting", { name: w.name })
                          : t("wallet.connectNamed", { name: w.name })}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex flex-col gap-2 text-sm">
                  <p data-testid="read-only-note">
                    <strong className="font-semibold">
                      {t("wallet.readOnly")}
                    </strong>{" "}
                    {t("wallet.readOnlyBody")}
                  </p>
                  <p>{t("wallet.howToSign")}</p>
                </div>
              )}
              {isDemo() ? null : (
                <button
                  type="button"
                  onClick={() => enterDemo()}
                  data-testid="demo-enter"
                  className="mt-4 flex w-full items-center gap-2 rounded-xl border border-dashed border-[color:var(--tc-e36a86)] px-3 py-2 text-start text-sm font-semibold text-[color:var(--tc-a3112e)] hover:bg-white/70"
                >
                  <FlaskConical aria-hidden className="size-4 shrink-0" />
                  <span>
                    {t("wallet.demo")}
                    <span className="block text-xs font-normal text-ink-muted">
                      {t("wallet.demoNote")}
                    </span>
                  </span>
                </button>
              )}
            </div>
          ) : (
            <div className="mt-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  tone={
                    state.readiness.state === "ready" ? "success" : "warning"
                  }
                  data-testid="wallet-readiness"
                >
                  {t(READINESS_TEXT[state.readiness.state])}
                </Badge>
                <span className="text-sm text-ink-muted">{state.name}</span>
              </div>
              <p className="mt-2 text-sm">
                {readinessDetail(state.readiness, t)}
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-ink-muted">{t("wallet.balance")}</dt>
                  <dd
                    className="figures font-medium"
                    data-testid="wallet-balance"
                  >
                    {ada(state.snapshot.lovelace.toString())}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted">{t("wallet.tokens")}</dt>
                  <dd className="figures">{state.snapshot.assetCount}</dd>
                </div>
                <div>
                  <dt className="text-ink-muted">{t("wallet.outputs")}</dt>
                  <dd className="figures">{state.snapshot.utxos.length}</dd>
                </div>
                <div>
                  <dt className="text-ink-muted">{t("wallet.collateral")}</dt>
                  <dd data-testid="wallet-collateral">
                    {state.snapshot.collateral.length
                      ? t("wallet.collateralSet", {
                          count: state.snapshot.collateral.length,
                        })
                      : t("wallet.collateralNotSet")}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-ink-muted">{t("wallet.address")}</dt>
                  <dd
                    className="figures break-all text-xs"
                    data-testid="wallet-address"
                  >
                    {state.snapshot.changeAddress}
                  </dd>
                </div>
              </dl>
              {!state.snapshot.collateral.length ? (
                <p
                  role="note"
                  data-testid="collateral-note"
                  className="mt-3 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning"
                >
                  {t("wallet.collateralNote")}
                </p>
              ) : null}
              <Button variant="secondary" className="mt-4" onClick={disconnect}>
                <LogOut aria-hidden className="size-4" />{" "}
                {t("wallet.disconnect")}
              </Button>
              <Suspense
                fallback={
                  <p className="mt-5 text-sm text-ink-muted">
                    {t("wallet.loadingTools")}
                  </p>
                }
              >
                <PaymentFlow />
              </Suspense>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
