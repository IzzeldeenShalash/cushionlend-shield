import { blake2b, bytesToHex, HexBlob } from "@meshsdk/core-cst";
import { decodeJson, LocalHttp, localEndpoint, ProviderError } from "./http.js";
import { integer, record, responseHash, suppliedHash } from "./schema.js";

export type DevnetProfile = {
  readonly networkMagic: number;
  readonly slotLength: number;
  readonly epochLength: number;
};

export type DevnetIdentity = DevnetProfile & {
  readonly network: "devnet";
  readonly systemStart: number;
  readonly genesisHash: string;
  readonly blockOne: string;
};

export type LocalProviderConfig = {
  readonly indexerUrl: string;
  readonly adminUrl: string;
  readonly timeoutMs?: number;
};

const genesisPath = "local-cluster/api/admin/devnet/genesis/shelley";
const identityError = () =>
  new ProviderError("identity-mismatch", "chain identity");

export function localClients(config: LocalProviderConfig) {
  const timeout = config.timeoutMs ?? 5_000;
  if (!Number.isInteger(timeout) || timeout < 50 || timeout > 30_000) {
    throw new TypeError("Invalid local provider timeout.");
  }
  return {
    indexer: new LocalHttp(
      localEndpoint(config.indexerUrl, "/api/v1"),
      timeout,
    ),
    admin: new LocalHttp(localEndpoint(config.adminUrl, ""), timeout),
  };
}

function genesis(bytes: Uint8Array, profile: DevnetProfile) {
  const op = "node genesis";
  const raw = record(decodeJson(bytes, op), op);
  const { systemStart } = raw;
  if (typeof systemStart !== "string")
    throw new ProviderError("invalid-response", op);
  const timestamp = Date.parse(systemStart) / 1000;
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0)
    throw new ProviderError("invalid-response", op);
  if (
    profile.networkMagic !== 42 ||
    raw.networkId !== "Testnet" ||
    raw.networkMagic !== profile.networkMagic ||
    raw.slotLength !== profile.slotLength ||
    raw.epochLength !== profile.epochLength
  )
    throw identityError();
  return {
    systemStart: timestamp,
    genesisHash: blake2b.hash(HexBlob(bytesToHex(bytes)), 32),
  };
}

async function matchIndexer(indexer: LocalHttp, expected: DevnetIdentity) {
  const op = "indexer genesis";
  const raw = record(await indexer.json("genesis", op), op);
  if (
    raw.network_magic !== expected.networkMagic ||
    raw.system_start !== expected.systemStart ||
    raw.slot_length !== expected.slotLength ||
    raw.epoch_length !== expected.epochLength
  )
    throw identityError();
  const first = record(
    await indexer.json("blocks/1", "chain anchor"),
    "chain anchor",
  );
  if (
    integer(first.height, "chain anchor") !== 1 ||
    first.hash !== expected.blockOne
  )
    throw identityError();
}

/** Bind read-only chain identity verification to an externally saved anchor. */
export function anchoredIndexer(indexerUrl: string, expected: DevnetIdentity) {
  const indexer = new LocalHttp(localEndpoint(indexerUrl, "/api/v1"), 5_000);
  suppliedHash(expected.genesisHash, 32);
  suppliedHash(expected.blockOne, 32);
  if (expected.network !== "devnet" || expected.networkMagic !== 42)
    throw identityError();
  return { indexer, verify: () => matchIndexer(indexer, expected) };
}

/** Bind a locally launched devnet to a genesis file obtained outside the indexer. */
export async function discoverDevnet(
  config: LocalProviderConfig,
  profile: DevnetProfile,
  trustedGenesis: Uint8Array,
): Promise<DevnetIdentity> {
  const { indexer, admin } = localClients(config);
  const node = genesis(trustedGenesis, profile);
  const actual = await admin.request(genesisPath, "node genesis");
  if (!actual || genesis(actual, profile).genesisHash !== node.genesisHash)
    throw identityError();
  const anchor = record(
    await indexer.json("blocks/1", "chain anchor"),
    "chain anchor",
  );
  const identity: DevnetIdentity = {
    network: "devnet",
    networkMagic: profile.networkMagic,
    slotLength: profile.slotLength,
    epochLength: profile.epochLength,
    ...node,
    blockOne: responseHash(anchor.hash, 32, "chain anchor"),
  };
  await matchIndexer(indexer, identity);
  return identity;
}

export async function verifyDevnet(
  clients: ReturnType<typeof localClients>,
  expected: DevnetIdentity,
): Promise<void> {
  const { indexer, admin } = clients;
  if (expected.network !== "devnet" || expected.networkMagic !== 42)
    throw identityError();
  suppliedHash(expected.genesisHash, 32);
  suppliedHash(expected.blockOne, 32);
  await Promise.all([
    matchIndexer(indexer, expected),
    (async () => {
      const actual = await admin.request(genesisPath, "node genesis");
      if (!actual) throw identityError();
      const node = genesis(actual, expected);
      if (
        node.genesisHash !== expected.genesisHash ||
        node.systemStart !== expected.systemStart
      )
        throw identityError();
    })(),
  ]);
}
