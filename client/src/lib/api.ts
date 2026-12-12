/** Typed reads from the server's MCP §9.1 envelope. */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

export async function apiGet<T>(
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      signal,
      headers: { Accept: "application/json" },
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiFailure(
      0,
      "PROVIDER_UNAVAILABLE",
      "The service is unreachable.",
      true,
    );
  }
  const body = (await response.json().catch(() => null)) as {
    ok?: boolean;
    data?: T;
    error?: { code?: string; message?: string; retryable?: boolean };
  } | null;
  if (response.ok && body?.ok === true) return body.data as T;
  throw new ApiFailure(
    response.status,
    typeof body?.error?.code === "string" ? body.error.code : "INTERNAL_ERROR",
    typeof body?.error?.message === "string"
      ? body.error.message.slice(0, 200)
      : "The request failed.",
    body?.error?.retryable === true,
  );
}

export type ApiUtxos = {
  address: string;
  utxos: { txHash: string; outputIndex: number; lovelace: string }[];
  truncated: boolean;
};
export type ApiTx = {
  txHash: string;
  status: "confirmed" | "unknown";
  blockHeight?: number;
  slot?: string;
  confirmations?: number;
  /** The confirmed transaction's CBOR, when the provider serves it. */
  cbor?: string;
  tipHeight: number;
};
export type ApiParams = {
  minFeeA: string;
  minFeeB: string;
  maxTxSize: number;
  coinsPerUtxoByte: string;
  tip: { height: number; slot: string; hash: string };
};

export type ApiMeta = {
  network: "preprod" | "devnet";
  asOf: string;
  stale: boolean;
  requestId: string;
};

/** Like apiGet, but keeps the envelope's freshness metadata. */
export async function apiGetEnvelope<T>(
  path: string,
  signal?: AbortSignal,
): Promise<{ data: T; meta: ApiMeta }> {
  let response: Response;
  try {
    response = await fetch(path, {
      signal,
      headers: { Accept: "application/json" },
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiFailure(
      0,
      "PROVIDER_UNAVAILABLE",
      "The service is unreachable.",
      true,
    );
  }
  const body = (await response.json().catch(() => null)) as {
    ok?: boolean;
    data?: T;
    meta?: ApiMeta;
    error?: { code?: string; message?: string; retryable?: boolean };
  } | null;
  if (response.ok && body?.ok === true && body.meta)
    return { data: body.data as T, meta: body.meta };
  throw new ApiFailure(
    response.status,
    typeof body?.error?.code === "string" ? body.error.code : "INTERNAL_ERROR",
    typeof body?.error?.message === "string"
      ? body.error.message.slice(0, 200)
      : "The request failed.",
    body?.error?.retryable === true,
  );
}

/** POST a JSON body and read the envelope; errors keep their API code. */
/** How long a POST or DELETE may wait for its answer. */
const SEND_TIMEOUT_MS = 120_000;

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  return apiSend<T>("POST", path, body);
}

/** Send a JSON body with POST or DELETE and read the envelope. */
export async function apiSend<T>(
  method: "POST" | "DELETE",
  path: string,
  body: unknown,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      // Longer than the server's own limits (the AI model's is 90 s), so a
      // lost answer ends in a message instead of waiting for ever.
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch (error) {
    const late = error instanceof DOMException && error.name === "TimeoutError";
    throw new ApiFailure(
      0,
      "PROVIDER_UNAVAILABLE",
      late
        ? "The service did not answer in time. Try again."
        : "The service is unreachable.",
      true,
    );
  }
  const parsed = (await response.json().catch(() => null)) as {
    ok?: boolean;
    data?: T;
    error?: { code?: string; message?: string; retryable?: boolean };
  } | null;
  if (response.ok && parsed?.ok === true) return parsed.data as T;
  throw new ApiFailure(
    response.status,
    typeof parsed?.error?.code === "string"
      ? parsed.error.code
      : "INTERNAL_ERROR",
    typeof parsed?.error?.message === "string"
      ? parsed.error.message.slice(0, 200)
      : "The request failed.",
    parsed?.error?.retryable === true,
  );
}
