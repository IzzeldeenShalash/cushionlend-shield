import { type AppNetwork, readAppNetwork } from "@cushionlend/shared/network";

export type ClientConfig = {
  network: AppNetwork;
  apiBase: string;
};

export function readClientConfig(
  env: Readonly<Record<string, unknown>>,
): ClientConfig {
  const network = readAppNetwork(
    env.VITE_APP_NETWORK ?? "preprod",
    "VITE_APP_NETWORK",
  );
  const apiBase = env.VITE_API_BASE ?? "/api/v1";
  if (
    typeof apiBase !== "string" ||
    !/^\/(?:[\w-]+\/)*[\w-]+\/?$/.test(apiBase)
  ) {
    throw new Error(
      "VITE_API_BASE must be a same-origin path such as /api/v1.",
    );
  }
  return { network, apiBase };
}
