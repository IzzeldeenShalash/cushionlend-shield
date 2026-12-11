import { readServerConfig } from "./config.js";

try {
  const { network, provider } = readServerConfig(process.env);
  console.log(`Configuration syntax valid for ${network} (${provider}).`);
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Configuration validation failed.",
  );
  process.exitCode = 1;
}
