// Where the app finds its server and sign-in, read at runtime: the web image
// writes /config.js from its environment when the container starts (one image
// for every environment); in development Vite's VITE_* variables and the
// docker-compose defaults apply.

import { websocketUrl } from "@/lib/websocket-url";

export interface RuntimeConfig {
  // Base of the REST API ("" = this origin, requests go to /api).
  apiUrl: string;
  // The collab WebSocket: absolute (ws[s]://…) or a path on this origin.
  collabUrl: string;
  oidcAuthority: string;
  oidcClientId: string;
  // Iconify's API for searching icons by name ("" = the Iconify tab is
  // hidden, e.g. where the browser cannot reach the internet).
  iconifyUrl: string;
}

declare global {
  interface Window {
    __SCRIBBLE_CONFIG__?: Partial<RuntimeConfig>;
  }
}

const runtime = (typeof window !== "undefined" && window.__SCRIBBLE_CONFIG__) || {};

export const config: RuntimeConfig = {
  apiUrl: runtime.apiUrl ?? import.meta.env.VITE_API_URL ?? "http://127.0.0.1:3000",
  collabUrl: websocketUrl(
    runtime.collabUrl ?? import.meta.env.VITE_COLLAB_URL ?? "ws://127.0.0.1:1234",
    typeof window !== "undefined" ? window.location : { protocol: "http:", host: "localhost" },
  ),
  oidcAuthority:
    runtime.oidcAuthority ??
    import.meta.env.VITE_OIDC_AUTHORITY ??
    "http://localhost:8080/realms/scribble",
  oidcClientId: runtime.oidcClientId ?? import.meta.env.VITE_OIDC_CLIENT_ID ?? "scribble-web",
  iconifyUrl: (
    runtime.iconifyUrl ??
    import.meta.env.VITE_ICONIFY_URL ??
    "https://api.iconify.design"
  ).replace(/\/+$/, ""),
};
