import { z } from "zod";
import { DescribeBody } from "../ai/describe.js";
import { API_ERROR_CODES } from "../middleware/envelope.js";
import {
  DigestProofBody,
  DigestQuery,
  DigestStatusView,
  DigestView,
  PushChallengeBody,
  PushChallengeView,
  PushConfigView,
  PushDeviceBody,
  PushDeviceView,
  PushSubscribeBody,
  PushSubscriptionView,
  PushUnsubscribeBody,
  TelegramCodeView,
} from "./push-schemas.js";
import { ReservesQuery, ReservesView } from "./reserves.js";
import {
  AnalyticsView,
  AnomalyView,
  AssistantBody,
  AssistantStatus,
  AssistantView,
  BuildAcceptBody,
  BuildAssignBody,
  BuildCancelBody,
  BuildLoanBody,
  BuildOfferBody,
  BuildPartialBody,
  BuildProtectionBody,
  BuildRefinanceBody,
  BuildView,
  CancelRequestBody,
  CreateListingBody,
  CreateRequestBody,
  CreditView,
  CreditWordingBody,
  CreditWordingView,
  DeleteListingBody,
  DescribeView,
  EmptyQuery,
  EvaluateBody,
  EvaluateView,
  EventsQuery,
  ExplorerTxView,
  GuideBody,
  GuideView,
  Hash32,
  LabBody,
  LabView,
  LeaderboardChallengeBody,
  LeaderboardChallengeView,
  LeaderboardProofBody,
  LeaderboardStatusQuery,
  LeaderboardStatusView,
  LeaderboardView,
  ListingChallengeBody,
  ListingChallengeView,
  ListingDeletedView,
  ListingsQuery,
  ListingsView,
  ListingView,
  LoanDetail,
  LoansPage,
  LoansQuery,
  NetworkView,
  OfferDetail,
  OffersPage,
  OffersQuery,
  OutputRef,
  PositionsView,
  PricingQuery,
  PricingView,
  ProtectionPage,
  ProtectionQuery,
  ProtocolParametersView,
  RequestCancelledView,
  RequestChallengeBody,
  RequestChallengeView,
  RequestId,
  RequestsQuery,
  RequestsView,
  RequestView,
  SimulateBody,
  SimulateView,
  TestAddress,
  TxHash,
  TxStatusView,
  UtxosView,
} from "./schemas.js";

type Json = Record<string, unknown>;

const json = (schema: z.ZodType, io: "input" | "output") => {
  const { $schema: _drop, ...rest } = z.toJSONSchema(schema, {
    io,
    unrepresentable: "any",
  }) as Json;
  return rest;
};

const meta = {
  type: "object",
  required: ["network", "asOf", "stale", "requestId"],
  properties: {
    network: { enum: ["preprod", "devnet"] },
    asOf: { type: "string", format: "date-time" },
    chainSlot: { type: "string" },
    stale: { type: "boolean" },
    requestId: { type: "string" },
  },
};

const ok = (data: z.ZodType, description: string) => ({
  description,
  content: {
    "application/json": {
      schema: {
        type: "object",
        required: ["ok", "data", "meta"],
        properties: { ok: { const: true }, data: json(data, "output"), meta },
      },
    },
  },
});

const errorRef = { $ref: "#/components/responses/Error" };
const errors = (...statuses: number[]) =>
  Object.fromEntries(statuses.map((s) => [String(s), errorRef]));

/** Query parameters from a strict object schema. */
function query(schema: z.ZodObject) {
  const shape = json(schema, "input") as {
    properties?: Record<string, Json>;
    required?: string[];
  };
  return Object.entries(shape.properties ?? {}).map(([name, s]) => ({
    name,
    in: "query",
    required: shape.required?.includes(name) ?? false,
    schema: s,
  }));
}
const path = (name: string, schema: z.ZodType) => ({
  name,
  in: "path",
  required: true,
  schema: json(schema, "input"),
});

/** The served OpenAPI 3.1 document: public contract only, no keys or hosts. */
export function openApiDocument() {
  const read = (
    summary: string,
    data: z.ZodType,
    parameters: unknown[],
    extra: number[] = [],
  ) => ({
    get: {
      summary,
      parameters,
      responses: {
        "200": ok(data, summary),
        ...errors(400, 429, 503, ...extra),
      },
    },
  });
  const post = (
    summary: string,
    body: z.ZodType,
    data: z.ZodType,
    statuses: number[],
  ) => ({
    post: {
      summary,
      requestBody: {
        required: true,
        content: { "application/json": { schema: json(body, "input") } },
      },
      responses: { "200": ok(data, summary), ...errors(...statuses) },
    },
  });
  return {
    openapi: "3.1.0",
    info: {
      title: "CushionLend Shield read API",
      version: "1.0.0",
      description:
        "Public, read-only data and evaluation. The ledger is authoritative: indexed views carry freshness, and nothing here signs, submits or holds funds.",
    },
    servers: [{ url: "/" }],
    paths: {
      "/api/v1/network": read(
        "Network, deployment and index freshness",
        NetworkView,
        query(EmptyQuery),
      ),
      "/api/v1/offers": read(
        "Open, unexpired lending offers",
        OffersPage,
        query(OffersQuery),
      ),
      "/api/v1/offers/{ref}": read(
        "One indexed lending offer and whether it is unspent now",
        OfferDetail,
        [path("ref", OutputRef)],
        [404],
      ),
      "/api/v1/protection-offers": read(
        "Open protection commitments matching one lender offer's terms",
        ProtectionPage,
        query(ProtectionQuery),
      ),
      "/api/v1/loans": read("Indexed agreements", LoansPage, query(LoansQuery)),
      "/api/v1/loans/{id}": read(
        "One agreement with its transitions",
        LoanDetail,
        [path("id", Hash32)],
        [404],
      ),
      "/api/v1/wallet/{address}/positions": read(
        "Role views for one payment credential (not a custody balance); open offers and commitments include expired ones the owner can still cancel",
        PositionsView,
        [path("address", TestAddress)],
      ),
      "/api/v1/utxos/{address}": read(
        "Live outputs at one address, for transaction building",
        UtxosView,
        [path("address", TestAddress)],
      ),
      "/api/v1/tx/{hash}": read(
        "Chain status of one transaction",
        TxStatusView,
        [path("hash", TxHash)],
      ),
      "/api/v1/protocol-parameters": read(
        "Current fee parameters and tip",
        ProtocolParametersView,
        [],
      ),
      "/api/v1/evaluate": {
        post: {
          summary:
            "Script budgets for an unsigned transaction (never signed, stored or submitted)",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(EvaluateBody, "input") },
            },
          },
          responses: {
            "200": ok(EvaluateView, "Budgets"),
            ...errors(400, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/build/offer": {
        post: {
          summary:
            "Unsigned body that posts a lending offer from the caller's wallet outputs. Built by the verified off-chain builder from live chain data; never signed, submitted, stored or logged. The client must inspect the exact bytes before signing.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(BuildOfferBody, "input") },
            },
          },
          responses: {
            "200": ok(BuildView, "Unsigned transaction"),
            ...errors(400, 403, 409, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/build/offer-cancel": {
        post: {
          summary:
            "Unsigned body that cancels the caller's lending offer. Built by the verified off-chain builder from live chain data; never signed, submitted, stored or logged. The client must inspect the exact bytes before signing.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(BuildCancelBody, "input") },
            },
          },
          responses: {
            "200": ok(BuildView, "Unsigned transaction"),
            ...errors(400, 403, 409, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/build/protection": {
        post: {
          summary:
            "Unsigned body that commits protection to a live offer. Built by the verified off-chain builder from live chain data; never signed, submitted, stored or logged. The client must inspect the exact bytes before signing.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: json(BuildProtectionBody, "input"),
              },
            },
          },
          responses: {
            "200": ok(BuildView, "Unsigned transaction"),
            ...errors(400, 403, 409, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/build/protection-cancel": {
        post: {
          summary:
            "Unsigned body that cancels the caller's protection commitment. Built by the verified off-chain builder from live chain data; never signed, submitted, stored or logged. The client must inspect the exact bytes before signing.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(BuildCancelBody, "input") },
            },
          },
          responses: {
            "200": ok(BuildView, "Unsigned transaction"),
            ...errors(400, 403, 409, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/build/accept": {
        post: {
          summary:
            "Unsigned body that accepts a live lending offer with zero to three protection commitments, opening an agreement. Built by the verified off-chain builder from live chain data; never signed, submitted, stored or logged. The client must inspect the exact bytes before signing.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(BuildAcceptBody, "input") },
            },
          },
          responses: {
            "200": ok(BuildView, "Unsigned transaction"),
            ...errors(400, 403, 409, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/build/repay": {
        post: {
          summary:
            "Unsigned body that repays an agreement in full before maturity. Built by the verified off-chain builder from live chain data; never signed, submitted, stored or logged. The client must inspect the exact bytes before signing.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(BuildLoanBody, "input") },
            },
          },
          responses: {
            "200": ok(BuildView, "Unsigned transaction"),
            ...errors(400, 403, 409, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/build/partial": {
        post: {
          summary:
            "Unsigned body that repays part of an agreement and keeps it open at its next version. Built by the verified off-chain builder from live chain data; never signed, submitted, stored or logged. The client must inspect the exact bytes before signing.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(BuildPartialBody, "input") },
            },
          },
          responses: {
            "200": ok(BuildView, "Unsigned transaction"),
            ...errors(400, 403, 409, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/build/claim": {
        post: {
          summary:
            "Unsigned body for the lender's claim of collateral and remaining reserves at or after maturity. Built by the verified off-chain builder from live chain data; never signed, submitted, stored or logged. The client must inspect the exact bytes before signing.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(BuildLoanBody, "input") },
            },
          },
          responses: {
            "200": ok(BuildView, "Unsigned transaction"),
            ...errors(400, 403, 409, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/analytics": read(
        "Indexed aggregates recomputed per request: agreements by outcome, volume, outstanding debt, reserve coverage, recent confirmations, with coverage and rollback labels. No estimates.",
        AnalyticsView,
        query(EmptyQuery),
      ),
      "/api/v1/credit/{address}": read(
        "Credit passport: chain-derived agreement history of one payment credential by role, with sample window, transaction links and limitations. Not an identity or rating.",
        CreditView,
        [path("address", TestAddress)],
      ),
      "/api/v1/credit/{address}/badge.svg": {
        get: {
          summary:
            "Embeddable credit passport badge: a small SVG reading the same record as the credit passport, for example 'CushionLend · Grade A+ · 8/8 repaid' (the borrower's closed loans repaid and the client's grade rule), or a neutral 'No record' when no loan has closed. Served cross-origin with a short public cache; every text in it is escaped. Without the index it answers a neutral 'Record unavailable' badge with status 503. A record of past loans, not a credit rating.",
          parameters: [path("address", TestAddress)],
          responses: {
            "200": {
              description: "SVG badge",
              content: { "image/svg+xml": { schema: { type: "string" } } },
            },
            "503": {
              description: "Neutral 'Record unavailable' SVG badge",
              content: { "image/svg+xml": { schema: { type: "string" } } },
            },
            ...errors(400, 429),
          },
        },
      },
      "/api/v1/explorer/tx/{hash}": read(
        "Indexed protocol events in one transaction, with coverage.",
        ExplorerTxView,
        [path("hash", TxHash)],
      ),
      "/api/v1/reserves": read(
        "Proof of reserves: every output the protocol's scripts hold as the index knows it (open lending offers, open protection commitments and active agreements), newest first and paged, each with its exact value from the transaction that created it, the creating block and links by reference; exact totals per asset and per kind over all of them (agreement auth tokens grouped by policy), the agreements' collateral and protector reserves from their datums, the scripts from the deployment manifest, and the indexed block they are as of. Nothing is priced or estimated; the ledger is authoritative.",
        ReservesView,
        query(ReservesQuery),
      ),
      "/api/v1/analytics/pricing": read(
        "Pricing history: interest rates and protector premium rates of indexed agreements with the same principal asset and term bucket, split by outcome (repaid, defaulted, refinanced, open), as 25th percentile, median and 75th percentile with the sample size; no range below three samples. A record of past agreements, not a quote or recommendation.",
        PricingView,
        query(PricingQuery),
      ),
      "/api/v1/analytics/anomaly/{hash}": read(
        "Learned anomaly check (experimental) for one indexed transaction: an isolation forest trained lazily on this deployment's indexed transactions and cached, with the score, its percentile among the training set, the training size and the features that set it apart in plain words. Below the minimum training size it answers insufficient-data. Informational only; the X-Ray's rule-based score remains the primary explanation.",
        AnomalyView,
        [path("hash", TxHash)],
      ),
      "/api/v1/build/assign": {
        post: {
          summary:
            "Unsigned body that sells a lender or protector position to the connected wallet (the buyer, who pays the purchase). It needs the borrower's, the seller's and the buyer's signatures; each party inspects the same body hash and the parties exchange witnesses themselves. Never signed, submitted, stored or logged here.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(BuildAssignBody, "input") },
            },
          },
          responses: {
            "200": ok(BuildView, "Unsigned transaction"),
            ...errors(400, 403, 409, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/listing-challenges": {
        post: {
          summary:
            "A short-lived, single-use nonce for one wallet and one purpose (create a listing, or delete one named listing). The wallet signs the canonical listing statement containing it with CIP-30 signData.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: json(ListingChallengeBody, "input"),
              },
            },
          },
          responses: {
            "200": ok(ListingChallengeView, "Challenge"),
            ...errors(400, 404, 429, 503),
          },
        },
      },
      "/api/v1/listings": {
        get: {
          summary:
            "Nonbinding listed positions with their validity against the indexed agreement (stale after any state change). Listings hold no funds.",
          parameters: query(ListingsQuery),
          responses: {
            "200": ok(ListingsView, "Listings"),
            ...errors(400, 429, 503),
          },
        },
        post: {
          summary:
            "Publish a nonbinding listing: the seller's CIP-8 proof over the canonical statement (domain, network, deployment, action, loan, version, current output, role, price, asset, expiry, nonce). The challenge is consumed once; no key or signature is stored. No funds are held and nothing on chain changes.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(CreateListingBody, "input") },
            },
          },
          responses: {
            "201": ok(ListingView, "Listing"),
            ...errors(400, 403, 404, 409, 422, 429, 503),
          },
        },
      },
      "/api/v1/listings/{id}": {
        get: {
          summary: "One listing and its current validity",
          parameters: [path("id", Hash32)],
          responses: {
            "200": ok(ListingView, "Listing"),
            ...errors(400, 404, 429, 503),
          },
        },
        delete: {
          summary:
            "Withdraw a listing with the seller's proof over a delete statement bound to a delete challenge for this listing. Metadata only; no on-chain action.",
          parameters: [path("id", Hash32)],
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(DeleteListingBody, "input") },
            },
          },
          responses: {
            "200": ok(ListingDeletedView, "Withdrawn"),
            ...errors(400, 403, 404, 409, 429, 503),
          },
        },
      },
      "/api/v1/leaderboard": read(
        "The opt-in public leaderboard: top borrowers by repayment record (the passport's grade) and top protectors by premiums earned and loans protected, computed from indexed chain data. Only wallets that proved control of their address and opted in appear.",
        LeaderboardView,
        [],
      ),
      "/api/v1/leaderboard/status": read(
        "Whether one address is opted in to the public leaderboard",
        LeaderboardStatusView,
        query(LeaderboardStatusQuery),
      ),
      "/api/v1/leaderboard/challenges": {
        post: {
          summary:
            'A short-lived, single-use nonce for one address and one action (opt-in or opt-out), and the exact message the wallet signs with CIP-30 signData: "Show my CushionLend record on the public leaderboard: <nonce>" or "Remove my CushionLend record from the public leaderboard: <nonce>".',
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: json(LeaderboardChallengeBody, "input"),
              },
            },
          },
          responses: {
            "200": ok(LeaderboardChallengeView, "Challenge"),
            ...errors(400, 429, 503),
          },
        },
      },
      "/api/v1/leaderboard/opt-in": {
        post: {
          summary:
            "Show this address on the public leaderboard. Requires the CIP-8 proof by the address's payment key over the opt-in message with an unused, unexpired opt-in nonce for this address. The challenge is consumed once; no key, signature or nonce is stored.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: json(LeaderboardProofBody, "input"),
              },
            },
          },
          responses: {
            "200": ok(LeaderboardStatusView, "Opted in"),
            ...errors(400, 403, 409, 429, 503),
          },
        },
      },
      "/api/v1/leaderboard/opt-out": {
        post: {
          summary:
            "Remove this address from the public leaderboard, with the same kind of proof over the opt-out message and an opt-out nonce. The stored opt-in is deleted.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: json(LeaderboardProofBody, "input"),
              },
            },
          },
          responses: {
            "200": ok(LeaderboardStatusView, "Opted out"),
            ...errors(400, 403, 409, 429, 503),
          },
        },
      },
      "/api/v1/requests": {
        get: {
          summary:
            "Open loan requests, newest first: nonbinding, off-chain requests a borrower signed for (amount, term, most interest for the term, most collateral, protection wanted). Filters by amount, term, rate, protection and borrower; paged by cursor. Expired requests are never listed.",
          parameters: query(RequestsQuery),
          responses: {
            "200": ok(RequestsView, "Open loan requests"),
            ...errors(400, 429, 503),
          },
        },
        post: {
          summary:
            "Post a loan request. Requires the CIP-8 proof by the address's payment key over the post message with an unused, unexpired post nonce issued for this address and these exact terms. At most 3 open requests per payment key; a request expires after its open days (at most 30). No key, signature or nonce is stored.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(CreateRequestBody, "input") },
            },
          },
          responses: {
            "201": ok(RequestView, "Posted"),
            ...errors(400, 403, 409, 429, 503),
          },
        },
      },
      "/api/v1/requests/challenges": {
        post: {
          summary:
            'A short-lived, single-use nonce for one address and one action, bound to the terms to post or the request to cancel, and the exact message the wallet signs with CIP-30 signData: "Post my CushionLend loan request: <amount> tUSDM for <n> days, up to <rate>% interest for the term, up to <ada> ADA collateral, protection wanted|not needed, open for <n> days. One-time code: <nonce>" or "Cancel my CushionLend loan request <id>. One-time code: <nonce>".',
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: json(RequestChallengeBody, "input"),
              },
            },
          },
          responses: {
            "200": ok(RequestChallengeView, "Challenge"),
            ...errors(400, 404, 409, 429, 503),
          },
        },
      },
      "/api/v1/requests/{id}": {
        delete: {
          summary:
            "Cancel one of the wallet's open requests, with the same kind of proof over the cancel message and a cancel nonce for this request. The request is deleted.",
          parameters: [path("id", RequestId)],
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(CancelRequestBody, "input") },
            },
          },
          responses: {
            "200": ok(RequestCancelledView, "Cancelled"),
            ...errors(400, 403, 404, 409, 429, 503),
          },
        },
      },
      "/api/v1/push/config": read(
        "Whether phone push (Web Push), the weekly digest and its Telegram delivery are configured on this server, with the VAPID public key the browser subscribes with. Never a private key or token.",
        PushConfigView,
        [],
      ),
      "/api/v1/push/challenges": post(
        'A short-lived, single-use nonce for one address and one action, and the exact message the wallet signs with CIP-30 signData: "Send CushionLend alerts for this wallet to this device: <nonce>", "Stop CushionLend alerts for this wallet on this device: <nonce>", "Send me the weekly CushionLend digest: <nonce>", "Stop the weekly CushionLend digest: <nonce>" or "Link a Telegram chat to my weekly CushionLend digest: <nonce>".',
        PushChallengeBody,
        PushChallengeView,
        [400, 429, 503],
      ),
      "/api/v1/push/subscribe": post(
        "Register this browser's push subscription for the address, with the CIP-8 proof by its payment key over the subscribe message. The endpoint must be a known browser push service. One device follows one wallet; a wallet keeps at most five devices, the oldest replaced.",
        PushSubscribeBody,
        PushSubscriptionView,
        [400, 403, 409, 429, 503],
      ),
      "/api/v1/push/unsubscribe": post(
        "Remove this device's subscription from the address, with the proof over the unsubscribe message.",
        PushUnsubscribeBody,
        PushSubscriptionView,
        [400, 403, 409, 429, 503],
      ),
      "/api/v1/push/device": post(
        "Whether this device's push endpoint is registered, and for which address. The endpoint is known only to its device.",
        PushDeviceBody,
        PushDeviceView,
        [400, 429, 503],
      ),
      "/api/v1/digest": read(
        "The weekly digest of one address from indexed agreements: loans due in the next 7 days, repayments and claims in the last 7 days, and the count of open offers that take protection.",
        DigestView,
        query(DigestQuery),
      ),
      "/api/v1/digest/status": read(
        "Whether one address receives the weekly digest, and whether a Telegram chat is linked",
        DigestStatusView,
        query(DigestQuery),
      ),
      "/api/v1/digest/opt-in": post(
        "Send the weekly digest to this address's registered devices (and linked Telegram chat), with the proof over the digest-on message. Sent once per ISO week.",
        DigestProofBody,
        DigestStatusView,
        [400, 403, 409, 429, 503],
      ),
      "/api/v1/digest/opt-out": post(
        "Stop the weekly digest, with the proof over the digest-off message. The opt-in and any linked chat are deleted.",
        DigestProofBody,
        DigestStatusView,
        [400, 403, 409, 429, 503],
      ),
      "/api/v1/digest/telegram": post(
        "A one-time code (ten minutes) to send to the server's Telegram bot, which links that private chat to this address's digest. Needs the proof over the Telegram link message and an existing digest opt-in. Only when the server has a bot token.",
        DigestProofBody,
        TelegramCodeView,
        [400, 403, 409, 429, 503],
      ),
      "/api/v1/build/refinance": {
        post: {
          summary:
            "Unsigned body that atomically pays an agreement's remaining debt from a new offer and opens the successor. Built by the verified off-chain builder from live chain data; never signed, submitted, stored or logged. The client must inspect the exact bytes before signing.",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(BuildRefinanceBody, "input") },
            },
          },
          responses: {
            "200": ok(BuildView, "Unsigned transaction"),
            ...errors(400, 403, 409, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/simulate": {
        post: {
          summary: "Deterministic risk calculation with stated assumptions",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(SimulateBody, "input") },
            },
          },
          responses: {
            "200": ok(SimulateView, "Scenario"),
            ...errors(400, 413, 422, 429),
          },
        },
      },
      "/api/v1/simulate/lab": {
        post: {
          summary:
            "Risk Lab: scenario point, recovery-by-price and payoff-by-probability curves, strategic-default and over-recovery prices (model inputs only)",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(LabBody, "input") },
            },
          },
          responses: {
            "200": ok(LabView, "Risk Lab scenario"),
            ...errors(400, 413, 422, 429),
          },
        },
      },
      "/api/v1/assistant/status": {
        get: {
          summary:
            "Local AI Risk Assistant: whether the pinned loopback model is enabled and installed, its digest and licence",
          responses: {
            "200": ok(AssistantStatus, "Assistant status"),
            ...errors(400, 429),
          },
        },
      },
      "/api/v1/assistant/ask": {
        post: {
          summary:
            "Shield Assistant: answers questions about the app's screens and the protocol from public guide facts, live index figures and cited documentation sections (sources); a read-only local-model answer validated against them, or the labelled rule-based app guide; data questions become a validated query filter the browser runs against the read API; secrets, actions, advice, forecasts and injection are refused",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(GuideBody, "input") },
            },
          },
          responses: {
            "200": ok(GuideView, "Assistant answer"),
            ...errors(400, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/assistant/describe": {
        post: {
          summary:
            "Reword a pre-signing transaction summary in plainer language: the browser's own summary text and figures only (no address, hash or transaction body); every number in the reply must be one of the given figures, or the browser's text is returned under its label",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(DescribeBody, "input") },
            },
          },
          responses: {
            "200": ok(DescribeView, "Summary text"),
            ...errors(400, 413, 429, 503),
          },
        },
      },
      "/api/v1/assistant/explain": {
        post: {
          summary:
            "Explain one Risk Lab scenario: deterministic facts from the shared math, a read-only local-model answer validated against them, or the labelled rule-based guide; secrets, actions, advice, forecasts and injection are refused",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: json(AssistantBody, "input") },
            },
          },
          responses: {
            "200": ok(AssistantView, "Assistant answer"),
            ...errors(400, 413, 422, 429, 503),
          },
        },
      },
      "/api/v1/assistant/explain/credit-summary": {
        post: {
          summary:
            "Word a credit passport summary with the local model, only on the user's explicit choice: the body carries aggregate counts, amounts and asset names (never an address, hash or per-loan history); the wording must use only those numbers and add no judgement, advice or prediction, otherwise the labelled rule-based sentences are returned",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: json(CreditWordingBody, "input"),
              },
            },
          },
          responses: {
            "200": ok(CreditWordingView, "Summary wording"),
            ...errors(400, 413, 429, 503),
          },
        },
      },
      "/api/v1/events": {
        get: {
          summary:
            "Server-sent index notices (transition, rollback, resync, status). Event IDs are height-blockHash points; reconnect with Last-Event-ID.",
          parameters: [
            ...query(EventsQuery),
            {
              name: "Last-Event-ID",
              in: "header",
              required: false,
              schema: { type: "string", pattern: "^\\d{1,10}-[a-f0-9]{64}$" },
            },
          ],
          responses: {
            "200": {
              description: "text/event-stream",
              content: { "text/event-stream": {} },
            },
            ...errors(400, 429, 503),
          },
        },
      },
      "/api/v1/events/since": read(
        "Polling fallback: the notices a reconnect would replay",
        z.object({
          notices: z.array(z.unknown()),
          lastEventId: z.string().nullable(),
        }),
        [
          ...query(EventsQuery),
          {
            name: "lastEventId",
            in: "query",
            required: false,
            schema: { type: "string", pattern: "^\\d{1,10}-[a-f0-9]{64}$" },
          },
        ],
      ),
      "/api/v1/openapi.json": {
        get: {
          summary: "This document",
          responses: {
            "200": {
              description: "OpenAPI 3.1",
              content: { "application/json": {} },
            },
          },
        },
      },
    },
    components: {
      responses: {
        Error: {
          description: "Sanitized error envelope; never 200.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ok", "error"],
                properties: {
                  ok: { const: false },
                  error: {
                    type: "object",
                    required: ["code", "message", "retryable", "requestId"],
                    properties: {
                      code: { enum: [...API_ERROR_CODES] },
                      message: { type: "string" },
                      retryable: { type: "boolean" },
                      requestId: { type: "string" },
                      field: { type: "string", maxLength: 64 },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}
