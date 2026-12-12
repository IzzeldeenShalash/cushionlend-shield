import { type Request, type Response, Router } from "express";
import type { z } from "zod";
import type { ServerConfig } from "../config.js";
import { ApiError, sendOk } from "../middleware/envelope.js";
import { parse } from "../middleware/guard.js";
import type { ReadService } from "../services/read.js";
import { EventsQuery } from "./schemas.js";

/**
 * Server-sent index notifications. They are application notices, not chain
 * consensus: every event ID is a `height-blockHash` point of the index, so a
 * client that reconnects with Last-Event-ID resumes from that block, or is
 * told the block was rolled back and where the index rejoined the chain.
 */
type Filter = z.infer<typeof EventsQuery>;
type Point = { height: number; hash: string };
type Orphan = Point & { rejoinHeight: number; rejoinHash: string };
type Notice = {
  event: "transition" | "rollback" | "resync" | "status";
  data: unknown;
  id?: string;
};

const POINT = /^(\d{1,10})-([a-f0-9]{64})$/;
export const MAX_REPLAY = 200;

export function parsePoint(value: string | undefined): Point | null {
  if (!value) return null;
  const match = POINT.exec(value);
  if (!match)
    throw Object.assign(
      new ApiError(400, "INVALID_INPUT", "Invalid event ID."),
      { field: "lastEventId" },
    );
  return { height: Number(match[1]), hash: match[2] as string };
}

const pointId = (p: Point) => `${p.height}-${p.hash}`;

/** Notices that move a client from `from` to the index's current checkpoint. */
export async function catchUp(
  read: ReadService,
  from: Point | null,
  filter: Filter,
): Promise<{ notices: Notice[]; at: Point | null; recent: Point[] }> {
  const checkpoint = await read.checkpoint();
  if (!checkpoint)
    return {
      notices: [
        { event: "resync", data: { reason: "The index has not been built." } },
      ],
      at: null,
      recent: [],
    };
  const recent = ((checkpoint.recent ?? []) as Point[]).map((p) => ({
    height: Number(p.height),
    hash: String(p.hash),
  }));
  const at = {
    height: Number(checkpoint.cursor),
    hash: String(checkpoint.blockHash),
  };
  const freshness = await read.freshness();
  const status: Notice = {
    event: "status",
    id: pointId(at),
    data: { ...at, freshness },
  };
  if (!from) return { notices: [status], at, recent };
  if (from.height === at.height && from.hash === at.hash)
    return { notices: [], at, recent };
  const known = recent.some(
    (p) => p.height === from.height && p.hash === from.hash,
  );
  const notices: Notice[] = [];
  let base = from.height;
  if (!known) {
    // A point the indexer orphaned in a rollback rejoins at the ancestor the
    // indexer itself recorded; any other unknown point (too old, never seen)
    // cannot be verified and gets a resync.
    const orphan = ((checkpoint.orphaned ?? []) as Orphan[]).find(
      (p) => Number(p.height) === from.height && String(p.hash) === from.hash,
    );
    const rejoin = orphan
      ? { height: Number(orphan.rejoinHeight), hash: String(orphan.rejoinHash) }
      : null;
    const rejoinOnChain =
      rejoin &&
      recent.some((p) => p.height === rejoin.height && p.hash === rejoin.hash);
    if (!rejoin || !rejoinOnChain) {
      return {
        notices: [
          {
            event: "resync",
            data: {
              reason: "The event ID is outside the index's reorg window.",
              ...at,
            },
          },
          status,
        ],
        at,
        recent,
      };
    }
    notices.push({
      event: "rollback",
      data: { from, toHeight: rejoin.height, toHash: rejoin.hash },
    });
    base = rejoin.height;
  }
  const transitions = await read.transitionsAfter(base, filter, MAX_REPLAY + 1);
  if (transitions.length > MAX_REPLAY)
    return {
      notices: [
        ...notices,
        {
          event: "resync",
          data: { reason: "Too many changes to replay.", ...at },
        },
        status,
      ],
      at,
      recent,
    };
  for (const t of transitions) notices.push({ event: "transition", data: t });
  notices.push(status);
  return { notices, at, recent };
}

function write(response: Response, notice: Notice) {
  let frame = "";
  if (notice.id) frame += `id: ${notice.id}\n`;
  frame += `event: ${notice.event}\ndata: ${JSON.stringify(notice.data)}\n\n`;
  response.write(frame);
}

export function eventsRouter(
  config: ServerConfig,
  read: ReadService | null,
  options: {
    pollMs?: number;
    heartbeatMs?: number;
    perClient?: number;
    total?: number;
  } = {},
) {
  const router = Router();
  const pollMs = options.pollMs ?? 2_000;
  const heartbeatMs = options.heartbeatMs ?? 15_000;
  const open = new Map<string, number>();
  let total = 0;
  const need = () => {
    if (!read)
      throw new ApiError(
        503,
        "STALE_INDEX",
        "The chain index is not available.",
        true,
      );
    return read;
  };

  /** Polling fallback: the same catch-up as a reconnect, as one JSON reply. */
  router.get("/api/v1/events/since", async (request, response) => {
    const { lastEventId, ...rest } = request.query as Record<string, unknown>;
    const filter = parse(EventsQuery, rest);
    const from = parsePoint(
      typeof lastEventId === "string"
        ? lastEventId
        : lastEventId === undefined
          ? undefined
          : "invalid",
    );
    const { notices, at } = await catchUp(need(), from, filter);
    sendOk(response, config.network, {
      notices,
      lastEventId: at ? pointId(at) : null,
    });
  });

  router.get("/api/v1/events", async (request: Request, response: Response) => {
    const filter = parse(EventsQuery, request.query);
    const source = need();
    let from = parsePoint(request.get("last-event-id"));
    const client = request.ip ?? request.socket.remoteAddress ?? "unknown";
    if (
      (open.get(client) ?? 0) >= (options.perClient ?? 4) ||
      total >= (options.total ?? 200)
    )
      throw new ApiError(
        429,
        "RATE_LIMITED",
        "Too many open event streams.",
        true,
      );
    open.set(client, (open.get(client) ?? 0) + 1);
    total += 1;
    response.status(200).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    response.flushHeaders();
    response.write(`retry: 3000\n\n`);
    let closed = false;
    let busy = false;
    const tick = async () => {
      if (closed || busy) return;
      busy = true;
      try {
        const { notices, at } = await catchUp(source, from, filter);
        for (const notice of notices) if (!closed) write(response, notice);
        if (at) from = at;
      } catch {
        if (!closed)
          write(response, {
            event: "resync",
            data: { reason: "The index is temporarily unavailable." },
          });
      } finally {
        busy = false;
      }
    };
    const poll = setInterval(tick, pollMs);
    const beat = setInterval(
      () => !closed && response.write(": ping\n\n"),
      heartbeatMs,
    );
    response.on("close", () => {
      closed = true;
      clearInterval(poll);
      clearInterval(beat);
      const left = (open.get(client) ?? 1) - 1;
      if (left > 0) open.set(client, left);
      else open.delete(client);
      total -= 1;
    });
    await tick();
  });

  return router;
}
