import { createHash, randomUUID } from "node:crypto";
import * as Y from "yjs";
import { MAX_UNSHARED_GROWTH_BYTES } from "../shared/collab-limits.ts";

// One size budget per document, shared by the server's replicas. Each
// replica bounds its own copy (collab.ts, document-size.ts), but changes it
// accepted are merged into the others' copies over Redis afterwards: two
// replicas could each accept a change that fits their copy, and the merged
// document would then hold both. So a replica first reserves a growing
// change's bytes in the document's total, atomically (one Lua script in
// Redis), and accepts it only when the total stays within the limit.
//
// The total is the document's size as last stored (or measured) by a
// replica, plus the reservations that state does not hold yet. A
// reservation carries the Yjs clocks its change reaches (each client's end,
// from the update); a replica storing the document sends its state vector
// along with the size, and the reservations it covers — every client's
// clock reached — are dropped: they are in that size. The others, changes
// accepted elsewhere and not merged here yet (or still in flight), stay
// counted. So stores in any order, by any replica, keep the total an upper
// bound of the merged document, however slowly Redis relays changes — up to
// RESERVATION_MAX_AGE_MS: a reservation no store has covered by then (a
// change refused after its reservation, one waiting for missing changes,
// one that never reached a storing replica) is dropped.
//
// What is left out of the total, by design:
// - deletions and a fresh client's (empty) handshake are not reserved, so a
//   full document can be cleaned up. Yjs encodes a document larger after a
//   deletion that splits a run (a text's every other character deleted:
//   about ten times the deletion's size; the pages' own maps of elements
//   do not split); the next store counts it;
// - the total counts a change by its update's size; merged, a change that
//   splits a run adds a struct header (crafted text edits: up to about a
//   fifth more; the pages' own maps and z-order arrays: less than the sum);
//   the next store re-bases the total on the exact size;
// - while Redis is unavailable a replica checks only its own copy and
//   accepts at most MAX_UNSHARED_GROWTH_BYTES of growth per document
//   without the budget (refusing more), added to the total with its next
//   reservation;
// - changes that waited for missing ones longer than
//   RESERVATION_MAX_AGE_MS are counted again when they are applied (grew),
//   not before.

// How long a document's total is kept after it was last used. A document
// nobody edits for that long has been merged everywhere: its next
// reservation starts again from the size of the replica's copy.
export const BUDGET_TTL_MS = 10 * 60_000;
// How long a reservation no store has covered stays counted.
export const RESERVATION_MAX_AGE_MS = 5 * 60_000;
// Reservations kept apart per document; past that, new ones are counted
// together until they age out (covering cannot drop them then).
export const MAX_RESERVATIONS = 5_000;
// A call to the budget that takes longer counts as Redis unavailable.
export const BUDGET_TIMEOUT_MS = 500;
// How long a replica then checks on its own before asking Redis again.
export const BUDGET_RETRY_MS = 5_000;

// Yjs client id → the clock reached (exclusive, as a state vector has it).
export type Clocks = ReadonlyMap<number, number>;

export interface Reservation {
  // A growing change's bytes: reserved only when the total stays within
  // `limit`.
  bytes: number;
  // The clocks the change reaches (empty when unknown: it ages out).
  clocks: Clocks;
  // The document's size where the change is made, should no total be kept
  // for it (yet, or any more).
  base: number;
  limit: number;
  // Unique per reservation.
  id: string;
  // Growth already accepted: added whatever the limit (a replica's changes
  // accepted while Redis was unavailable, changes that waited and are
  // applied now).
  forced?: { bytes: number; clocks: Clocks };
}

export interface BudgetStore {
  // Adds `forced`, then reserves `bytes` when the total stays within the
  // limit; returns whether it did and the total.
  reserve(name: string, reservation: Reservation): Promise<{ granted: boolean; total: number }>;
  // The document as a replica holds it: `bytes` (exact when stored) with
  // `stateVector`. The total becomes that plus the reservations it does not
  // cover; returns it.
  rebase(name: string, bytes: number, stateVector: Clocks): Promise<number>;
}

export interface BudgetStoreOptions {
  ttlMs?: number;
  maxAgeMs?: number;
  maxReservations?: number;
}

function covered(clocks: Clocks, has: (client: number) => number): boolean {
  if (clocks.size === 0) return false;
  for (const [client, clock] of clocks) {
    if (has(client) < clock) return false;
  }
  return true;
}

// In one process (tests, a single replica): the same rules as the Redis
// scripts, with the replica's clock.
export function memoryBudgetStore({
  now = Date.now,
  ttlMs = BUDGET_TTL_MS,
  maxAgeMs = RESERVATION_MAX_AGE_MS,
  maxReservations = MAX_RESERVATIONS,
}: BudgetStoreOptions & { now?: () => number } = {}): BudgetStore {
  interface Entry {
    bytes: number;
    at: number;
    clocks: Clocks;
  }
  const documents = new Map<
    string,
    { total: number; entries: Map<string, Entry>; until: number }
  >();
  const live = (name: string) => {
    const document = documents.get(name);
    if (document && document.until <= now()) documents.delete(name);
    return documents.get(name);
  };
  return {
    async reserve(name, { bytes, clocks, base, limit, id, forced }) {
      const document = live(name) ?? { total: base, entries: new Map<string, Entry>(), until: 0 };
      documents.set(name, document);
      const at = now();
      const note = (key: string, size: number, reached: Clocks) => {
        if (document.entries.size >= maxReservations) {
          const was = document.entries.get("overflow")?.bytes ?? 0;
          document.entries.set("overflow", { bytes: was + size, at, clocks: new Map() });
        } else {
          document.entries.set(key, { bytes: size, at, clocks: reached });
        }
      };
      if (forced && forced.bytes > 0) {
        document.total += forced.bytes;
        note(`${id}+`, forced.bytes, forced.clocks);
      }
      let granted = true;
      if (bytes > 0) {
        granted = document.total + bytes <= limit;
        if (granted) {
          document.total += bytes;
          note(id, bytes, clocks);
        }
      }
      document.until = at + ttlMs;
      return { granted, total: document.total };
    },
    async rebase(name, bytes, stateVector) {
      const document = live(name) ?? { total: bytes, entries: new Map<string, Entry>(), until: 0 };
      documents.set(name, document);
      const at = now();
      document.total = bytes;
      for (const [key, entry] of document.entries) {
        const keep =
          at - entry.at <= maxAgeMs &&
          !covered(entry.clocks, (client) => stateVector.get(client) ?? 0);
        if (keep) document.total += entry.bytes;
        else document.entries.delete(key);
      }
      document.until = at + ttlMs;
      return document.total;
    },
  };
}

// A document's hash in Redis: `total` and one field per reservation,
// `e:<id>` = "<bytes> <ms> <client> <clock> …" (Redis' own clock, so
// replicas' clocks do not matter).
const RESERVE = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local key = KEYS[1]
local total = tonumber(redis.call('HGET', key, 'total') or ARGV[3])
local count = redis.call('HLEN', key)
local function note(id, bytes, clocks)
  if count > tonumber(ARGV[9]) then
    local was = redis.call('HGET', key, 'e:overflow')
    local had = was and tonumber(string.match(was, '^%d+')) or 0
    redis.call('HSET', key, 'e:overflow', (had + bytes) .. ' ' .. now)
  else
    redis.call('HSET', key, 'e:' .. id, bytes .. ' ' .. now .. clocks)
    count = count + 1
  end
end
local forced = tonumber(ARGV[6])
if forced > 0 then
  total = total + forced
  note(ARGV[5] .. '+', forced, ARGV[7])
end
local bytes = tonumber(ARGV[1])
local granted = 1
if bytes > 0 then
  if total + bytes <= tonumber(ARGV[4]) then
    total = total + bytes
    note(ARGV[5], bytes, ARGV[2])
  else
    granted = 0
  end
end
redis.call('HSET', key, 'total', total)
redis.call('PEXPIRE', key, ARGV[8])
return {granted, total}
`;

const REBASE = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local key = KEYS[1]
local has = {}
for client, clock in string.gmatch(ARGV[2], '(%d+) (%d+)') do
  has[client] = tonumber(clock)
end
local total = tonumber(ARGV[1])
local maxAge = tonumber(ARGV[4])
local fields = redis.call('HGETALL', key)
for i = 1, #fields, 2 do
  local field = fields[i]
  if string.sub(field, 1, 2) == 'e:' then
    local bytes, at, clocks = string.match(fields[i + 1], '^(%d+) (%d+)(.*)$')
    local keep = bytes ~= nil and now - tonumber(at) <= maxAge
    if keep and clocks ~= '' then
      keep = false
      for client, clock in string.gmatch(clocks, '(%d+) (%d+)') do
        if (has[client] or 0) < tonumber(clock) then
          keep = true
          break
        end
      end
    end
    if keep then
      total = total + tonumber(bytes)
    else
      redis.call('HDEL', key, field)
    end
  end
end
redis.call('HSET', key, 'total', total)
redis.call('PEXPIRE', key, ARGV[3])
return total
`;

// The parts of an ioredis client used here (the Hocuspocus Redis
// extension's `pub`).
export interface BudgetRedis {
  evalsha(sha: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
  hvals(key: string): Promise<string[]>;
}

export const BUDGET_PREFIX = "scribble:collab:size:";

const clocksArg = (clocks: Clocks) => {
  let text = "";
  for (const [client, clock] of clocks) text += ` ${client} ${clock}`;
  return text;
};

export function redisBudgetStore(
  redis: BudgetRedis,
  {
    prefix = BUDGET_PREFIX,
    ttlMs = BUDGET_TTL_MS,
    maxAgeMs = RESERVATION_MAX_AGE_MS,
    maxReservations = MAX_RESERVATIONS,
  }: BudgetStoreOptions & { prefix?: string } = {},
): BudgetStore {
  const sha = (script: string) => createHash("sha1").update(script).digest("hex");
  const scripts = { reserve: sha(RESERVE), rebase: sha(REBASE) };
  // EVALSHA, loading the script the first time (and after a Redis restart).
  async function run(script: string, hash: string, key: string, args: (string | number)[]) {
    try {
      return await redis.evalsha(hash, 1, key, ...args);
    } catch (error) {
      if (!String(error).includes("NOSCRIPT")) throw error;
      return await redis.eval(script, 1, key, ...args);
    }
  }
  return {
    async reserve(name, { bytes, clocks, base, limit, id, forced }) {
      const [granted, total] = (await run(RESERVE, scripts.reserve, prefix + name, [
        bytes,
        clocksArg(clocks),
        base,
        limit,
        id,
        forced?.bytes ?? 0,
        forced ? clocksArg(forced.clocks) : "",
        ttlMs,
        maxReservations,
      ])) as [number, number];
      return { granted: granted === 1, total };
    },
    async rebase(name, bytes, stateVector) {
      const key = prefix + name;
      // Only the clients the reservations name are looked up: a document's
      // state vector has one per editing session ever.
      const named = new Set<number>();
      for (const value of await redis.hvals(key)) {
        const parts = value.split(" ");
        for (let i = 2; i < parts.length; i += 2) named.add(Number(parts[i]));
      }
      const has = new Map<number, number>();
      for (const client of named) {
        const clock = stateVector.get(client);
        if (clock !== undefined) has.set(client, clock);
      }
      return Number(
        await run(REBASE, scripts.rebase, key, [bytes, clocksArg(has), ttlMs, maxAgeMs]),
      );
    },
  };
}

// The clocks an update reaches; empty when it cannot be read.
export function clocksOf(update: Uint8Array): Map<number, number> {
  try {
    return Y.parseUpdateMeta(update).to;
  } catch {
    return new Map();
  }
}

// Whether an update adds anything: in Yjs' update format it starts with the
// number of clients it has structs of; deletions only (and an empty
// handshake) have none.
export function addsStructs(update: Uint8Array): boolean {
  return update.byteLength > 0 && update[0] !== 0;
}

function mergeClocks(into: Map<number, number>, clocks: Clocks) {
  for (const [client, clock] of clocks) {
    into.set(client, Math.max(into.get(client) ?? 0, clock));
  }
}

export interface SharedBudgetOptions {
  store: BudgetStore;
  limit: number;
  maxUnsharedBytes?: number;
  warn?: (message: string) => void;
  now?: () => number;
  timeoutMs?: number;
  retryMs?: number;
  // Tells this replica's reservations apart.
  replica?: string;
}

export interface SharedBudget {
  // Before a growing change is applied: whether it may be.
  reserve(document: Y.Doc, name: string, update: Uint8Array, base: number): Promise<boolean>;
  // The document as this replica holds it now (stored, or measured): the
  // state vector is read at once, with `bytes`.
  rebase(document: Y.Doc, name: string, bytes: number): Promise<void>;
  // Growth no reservation stands for any more (changes that waited, applied
  // now): added to the total whatever the limit.
  grew(document: Y.Doc, name: string, bytes: number, clocks: Clocks, base: number): void;
}

// A replica's side of the budget: never throws. When the store fails or
// takes longer than `timeoutMs`, Redis counts as unavailable for `retryMs`:
// the replica checks only its own copy (collab.ts does that first anyway)
// and accepts up to `maxUnsharedBytes` of growth per document meanwhile,
// owed to the total and added with the next reservation that goes through.
export function sharedBudget({
  store,
  limit,
  maxUnsharedBytes = MAX_UNSHARED_GROWTH_BYTES,
  warn = console.warn,
  now = Date.now,
  timeoutMs = BUDGET_TIMEOUT_MS,
  retryMs = BUDGET_RETRY_MS,
  replica = randomUUID(),
}: SharedBudgetOptions): SharedBudget {
  let sequence = 0;
  let downUntil = 0;
  const owed = new WeakMap<Y.Doc, { bytes: number; clocks: Map<number, number> }>();

  function timed<T>(promise: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer in ${timeoutMs} ms`)), timeoutMs);
    });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
  }

  function unavailable(error: unknown) {
    if (now() >= downUntil) {
      warn(
        `shared document size budget unavailable (${String(error)}): each replica checks its own copy ` +
          `for ${retryMs / 1000} s, accepting at most ${maxUnsharedBytes} bytes of growth per document`,
      );
    }
    downUntil = now() + retryMs;
  }

  function owe(document: Y.Doc, bytes: number, clocks: Clocks) {
    const debt = owed.get(document) ?? { bytes: 0, clocks: new Map<number, number>() };
    debt.bytes += bytes;
    mergeClocks(debt.clocks, clocks);
    owed.set(document, debt);
  }

  function withoutBudget(document: Y.Doc, name: string, bytes: number, clocks: Clocks): boolean {
    const debt = owed.get(document)?.bytes ?? 0;
    if (debt + bytes > maxUnsharedBytes) {
      warn(
        `refused a change to "${name}" while the shared size budget is unavailable: ` +
          `${debt} bytes accepted without it already (at most ${maxUnsharedBytes})`,
      );
      return false;
    }
    owe(document, bytes, clocks);
    return true;
  }

  // Sends a reservation with what this replica owes the total; what it owed
  // is owed again when the call fails.
  async function send(
    document: Y.Doc,
    name: string,
    reservation: Omit<Reservation, "id" | "forced" | "limit">,
  ) {
    const debt = owed.get(document);
    owed.delete(document);
    try {
      return await timed(
        store.reserve(name, {
          ...reservation,
          limit,
          id: `${replica}:${++sequence}`,
          ...(debt && { forced: debt }),
        }),
      );
    } catch (error) {
      if (debt) owe(document, debt.bytes, debt.clocks);
      throw error;
    }
  }

  return {
    async reserve(document, name, update, base) {
      const clocks = clocksOf(update);
      const bytes = update.byteLength;
      if (now() < downUntil) return withoutBudget(document, name, bytes, clocks);
      try {
        return (await send(document, name, { bytes, clocks, base })).granted;
      } catch (error) {
        unavailable(error);
        return withoutBudget(document, name, bytes, clocks);
      }
    },

    async rebase(document, name, bytes) {
      if (now() < downUntil) return;
      const stateVector = Y.decodeStateVector(Y.encodeStateVector(document));
      try {
        await timed(store.rebase(name, bytes, stateVector));
      } catch (error) {
        unavailable(error);
      }
    },

    grew(document, name, bytes, clocks, base) {
      if (bytes <= 0) return;
      owe(document, bytes, clocks);
      if (now() < downUntil) return;
      send(document, name, { bytes: 0, clocks: new Map(), base }).catch(unavailable);
    },
  };
}
