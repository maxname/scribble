// Signing in for browser tests.
//
// The app keeps its OIDC user (oidc-client-ts, through react-oidc-context) in
// sessionStorage, which Playwright's storage state does not save. So the setup
// project signs in through the Keycloak page once per user and saves both the
// storage state (Keycloak's SSO cookies, localStorage) and that sessionStorage
// entry; every context then gets the entry back from an init script, before
// the app reads it. Keycloak's access tokens live 5 minutes: when a saved one
// is about to expire, it is refreshed first with its refresh token (valid
// while the SSO session is, 30 minutes idle by default), so a long run or a
// rerun with --no-deps keeps working.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { type BrowserContext, expect, type Page } from "@playwright/test";
import { BASE_URL, sessionPath, storageStatePath, USERS, type UserName } from "./env.ts";

// oidc-client-ts' stored user (User.toStorageString); `expires_at` in seconds.
interface StoredUser {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_at?: number;
  session_state?: string | null;
  [field: string]: unknown;
}

interface SavedSession {
  // `oidc.user:<authority>:<client id>`
  key: string;
  user: StoredUser;
}

const KEY_PREFIX = "oidc.user:";
// Marks a tab whose session was put back, so a reload after signing out in a
// test does not sign in again.
const RESTORED_FLAG = "e2e:session-restored";
// A token with less left than this is refreshed before a context gets it.
const MIN_LIFETIME_MS = 120_000;

// This worker's sessions, kept fresh.
const sessions = new Map<UserName, SavedSession>();

// Signs in through the app's «Войти» and the Keycloak login form; ends on Home.
export async function signInThroughKeycloak(page: Page, user: UserName): Promise<void> {
  const { username, password } = USERS[user];
  await page.goto("/");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await page.locator("#username").fill(username);
  await page.locator("#password").fill(password);
  await page.locator("#kc-login").click();
  await expect(page.getByRole("heading", { name: "Проекты", level: 1 })).toBeVisible();
}

// Saves the signed-in page's storage state and OIDC session for `user`.
export async function saveSession(page: Page, user: UserName): Promise<void> {
  const entry = await page.evaluate((prefix) => {
    for (let index = 0; index < sessionStorage.length; index++) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(prefix)) {
        return { key, value: sessionStorage.getItem(key) ?? "" };
      }
    }
    return null;
  }, KEY_PREFIX);
  if (!entry) {
    throw new Error(`No OIDC user in sessionStorage after signing in as ${user}`);
  }
  await mkdir(dirname(storageStatePath(user)), { recursive: true });
  await page.context().storageState({ path: storageStatePath(user) });
  const session: SavedSession = { key: entry.key, user: JSON.parse(entry.value) as StoredUser };
  await writeJson(sessionPath(user), session);
  sessions.set(user, session);
}

// The user's current access token (for the REST API).
export async function accessToken(user: UserName): Promise<string> {
  return (await freshSession(user)).user.access_token;
}

// Signs every page of `context` in as `user`: puts the OIDC user into the
// app's sessionStorage before its scripts run.
export async function restoreSession(context: BrowserContext, user: UserName): Promise<void> {
  const session = await freshSession(user);
  await context.addInitScript(
    ({ origin, key, value, flag }) => {
      if (location.origin !== origin) {
        return;
      }
      try {
        if (!sessionStorage.getItem(flag)) {
          sessionStorage.setItem(key, value);
          sessionStorage.setItem(flag, "1");
        }
      } catch {
        // No storage (opaque origin): nothing to restore.
      }
    },
    {
      origin: new URL(BASE_URL).origin,
      key: session.key,
      value: JSON.stringify(session.user),
      flag: RESTORED_FLAG,
    },
  );
}

async function freshSession(user: UserName): Promise<SavedSession> {
  let session = sessions.get(user) ?? (await readSession(user));
  const expiresAt = (session.user.expires_at ?? 0) * 1000;
  if (expiresAt - Date.now() < MIN_LIFETIME_MS) {
    session = await refresh(user, session);
    await writeJson(sessionPath(user), session);
  }
  sessions.set(user, session);
  return session;
}

async function readSession(user: UserName): Promise<SavedSession> {
  try {
    return JSON.parse(await readFile(sessionPath(user), "utf8")) as SavedSession;
  } catch {
    throw new Error(
      `No saved sign-in for ${user}: run the "setup" project first (pnpm test:browser does)`,
    );
  }
}

// The refresh-token grant for the app's public client.
async function refresh(user: UserName, session: SavedSession): Promise<SavedSession> {
  const { authority, clientId } = parseKey(session.key);
  const refreshToken = session.user.refresh_token;
  if (!refreshToken) {
    throw new Error(`The saved sign-in for ${user} has no refresh token; sign in again`);
  }
  const discovery = (await (
    await fetch(`${authority}/.well-known/openid-configuration`)
  ).json()) as { token_endpoint: string };
  const response = await fetch(discovery.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: refreshToken,
    }),
  });
  if (!response.ok) {
    throw new Error(
      `Could not refresh the saved sign-in for ${user} (${response.status}): ` +
        `the SSO session has probably ended; run the "setup" project again`,
    );
  }
  const tokens = (await response.json()) as {
    access_token: string;
    expires_in: number;
    refresh_token?: string;
    id_token?: string;
    session_state?: string;
  };
  return {
    key: session.key,
    user: {
      ...session.user,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token ?? refreshToken,
      id_token: tokens.id_token ?? session.user.id_token,
      session_state: tokens.session_state ?? session.user.session_state ?? null,
      expires_at: Math.floor(Date.now() / 1000) + tokens.expires_in,
    },
  };
}

function parseKey(key: string): { authority: string; clientId: string } {
  const rest = key.slice(KEY_PREFIX.length);
  const at = rest.lastIndexOf(":");
  return { authority: rest.slice(0, at), clientId: rest.slice(at + 1) };
}

// Atomic, as parallel workers may refresh the same user.
async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(value, null, 2));
  await rename(temporary, path);
}
