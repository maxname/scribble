import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { ACCESS_CHANGED } from "./collab.ts";
import {
  ACCESS_CHANNEL,
  type AccessChannel,
  createCollabNotifier,
  redisAccessChannel,
} from "./collab-notifier.ts";

const socket = () => ({ close: vi.fn() });

// One server instance's open documents: `page:a` and `page:b`, one socket each.
function replica() {
  const sockets = { a: socket(), b: socket() };
  const hocuspocus = {
    documents: new Map([
      ["page:a", { getConnections: () => [{ webSocket: sockets.a }] }],
      ["page:b", { getConnections: () => [{ webSocket: sockets.b }] }],
    ]),
  };
  return { sockets, hocuspocus };
}

// Redis pub/sub in memory, shaped like the ioredis clients the Hocuspocus
// Redis extension brings.
function fakeRedis(bus = new EventEmitter()) {
  return {
    bus,
    publish: vi.fn(async (channel: string, message: string) => {
      bus.emit("message", channel, message);
      return 1;
    }),
    duplicate() {
      const channels = new Set<string>();
      const listeners: Array<(channel: string, message: string) => void> = [];
      const deliver = (channel: string, message: string) => {
        if (channels.has(channel)) {
          for (const listener of listeners) listener(channel, message);
        }
      };
      bus.on("message", deliver);
      return {
        on(_event: "message", listener: (channel: string, message: string) => void) {
          listeners.push(listener);
        },
        async subscribe(channel: string) {
          channels.add(channel);
        },
        disconnect() {
          bus.off("message", deliver);
        },
      };
    },
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("createCollabNotifier", () => {
  it("closes this instance's sockets right away and every other instance's when the message arrives", async () => {
    const redis = fakeRedis();
    const here = replica();
    const there = replica();
    const local = createCollabNotifier({
      hocuspocus: here.hocuspocus,
      channel: redisAccessChannel(redis),
    });
    const remote = createCollabNotifier({
      hocuspocus: there.hocuspocus,
      channel: redisAccessChannel(fakeRedis(redis.bus)),
    });
    await Promise.all([local.ready, remote.ready]);

    local.closeDocuments(["page:a"]);
    // Synchronously, before any round trip.
    expect(here.sockets.a.close).toHaveBeenCalledWith(ACCESS_CHANGED.code, ACCESS_CHANGED.reason);
    expect(redis.publish).toHaveBeenCalledWith(ACCESS_CHANNEL, expect.any(String));

    await settle();
    expect(there.sockets.a.close).toHaveBeenCalledWith(ACCESS_CHANGED.code, ACCESS_CHANGED.reason);
    expect(there.sockets.b.close).not.toHaveBeenCalled();
    // Its own message does not close the reconnected sockets a second time.
    expect(here.sockets.a.close).toHaveBeenCalledOnce();

    await Promise.all([local.close(), remote.close()]);
    local.closeDocuments(["page:b"]);
    await settle();
    expect(there.sockets.b.close).not.toHaveBeenCalled();
  });

  it("ignores malformed messages", async () => {
    const redis = fakeRedis();
    const there = replica();
    const warn = vi.fn();
    const notifier = createCollabNotifier({
      hocuspocus: there.hocuspocus,
      channel: redisAccessChannel(redis),
      warn,
    });
    await notifier.ready;

    for (const message of ["not json", '{"from":"x"}', '{"from":"x","names":[1]}']) {
      await redis.publish(ACCESS_CHANNEL, message);
    }
    await settle();
    expect(there.sockets.a.close).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it("works on a single instance without a channel", () => {
    const here = replica();
    const notifier = createCollabNotifier({ hocuspocus: here.hocuspocus });
    notifier.closeDocuments(["page:a", "page:b"]);
    expect(here.sockets.a.close).toHaveBeenCalledOnce();
    expect(here.sockets.b.close).toHaveBeenCalledOnce();
  });

  it("still closes local sockets when publishing fails", async () => {
    const here = replica();
    const warn = vi.fn();
    const channel: AccessChannel = {
      publish: async () => {
        throw new Error("redis is down");
      },
      subscribe: async () => {},
      close: async () => {},
    };
    const notifier = createCollabNotifier({ hocuspocus: here.hocuspocus, channel, warn });
    notifier.closeDocuments(["page:a"]);
    expect(here.sockets.a.close).toHaveBeenCalledOnce();
    await settle();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("redis is down"));
  });
});
