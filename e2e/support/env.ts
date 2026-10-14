// Where the browser tests find the running stack, and who signs in.

import { fileURLToPath } from "node:url";

// The SPA. Keep `localhost`: the Keycloak client only redirects back to
// http://localhost:5173/*.
export const BASE_URL = (process.env.E2E_BASE_URL ?? "http://localhost:5173").replace(/\/+$/, "");
// The REST API, with its /api prefix.
export const API_URL = (process.env.E2E_API_URL ?? "http://127.0.0.1:3000/api").replace(/\/+$/, "");
// The collab WebSocket the SPA connects to (its config's collabUrl): absolute,
// or a path on BASE_URL's origin («/collab» behind the ingress).
export const COLLAB_URL = new URL(
  (process.env.E2E_COLLAB_URL ?? "ws://127.0.0.1:1234").replace(/^http/, "ws"),
  BASE_URL.replace(/^http/, "ws"),
);

export type UserName = "dev" | "editor" | "viewer";

export interface TestUser {
  username: string;
  password: string;
  email: string;
}

// The realm's test users (docker/keycloak/import/scribble-realm.json).
export const USERS: Record<UserName, TestUser> = {
  dev: { username: "dev", password: "dev", email: "dev@scribble.local" },
  editor: { username: "editor", password: "editor", email: "editor@scribble.local" },
  viewer: { username: "viewer", password: "viewer", email: "viewer@scribble.local" },
};

export const USER_NAMES = Object.keys(USERS) as UserName[];

// Saved sign-ins (gitignored): Playwright's storage state (Keycloak's SSO
// cookies, localStorage) and the app's OIDC user from sessionStorage.
const AUTH_DIR = fileURLToPath(new URL("../.auth/", import.meta.url));
export const storageStatePath = (user: UserName) => `${AUTH_DIR}${user}.json`;
export const sessionPath = (user: UserName) => `${AUTH_DIR}${user}.session.json`;
