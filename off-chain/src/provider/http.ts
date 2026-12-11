export class ProviderError extends Error {
  constructor(
    readonly code:
      | "unavailable"
      | "http"
      | "invalid-response"
      | "script-rejection"
      | "identity-mismatch"
      | "page-limit",
    readonly operation: string,
    readonly status?: number,
    readonly ledgerCode?: number,
  ) {
    super(
      `Yaci ${operation}: ${code}${status === undefined ? "" : ` (HTTP ${status})`}.`,
    );
    this.name = "ProviderError";
  }
}

export function localEndpoint(input: string, path: string): string {
  const url = URL.parse(input);
  if (
    url?.protocol !== "http:" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname.replace(/\/+$/, "") !== path
  ) {
    throw new TypeError(
      "Expected a local HTTP Yaci endpoint on its configured API path.",
    );
  }
  return url.origin + path;
}

const maximumResponse = 4 * 1024 * 1024;

export class LocalHttp {
  constructor(
    readonly base: string,
    readonly readTimeout: number,
  ) {}

  async request(
    path: string,
    operation: string,
    options: {
      readonly missing?: true;
      readonly body?: string;
      readonly contentType?: string;
    } = {},
  ): Promise<Uint8Array | null> {
    const { missing, body, contentType } = options;
    try {
      const response = await fetch(`${this.base}/${path}`, {
        method: body === undefined ? "GET" : "POST",
        redirect: "error",
        headers: contentType ? { "Content-Type": contentType } : undefined,
        body,
        signal: AbortSignal.timeout(
          body === undefined ? this.readTimeout : 30_000,
        ),
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 404 && missing) return null;
        throw new ProviderError("http", operation, response.status);
      }
      const chunks: Uint8Array[] = [];
      let length = 0;
      const reader = response.body?.getReader();
      if (reader) {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          length += value.byteLength;
          if (length > maximumResponse) {
            await reader.cancel();
            throw new ProviderError("invalid-response", operation);
          }
          chunks.push(value);
        }
      }
      const result = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
      }
      return result;
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw new ProviderError("unavailable", operation);
    }
  }

  async json(
    path: string,
    operation: string,
    missing?: true,
  ): Promise<unknown> {
    const bytes = await this.request(path, operation, { missing });
    if (bytes === null) return null;
    const body = decodeJson(bytes, operation);
    if (body === null) throw new ProviderError("invalid-response", operation);
    return body;
  }
}

export function decodeJson(bytes: Uint8Array, operation: string): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new ProviderError("invalid-response", operation);
  }
}
