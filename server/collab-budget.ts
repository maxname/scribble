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
// replica — the base —, plus the reservations that state does not hold yet.
// A reservation carries the Yjs clocks its change reaches (each client's
// end, from the update); a replica storing the document sends its state
// vector along with the size, and the reservations it covers — every
// client's clock reached — are dropped: they are in that size. The others,
// changes accepted elsewhere and not merged here yet (or still in flight),
// stay counted. What a base holds of the dropped ones is remembered by their
// clocks (each client's highest): a copy that lacks some of it (a stale
// replica, which has not merged a change another one stored) lowers
// nothing — its size does not hold that change, whose reservation is gone —;
// the total stays (raised to that copy's size and the reservations it does
// not cover, when that is more). So stores in any order, by any replica, keep
// the total an upper bound of the merged document, however slowly Redis
// relays changes — up to RESERVATION_MAX_AGE_MS: a reservation no store has
// covered by then (a change refused after its reservation, one waiting for
// missing changes, one that never reached a storing replica) is dropped,
// and so are a base's clocks that old (a replica that has not merged a
// stored change by then lost it on the way).
//
// A change is counted by what it may add to the document as stored, read
// from the change and the replica's copy before it is applied
// (update-growth.ts: its structs, the runs it splits, the ranges it adds to
// the delete set — deletions included —, what it makes wait), what it frees
// left out, also when it frees more than it adds on the replica's copy (a
// long value made short): another replica may free the same at the same
// time, and merged it is freed once. What a change frees lowers the total
// when a store re-bases it on a state that has the change.
//
// What is left out of the total, by design:
// - a deletion alone (no structs) that frees more than it adds on the
//   replica's copy is not refused, so a full document can be cleaned up;
//   what it adds (runs in the delete set, splits) is added to the total
//   whatever the limit (like growth accepted without the budget, below).
//   It reaches no clocks: its part stays counted until it ages out;
// - a fresh client's (empty) handshake, and deletions of what is deleted
//   already (a reconnecting client's sync step), add nothing;
// - while Redis is unavailable a replica checks only its own copy and
//   accepts at most MAX_UNSHARED_GROWTH_BYTES of growth per document
//   without the budget (refusing more for now — "unavailable", which the
//   client sends again later, not "over") — owed by document name, so a page
//   loaded again has no new allowance, and none at all before the replica
//   has reached Redis since it started (what it accepted before a restart
//   is not known) —, added to the total as soon as Redis answers again.
//   What a replica owed when it stopped is counted again only once a store
//   re-bases the total on a copy that holds it;
// - changes that waited for missing ones longer than
//   RESERVATION_MAX_AGE_MS are counted again when they are applied (grew),
//   not before.

// How long a document's total is kept after it was last used. A document
// nobody edits for that long has been merged everywhere: its next
// reservation starts again from the size of the replica's copy.
export const BUDGET_TTL_MS = 10 * 60_000;
// How long a reservation no store has covered stays counted, and how long a
// base remembers the clocks of those it covered.
export const RESERVATION_MAX_AGE_MS = 5 * 60_000;
// Reservations (and clients a base remembers) kept apart per document; past
// that, new reservations are counted together until they age out (covering
// cannot drop them then).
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
  // `stateVector`. When that state has what the base holds, the total
  // becomes that plus the reservations it does not cover (the base from
  // then on); else (a stale copy) it is never lowered. Returns it.
  rebase(name: string, bytes: number, stateVector: Clocks): Promise<number>;
  // Resolves once the store answers (a replica asks when it starts).
  ping?(): Promise<void>;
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
  interface Document {
    total: number;
    entries: Map<string, Entry>;
    // What the base holds of the reservations it dropped: client → the
    // clock reached, and when.
    held: Map<number, { clock: number; at: number }>;
    until: number;
  }
  const documents = new Map<string, Document>();
  const live = (name: string, total: number) => {
    const document = documents.get(name);
    if (document && document.until > now()) return document;
    const fresh: Document = { total, entries: new Map(), held: new Map(), until: 0 };
    documents.set(name, fresh);
    return fresh;
  };
  return {
    async reserve(name, { bytes, clocks, base, limit, id, forced }) {
      const document = live(name, base);
      const at = now();
      const note = (key: string, size: number, reached: Clocks) => {
        if (document.entries.size + document.held.size >= maxReservations) {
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
      const document = live(name, bytes);
      const at = now();
      const aged = (since: number) => at - since > maxAgeMs;
      const has = (client: number) => stateVector.get(client) ?? 0;
      let stale = false;
      for (const [client, held] of document.held) {
        if (aged(held.at)) document.held.delete(client);
        else if (has(client) < held.clock) stale = true;
      }
      if (stale) {
        let lacks = bytes;
        for (const [key, entry] of document.entries) {
          if (aged(entry.at)) {
            document.entries.delete(key);
            document.total -= entry.bytes;
          } else if (!covered(entry.clocks, has)) {
            lacks += entry.bytes;
          }
        }
        document.total = Math.max(document.total, lacks);
      } else {
        document.total = bytes;
        for (const [key, entry] of document.entries) {
          if (aged(entry.at)) {
            document.entries.delete(key);
          } else if (covered(entry.clocks, has)) {
            document.entries.delete(key);
            for (const [client, clock] of entry.clocks) {
              const was = document.held.get(client)?.clock ?? 0;
              document.held.set(client, { clock: Math.max(was, clock), at });
            }
          } else {
            document.total += entry.bytes;
          }
        }
      }
      document.until = at + ttlMs;
      return document.total;
    },
    async ping() {},
  };
}

// A document's hash in Redis: `total`, one field per reservation, `e:<id>` =
// "<bytes> <ms> <client> <clock> …", and one per client the base holds
// changes of whose reservations it dropped, `b:<client>` = "0 <ms> <client>
// <clock>" (Redis' own clock, so replicas' clocks do not matter; the same
// shape, so the clients both name are read alike).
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
local bytes = tonumber(ARGV[1])
local maxAge = tonumber(ARGV[4])
local fields = redis.call('HGETALL', key)
local function covered(clocks)
  if clocks == '' then return false end
  for client, clock in string.gmatch(clocks, '(%d+) (%d+)') do
    if (has[client] or 0) < tonumber(clock) then return false end
  end
  return true
end
-- What the base holds: a copy that lacks some of it is stale.
local held = {}
local stale = false
for i = 1, #fields, 2 do
  local field = fields[i]
  if string.sub(field, 1, 2) == 'b:' then
    local at, client, clock = string.match(fields[i + 1], '^%d+ (%d+) (%d+) (%d+)$')
    if at == nil or now - tonumber(at) > maxAge then
      redis.call('HDEL', key, field)
    else
      held[client] = tonumber(clock)
      if (has[client] or 0) < held[client] then stale = true end
    end
  end
end
local total
if stale then
  -- Lowers nothing: raised to the copy and the reservations it lacks.
  total = tonumber(redis.call('HGET', key, 'total') or bytes)
  local lacks = bytes
  for i = 1, #fields, 2 do
    local field = fields[i]
    if string.sub(field, 1, 2) == 'e:' then
      local size, at, clocks = string.match(fields[i + 1], '^(%d+) (%d+)(.*)$')
      if size == nil or now - tonumber(at) > maxAge then
        redis.call('HDEL', key, field)
        total = total - (tonumber(size) or 0)
      elseif not covered(clocks) then
        lacks = lacks + tonumber(size)
      end
    end
  end
  if lacks > total then total = lacks end
else
  total = bytes
  local reached = {}
  for i = 1, #fields, 2 do
    local field = fields[i]
    if string.sub(field, 1, 2) == 'e:' then
      local size, at, clocks = string.match(fields[i + 1], '^(%d+) (%d+)(.*)$')
      if size == nil or now - tonumber(at) > maxAge then
        redis.call('HDEL', key, field)
      elseif covered(clocks) then
        redis.call('HDEL', key, field)
        for client, clock in string.gmatch(clocks, '(%d+) (%d+)') do
          reached[client] = math.max(reached[client] or 0, held[client] or 0, tonumber(clock))
        end
      else
        total = total + tonumber(size)
      end
    end
  end
  for client, clock in pairs(reached) do
    redis.call('HSET', key, 'b:' .. client, '0 ' .. now .. ' ' .. client .. ' ' .. clock)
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
  ping(): Promise<unknown>;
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
      // Only the clients the reservations and the base name are looked up:
      // a document's state vector has one per editing session ever. (One
      // named by a field written meanwhile counts as not reached: covering
      // nothing, the copy is taken for stale.)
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
    async ping() {
      await redis.ping();
    },
  };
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

// A change as the budget counts it: what it may add (update-growth.ts), and
// the clocks it reaches.
export interface Growth {
  bytes: number;
  clocks: Clocks;
}

// What the budget says to a growing change: it may be applied ("granted");
// the document as the replicas merge it would pass the limit ("over"); or
// the total does not answer and this replica may accept no more growth
// without it ("unavailable": the change may well fit — it is refused for
// now, and its client sends it again later).
export type BudgetVerdict = "granted" | "over" | "unavailable";

export interface SharedBudget {
  // Before a growing change is applied: whether it may be.
  reserve(name: string, change: Growth, base: number): Promise<BudgetVerdict>;
  // The document as this replica holds it now (stored, or measured): the
  // state vector is read at once, with `bytes`.
  rebase(document: Y.Doc, name: string, bytes: number): Promise<void>;
  // Growth no reservation stands for (changes that waited, applied now; what
  // a deletion that frees more adds): added to the total whatever the limit.
  grew(name: string, bytes: number, clocks: Clocks, base: number): void;
}

// What a replica owes a document's total: growth it accepted without the
// budget (or that no reservation stands for), with the clocks it reaches and
// the document's size where it was made (for a total no longer kept).
interface Debt {
  bytes: number;
  clocks: Map<number, number>;
  base: number;
}

// A replica's side of the budget: never throws. When the store fails or
// takes longer than `timeoutMs`, Redis counts as unavailable for `retryMs`:
// the replica checks only its own copy (collab.ts does that first anyway)
// and accepts up to `maxUnsharedBytes` of growth per document meanwhile,
// owed to the total. The debt is kept by document name — a document
// unloaded and loaded again (a new Y.Doc) owes what it owed — until it is
// handed over: with that document's next reservation, and for every
// document as soon as the store answers again. A replica that has not
// reached the store since it started (it asks at once) accepts no growth
// without it: what it accepted before a restart is not known. Growth it does
// not accept without the store is "unavailable", not "over": the change is
// refused for now and comes again (BUDGET_UNAVAILABLE).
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
  // Whether the store answered since this replica started.
  let reached = false;
  const owed = new Map<string, Debt>();
  // What is on its way to the total (owed again should the call fail).
  const sending = new Map<string, number>();
  let flushing = false;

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

  function owe(name: string, bytes: number, clocks: Clocks, base: number) {
    const debt = owed.get(name) ?? { bytes: 0, clocks: new Map<number, number>(), base };
    debt.bytes += bytes;
    debt.base = Math.max(debt.base, base);
    mergeClocks(debt.clocks, clocks);
    owed.set(name, debt);
  }

  function withoutBudget(name: string, bytes: number, clocks: Clocks, base: number): BudgetVerdict {
    if (!reached) {
      warn(
        `refused a change to "${name}" for now: the shared size budget is unavailable and this ` +
          "replica has not reached it since it started",
      );
      return "unavailable";
    }
    const debt = (owed.get(name)?.bytes ?? 0) + (sending.get(name) ?? 0);
    if (debt + bytes > maxUnsharedBytes) {
      warn(
        `refused a change to "${name}" for now while the shared size budget is unavailable: ` +
          `${debt} bytes accepted without it already (at most ${maxUnsharedBytes})`,
      );
      return "unavailable";
    }
    owe(name, bytes, clocks, base);
    return "granted";
  }

  // The store answered: what other documents owe is handed over, one after
  // the other, until it fails again.
  function answered() {
    reached = true;
    if (flushing || owed.size === 0) return;
    flushing = true;
    void (async () => {
      for (const [name, debt] of owed) {
        if (now() < downUntil) return;
        await send(name, { bytes: 0, clocks: new Map(), base: debt.base });
      }
    })()
      .catch(unavailable)
      .finally(() => {
        flushing = false;
      });
  }

  // Sends a reservation with what this replica owes the document's total;
  // what it owed is owed again when the call fails.
  async function send(name: string, reservation: Omit<Reservation, "id" | "forced" | "limit">) {
    const debt = owed.get(name);
    owed.delete(name);
    const carried = debt?.bytes ?? 0;
    sending.set(name, (sending.get(name) ?? 0) + carried);
    try {
      const result = await timed(
        store.reserve(name, {
          ...reservation,
          limit,
          id: `${replica}:${++sequence}`,
          ...(debt && { forced: { bytes: debt.bytes, clocks: debt.clocks } }),
        }),
      );
      answered();
      return result;
    } catch (error) {
      if (debt) owe(name, debt.bytes, debt.clocks, debt.base);
      throw error;
    } finally {
      const left = (sending.get(name) ?? 0) - carried;
      if (left > 0) sending.set(name, left);
      else sending.delete(name);
    }
  }

  // Asks the store at once, so that a replica that started while it was
  // reachable may accept growth without it in a later outage.
  store.ping?.().then(
    () => {
      reached = true;
    },
    () => {},
  );

  return {
    async reserve(name, { bytes, clocks }, base) {
      if (now() < downUntil) return withoutBudget(name, bytes, clocks, base);
      try {
        return (await send(name, { bytes, clocks, base })).granted ? "granted" : "over";
      } catch (error) {
        unavailable(error);
        return withoutBudget(name, bytes, clocks, base);
      }
    },

    async rebase(document, name, bytes) {
      if (now() < downUntil) return;
      const stateVector = Y.decodeStateVector(Y.encodeStateVector(document));
      try {
        await timed(store.rebase(name, bytes, stateVector));
        answered();
      } catch (error) {
        unavailable(error);
      }
    },

    grew(name, bytes, clocks, base) {
      if (bytes <= 0) return;
      owe(name, bytes, clocks, base);
      if (now() < downUntil) return;
      send(name, { bytes: 0, clocks: new Map(), base }).catch(unavailable);
    },
  };
}
