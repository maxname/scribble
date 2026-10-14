// The page's collab connections (Hocuspocus WebSockets) routed through the
// test, to play a slow or lost network: `hold` keeps my messages from the
// server while the connection stays up (edits wait unsaved), `offline` drops
// every connection and leaves new attempts hanging without a server, `online`
// lets everything through again (held messages go out in order, hanging
// attempts are closed so the provider tries again, now reaching the server).
//
// Install it before the page opens: only WebSockets created afterwards go
// through the route.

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
