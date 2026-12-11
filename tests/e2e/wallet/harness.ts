/**
 * A CIP-30 test wallet for Playwright. It holds its own fresh Ed25519 key,
 * reads its real outputs from Preprod, signs exactly what it is given (or a
 * deliberately wrong body in tamper modes) and submits to Preprod. Modes
 * reproduce the wallets and failures the wallet-connection checks name.
 */
import { randomBytes } from "node:crypto";
import {
  bytesToHex,
  decodeTransaction,
  type Encodable,
  encodeAddress,
  encodeCbor,
  hexToBytes,
  signDataWith,
} from "@cushionlend/shared/xray";
import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";
import type { Page } from "@playwright/test";

export type WalletMode = {
  /** CIP-30 network ID the wallet reports. */
  networkId: 0 | 1;
  /** Real Preprod outputs, none, outputs from another testnet, or fixed rows (mocked API tests). */
  utxos: "chain" | "empty" | "other-testnet" | "fixed";
  collateral: boolean;
  refuseConsent: boolean;
  declineSign: boolean;
  /** Sign a different body than the one requested (a hostile or buggy wallet). */
  signOtherBody: boolean;
};

export const PREPROD_WALLET: WalletMode = {
  networkId: 0,
  utxos: "chain",
  collateral: true,
  refuseConsent: false,
  declineSign: false,
  signOtherBody: false,
};

export type Row = {
  tx_hash: string;
  tx_index: number;
  value: string;
  asset_list?: { policy_id: string; asset_name: string; quantity: string }[];
  datum_hash?: string | null;
  inline_datum?: { bytes: string } | null;
  reference_script?: unknown;
};

class CipError {
  constructor(
    readonly code: number,
    readonly info: string,
  ) {}
}

export class TestWallet {
  mode: WalletMode = { ...PREPROD_WALLET };
  /** Outputs served in "fixed" mode. */
  fixedRows: Row[] = [];
  /** Every CIP-30 method called, in order (signing requests included). */
  readonly calls: string[] = [];
  #seed: Uint8Array;
  readonly submitted: string[] = [];

  constructor(
    seedHex: string,
    readonly gateway: string,
  ) {
    this.#seed = hexToBytes(seedHex);
  }

  get vkey() {
    return ed25519.getPublicKey(this.#seed);
  }
  get keyHash() {
    return blake2b(this.vkey, { dkLen: 28 });
  }
  addressBytes(networkId = this.mode.networkId) {
    return Uint8Array.from([0x60 | networkId, ...this.keyHash]);
  }
  get address() {
    return bytesToHex(this.addressBytes(0));
  }

  /** Switch to another account: a different key with no funds. */
  switchAccount(seedHex = randomBytes(32).toString("hex")) {
    this.#seed = hexToBytes(seedHex);
  }

  async #gateway(path: string, body: object) {
    const response = await fetch(new URL(path, this.gateway), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
    });
    return {
      status: response.status,
      json: (await response.json().catch(() => null)) as unknown,
    };
  }

  #cache: { at: number; key: string; rows: Promise<Row[]> } | null = null;

  /** Real Preprod outputs, cached for a few seconds across one CIP-30 burst. */
  async chainRows(fresh = false): Promise<Row[]> {
    const key = this.address;
    if (
      !fresh &&
      this.#cache &&
      this.#cache.key === key &&
      Date.now() - this.#cache.at < 5_000
    )
      return this.#cache.rows;
    const rows = this.#readRows();
    this.#cache = { at: Date.now(), key, rows };
    return rows;
  }

  async #readRows(): Promise<Row[]> {
    const { json } = await this.#gateway("address_utxos", {
      _addresses: [encodeAddress(this.addressBytes(0))],
      _extended: true,
    });
    return Array.isArray(json) ? (json as Row[]) : [];
  }

  #encodeUtxo(row: Row): string {
    const assets = new Map<string, [Encodable, Encodable][]>();
    for (const a of row.asset_list ?? []) {
      const list = assets.get(a.policy_id) ?? [];
      list.push([{ b: hexToBytes(a.asset_name) }, { u: BigInt(a.quantity) }]);
      assets.set(a.policy_id, list);
    }
    const coin: Encodable = { u: BigInt(row.value) };
    const value: Encodable = assets.size
      ? {
          a: [
            coin,
            {
              m: [...assets].map(
                ([p, names]) =>
                  [{ b: hexToBytes(p) }, { m: names }] as [
                    Encodable,
                    Encodable,
                  ],
              ),
            },
          ],
        }
      : coin;
    return bytesToHex(
      encodeCbor({
        a: [
          { a: [{ b: hexToBytes(row.tx_hash) }, { u: row.tx_index }] },
          {
            m: [
              [{ u: 0 }, { b: this.addressBytes() }],
              [{ u: 1 }, value],
              // Like a real wallet, report the output's datum as it is.
              ...(row.inline_datum?.bytes
                ? [
                    [
                      { u: 2 },
                      {
                        a: [
                          { u: 1 },
                          {
                            // #6.24(bytes): the encoder has no tag form.
                            raw: new Uint8Array([
                              0xd8,
                              0x18,
                              ...encodeCbor({
                                b: hexToBytes(row.inline_datum.bytes),
                              }),
                            ]),
                          },
                        ],
                      },
                    ] as [Encodable, Encodable],
                  ]
                : row.datum_hash
                  ? [
                      [
                        { u: 2 },
                        { a: [{ u: 0 }, { b: hexToBytes(row.datum_hash) }] },
                      ] as [Encodable, Encodable],
                    ]
                  : []),
            ],
          },
        ],
      }),
    );
  }

  async #rows(): Promise<Row[]> {
    if (this.mode.utxos === "empty") return [];
    if (this.mode.utxos === "fixed") return this.fixedRows;
    if (this.mode.utxos === "other-testnet" || this.mode.networkId === 1)
      return [
        {
          tx_hash: randomBytes(32).toString("hex"),
          tx_index: 0,
          value: "25000000",
        },
        {
          tx_hash: randomBytes(32).toString("hex"),
          tx_index: 1,
          value: "8000000",
        },
      ];
    return this.chainRows();
  }

  #witness(bodyHash: string) {
    const signature = ed25519.sign(hexToBytes(bodyHash), this.#seed);
    return bytesToHex(
      encodeCbor({
        m: [[{ u: 0 }, { a: [{ a: [{ b: this.vkey }, { b: signature }] }] }]],
      }),
    );
  }

  async call(method: string, args: unknown[]): Promise<unknown> {
    this.calls.push(method);
    switch (method) {
      case "enable":
        if (this.mode.refuseConsent)
          throw new CipError(-3, "User refused access");
        return true;
      case "getNetworkId":
        return this.mode.networkId;
      case "getChangeAddress":
        return bytesToHex(this.addressBytes());
      case "getUsedAddresses":
        return [bytesToHex(this.addressBytes())];
      case "getUtxos":
        return (await this.#rows()).map((r) => this.#encodeUtxo(r));
      case "getBalance": {
        const rows = await this.#rows();
        return bytesToHex(
          encodeCbor({ u: rows.reduce((n, r) => n + BigInt(r.value), 0n) }),
        );
      }
      case "getCollateral": {
        if (!this.mode.collateral) return [];
        const row = (await this.#rows()).find(
          // Like a real wallet: a plain ADA-only output, never a tagged one.
          (r) =>
            !r.asset_list?.length &&
            !r.inline_datum &&
            BigInt(r.value) >= 5_000_000n,
        );
        return row ? [this.#encodeUtxo(row)] : [];
      }
      case "signTx": {
        if (this.mode.declineSign)
          throw new CipError(2, "User declined to sign");
        const xray = decodeTransaction(String(args[0]));
        const hash = this.mode.signOtherBody
          ? bytesToHex(blake2b(hexToBytes(`${xray.bodyHash}00`), { dkLen: 32 }))
          : xray.bodyHash;
        return this.#witness(hash);
      }
      case "signData": {
        // CIP-30 signData: a CIP-8 COSE_Sign1 over the exact payload bytes,
        // with the address in the protected header, and the COSE_Key.
        if (this.mode.declineSign)
          throw new CipError(3, "User declined to sign");
        const address = String(args[0]);
        if (address !== bytesToHex(this.addressBytes()))
          throw new CipError(2, "Address is not this wallet's key address");
        return signDataWith(
          this.#seed,
          encodeAddress(hexToBytes(address)),
          hexToBytes(String(args[1])),
        );
      }
      case "submitTx": {
        const cbor = String(args[0]);
        const { json } = await this.#gateway("ogmios", {
          jsonrpc: "2.0",
          id: 1,
          method: "submitTransaction",
          params: { transaction: { cbor } },
        });
        const id = (
          json as { result?: { transaction?: { id?: string } } } | null
        )?.result?.transaction?.id;
        if (!id) {
          // The ledger's reason, for the test log; it holds no key material.
          console.error(
            "[shield-test-wallet] submit rejected:",
            JSON.stringify(
              (json as { error?: unknown } | null)?.error ?? json,
            ).slice(0, 600),
          );
          throw new CipError(2, "Transaction rejected by the node");
        }
        this.submitted.push(id);
        return id;
      }
      default:
        throw new CipError(-1, `Unsupported method ${method}`);
    }
  }

  /** Inject `window.cardano.shieldtest`, bridged to this object. */
  async install(page: Page) {
    await page.exposeFunction(
      "__shieldWalletCall",
      async (method: string, args: unknown[]) => {
        try {
          return { ok: true, value: await this.call(method, args) };
        } catch (error) {
          if (error instanceof CipError)
            return { ok: false, error: { code: error.code, info: error.info } };
          console.error(
            `[shield-test-wallet] ${method} failed:`,
            String((error as Error)?.stack ?? error).slice(0, 600),
          );
          return {
            ok: false,
            error: { code: -2, info: "Internal wallet error" },
          };
        }
      },
    );
    await page.addInitScript(() => {
      type Bridge = (
        m: string,
        a: unknown[],
      ) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>;
      const bridge = (window as unknown as { __shieldWalletCall: Bridge })
        .__shieldWalletCall;
      const call = async (method: string, ...args: unknown[]) => {
        const result = await bridge(method, args);
        if (!result.ok) throw result.error;
        return result.value;
      };
      const api = {
        getNetworkId: () => call("getNetworkId"),
        getUtxos: () => call("getUtxos"),
        getCollateral: () => call("getCollateral"),
        getBalance: () => call("getBalance"),
        getUsedAddresses: () => call("getUsedAddresses"),
        getChangeAddress: () => call("getChangeAddress"),
        signTx: (tx: string, partial?: boolean) => call("signTx", tx, partial),
        signData: (address: string, payload: string) =>
          call("signData", address, payload),
        submitTx: (tx: string) => call("submitTx", tx),
      };
      let enabled = false;
      const w = window as unknown as { cardano?: Record<string, unknown> };
      w.cardano = w.cardano ?? {};
      w.cardano.shieldtest = {
        name: "Shield Test Wallet",
        apiVersion: "1",
        icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNiAxNiI+PGNpcmNsZSBjeD0iOCIgY3k9IjgiIHI9IjgiIGZpbGw9IiMwZTZhNjMiLz48L3N2Zz4=",
        isEnabled: async () => enabled,
        enable: async () => {
          await call("enable");
          enabled = true;
          return api;
        },
      };
    });
  }
}
