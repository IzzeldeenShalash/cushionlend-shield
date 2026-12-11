import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { discoverDevnet, YaciLedgerProvider } from "./index.js";

const address =
  "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t";
const blockOne = "01".repeat(32);
const hash = "02".repeat(32);
const profile = { networkMagic: 42, slotLength: 1, epochLength: 600 };
const systemStart = "2026-12-07T00:00:00Z";
const genesis = Buffer.from(
  JSON.stringify({ ...profile, networkId: "Testnet", systemStart }),
);
const amount = [{ unit: "lovelace", quantity: "9007199254740993" }];
const ledgerOutput = { tx_hash: hash, output_index: 0, address, amount };

describe("chain-bound provider transport", () => {
  let origin: string;
  let magic: number;
  let anchor: string;
  let rawGenesis: Buffer;
  let rows: unknown;
  let status: number;

  const server = createServer((req, res) => {
    const path = req.url?.split("?")[0];
    if (path === "/local-cluster/api/admin/devnet/genesis/shelley") {
      res.end(rawGenesis);
      return;
    }
    const timestamp = Date.parse(systemStart) / 1000;
    const ledger: Record<string, unknown> = {
      "/api/v1/genesis": {
        network_magic: magic,
        system_start: timestamp,
        slot_length: 1,
        epoch_length: 600,
      },
      "/api/v1/blocks/1": { hash: anchor, height: 1 },
      "/api/v1/blocks/latest": {
        hash: blockOne,
        height: 2,
        slot: 2,
        time: timestamp + 2,
      },
      [`/api/v1/txs/${hash}/utxos`]: { outputs: [ledgerOutput] },
    };
    if (path === `/api/v1/addresses/${address}/utxos`) {
      res.writeHead(status).end(JSON.stringify(rows));
    } else if (path && Object.hasOwn(ledger, path)) {
      res.writeHead(200).end(JSON.stringify(ledger[path]));
    } else {
      res.writeHead(404).end();
    }
  });

  beforeAll(async () => {
    await once(server.listen(0, "127.0.0.1"), "listening");
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(() => {
    magic = 42;
    anchor = blockOne;
    rawGenesis = genesis;
    rows = [];
    status = 200;
  });
  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
  });

  async function connect() {
    const config = { indexerUrl: `${origin}/api/v1/`, adminUrl: origin };
    const identity = await discoverDevnet(config, profile, genesis);
    return {
      config,
      identity,
      provider: new YaciLedgerProvider(config, identity),
    };
  }

  it("rejects a changed network, block anchor or genesis after construction", async () => {
    const { provider } = await connect();
    expect(await provider.getTip()).toMatchObject({
      height: 2,
      hash: blockOne,
    });
    anchor = "03".repeat(32);
    await expect(provider.getTip()).rejects.toMatchObject({
      code: "identity-mismatch",
    });
    anchor = blockOne;
    magic = 1;
    await expect(provider.getTip()).rejects.toMatchObject({
      code: "identity-mismatch",
    });
    magic = 42;
    rawGenesis = Buffer.concat([genesis, Buffer.from("\n")]);
    await expect(provider.getTip()).rejects.toMatchObject({
      code: "identity-mismatch",
    });
  });

  it("rejects nonlocal endpoints, credentials, URL queries and invalid addresses", async () => {
    const { config, identity, provider } = await connect();
    for (const indexerUrl of [
      "https://example.org/api/v1",
      `${origin}/api/v1?override=true`,
      "http://a:b@localhost/api/v1",
    ]) {
      expect(
        () => new YaciLedgerProvider({ ...config, indexerUrl }, identity),
      ).toThrow(TypeError);
    }
    await expect(provider.getUtxos("addr1invalid")).rejects.toThrow(TypeError);
    await expect(
      provider.getUtxoByRef({ txHash: hash, outputIndex: 65536 }),
    ).rejects.toThrow(TypeError);
  });

  it("distinguishes actual absence, outage and malformed data without leaking the response", async () => {
    const { provider } = await connect();
    status = 404;
    await expect(provider.getUtxos(address)).resolves.toEqual([]);
    status = 503;
    rows = { message: "upstream details must stay private" };
    await expect(provider.getUtxos(address)).rejects.toMatchObject({
      status: 503,
      code: "http",
      message: "Yaci address UTxOs: http (HTTP 503).",
    });
    status = 200;
    rows = null;
    await expect(provider.getUtxos(address)).rejects.toMatchObject({
      code: "invalid-response",
    });
  });

  it("keeps exact quantities and excludes spent historical outputs", async () => {
    const { provider } = await connect();
    const input = { txHash: hash, outputIndex: 0 };
    rows = [ledgerOutput];
    await expect(provider.getUtxoByRef(input)).resolves.toMatchObject({
      input,
      output: { amount },
    });
    rows = [];
    await expect(provider.getUtxoByRef(input)).resolves.toBeNull();
    rows = [
      { ...ledgerOutput, amount: [{ unit: "lovelace", quantity: 2 ** 53 }] },
    ];
    await expect(provider.getUtxos(address)).rejects.toMatchObject({
      code: "invalid-response",
    });
    rows = [ledgerOutput, ledgerOutput];
    await expect(provider.getUtxos(address)).rejects.toMatchObject({
      code: "invalid-response",
    });
  });
});
