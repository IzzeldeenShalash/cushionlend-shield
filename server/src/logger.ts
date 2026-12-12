import { pino } from "pino";

/** Structured logs that never carry credentials, wallet material or CBOR. */
export const REDACTED_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "*.koiosToken",
  "*.KOIOS_API_TOKEN",
  "*.projectId",
  "*.mnemonic",
  "*.signedCbor",
  "*.cbor",
  "*.witness",
  "*.signature",
  "*.privateKey",
  "*.PUSH_VAPID_PRIVATE_KEY",
  "*.TELEGRAM_BOT_TOKEN",
  "*.token",
  "*.endpoint",
];

export function createLogger(level = process.env.LOG_LEVEL ?? "info") {
  return pino({
    level,
    redact: { paths: REDACTED_PATHS, censor: "[redacted]" },
    base: { service: "cushionlend-server" },
  });
}
