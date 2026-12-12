import { useQuery } from "@tanstack/react-query";
import { apiGet, apiPost } from "../../lib/api";
import { useChainScope } from "../../lib/chain";
import { chainKeys } from "../../query-keys";
import {
  type Cip30Api,
  HEX,
  WalletError,
  walletError,
  withTimeout,
} from "../wallet/cip30";
import type { WalletSnapshot } from "../wallet/proof";
import {
  base64UrlToBytes,
  type Digest,
  isExpectedPushMessage,
  type Permission,
  type PushAction,
  type PushConfig,
  sameBytes,
} from "./push-model";

/**
 * Phone notifications and the weekly digest in the browser: the server's
 * settings, this browser's push subscription, and the signed requests that
 * register it. Notification permission is asked only from a click.
 */

const SIGN_MS = 300_000;

/** Whether this browser can receive Web Push at all. */
export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function permission(): Permission {
  if (!pushSupported()) return "default";
  const p = Notification.permission;
  return p === "granted" || p === "denied" ? p : "default";
}

export function usePushConfig() {
  return useQuery({
    queryKey: ["push", "config"],
    queryFn: ({ signal }) => apiGet<PushConfig>("/api/v1/push/config", signal),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** The app's service worker, once active; it holds the push subscription. */
async function registration(waitMs: number) {
  const ready = navigator.serviceWorker.ready;
  const timeout = new Promise<null>((done) =>
    setTimeout(() => done(null), waitMs),
  );
  const reg = await Promise.race([ready, timeout]);
  if (!reg)
    throw new WalletError(
      "INTERNAL",
      "The app's offline worker is not active yet. Reload the page and try again.",
    );
  return reg;
}

async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** This browser's subscription and whether the server has it, for a wallet. */
export function usePushDevice(enabled: boolean, perm: Permission) {
  return useQuery({
    queryKey: ["push", "device", perm],
    enabled: enabled && pushSupported() && perm === "granted",
    queryFn: async () => {
      const sub = await currentSubscription();
      if (!sub) return null;
      return apiPost<{ subscribed: boolean; address: string | null }>(
        "/api/v1/push/device",
        { endpoint: sub.endpoint },
      );
    },
    retry: false,
  });
}

export function useDigestStatus(address: string | null, enabled: boolean) {
  const scope = useChainScope();
  return useQuery({
    queryKey:
      scope && address
        ? [...chainKeys.all(scope), "digest-status", address]
        : ["chain", "pending", "digest-status"],
    enabled: Boolean(scope && address) && enabled,
    queryFn: ({ signal }) =>
      apiGet<{
        address: string;
        weekly: boolean;
        telegram: boolean;
        lastSentAt: string | null;
      }>(
        `/api/v1/digest/status?address=${encodeURIComponent(address ?? "")}`,
        signal,
      ),
    retry: false,
  });
}

export function useDigest(address: string | null) {
  const scope = useChainScope();
  return useQuery({
    queryKey:
      scope && address
        ? [...chainKeys.all(scope), "digest", address]
        : ["chain", "pending", "digest"],
    enabled: Boolean(scope && address),
    queryFn: ({ signal }) =>
      apiGet<Digest>(
        `/api/v1/digest?address=${encodeURIComponent(address ?? "")}`,
        signal,
      ),
    refetchInterval: 60_000,
  });
}

/** UTF-8 text as the lowercase hex CIP-30 signData takes as its payload. */
const payloadHex = (text: string) =>
  [...new TextEncoder().encode(text)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/**
 * Ask for a nonce, check the text is exactly the expected message, have the
 * wallet sign it with CIP-30 signData, and send the proof with `extra`.
 * Nothing is signed if the server asks for any other text.
 */
async function signed<T>(
  api: Cip30Api,
  snapshot: WalletSnapshot,
  action: PushAction,
  path: string,
  extra: Record<string, unknown> = {},
): Promise<T> {
  const challenge = await apiPost<{
    nonce: string;
    action: PushAction;
    message: string;
  }>("/api/v1/push/challenges", { address: snapshot.changeAddress, action });
  if (
    challenge.action !== action ||
    !isExpectedPushMessage(action, challenge.nonce, challenge.message)
  )
    throw new WalletError(
      "INVALID_RESPONSE",
      "The server asked to sign unexpected text. Nothing was signed.",
    );
  if (typeof api.signData !== "function")
    throw new WalletError(
      "INVALID_RESPONSE",
      "This wallet cannot sign messages (CIP-30 signData).",
    );
  let proof: unknown;
  try {
    proof = await withTimeout(
      api.signData(snapshot.changeAddressHex, payloadHex(challenge.message)),
      SIGN_MS,
      "the signing request",
    );
  } catch (error) {
    throw walletError(error, "signData");
  }
  const p = proof as { signature?: unknown; key?: unknown } | null;
  if (
    typeof p?.signature !== "string" ||
    typeof p.key !== "string" ||
    !HEX.test(p.signature) ||
    !HEX.test(p.key)
  )
    throw new WalletError(
      "INVALID_RESPONSE",
      "The wallet returned an invalid message signature.",
    );
  return apiPost<T>(path, {
    address: snapshot.changeAddress,
    nonce: challenge.nonce,
    signature: p.signature.toLowerCase(),
    key: p.key.toLowerCase(),
    ...extra,
  });
}

export class PushBlocked extends Error {}

/**
 * Turn phone notifications on: ask permission (this must run from the
 * user's click), subscribe with the server's key, then sign to bind this
 * device to the wallet.
 */
export async function enablePhone(
  api: Cip30Api,
  snapshot: WalletSnapshot,
  publicKey: string,
) {
  if (!pushSupported())
    throw new PushBlocked("This browser cannot receive push notifications.");
  const asked = await Notification.requestPermission();
  if (asked !== "granted")
    throw new PushBlocked(
      asked === "denied"
        ? "Notifications are blocked for this site. Allow them in the browser's site settings."
        : "Notifications were not allowed.",
    );
  const reg = await registration(15_000);
  const key = base64UrlToBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  const current = sub?.options.applicationServerKey;
  // A subscription made with another server key cannot receive from this one.
  if (sub && !sameBytes(current ? new Uint8Array(current) : null, key)) {
    await sub.unsubscribe().catch(() => undefined);
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key as Uint8Array<ArrayBuffer>,
  });
  const json = sub.toJSON();
  return signed<{ address: string; subscribed: boolean; devices: number }>(
    api,
    snapshot,
    "subscribe",
    "/api/v1/push/subscribe",
    {
      subscription: {
        endpoint: sub.endpoint,
        keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
      },
    },
  );
}

/** Turn phone notifications off for this device, with the wallet's proof. */
export async function disablePhone(api: Cip30Api, snapshot: WalletSnapshot) {
  const sub = await currentSubscription();
  if (!sub) return null;
  const r = await signed<{ subscribed: boolean }>(
    api,
    snapshot,
    "unsubscribe",
    "/api/v1/push/unsubscribe",
    { endpoint: sub.endpoint },
  );
  await sub.unsubscribe().catch(() => undefined);
  return r;
}

export const setDigest = (
  api: Cip30Api,
  snapshot: WalletSnapshot,
  on: boolean,
) =>
  signed<{ weekly: boolean; telegram: boolean }>(
    api,
    snapshot,
    on ? "digest-on" : "digest-off",
    on ? "/api/v1/digest/opt-in" : "/api/v1/digest/opt-out",
  );

export const telegramCode = (api: Cip30Api, snapshot: WalletSnapshot) =>
  signed<{ code: string; expiresAt: string; bot: string | null }>(
    api,
    snapshot,
    "telegram-link",
    "/api/v1/digest/telegram",
  );
