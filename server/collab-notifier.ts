import { randomUUID } from "node:crypto";
import type { CollabNotifier } from "./api/context.ts";
import { closeDocumentSockets } from "./collab.ts";

// «Access changed» across server instances. After a delete or a permission
// change the instance that served the REST request closes its own sockets for
// the affected documents right away and publishes their names; every other
// instance closes its sockets for them when the message arrives. Without a
// channel (one instance) only the local close happens.

// How the message travels between instances (Redis pub/sub in production).
export interface AccessChannel {
  publish(message: string): Promise<unknown>;
  subscribe(onMessage: (message: string) => void): Promise<unknown>;
  close(): Promise<unknown>;
}

export const ACCESS_CHANNEL = "scribble:collab:access-changed";

interface AccessMessage {
  from: string;
  names: string[];
}

function parseMessage(raw: string): AccessMessage | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === "object" &&
      value !== null &&
      "from" in value &&
      typeof value.from === "string" &&
      "names" in value &&
      Array.isArray(value.names) &&
      value.names.every((name) => typeof name === "string")
    ) {
      return { from: value.from, names: value.names };
    }
  } catch {
    // Not JSON: reported below.
  }
  return null;
}

export interface CollabNotifierDeps {
  hocuspocus: Parameters<typeof closeDocumentSockets>[0];
  channel?: AccessChannel;
  // Tells this instance's own messages apart (it has closed its sockets already).
  instanceId?: string;
  warn?(message: string): void;
}

export function createCollabNotifier({
  hocuspocus,
  channel,
  instanceId = randomUUID(),
  warn = console.warn,
}: CollabNotifierDeps): CollabNotifier & { ready: Promise<void>; close(): Promise<void> } {
  const ready = (
    channel?.subscribe((raw) => {
      const message = parseMessage(raw);
      if (!message) {
        warn(`ignored a malformed access-changed message: ${raw.slice(0, 200)}`);
        return;
      }
      if (message.from !== instanceId) {
        closeDocumentSockets(hocuspocus, message.names);
      }
    }) ?? Promise.resolve()
  ).then(
    () => {},
    (error: unknown) => warn(`could not subscribe to access changes: ${String(error)}`),
  );

  return {
    closeDocuments(names) {
      closeDocumentSockets(hocuspocus, names);
      if (channel && names.length > 0) {
        const message: AccessMessage = { from: instanceId, names: [...names] };
        channel
          .publish(JSON.stringify(message))
          .catch((error: unknown) =>
            warn(`could not publish an access change to other instances: ${String(error)}`),
          );
      }
    },
    ready,
    close: async () => {
      await channel?.close();
    },
  };
}

// The parts of an ioredis client used here (the Hocuspocus Redis extension
// brings ioredis; its `pub` client is reused for publishing and duplicated for
// the subscription, which needs a connection of its own).
interface RedisSubscriber {
  on(event: "message", listener: (channel: string, message: string) => void): unknown;
  subscribe(channel: string): Promise<unknown>;
  disconnect(): void;
}

interface RedisPublisher {
  publish(channel: string, message: string): Promise<unknown>;
  duplicate(): RedisSubscriber;
}

export function redisAccessChannel(redis: RedisPublisher, name = ACCESS_CHANNEL): AccessChannel {
  let subscriber: RedisSubscriber | null = null;
  return {
    publish: (message) => redis.publish(name, message),
    async subscribe(onMessage) {
      subscriber = redis.duplicate();
      subscriber.on("message", (channel, message) => {
        if (channel === name) {
          onMessage(message);
        }
      });
      await subscriber.subscribe(name);
    },
    async close() {
      subscriber?.disconnect();
      subscriber = null;
    },
  };
}
