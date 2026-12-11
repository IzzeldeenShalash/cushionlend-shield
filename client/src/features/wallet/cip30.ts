/** CIP-30 surface used by the app. Wallet responses are untrusted input. */
export type Cip30Api = {
  getNetworkId(): Promise<number>;
  getUtxos(): Promise<string[] | null | undefined>;
  getCollateral?(params?: {
    amount: string;
  }): Promise<string[] | null | undefined>;
  getBalance(): Promise<string>;
  getUsedAddresses(): Promise<string[]>;
  getChangeAddress(): Promise<string>;
  signTx(tx: string, partialSign?: boolean): Promise<string>;
  /** CIP-30 signData: a CIP-8 COSE_Sign1 and COSE_Key over `payload` (hex). */
  signData?(
    address: string,
    payload: string,
  ): Promise<{ signature: string; key: string }>;
  submitTx(tx: string): Promise<string>;
  experimental?: { getCollateral?(): Promise<string[] | null | undefined> };
};

export type Cip30Provider = {
  name?: string;
  icon?: string;
  apiVersion?: string;
  enable(): Promise<Cip30Api>;
  isEnabled(): Promise<boolean>;
};

export type DiscoveredWallet = { key: string; name: string; icon?: string };

export type WalletErrorCode =
  | "NOT_FOUND"
  | "REFUSED"
  | "ACCOUNT_CHANGED"
  | "USER_DECLINED"
  | "SUBMIT_REFUSED"
  | "TIMEOUT"
  | "INVALID_RESPONSE"
  | "INTERNAL";

export class WalletError extends Error {
  constructor(
    readonly code: WalletErrorCode,
    message: string,
  ) {
    super(message);
  }
}

type Injected = Record<string, Cip30Provider | undefined>;

const KEY = /^[a-z0-9_-]{1,40}$/i;
const ICON =
  /^data:image\/(?:svg\+xml|png|webp|jpeg);base64,[A-Za-z0-9+/=]{1,200000}$/;

/** List injected CIP-30 providers. Names and icons are sanitized for display. */
export function discoverWallets(
  root: unknown = globalThis,
): DiscoveredWallet[] {
  const injected = (root as { cardano?: Injected }).cardano;
  if (!injected || typeof injected !== "object") return [];
  const out: DiscoveredWallet[] = [];
  for (const key of Object.keys(injected)) {
    const provider = injected[key];
    if (!KEY.test(key) || typeof provider?.enable !== "function") continue;
    const name =
      typeof provider.name === "string"
        ? provider.name.slice(0, 40).replace(/[^\p{L}\p{N} ._-]/gu, "")
        : key;
    out.push({
      key,
      name: name || key,
      icon:
        typeof provider.icon === "string" && ICON.test(provider.icon)
          ? provider.icon
          : undefined,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function providerFor(
  key: string,
  root: unknown = globalThis,
): Cip30Provider {
  const provider = (root as { cardano?: Injected }).cardano?.[key];
  if (!KEY.test(key) || typeof provider?.enable !== "function")
    throw new WalletError(
      "NOT_FOUND",
      "That wallet is no longer available in this browser.",
    );
  return provider;
}

/** Map CIP-30 APIError, TxSignError and TxSendError shapes to app codes. */
export function walletError(
  error: unknown,
  during: "enable" | "sign" | "signData" | "submit" | "read",
): WalletError {
  if (error instanceof WalletError) return error;
  const code =
    typeof (error as { code?: unknown })?.code === "number"
      ? (error as { code: number }).code
      : null;
  // TxSignError 2 and DataSignError 3 are both "user declined".
  if (
    (during === "sign" && code === 2) ||
    (during === "signData" && code === 3)
  )
    return new WalletError(
      "USER_DECLINED",
      "You declined to sign in your wallet.",
    );
  if (during === "submit" && (code === 1 || code === 2))
    return new WalletError(
      "SUBMIT_REFUSED",
      "The wallet could not submit this transaction.",
    );
  if (code === -3)
    return new WalletError("REFUSED", "The wallet refused the request.");
  if (code === -4)
    return new WalletError(
      "ACCOUNT_CHANGED",
      "The wallet account changed. Reconnect to continue.",
    );
  return new WalletError("INTERNAL", "The wallet reported an error.");
}

export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  what: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new WalletError(
                "TIMEOUT",
                `The wallet did not answer ${what} in time.`,
              ),
            ),
          ms,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export const HEX = /^(?:[0-9a-f]{2})+$/i;

export function hexList(value: unknown, max: number): string[] {
  if (value === null || value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.length > max ||
    !value.every((item) => typeof item === "string" && HEX.test(item))
  )
    throw new WalletError(
      "INVALID_RESPONSE",
      "The wallet returned an invalid response.",
    );
  return value as string[];
}
