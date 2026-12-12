import type { AiConfig } from "./config.js";

/**
 * Minimal Ollama client: loopback only, no streaming, no tools, structured
 * JSON output, temperature 0 and a fixed seed, bounded context and output.
 */
export class OllamaError extends Error {
  constructor(
    readonly kind: "unavailable" | "model-unavailable" | "timeout" | "http",
    message: string,
  ) {
    super(message);
  }
}

export type ModelInfo = {
  name: string;
  digest: string;
  parameterSize: string | null;
  quantization: string | null;
  family: string | null;
};

const OPTIONS = {
  temperature: 0,
  seed: 7,
  num_ctx: 4096,
  num_predict: 400,
};

async function call(
  config: AiConfig,
  path: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(new URL(path, config.baseUrl), {
      ...init,
      redirect: "error",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
    });
    if (response.status === 404)
      throw new OllamaError("model-unavailable", "The model is not installed.");
    if (!response.ok)
      throw new OllamaError("http", `Ollama answered ${response.status}.`);
    return await response.json();
  } catch (error) {
    if (error instanceof OllamaError) throw error;
    if (controller.signal.aborted)
      throw new OllamaError(
        "timeout",
        "The local model did not answer in time.",
      );
    throw new OllamaError("unavailable", "The local model is not running.");
  } finally {
    clearTimeout(timer);
  }
}

/** The configured model as installed, or null when Ollama lacks it. */
export async function installedModel(
  config: AiConfig,
): Promise<ModelInfo | null> {
  const body = (await call(config, "/api/tags", { method: "GET" }, 3000)) as {
    models?: {
      name: string;
      digest: string;
      details?: {
        parameter_size?: string;
        quantization_level?: string;
        family?: string;
      };
    }[];
  };
  const m = body.models?.find((x) => x.name === config.model);
  return m
    ? {
        name: m.name,
        digest: m.digest,
        parameterSize: m.details?.parameter_size ?? null,
        quantization: m.details?.quantization_level ?? null,
        family: m.details?.family ?? null,
      }
    : null;
}

/** The first line of the model's licence, as Ollama reports it. */
export async function modelLicense(config: AiConfig): Promise<string | null> {
  const body = (await call(
    config,
    "/api/show",
    { method: "POST", body: JSON.stringify({ model: config.model }) },
    5000,
  )) as { license?: string };
  const line = body.license
    ?.split("\n")
    .map((l) => l.trim())
    .find((l) => l !== "");
  return line ? line.slice(0, 120) : null;
}

/**
 * Keep the model in graphics memory between questions. Unloaded, the next
 * question first reads gigabytes back from disk, which on a cold disk takes
 * longer than a visitor waits.
 */
const KEEP_LOADED = -1;

/**
 * Loads the model and keeps it loaded (an empty generate request), so the
 * first question after the server starts is answered at full speed.
 */
export async function warmModel(config: AiConfig): Promise<void> {
  await call(
    config,
    "/api/generate",
    {
      method: "POST",
      body: JSON.stringify({ model: config.model, keep_alive: KEEP_LOADED }),
    },
    300_000,
  );
}

export type ChatMessage = { role: "system" | "user"; content: string };

export async function chat(
  config: AiConfig,
  messages: ChatMessage[],
  format: object,
): Promise<{ content: string; evalCount: number | null; durationMs: number }> {
  const started = Date.now();
  const body = (await call(
    config,
    "/api/chat",
    {
      method: "POST",
      body: JSON.stringify({
        model: config.model,
        messages,
        format,
        stream: false,
        think: false,
        options: OPTIONS,
        keep_alive: KEEP_LOADED,
      }),
    },
    config.timeoutMs,
  )) as { message?: { content?: string }; eval_count?: number };
  return {
    content: body.message?.content ?? "",
    evalCount: body.eval_count ?? null,
    durationMs: Date.now() - started,
  };
}
