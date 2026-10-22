// The page's collab connections (Hocuspocus WebSockets) routed through the
// test, to play a slow or lost network: `hold` keeps my messages from the
// server while the connection stays up (edits wait unsaved), `offline` drops
// every connection and leaves new attempts hanging without a server, `online`
// lets everything through again (held messages go out in order, hanging
// attempts are closed so the provider tries again, now reaching the server).
//
// Install it before the page opens: only WebSockets created afterwards go
// through the route. `CollabSockets` (below) does the same per socket.

import type { Page, WebSocketRoute } from "@playwright/test";
import { COLLAB_URL } from "./env.ts";

type Mode = "online" | "hold" | "offline";

interface Link {
  page: WebSocketRoute;
  server: WebSocketRoute;
  held: (string | Buffer)[];
}

const path = (url: URL) => url.pathname.replace(/\/+$/, "");

// A collab socket: the configured URL, whatever the query or trailing slash.
export function isCollabSocket(url: URL): boolean {
  return url.origin === COLLAB_URL.origin && path(url) === path(COLLAB_URL);
}

export class CollabNetwork {
  private mode: Mode = "online";
  // Connected to the server.
  private readonly links = new Set<Link>();
  // Attempts made while offline: open on the page's side, no server behind.
  private readonly hanging = new Set<WebSocketRoute>();

  static async install(page: Page): Promise<CollabNetwork> {
    const network = new CollabNetwork();
    await page.routeWebSocket(isCollabSocket, (route) => network.connect(route));
    return network;
  }

  // Connections up now (each open document has its own).
  get connections(): number {
    return this.links.size;
  }

  // My messages wait here; the connection stays up.
  hold(): void {
    this.mode = "hold";
  }

  // Every connection drops (held messages are lost with it); new attempts
  // hang until `online`.
  offline(): void {
    this.mode = "offline";
    for (const link of this.links) {
      link.held = [];
      void link.server.close().catch(() => {});
      void link.page.close().catch(() => {});
    }
    this.links.clear();
  }

  online(): void {
    this.mode = "online";
    for (const link of this.links) {
      for (const message of link.held.splice(0)) {
        link.server.send(message);
      }
    }
    for (const route of this.hanging) {
      void route.close().catch(() => {});
    }
    this.hanging.clear();
  }

  private connect(route: WebSocketRoute): void {
    if (this.mode === "offline") {
      this.hanging.add(route);
      route.onClose(() => this.hanging.delete(route));
      return;
    }
    const link: Link = { page: route, server: route.connectToServer(), held: [] };
    this.links.add(link);
    // Server → page is forwarded as is; page → server goes through here.
    route.onMessage((message) => {
      if (this.mode === "hold") {
        link.held.push(message);
      } else if (this.mode === "online") {
        link.server.send(message);
      }
    });
    // A close on either side closes the other (handlers replace Playwright's
    // own forwarding, which would leave the link in the set).
    route.onClose((code, reason) => {
      this.links.delete(link);
      void link.server.close(closeOptions(code, reason)).catch(() => {});
    });
    link.server.onClose((code, reason) => {
      this.links.delete(link);
      void link.page.close(closeOptions(code, reason)).catch(() => {});
    });
  }
}

// Codes a close may carry on (1005/1006 only describe how it ended).
function closeOptions(code: number | undefined, reason: string | undefined) {
  return code === 1000 || (code !== undefined && code >= 3000 && code <= 4999)
    ? { code, reason }
    : undefined;
}

// One collab socket (a page opens one per document: the canvas', a page the
// agent writes into in the background, the project's presence), named by
// the document its messages are about. `holdUpdates` keeps my document
// updates from the server (the handshake still goes through, so the
// document opens), `holdIncoming` keeps the server's messages from me (what
// it passes on from others arrives late); `release…` lets them through in
// order.
export class CollabSocket {
  name: string | null = null;
  private holdingUpdates = false;
  private holdingIncoming = false;
  private readonly updates: (string | Buffer)[] = [];
  private readonly incoming: (string | Buffer)[] = [];
  private readonly page: WebSocketRoute;
  private readonly server: WebSocketRoute;

  constructor(page: WebSocketRoute, server: WebSocketRoute) {
    this.page = page;
    this.server = server;
  }

  // My updates held so far.
  get heldUpdates(): number {
    return this.updates.length;
  }

  holdUpdates(): void {
    this.holdingUpdates = true;
  }

  releaseUpdates(): void {
    this.holdingUpdates = false;
    for (const message of this.updates.splice(0)) this.server.send(message);
  }

  holdIncoming(): void {
    this.holdingIncoming = true;
  }

  releaseIncoming(): void {
    this.holdingIncoming = false;
    for (const message of this.incoming.splice(0)) this.page.send(message);
  }

  // Closes the socket as the server does when it refuses a change
  // (shared/collab-limits.ts: 4413 too large an update, 4507 too large a
  // document); held updates are lost with it.
  async refuse(code: number, reason: string): Promise<void> {
    this.updates.length = 0;
    await this.server.close().catch(() => {});
    await this.page.close({ code, reason }).catch(() => {});
  }

  // From CollabSockets, each message either way.
  toServer(message: string | Buffer): void {
    if (this.holdingUpdates && isUpdate(message)) this.updates.push(message);
    else this.server.send(message);
  }

  toPage(message: string | Buffer): void {
    if (this.holdingIncoming) this.incoming.push(message);
    else this.page.send(message);
  }
}

// Every collab socket of a page as it opens: `next(name)` is the next one to
// open for a document (`page:<id>`), known by its first message; with
// `holdUpdates` its updates are held from the start, with `holdIncoming` the
// server's messages (so the document does not open until released).
export class CollabSockets {
  private readonly waiting: {
    name: string;
    holdUpdates: boolean;
    holdIncoming: boolean;
    found: (socket: CollabSocket) => void;
  }[] = [];
  private readonly opened: CollabSocket[] = [];

  static async install(page: Page): Promise<CollabSockets> {
    const sockets = new CollabSockets();
    await page.routeWebSocket(isCollabSocket, (route) => sockets.connect(route));
    return sockets;
  }

  // The documents of the sockets opened so far (`page:<id>`, `project:<id>`;
  // one per socket, a reconnect adds it again).
  names(): string[] {
    return this.opened.flatMap((socket) => (socket.name ? [socket.name] : []));
  }

  next(name: string, { holdUpdates = false, holdIncoming = false } = {}): Promise<CollabSocket> {
    return new Promise((found) => this.waiting.push({ name, holdUpdates, holdIncoming, found }));
  }

  private connect(route: WebSocketRoute): void {
    const server = route.connectToServer();
    const socket = new CollabSocket(route, server);
    this.opened.push(socket);
    route.onMessage((message) => {
      if (socket.name === null) {
        socket.name = header(message)?.name ?? "";
        const at = this.waiting.findIndex((wait) => wait.name === socket.name);
        const wait = at >= 0 ? this.waiting.splice(at, 1)[0] : undefined;
        if (wait?.holdUpdates) socket.holdUpdates();
        if (wait?.holdIncoming) socket.holdIncoming();
        wait?.found(socket);
      }
      socket.toServer(message);
    });
    server.onMessage((message) => socket.toPage(message));
    route.onClose((code, reason) => {
      void server.close(closeOptions(code, reason)).catch(() => {});
    });
    server.onClose((code, reason) => {
      void route.close(closeOptions(code, reason)).catch(() => {});
    });
  }
}

// Hocuspocus messages start with the document's name (a lib0 varString),
// then the message type (0: sync, followed by its own type — 2: an update).
function header(message: string | Buffer): { name: string; type: number; sync: number } | null {
  if (typeof message === "string") return null;
  let at = 0;
  const varUint = () => {
    let value = 0;
    for (let unit = 1; at < message.length; unit *= 128) {
      const byte = message[at++] as number;
      value += (byte & 0x7f) * unit;
      if (byte < 0x80) break;
    }
    return value;
  };
  const length = varUint();
  const name = message.subarray(at, at + length).toString("utf8");
  at += length;
  const type = varUint();
  return { name, type, sync: type === 0 ? varUint() : -1 };
}

function isUpdate(message: string | Buffer): boolean {
  const parsed = header(message);
  return parsed?.type === 0 && parsed.sync === 2;
}
