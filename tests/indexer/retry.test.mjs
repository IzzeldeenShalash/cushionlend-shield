// The follow loop keeps running through provider and database outages and
// stops on anything else (a regression: the indexer once exited when
// MongoDB went away during the resilience suite).
import assert from "node:assert/strict";
import test from "node:test";
import {
  MongoError,
  MongoNetworkError,
  MongoServerError,
  MongoServerSelectionError,
} from "mongodb";
import { retryReason } from "../../server/dist/indexer/retry.js";
import { SourceError } from "../../server/dist/indexer/source.js";

test("indexer retries provider and database outages, nothing else", () => {
  assert.equal(
    retryReason(new SourceError("rate-limit", "429")),
    "provider rate-limit",
  );
  assert.equal(
    retryReason(new SourceError("unavailable", "down")),
    "provider unavailable",
  );
  assert.equal(
    retryReason(
      new MongoServerSelectionError("connect ECONNREFUSED 127.0.0.1:27017", {
        error: null,
        servers: new Map(),
      }),
    ),
    "database unavailable",
  );
  assert.equal(
    retryReason(new MongoNetworkError("socket closed")),
    "database unavailable",
  );
  const transient = new MongoError("write conflict");
  transient.addErrorLabel("TransientTransactionError");
  assert.equal(retryReason(transient), "database unavailable");
  assert.equal(
    retryReason(
      new MongoServerError({
        message: "Document failed validation",
        code: 121,
      }),
    ),
    null,
  );
  assert.equal(retryReason(new TypeError("bug")), null);
});
