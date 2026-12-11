import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const client = fileURLToPath(new URL("../", import.meta.url));

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : [join(dir, entry.name)],
  );
}

test("the production bundle carries no server secrets or private settings", () => {
  const out = mkdtempSync(join(tmpdir(), "shield-bundle-"));
  try {
    const canaries = {
      KOIOS_API_TOKEN: "canaryKoiosTokenStage23xyz",
      PREPROD_GATEWAY_URL: "http://127.0.0.1:4888/canary-gateway/",
      BLOCKFROST_PROJECT_ID: "preprodCanaryProjectStage23",
      MNEMONIC: "canary mnemonic words stage twenty three",
      DATABASE_URL: "mongodb://canary-host-stage23/db",
    };
    const result = spawnSync(
      process.execPath,
      [
        join(client, "node_modules/vite/bin/vite.js"),
        "build",
        "--outDir",
        out,
        "--emptyOutDir",
      ],
      {
        cwd: client,
        env: { ...process.env, ...canaries, VITE_APP_NETWORK: "preprod" },
        encoding: "utf8",
      },
    );
    assert.equal(result.status, 0, result.stderr);
    // Values must appear nowhere in the build. Names must stay out of the
    // code: the published Markdown under docs-files/ documents the settings
    // by name (never by value).
    const all = files(out);
    const docs = join(out, "docs-files");
    const read = (list) =>
      list.map((file) => readFileSync(file, "utf8")).join("\n");
    const everything = read(all);
    const code = read(all.filter((file) => !file.startsWith(docs)));
    for (const [name, value] of Object.entries(canaries)) {
      assert.ok(
        !everything.includes(value),
        `${name} value leaked into bundle`,
      );
      assert.ok(!code.includes(name), `${name} name leaked into bundle`);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
