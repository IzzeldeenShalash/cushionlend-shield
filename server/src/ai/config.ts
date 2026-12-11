/**
 * Local AI settings (MCP F21). The model runs only on a loopback Ollama
 * endpoint; a remote or credentialed URL is a configuration error. With no
 * model named, or AI_ENABLED=false, the assistant answers with the labelled
 * rule-based guide and the core app is unaffected.
 */
export type AiConfig = {
  enabled: boolean;
  baseUrl: URL;
  model: string;
  /** Expected sha256 digest of the model; when set, a mismatch disables it. */
  digest: string | null;
  timeoutMs: number;
};

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

export function readAiConfig(env: Readonly<NodeJS.ProcessEnv>): AiConfig {
  const baseUrl = URL.parse(
    env.OLLAMA_BASE_URL?.trim() || "http://127.0.0.1:11434",
  );
  if (
    !baseUrl ||
    baseUrl.protocol !== "http:" ||
    !LOOPBACK.includes(baseUrl.hostname) ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.pathname !== "/" ||
    baseUrl.search
  )
    throw new Error(
      "OLLAMA_BASE_URL must be a loopback http:// origin without credentials.",
    );
  const model = env.OLLAMA_MODEL?.trim() ?? "";
  if (model && !/^[a-z0-9][a-z0-9._:/-]{0,99}$/i.test(model))
    throw new Error("OLLAMA_MODEL must be a plain Ollama model name.");
  const digest = env.OLLAMA_MODEL_DIGEST?.trim().toLowerCase() || null;
  if (digest && !/^[a-f0-9]{64}$/.test(digest))
    throw new Error("OLLAMA_MODEL_DIGEST must be a sha256 hex digest.");
  const rawTimeout = env.AI_TIMEOUT_MS?.trim() || "90000";
  const timeoutMs = Number(rawTimeout);
  if (!/^\d{1,6}$/.test(rawTimeout) || timeoutMs < 1 || timeoutMs > 120_000)
    throw new Error("AI_TIMEOUT_MS must be an integer from 1 to 120000.");
  const flag = env.AI_ENABLED?.trim().toLowerCase();
  if (flag && flag !== "true" && flag !== "false")
    throw new Error("AI_ENABLED must be true or false.");
  return {
    enabled: flag !== "false" && model !== "",
    baseUrl,
    model,
    digest,
    timeoutMs,
  };
}
