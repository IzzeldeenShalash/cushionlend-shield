import { z } from "zod";
import { Hash32, TestAddress } from "./schemas.js";

/** Phone push and weekly digest request and reply shapes. */

const ProofHex = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^(?:[a-f0-9]{2})+$/, "lowercase hex");
const Proof = {
  address: TestAddress,
  nonce: Hash32,
  signature: ProofHex(4000),
  key: ProofHex(400),
};
const Endpoint = z.string().min(12).max(1000).startsWith("http");

export const PushAction = z.enum([
  "subscribe",
  "unsubscribe",
  "digest-on",
  "digest-off",
  "telegram-link",
]);

export const PushConfigView = z.object({
  push: z.object({
    enabled: z.boolean(),
    /** The VAPID public key the browser subscribes with. */
    publicKey: z.string().nullable(),
  }),
  digest: z.object({ enabled: z.boolean() }),
  telegram: z.object({ enabled: z.boolean(), bot: z.string().nullable() }),
  /** Why the features are off, when they are. */
  reason: z.string().nullable(),
});

export const PushChallengeBody = z.strictObject({
  address: TestAddress,
  action: PushAction,
});
export const PushChallengeView = z.object({
  nonce: Hash32,
  action: PushAction,
  message: z.string(),
  expiresAt: z.string(),
});

export const PushSubscribeBody = z.strictObject({
  ...Proof,
  subscription: z.strictObject({
    endpoint: Endpoint,
    expirationTime: z.number().nullable().optional(),
    keys: z.strictObject({
      p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}=?$/),
      auth: z.string().regex(/^[A-Za-z0-9_-]{22}(==)?$/),
    }),
  }),
});
export const PushUnsubscribeBody = z.strictObject({
  ...Proof,
  endpoint: Endpoint,
});
export const PushSubscriptionView = z.object({
  address: TestAddress,
  subscribed: z.boolean(),
  /** Devices registered for this wallet. */
  devices: z.number().int(),
});
export const PushDeviceBody = z.strictObject({ endpoint: Endpoint });
export const PushDeviceView = z.object({
  subscribed: z.boolean(),
  address: TestAddress.nullable(),
});

export const DigestProofBody = z.strictObject(Proof);
export const DigestQuery = z.strictObject({ address: TestAddress });
export const DigestStatusView = z.object({
  address: TestAddress,
  weekly: z.boolean(),
  telegram: z.boolean(),
  lastSentAt: z.string().nullable(),
});
export const TelegramCodeView = z.object({
  /** Send it to the bot within ten minutes, once. */
  code: z.string().regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/),
  expiresAt: z.string(),
  bot: z.string().nullable(),
});

const Role = z.enum(["borrower", "lender", "protector"]);
export const DigestView = z.object({
  address: TestAddress,
  week: z.string().regex(/^\d{4}-W\d{2}$/),
  from: z.string(),
  to: z.string(),
  dueSoon: z.array(
    z.object({
      loanId: Hash32,
      role: Role,
      maturityMs: z.string(),
      remainingDebt: z.string(),
      asset: z.string(),
    }),
  ),
  repayments: z.array(
    z.object({
      loanId: Hash32,
      role: Role,
      txHash: Hash32,
      atMs: z.number(),
      kind: z.enum(["full", "partial"]),
      amount: z.string().nullable(),
      asset: z.string(),
    }),
  ),
  claims: z.array(
    z.object({
      loanId: Hash32,
      role: Role,
      txHash: Hash32,
      atMs: z.number(),
    }),
  ),
  openProtectionOpportunities: z.number().int(),
  limitations: z.array(z.string()),
});
