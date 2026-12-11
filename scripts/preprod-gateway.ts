/**
 * Local Preprod read gateway backed by a self-hosted cardano-node and Ogmios.
 *
 * It serves the exact subset of the Koios v1 API that PreprodReader and
 * PreprodLedgerProvider read, so the provider's own fail-closed checks apply
 * unchanged. Live UTxOs, the tip, genesis and protocol parameters come from
 * Ogmios ledger queries. Confirmed transaction bodies and their including
 * blocks come from an Ogmios chain-sync follower that starts at a fixed
 * historical point. The gateway refuses reads (503) until the node and the
 * follower are both at the network tip.
 *
 * Usage: node --import tsx scripts/preprod-gateway.ts <ogmios-url> <slot> <block-id> [port]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { SLOT_CONFIG_NETWORK, slotToBeginUnixTime } from "@meshsdk/common";
import { deserializeTx, resolveTxHash } from "@meshsdk/core-cst";

const [ogmiosArg, startSlot, startId, portArg] = process.argv.slice(2);
if (
  !ogmiosArg ||
  !/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(ogmiosArg) ||
  !startSlot ||
  !/^\d+$/.test(startSlot) ||
  !startId ||
  !/^[a-f0-9]{64}$/.test(startId)
)
  throw new Error(
    "Usage: preprod-gateway.ts <http://127.0.0.1:port> <slot> <block-id> [port]",
  );
const ogmios = ogmiosArg;
const port = Number(portArg ?? 4888);
// Preprod blocks arrive every ~20 s on average, but multi-minute gaps occur;
// only a node that has stopped following the network is refused.
const MAX_TIP_LAG_S = 900;

type Block = { id: string; height: number; slot: number };
type Tx = { cbor: string; block: Block; fee: string; valid: boolean };
const txs = new Map<string, Tx>();
const blocks: Block[] = [];
/** Transaction IDs of each followed block, in block order. */
const blockTxIds = new Map<string, string[]>();
let followerTip: Block | undefined;

/** Ogmios answered with a transport failure rather than a JSON-RPC result. */
class OgmiosTransient extends Error {}

async function rpcOnce(method: string, params?: object): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(ogmios, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method, params, id: null }),
      // A by-address UTxO query scans the whole ledger UTxO set (~11 s on Preprod).
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new OgmiosTransient(`Ogmios ${method}: unreachable`);
  }
  const text = await response.text();
  let body: { result?: unknown; error?: unknown };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    throw new OgmiosTransient(`Ogmios ${method}: HTTP ${response.status}`);
  }
  if (body.error !== undefined)
    throw new Error(`Ogmios ${method}: ${JSON.stringify(body.error)}`);
  return body.result;
}

// Ledger-state queries are read-only. Concurrency is capped so a burst cannot
// exhaust Ogmios sockets, and a transient transport failure is retried with a
// short backoff; JSON-RPC errors are not retried. One slow query can delay at
// most its own slot, never the whole gateway.
const MAX_IN_FLIGHT = 4;
let inFlight = 0;
const waiting: (() => void)[] = [];
async function rpc(method: string, params?: object): Promise<unknown> {
  if (inFlight >= MAX_IN_FLIGHT)
    await new Promise<void>((resume) => waiting.push(resume));
  inFlight++;
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        return await rpcOnce(method, params);
      } catch (error) {
        if (!(error instanceof OgmiosTransient) || attempt >= 3) throw error;
        await new Promise((done) => setTimeout(done, 500 * 2 ** attempt));
      }
    }
  } finally {
    inFlight--;
    waiting.shift()?.();
  }
}

// ── Tracked-address UTxO index ──────────────────────────────────────────────
// A by-address ledger query scans the whole UTxO set (~11 s). The first query
// for an address does that scan once; afterwards the follower keeps the set
// current. Every update is an idempotent add or remove, so a scan that races
// the follower is corrected by replaying the updates buffered during it. A
// rollback drops the index and the next query scans again.
type ChainOutput = Omit<OgmiosUtxo, "transaction" | "index">;
type Op = { add?: OgmiosUtxo; remove?: string };
const tracked = new Map<string, Map<string, OgmiosUtxo>>();
const scanning = new Map<string, Op[]>();
let generation = 0;
const refKey = (id: string, index: number) => `${id}#${index}`;

function applyOps(ops: Op[]) {
  for (const [address, buffer] of scanning)
    buffer.push(
      ...ops.filter((op) => op.remove || op.add?.address === address),
    );
  for (const op of ops) {
    if (op.remove) for (const set of tracked.values()) set.delete(op.remove);
    if (op.add)
      tracked
        .get(op.add.address)
        ?.set(refKey(op.add.transaction.id, op.add.index), op.add);
  }
}

type ChainTx = {
  id: string;
  spends: string;
  inputs?: { transaction: { id: string }; index: number }[];
  collaterals?: { transaction: { id: string }; index: number }[];
  outputs?: ChainOutput[];
  collateralReturn?: ChainOutput;
};

function txOps(tx: ChainTx): Op[] {
  const valid = tx.spends === "inputs";
  const spent = (valid ? tx.inputs : tx.collaterals) ?? [];
  const created = valid
    ? (tx.outputs ?? []).map((out, index) => ({ out, index }))
    : tx.collateralReturn
      ? [{ out: tx.collateralReturn, index: (tx.outputs ?? []).length }]
      : [];
  return [
    ...spent.map((input) => ({
      remove: refKey(input.transaction.id, input.index),
    })),
    ...created.map(({ out, index }) => ({
      add: { ...out, transaction: { id: tx.id }, index },
    })),
  ];
}

async function scanAddress(address: string): Promise<OgmiosUtxo[]> {
  scanning.set(address, []);
  const started = generation;
  try {
    const live = (await rpc("queryLedgerState/utxo", {
      addresses: [address],
    })) as OgmiosUtxo[];
    const set = new Map(
      live.map((utxo) => [refKey(utxo.transaction.id, utxo.index), utxo]),
    );
    for (const op of scanning.get(address) ?? []) {
      if (op.remove) set.delete(op.remove);
      if (op.add) set.set(refKey(op.add.transaction.id, op.add.index), op.add);
    }
    if (generation !== started) return [...set.values()];
    if (tracked.size >= 256)
      tracked.delete(tracked.keys().next().value as string);
    tracked.set(address, set);
    rememberAddress(address);
    return [...set.values()];
  } finally {
    scanning.delete(address);
  }
}

const pendingScans = new Map<string, Promise<OgmiosUtxo[]>>();

async function addressUtxos(address: string): Promise<OgmiosUtxo[]> {
  const known = tracked.get(address);
  if (known) return [...known.values()];
  // Concurrent first requests for one address share a single scan.
  let pending = pendingScans.get(address);
  if (!pending) {
    pending = scanAddress(address).finally(() => pendingScans.delete(address));
    pendingScans.set(address, pending);
  }
  return pending;
}

// Tracked addresses (public data only) survive restarts and are rescanned one
// at a time once the follower is ready, so a restart does not leave the next
// run waiting on several cold ledger scans at once.
const addressBook = new URL(
  "./.preprod-gateway-addresses.json",
  import.meta.url,
);
const remembered = new Set<string>();
try {
  for (const address of JSON.parse(
    readFileSync(addressBook, "utf8"),
  ) as string[])
    if (/^addr_test1[0-9a-z]{20,120}$/.test(address)) remembered.add(address);
} catch {
  // No address book yet.
}
function rememberAddress(address: string) {
  if (remembered.has(address) || remembered.size >= 256) return;
  remembered.add(address);
  writeFileSync(addressBook, JSON.stringify([...remembered], null, 1));
}
async function prewarm() {
  for (const address of remembered) {
    try {
      await ready();
      await addressUtxos(address);
    } catch {
      // Prewarming is an optimization; a failed scan is retried on demand.
    }
  }
}

// ── Chain follower ──────────────────────────────────────────────────────────
// A relay restart can leave the socket open but silent, so a watchdog also
// replaces a follower that has received nothing for FOLLOWER_SILENCE_MS
// (Preprod makes a block about every 20 s). Each generation of the socket
// ignores its own events once it has been replaced.
const FOLLOWER_SILENCE_MS = 180_000;
let followerSocket: WebSocket | undefined;
let lastFollowerMessage = Date.now();
setInterval(() => {
  if (Date.now() - lastFollowerMessage < FOLLOWER_SILENCE_MS) return;
  console.error("chain follower silent; reconnecting");
  lastFollowerMessage = Date.now();
  const stale = followerSocket;
  followerSocket = undefined;
  try {
    stale?.close();
  } catch {}
  follow();
}, 30_000).unref();

function follow() {
  const socket = new WebSocket(ogmios.replace(/^http/, "ws"));
  followerSocket = socket;
  const current = () => followerSocket === socket;
  const send = (method: string, params?: object) =>
    socket.send(JSON.stringify({ jsonrpc: "2.0", method, params }));
  socket.onopen = () =>
    current() &&
    send("findIntersection", {
      points: [
        followerTip
          ? { slot: followerTip.slot, id: followerTip.id }
          : { slot: Number(startSlot), id: startId },
      ],
    });
  socket.onmessage = (event) => {
    if (!current()) return;
    lastFollowerMessage = Date.now();
    const message = JSON.parse(String(event.data)) as {
      method: string;
      result?: Record<string, unknown>;
      error?: unknown;
    };
    if (message.error) {
      console.error(`chain-sync ${message.method}:`, message.error);
      socket.close();
      return;
    }
    const result = message.result ?? {};
    if (message.method === "findIntersection") {
      for (let i = 0; i < 100; i++) send("nextBlock");
      return;
    }
    if (result.direction === "backward") {
      const point = result.point as { slot?: number } | "origin";
      const slot = point === "origin" ? -1 : Number(point.slot);
      while (blocks.length && (blocks.at(-1) as Block).slot > slot) {
        const dropped = blocks.pop() as Block;
        blockTxIds.delete(dropped.id);
        for (const [hash, tx] of txs)
          if (tx.block.id === dropped.id) txs.delete(hash);
      }
      followerTip = blocks.at(-1);
      tracked.clear();
      for (const buffer of scanning.values()) buffer.length = 0;
      // A scan racing a rollback may hold rolled-back state: discard it.
      generation++;
    } else if (result.direction === "forward") {
      const block = result.block as {
        id: string;
        height: number;
        slot: number;
        transactions?: (ChainTx & {
          cbor?: string;
          fee?: { ada: { lovelace: number | string } };
        })[];
      };
      if (typeof block.slot === "number") {
        const entry = { id: block.id, height: block.height, slot: block.slot };
        blockTxIds.set(
          block.id,
          (block.transactions ?? []).map((tx) => tx.id),
        );
        for (const tx of block.transactions ?? []) {
          if (!tx.cbor) throw new Error("Ogmios omits transaction CBOR.");
          txs.set(tx.id, {
            cbor: tx.cbor,
            block: entry,
            fee: String(tx.fee?.ada.lovelace ?? 0),
            valid: tx.spends === "inputs",
          });
          applyOps(txOps(tx));
        }
        blocks.push(entry);
        if (blocks.length > 50_000)
          blockTxIds.delete((blocks.shift() as Block).id);
        followerTip = entry;
      }
    }
    send("nextBlock");
  };
  socket.onclose = () => {
    if (current()) setTimeout(follow, 2_000);
  };
  socket.onerror = () => undefined;
}

// ── Koios-shaped views ──────────────────────────────────────────────────────
type OgmiosUtxo = {
  transaction: { id: string };
  index: number;
  address: string;
  value: Record<string, Record<string, number | string>>;
  datumHash?: string;
  datum?: string;
  script?: unknown;
};

function koiosOutput(utxo: OgmiosUtxo, spent: boolean) {
  const stored = txs.get(utxo.transaction.id);
  const assets: { policy_id: string; asset_name: string; quantity: string }[] =
    [];
  let lovelace = "0";
  for (const [policy, names] of Object.entries(utxo.value))
    for (const [name, quantity] of Object.entries(names))
      if (policy === "ada") lovelace = String(quantity);
      else
        assets.push({
          policy_id: policy,
          asset_name: name,
          quantity: String(quantity),
        });
  let referenceScript: { hash: string } | null = null;
  if (utxo.script !== undefined) {
    // Script hashes come only from the confirmed body that created the output.
    const output = stored
      ? deserializeTx(stored.cbor).body().outputs()[utxo.index]
      : undefined;
    const hash = output?.scriptRef()?.hash();
    if (!hash)
      throw new Error("Reference script output predates the follower.");
    referenceScript = { hash };
  }
  return {
    tx_hash: utxo.transaction.id,
    tx_index: utxo.index,
    address: utxo.address,
    value: lovelace,
    asset_list: assets,
    datum_hash: utxo.datumHash ?? null,
    inline_datum: utxo.datum ? { bytes: utxo.datum } : null,
    reference_script: referenceScript,
    is_spent: spent,
  };
}

/** A historical output rebuilt from its confirmed creating body. */
function storedOutput(hash: string, index: number) {
  const stored = txs.get(hash);
  if (!stored) return undefined;
  const output = deserializeTx(stored.cbor).body().outputs()[index];
  if (!output) return undefined;
  const amount = output.amount();
  const datum = output.datum();
  const value: OgmiosUtxo["value"] = {
    ada: { lovelace: amount.coin().toString() },
  };
  for (const [unit, quantity] of amount.multiasset() ?? new Map()) {
    const policy = unit.slice(0, 56);
    value[policy] = { ...value[policy], [unit.slice(56)]: quantity.toString() };
  }
  return {
    transaction: { id: hash },
    index,
    address: output.address().toBech32(),
    value,
    datumHash: datum?.asDataHash(),
    datum: datum?.asInlineData()?.toCbor(),
    script: output.scriptRef() ? true : undefined,
  } satisfies OgmiosUtxo;
}

function rational(value: string): number {
  const [n, d = "1"] = value.split("/");
  return Number(n) / Number(d);
}

async function tipRow() {
  const tip = (await rpc("queryNetwork/tip")) as { slot: number; id: string };
  const height = (await rpc("queryNetwork/blockHeight")) as number;
  const time =
    slotToBeginUnixTime(tip.slot, SLOT_CONFIG_NETWORK.preprod) / 1000;
  return {
    hash: tip.id,
    block_no: height,
    abs_slot: tip.slot,
    block_time: time,
  };
}

class Unready extends Error {}

async function ready() {
  const tip = await tipRow();
  if (Date.now() / 1000 - tip.block_time > MAX_TIP_LAG_S)
    throw new Unready("node behind the network tip");
  if (!followerTip || tip.abs_slot - followerTip.slot > 120)
    throw new Unready("chain follower behind the node");
  return tip;
}

async function handle(
  path: string,
  body: Record<string, unknown>,
  query: URLSearchParams = new URLSearchParams(),
) {
  const tip = await ready();
  switch (path) {
    case "tip":
      return [tip];
    case "genesis": {
      const shelley = (await rpc("queryNetwork/genesisConfiguration", {
        era: "shelley",
      })) as {
        networkMagic: number;
        network: string;
        startTime: string;
        slotLength: { milliseconds: number };
      };
      return [
        {
          networkmagic: String(shelley.networkMagic),
          networkid: shelley.network === "testnet" ? "Testnet" : "Mainnet",
          systemstart: Date.parse(shelley.startTime) / 1000,
          slotlength: String(shelley.slotLength.milliseconds / 1000),
        },
      ];
    }
    case "epoch_params": {
      const p = (await rpc("queryLedgerState/protocolParameters")) as Record<
        string,
        // biome-ignore lint/suspicious/noExplicitAny: Ogmios JSON schema
        any
      >;
      return [
        {
          max_tx_size: p.maxTransactionSize.bytes,
          max_val_size: p.maxValueSize.bytes,
          coins_per_utxo_size: String(p.minUtxoDepositCoefficient),
          max_tx_ex_mem: String(p.maxExecutionUnitsPerTransaction.memory),
          max_tx_ex_steps: String(p.maxExecutionUnitsPerTransaction.cpu),
          collateral_percent: p.collateralPercentage,
          max_collateral_inputs: p.maxCollateralInputs,
          min_fee_a: String(p.minFeeCoefficient),
          min_fee_b: String(p.minFeeConstant.ada.lovelace),
          price_mem: rational(p.scriptExecutionPrices.memory),
          price_step: rational(p.scriptExecutionPrices.cpu),
          min_fee_ref_script_cost_per_byte: p.minFeeReferenceScripts.base,
          cost_models: {
            PlutusV1: p.plutusCostModels["plutus:v1"],
            PlutusV2: p.plutusCostModels["plutus:v2"],
            PlutusV3: p.plutusCostModels["plutus:v3"],
          },
        },
      ];
    }
    case "address_utxos": {
      const addresses = body._addresses as string[];
      const live = (await Promise.all(addresses.map(addressUtxos))).flat();
      return live.map((utxo) => koiosOutput(utxo, false));
    }
    case "utxo_info": {
      const [key] = body._utxo_refs as string[];
      const [id, index] = String(key).split("#");
      const live = (await rpc("queryLedgerState/utxo", {
        outputReferences: [{ transaction: { id }, index: Number(index) }],
      })) as OgmiosUtxo[];
      if (live[0]) return [koiosOutput(live[0], false)];
      const historical = storedOutput(String(id), Number(index));
      return historical ? [koiosOutput(historical, true)] : [];
    }
    case "tx_info":
    case "tx_cbor": {
      const [hash] = body._tx_hashes as string[];
      const tx = txs.get(String(hash));
      if (!tx) return [];
      if (resolveTxHash(tx.cbor) !== hash)
        throw new Error("Stored transaction body does not match its hash.");
      return path === "tx_cbor"
        ? [{ tx_hash: hash, block_hash: tx.block.id, cbor: tx.cbor }]
        : [
            {
              tx_hash: hash,
              block_hash: tx.block.id,
              block_height: tx.block.height,
              absolute_slot: tx.block.slot,
              fee: tx.fee,
              valid_contract: tx.valid,
            },
          ];
    }
    case "blocks": {
      // Koios v1 subset: block_height=gt.N or eq.N, ascending, bounded limit.
      // Coverage starts at the follower's start point.
      const filter = /^(gt|eq)\.(\d{1,10})$/.exec(
        query.get("block_height") ?? "gt.0",
      );
      const limit = Math.min(Number(query.get("limit") ?? 100) || 100, 1000);
      if (!filter) throw new Error("Unsupported blocks filter.");
      const height = Number(filter[2]);
      return blocks
        .filter((b) =>
          filter[1] === "gt" ? b.height > height : b.height === height,
        )
        .slice(0, limit)
        .map((b) => ({
          hash: b.id,
          block_height: b.height,
          abs_slot: b.slot,
          tx_count: blockTxIds.get(b.id)?.length ?? 0,
        }));
    }
    case "block_tx_cbor": {
      const hashes = (body._block_hashes as string[]).slice(0, 10);
      return hashes.flatMap((id) =>
        (blockTxIds.get(String(id)) ?? []).map((hash) => {
          const tx = txs.get(hash) as Tx;
          return {
            block_hash: id,
            tx_hash: hash,
            block_height: tx.block.height,
            cbor: tx.cbor,
          };
        }),
      );
    }
    default:
      throw new Error(`Unsupported path ${path}`);
  }
}

async function readBody(request: IncomingMessage) {
  let text = "";
  for await (const chunk of request) {
    text += chunk;
    if (text.length > 1_000_000) throw new Error("Request too large.");
  }
  return text;
}

createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const path = url.pathname.replace(/^\/api\/v1\//, "");
  try {
    const text = await readBody(request);
    if (path === "ogmios") {
      // Transparent JSON-RPC bridge for evaluation and submission.
      await ready();
      const upstream = await fetch(ogmios, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: text,
        signal: AbortSignal.timeout(60_000),
      });
      response.writeHead(upstream.status, {
        "Content-Type": "application/json",
      });
      response.end(await upstream.text());
      return;
    }
    const result = await handle(
      path,
      text ? JSON.parse(text) : {},
      url.searchParams,
    );
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(result));
  } catch (error) {
    const unready = error instanceof Unready;
    if (!unready) console.error(`${path}:`, error);
    response.writeHead(unready ? 503 : 500, { "Content-Type": "text/plain" });
    response.end(unready ? error.message : "gateway error");
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`Preprod gateway on http://127.0.0.1:${port}/api/v1/`);
  follow();
  setTimeout(() => void prewarm(), 30_000).unref();
  setInterval(() => {
    console.log(
      `follower slot ${followerTip?.slot ?? "-"} height ${followerTip?.height ?? "-"} txs ${txs.size}`,
    );
  }, 60_000).unref();
});
