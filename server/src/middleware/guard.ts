import type { RequestHandler } from "express";
import type { z } from "zod";
import { ApiError } from "./envelope.js";

/**
 * Parse untrusted input with a strict schema. The issue path is reported as
 * `field`; the rejected value is never echoed back.
 */
export function parse<T extends z.ZodType>(
  schema: T,
  input: unknown,
): z.infer<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = issue?.path.map(String).join(".").slice(0, 64) || undefined;
  const error = new ApiError(400, "INVALID_INPUT", "The request is invalid.");
  error.field = field;
  throw error;
}

/** Bound the raw query string before parsing, so a huge query costs nothing. */
export const boundedQuery =
  (maxBytes = 2_048): RequestHandler =>
  (request, _response, next) => {
    const raw = request.originalUrl.split("?")[1] ?? "";
    if (raw.length > maxBytes)
      next(new ApiError(414, "INVALID_INPUT", "The query is too long."));
    else next();
  };

/**
 * Fixed-window limit per client address and route class. In-memory and
 * bounded: the oldest windows are dropped past `maxClients`.
 */
export function rateLimit(options: {
  name: string;
  limit: number;
  windowMs: number;
  maxClients?: number;
  now?: () => number;
}): RequestHandler {
  const windows = new Map<string, { start: number; count: number }>();
  const now = options.now ?? Date.now;
  const maxClients = options.maxClients ?? 10_000;
  return (request, response, next) => {
    const key = request.ip ?? request.socket.remoteAddress ?? "unknown";
    const t = now();
    let window = windows.get(key);
    if (!window || t - window.start >= options.windowMs) {
      windows.delete(key);
      if (windows.size >= maxClients)
        windows.delete(windows.keys().next().value as string);
      window = { start: t, count: 0 };
      windows.set(key, window);
    }
    window.count += 1;
    const remaining = Math.max(0, options.limit - window.count);
    const reset = Math.ceil((window.start + options.windowMs - t) / 1000);
    response.set(
      "RateLimit-Policy",
      `${options.limit};w=${options.windowMs / 1000}`,
    );
    response.set(
      "RateLimit",
      `limit=${options.limit}, remaining=${remaining}, reset=${reset}`,
    );
    if (window.count > options.limit) {
      response.set("Retry-After", String(reset));
      next(
        new ApiError(
          429,
          "RATE_LIMITED",
          "Too many requests; retry later.",
          true,
        ),
      );
      return;
    }
    next();
  };
}

/**
 * CORS for one configured origin only (same-origin needs none). No
 * credentials, GET/POST/DELETE only, and an unknown origin gets no CORS headers.
 */
export function scopedCors(allowedOrigin: string): RequestHandler {
  return (request, response, next) => {
    const origin = request.get("origin");
    response.vary("Origin");
    if (origin && origin === allowedOrigin) {
      response.set("Access-Control-Allow-Origin", origin);
      response.set(
        "Access-Control-Expose-Headers",
        "X-Request-Id, RateLimit, Retry-After",
      );
      if (request.method === "OPTIONS") {
        response.set("Access-Control-Allow-Methods", "GET, POST, DELETE");
        response.set(
          "Access-Control-Allow-Headers",
          "Content-Type, Last-Event-ID, X-Request-Id",
        );
        response.set("Access-Control-Max-Age", "600");
        response.status(204).end();
        return;
      }
    } else if (request.method === "OPTIONS") {
      response.status(204).end();
      return;
    }
    next();
  };
}

/** Abort a handler that runs too long, with a retryable sanitized error. */
export const deadline =
  (ms: number): RequestHandler =>
  (_request, response, next) => {
    const timer = setTimeout(() => {
      if (!response.headersSent)
        next(
          new ApiError(
            503,
            "PROVIDER_UNAVAILABLE",
            "The request timed out.",
            true,
          ),
        );
    }, ms);
    response.on("close", () => clearTimeout(timer));
    response.on("finish", () => clearTimeout(timer));
    next();
  };
