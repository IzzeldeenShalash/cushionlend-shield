import {
  MongoError,
  MongoNetworkError,
  MongoServerSelectionError,
} from "mongodb";
import { SourceError } from "./source.js";

/**
 * Why a follow-loop step failed, if waiting can fix it: the chain provider
 * (any provider error, as before) or the local database being unreachable.
 * Each block commits in one transaction with its checkpoint, so repeating a
 * step after either recovers is safe. Anything else (a schema violation, a
 * programming error) stops the indexer.
 */
export function retryReason(error: unknown): string | null {
  if (error instanceof SourceError) return `provider ${error.kind}`;
  if (
    error instanceof MongoServerSelectionError ||
    error instanceof MongoNetworkError ||
    (error instanceof MongoError &&
      (error.hasErrorLabel("RetryableError") ||
        error.hasErrorLabel("TransientTransactionError")))
  )
    return "database unavailable";
  return null;
}
