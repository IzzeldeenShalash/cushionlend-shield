import {
  bytesToHex,
  type Encodable,
  encodeCbor,
  hexToBytes,
} from "@cushionlend/shared/xray";
import preprod from "../../../../deployments/preprod.json";
import { DEMO_KEY, demoResponse } from "./dataset";
import { DEMO_WALLET } from "./demo-mode";

const meta = () => ({
  network: "preprod",
  asOf: new Date().toISOString(),
  stale: false,
  requestId: "demo",
});

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

/** A short, varied wait, so loading states look like a real network. */
const latency = () =>
  new Promise((r) => setTimeout(r, 90 + Math.floor(Math.random() * 160)));

/**
 * Answer the app's server requests from the demo dataset; what it does not
 * hold is refused, except the passes below.
 */
function interceptFetch() {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const url = new URL(raw, window.location.href);
    const ours = url.origin === window.location.origin;
    if (ours && url.pathname === "/health") {
      await latency();
      return respond(200, {
        ok: true,
        data: { status: "ok", network: "preprod", provider: "demo" },
        meta: meta(),
      });
    }
    if (!ours || !url.pathname.startsWith("/api/v1/")) return real(input, init);
    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    let body: unknown = null;
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = null;
      }
    }
    const answer = demoResponse(method, url.pathname + url.search, body);
    if (answer) {
      await latency();
      return respond(answer.status, answer.body);
    }
    // The assistant, and the real deployment's own transactions (shown on
    // the contracts screen), still come from the real server.
    if (
      url.pathname.startsWith("/api/v1/assistant/") ||
      url.pathname.startsWith("/api/v1/tx/") ||
      url.pathname.startsWith("/api/v1/explorer/tx/")
    )
      return real(input, init);
    await latency();
    return respond(404, {
      ok: false,
      error: {
        code: "NOT_FOUND",
        message: "This is not part of the demo data.",
        retryable: false,
        requestId: "demo",
      },
    });
  };
}

/** Live updates: the demo chain is quiet, so the stream opens and idles. */
function quietEvents() {
  const Real = window.EventSource;
  if (!Real) return;
  class DemoEvents extends EventTarget {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSED = 2;
    readonly CONNECTING = 0;
    readonly OPEN = 1;
    readonly CLOSED = 2;
    readonly url: string;
    readonly withCredentials = false;
    readyState = 0;
    onopen: ((e: Event) => void) | null = null;
    onmessage: ((e: MessageEvent) => void) | null = null;
    onerror: ((e: Event) => void) | null = null;
    constructor(url: string | URL) {
      super();
      this.url = String(url);
      setTimeout(() => {
        if (this.readyState === 2) return;
        this.readyState = 1;
        const e = new Event("open");
        this.onopen?.(e);
        this.dispatchEvent(e);
      }, 60);
    }
    close() {
      this.readyState = 2;
    }
  }
  window.EventSource = DemoEvents as unknown as typeof EventSource;
}

/** Output rows the demo wallet holds: ADA and tUSDM at its own address. */
const ROWS = [
  { tx: "de".repeat(32), ix: 0, ada: 1_250_000_000n, tusdm: 25_000n },
  { tx: "de".repeat(32), ix: 1, ada: 8_000_000n, tusdm: 0n },
];

function value(ada: bigint, tusdm: bigint): Encodable {
  const unit = preprod.native.principalUnit;
  if (!tusdm) return { u: ada };
  return {
    a: [
      { u: ada },
      {
        m: [
          [
            { b: hexToBytes(unit.slice(0, 56)) },
            { m: [[{ b: hexToBytes(unit.slice(56)) }, { u: tusdm }]] },
          ],
        ],
      },
    ],
  };
}

/**
 * A read-only CIP-30 wallet for the demo account: it reports its address,
 * balance and outputs, and refuses every signature.
 */
function installWallet() {
  const address = hexToBytes(`60${DEMO_KEY}`);
  const refuse = () =>
    Promise.reject({
      code: 2,
      info: "Demo mode is read-only: signing is disabled.",
    });
  const api = {
    getNetworkId: async () => 0,
    getChangeAddress: async () => bytesToHex(address),
    getUsedAddresses: async () => [bytesToHex(address)],
    getUnusedAddresses: async () => [],
    getRewardAddresses: async () => [],
    getBalance: async () =>
      bytesToHex(
        encodeCbor(
          value(
            ROWS.reduce((n, r) => n + r.ada, 0n),
            ROWS.reduce((n, r) => n + r.tusdm, 0n),
          ),
        ),
      ),
    getUtxos: async () => ROWS.map(utxo),
    // The small ADA-only output is set aside as collateral.
    getCollateral: async () => ROWS.slice(1, 2).map(utxo),
    signTx: refuse,
    signData: refuse,
    submitTx: refuse,
  };
  function utxo(r: (typeof ROWS)[number]) {
    return bytesToHex(
      encodeCbor({
        a: [
          { a: [{ b: hexToBytes(r.tx) }, { u: r.ix }] },
          {
            m: [
              [{ u: 0 }, { b: address }],
              [{ u: 1 }, value(r.ada, r.tusdm)],
            ],
          },
        ],
      }),
    );
  }
  const root = window as unknown as { cardano?: Record<string, unknown> };
  root.cardano = root.cardano ?? {};
  root.cardano[DEMO_WALLET] = {
    name: "Shield Demo Wallet",
    apiVersion: "0.1.0",
    enable: async () => api,
    isEnabled: async () => true,
  };
}

/** Switch this tab to the demo account. Runs once, before the app renders. */
export function installDemo() {
  interceptFetch();
  quietEvents();
  installWallet();
}
