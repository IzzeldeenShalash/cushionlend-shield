import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  createPublicKey,
  type KeyObject,
  randomBytes,
  sign,
} from "node:crypto";

/**
 * Web Push with Node's own crypto, no third-party package: VAPID (RFC 8292)
 * signs a short-lived ES256 JWT for the push service, and the payload is
 * encrypted for the browser with "aes128gcm" (RFC 8291 over RFC 8188), so
 * the push service relays bytes it cannot read.
 */

export const b64url = (bytes: Uint8Array) =>
  Buffer.from(bytes).toString("base64url");
export const fromB64url = (text: string) => Buffer.from(text, "base64url");

const B64URL = /^[A-Za-z0-9_-]+$/;

/** Decode base64url of an exact length, or throw with the field's name. */
export function exactBytes(text: string, length: number, field: string) {
  const bytes = B64URL.test(text) ? fromB64url(text) : Buffer.alloc(0);
  if (bytes.length !== length)
    throw new Error(`${field} must be ${length} bytes of base64url.`);
  return bytes;
}

export type Vapid = {
  /** Uncompressed P-256 point, 65 bytes, base64url: the browser's key. */
  publicKey: string;
  /** The private scalar, 32 bytes, base64url. Never sent anywhere. */
  privateKey: string;
  /** Contact for the push service: a mailto: or https: URL. */
  subject: string;
};

/** The P-256 signing key from raw VAPID keys; throws when they disagree. */
export function vapidKey(vapid: Vapid): KeyObject {
  const point = exactBytes(vapid.publicKey, 65, "PUSH_VAPID_PUBLIC_KEY");
  const d = exactBytes(vapid.privateKey, 32, "PUSH_VAPID_PRIVATE_KEY");
  if (point[0] !== 0x04)
    throw new Error("PUSH_VAPID_PUBLIC_KEY must be an uncompressed P-256 key.");
  let key: KeyObject;
  try {
    key = createPrivateKey({
      key: {
        kty: "EC",
        crv: "P-256",
        d: b64url(d),
        x: b64url(point.subarray(1, 33)),
        y: b64url(point.subarray(33, 65)),
      },
      format: "jwk",
    });
  } catch {
    throw new Error("PUSH_VAPID keys are not a valid P-256 key pair.");
  }
  // The public key must be the one the private scalar derives.
  const derived = createECDH("prime256v1");
  derived.setPrivateKey(d);
  if (!derived.getPublicKey().equals(point))
    throw new Error("PUSH_VAPID_PUBLIC_KEY does not match the private key.");
  return key;
}

/** The public half as a KeyObject, for verifying (tests, the key script). */
export function vapidPublicKey(publicKey: string): KeyObject {
  const point = exactBytes(publicKey, 65, "publicKey");
  return createPublicKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: b64url(point.subarray(1, 33)),
      y: b64url(point.subarray(33, 65)),
    },
    format: "jwk",
  });
}

/**
 * The VAPID JWT for one push service origin: ES256 over
 * base64url(header).base64url(claims), the signature as raw r‖s.
 */
export function vapidJwt(
  vapid: Vapid,
  audience: string,
  nowMs: number,
  key: KeyObject = vapidKey(vapid),
  ttlSeconds = 12 * 3600,
) {
  const header = b64url(
    Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })),
  );
  const claims = b64url(
    Buffer.from(
      JSON.stringify({
        aud: audience,
        exp: Math.floor(nowMs / 1000) + ttlSeconds,
        sub: vapid.subject,
      }),
    ),
  );
  const input = `${header}.${claims}`;
  const signature = sign("sha256", Buffer.from(input), {
    key,
    dsaEncoding: "ieee-p1363",
  });
  return `${input}.${b64url(signature)}`;
}

/** The Authorization header value for a push request (RFC 8292 §3). */
export const vapidAuthorization = (jwt: string, publicKey: string) =>
  `vapid t=${jwt}, k=${publicKey}`;

const hmac = (key: Uint8Array, data: Uint8Array) =>
  createHmac("sha256", key).update(data).digest();

/** A browser's PushSubscription as JSON: endpoint and its two keys. */
export type PushTarget = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

/**
 * Encrypt one payload for one subscription (RFC 8291 §3.4, one record).
 * `salt` and `asPrivate` are fixed only by tests against the RFC's vector.
 */
export function encryptPayload(
  plaintext: Uint8Array,
  uaPublicB64: string,
  authSecretB64: string,
  fixed: { salt?: Uint8Array; asPrivate?: Uint8Array } = {},
): Buffer {
  const uaPublic = exactBytes(uaPublicB64, 65, "p256dh");
  const authSecret = exactBytes(authSecretB64, 16, "auth");
  const salt = Buffer.from(fixed.salt ?? randomBytes(16));
  const ecdh = createECDH("prime256v1");
  if (fixed.asPrivate) ecdh.setPrivateKey(Buffer.from(fixed.asPrivate));
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const secret = ecdh.computeSecret(uaPublic);

  // RFC 8291 §3.3 and §3.4: the input keying material, then the CEK and nonce.
  const prkKey = hmac(authSecret, secret);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    uaPublic,
    asPublic,
  ]);
  const ikm = hmac(prkKey, Buffer.concat([keyInfo, Buffer.of(1)]));
  const prk = hmac(salt, ikm);
  const cek = hmac(
    prk,
    Buffer.from("Content-Encoding: aes128gcm\0\x01", "utf8"),
  ).subarray(0, 16);
  const nonce = hmac(
    prk,
    Buffer.from("Content-Encoding: nonce\0\x01", "utf8"),
  ).subarray(0, 12);

  // One record: the plaintext and the last-record delimiter 0x02.
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const sealed = Buffer.concat([
    cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.of(2)])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  // RFC 8188 header: salt, record size, key ID length, key ID (as_public).
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, sealed]);
}

/** The largest plaintext sent; push services accept 4 KiB records. */
export const MAX_PAYLOAD = 3_000;

export type PushResult =
  | { outcome: "sent"; status: number }
  | { outcome: "gone"; status: number }
  | { outcome: "failed"; status: number | null };

/**
 * POST one encrypted message to the subscription's push service. 404 and
 * 410 mean the subscription is gone for good; other failures are counted.
 * Nothing from the response is logged or kept.
 */
export async function sendWebPush(
  target: PushTarget,
  payload: unknown,
  vapid: Vapid,
  options: {
    key?: KeyObject;
    nowMs?: number;
    ttlSeconds?: number;
    urgency?: "normal" | "high";
    topic?: string;
    fetch?: typeof fetch;
    timeoutMs?: number;
  } = {},
): Promise<PushResult> {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  if (body.length > MAX_PAYLOAD) throw new Error("Push payload too large.");
  const url = new URL(target.endpoint);
  const jwt = vapidJwt(
    vapid,
    url.origin,
    options.nowMs ?? Date.now(),
    options.key,
  );
  const encrypted = encryptPayload(body, target.keys.p256dh, target.keys.auth);
  const headers: Record<string, string> = {
    TTL: String(options.ttlSeconds ?? 24 * 3600),
    Urgency: options.urgency ?? "normal",
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    Authorization: vapidAuthorization(jwt, vapid.publicKey),
  };
  // A topic replaces an undelivered message with the same topic.
  if (options.topic && /^[A-Za-z0-9_-]{1,32}$/.test(options.topic))
    headers.Topic = options.topic;
  try {
    const response = await (options.fetch ?? fetch)(url, {
      method: "POST",
      headers,
      body: encrypted,
      redirect: "error",
      signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
    });
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 404 || response.status === 410)
      return { outcome: "gone", status: response.status };
    if (response.status >= 200 && response.status < 300)
      return { outcome: "sent", status: response.status };
    return { outcome: "failed", status: response.status };
  } catch {
    return { outcome: "failed", status: null };
  }
}
