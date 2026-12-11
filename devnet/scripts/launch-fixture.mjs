import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";

const profile = JSON.parse(
  readFileSync(
    new URL("../config/shield-fixture.json", import.meta.url),
    "utf8",
  ),
);
if (!isAbsolute(process.env.LOCAL_CLUSTER_HOME ?? "")) {
  throw new Error(
    "The fixture launcher requires its own absolute cluster directory.",
  );
}
const cli = spawn(
  "yaci-devkit",
  [
    "up",
    "--name",
    "default",
    "--enable-yaci-store",
    "--slot-length",
    String(profile.slotLength),
    "--block-time",
    String(profile.blockTime),
    "--epoch-length",
    String(profile.epochLength),
  ],
  { stdio: "inherit" },
);
cli.on("error", () => {
  process.exitCode = 1;
});
cli.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
