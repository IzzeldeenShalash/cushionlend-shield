import { randomUUID } from "node:crypto";
import type { AppNetwork } from "@cushionlend/shared";
import type { ErrorRequestHandler, RequestHandler, Response } from "express";

/**
 * MCP §9.1 error codes, plus NOT_FOUND (unknown route or record) and
 * RATE_LIMITED (this API's own per-client limit, distinct from
 * PROVIDER_RATE_LIMIT).
 */
export const API_ERROR_CODES = [
  "INVALID_INPUT",
  "WRONG_NETWORK",
  "WALLET_REQUIRED",
  "UNSUPPORTED_ASSET",
  "UTXO_SPENT",
  "UNAUTHENTICATED_STATE",
  "OFFER_EXPIRED",
  "MATURITY_BOUNDARY",
  "INSUFFICIENT_FUNDS",
  "MIN_ADA",
  "EVALUATION_FAILED",
  "PROVIDER_RATE_LIMIT",
  "PROVIDER_UNAVAILABLE",
  "STALE_INDEX",
  "INVALID_WITNESS",
  "TX_BODY_MISMATCH",
  "SESSION_EXPIRED",
  "FEATURE_NOT_VERIFIED",
  "NOT_FOUND",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export class ApiError extends Error {
  /** The rejected input's path (never its value), for INVALID_INPUT. */
  field?: string;
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }
}

/** Assign a bounded request ID; accept a caller ID only in a safe shape. */
export const requestId: RequestHandler = (request, response, next) => {
  const supplied = request.get("x-request-id");
  const id =
    supplied && /^[A-Za-z0-9-]{8,64}$/.test(supplied) ? supplied : randomUUID();
  response.locals.requestId = id;
  response.set("X-Request-Id", id);
  next();
};

export function sendOk<T>(
  response: Response,
  network: AppNetwork,
  data: T,
  freshness?: { stale: boolean; chainSlot?: string },
) {
  response.json({
    ok: true,
    data,
    meta: {
      network,
      asOf: new Date().toISOString(),
      ...(freshness?.chainSlot ? { chainSlot: freshness.chainSlot } : {}),
      stale: freshness?.stale ?? false,
      requestId: response.locals.requestId as string,
    },
  });
}

export const notFound: RequestHandler = (_request, _response, next) =>
  next(new ApiError(404, "NOT_FOUND", "No such route."));

/** Sanitized error envelope: never a stack, path, header or provider detail. */
export function errorHandler(
  log: (error: unknown, requestId: string) => void,
): ErrorRequestHandler {
  return (error, _request, response, _next) => {
    const id = (response.locals.requestId as string) ?? randomUUID();
    // A started stream (SSE) cannot take an error envelope: end it.
    if (response.headersSent) {
      if (!(error instanceof ApiError)) log(error, id);
      response.end();
      return;
    }
    let failure: ApiError;
    if (error instanceof ApiError) failure = error;
    else if (
      error &&
      typeof error === "object" &&
      "type" in error &&
      (error.type === "entity.too.large" ||
        error.type === "entity.parse.failed")
    )
      failure = new ApiError(
        error.type === "entity.too.large" ? 413 : 400,
        "INVALID_INPUT",
        "The request body is invalid or too large.",
      );
    else if (
      error &&
      typeof error === "object" &&
      "name" in error &&
      /^Mongo/.test(String(error.name))
    ) {
      // The index is a rebuildable cache: its outage is retryable and says
      // nothing about the chain.
      log(error, id);
      failure = new ApiError(
        503,
        "STALE_INDEX",
        "The chain index is temporarily unavailable.",
        true,
      );
    } else {
      log(error, id);
      failure = new ApiError(500, "INTERNAL_ERROR", "Unexpected server error.");
    }
    response.status(failure.status).json({
      ok: false,
      error: {
        code: failure.code,
        message: failure.message,
        retryable: failure.retryable,
        requestId: id,
        ...(failure.field ? { field: failure.field.slice(0, 64) } : {}),
      },
    });
  };
}
