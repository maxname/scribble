// End-to-end check of projects, roles and collab permissions against the
// running stack: `docker compose up -d`, `pnpm start:server`, then `pnpm e2e`.
// Logs in as the realm's test users (dev, editor, viewer) with code + PKCE.

import { createHash, randomBytes } from "node:crypto";
import { HocuspocusProvider } from "@hocuspocus/provider";
import pg from "pg";
import * as Y from "yjs";
import { loadConfig } from "../server/config.ts";

const config = loadConfig(process.env);
const API = `http://${config.api.host}:${config.api.port}/api`;
const COLLAB = `ws://${config.host}:${config.port}`;
const ISSUER = config.oidc.issuer;
const REDIRECT = "http://localhost:5173/";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) {
    failures++;
  }
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate: () => boolean, timeoutMs = 10_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) {
      return true;
    }
    await sleep(100);
  }
  return predicate();
}

// Authorization Code + PKCE against Keycloak's login form, like a browser would.
async function login(username: string, password: string): Promise<string> {
  const base = `${ISSUER}/protocol/openid-connect`;
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const cookies = new Map<string, string>();
  const keep = (response: Response) => {
    for (const cookie of response.headers.getSetCookie()) {
      const [pair = ""] = cookie.split(";");
      const at = pair.indexOf("=");
      cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
  };
  const cookieHeader = () => [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");

  const authUrl = `${base}/auth?${new URLSearchParams({
    client_id: config.oidc.clientId,
    response_type: "code",
    scope: "openid profile email",
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "e2e",
  })}`;
  const form = await fetch(authUrl, { redirect: "manual" });
  keep(form);
  const action = /action="([^"]+)"/.exec(await form.text())?.[1]?.replaceAll("&amp;", "&");
  if (!action) {
    throw new Error(`no login form for ${username}`);
  }
  const submitted = await fetch(action, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie: cookieHeader() },
    body: new URLSearchParams({ username, password, credentialId: "" }),
  });
  const location = submitted.headers.get("location");
  const code = location ? new URL(location).searchParams.get("code") : null;
  if (!code) {
    throw new Error(`login failed for ${username} (status ${submitted.status})`);
  }
  const tokenResponse = await fetch(`${base}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: config.oidc.clientId,
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    }),
  });
  const json = (await tokenResponse.json()) as { access_token?: string };
  if (!json.access_token) {
    throw new Error(`token exchange failed for ${username}`);
  }
  return json.access_token;
}

function client(token: string) {
  return async <T = unknown>(method: string, path: string, body?: unknown) => {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined && { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as T };
  };
}

interface Session {
  doc: Y.Doc;
  provider: HocuspocusProvider;
  scopes: string[];
  failures: string[];
  synced: boolean;
}

// Opens a collab document and records what the server tells the client.
function open(name: string, token: string): Session {
  const doc = new Y.Doc();
  const scopes: string[] = [];
  const failures: string[] = [];
  const provider = new HocuspocusProvider({
    url: COLLAB,
    name,
    document: doc,
    token,
    onAuthenticated: ({ scope }) => scopes.push(scope),
    onAuthenticationFailed: ({ reason }) => failures.push(reason),
    onSynced: () => {
      session.synced = true;
    },
  });
  const session: Session = { doc, provider, scopes, failures, synced: false };
  return session;
}

const text = (session: Session) => session.doc.getText("t").toString();

async function main() {
  const db = new pg.Pool({ connectionString: config.databaseUrl });
  const documentExists = async (name: string) =>
    (await db.query("select 1 from documents where name = $1", [name])).rowCount === 1;

  const [devToken, editorToken, viewerToken] = await Promise.all([
    login("dev", "dev"),
    login("editor", "editor"),
    login("viewer", "viewer"),
  ]);
  const dev = client(devToken);
  const editor = client(editorToken);
  const viewer = client(viewerToken);
  check("logged in as dev, editor and viewer", true);

  // Users are registered on their first API request.
  for (const call of [dev, editor, viewer]) {
    await call("GET", "/me");
  }
  const { body: viewerMe } = await viewer<{ id: string }>("GET", "/me");
  const { body: editorMe } = await editor<{ id: string }>("GET", "/me");
  const { body: devMe } = await dev<{ id: string }>("GET", "/me");

  const created = await dev<{ id: string }>("POST", "/projects", { name: "E2E project" });
  const secret = await dev<{ id: string }>("POST", "/projects", { name: "E2E private" });
  const pid = created.body.id;
  const base = `/projects/${pid}`;
  check("dev creates projects", created.status === 201 && secret.status === 201);

  check(
    "invite editor and viewer by email",
    (await dev("POST", `${base}/members`, { email: "Editor@scribble.local", role: "editor" }))
      .status === 201 &&
      (await dev("POST", `${base}/members`, { email: "viewer@scribble.local", role: "viewer" }))
        .status === 201,
  );
  check(
    "unknown email is user_not_found",
    (
      await dev<{ error: { code: string } }>("POST", `${base}/members`, {
        email: "ghost@scribble.local",
        role: "viewer",
      })
    ).body.error?.code === "user_not_found",
  );

  // REST permission matrix.
  check("non-member gets 404", (await viewer("GET", `/projects/${secret.body.id}`)).status === 404);
  check(
    "viewer cannot create pages (403)",
    (await viewer("POST", `${base}/pages`, { name: "x" })).status === 403,
  );
  check(
    "editor cannot manage members (403)",
    (await editor("PATCH", `${base}/members/${viewerMe.id}`, { role: "editor" })).status === 403,
  );
  check(
    "editor cannot rename the project (403)",
    (await editor("PATCH", base, { name: "x" })).status === 403,
  );
  const page = await editor<{ id: string }>("POST", `${base}/pages`, { name: "Board" });
  check("editor creates a page", page.status === 201);
  const pageDoc = `page:${page.body.id}`;

  // Collab: editors write, viewers are read-only on the server.
  const editorSession = open(pageDoc, editorToken);
  const viewerSession = open(pageDoc, viewerToken);
  await waitFor(() => editorSession.synced && viewerSession.synced);
  check(
    "editor gets a read-write connection",
    editorSession.scopes.at(-1) === "read-write",
    editorSession.scopes.join(","),
  );
  check(
    "viewer gets a read-only connection",
    viewerSession.scopes.at(-1) === "readonly",
    viewerSession.scopes.join(","),
  );

  editorSession.doc.getText("t").insert(0, "from editor");
  check(
    "viewer receives the editor's change",
    await waitFor(() => text(viewerSession) === "from editor"),
    text(viewerSession),
  );

  viewerSession.doc.getText("t").insert(0, "VIEWER ");
  await sleep(1500);
  check(
    "viewer's write does not reach the editor",
    text(editorSession) === "from editor",
    text(editorSession),
  );

  // Downgrading a role re-authorizes the open connection as read-only.
  await dev("PATCH", `${base}/members/${editorMe.id}`, { role: "viewer" });
  check(
    "role change turns the editor's open connection read-only",
    await waitFor(() => editorSession.scopes.at(-1) === "readonly"),
    editorSession.scopes.join(","),
  );
  await dev("PATCH", `${base}/members/${editorMe.id}`, { role: "editor" });
  await waitFor(() => editorSession.scopes.at(-1) === "read-write");

  // Removing a member cuts their open connection.
  await dev("DELETE", `${base}/members/${viewerMe.id}`);
  check(
    "removed member's connection is rejected on reconnect",
    await waitFor(() => viewerSession.failures.length > 0),
    viewerSession.failures.join(","),
  );
  viewerSession.provider.destroy();

  // Editor's writes are persisted once the document unloads.
  editorSession.provider.destroy();
  await sleep(3500); // past the store debounce
  check("editor's document is persisted", await documentExists(pageDoc));

  // Deleting the page rejects its document and removes the stored state.
  const late = open(pageDoc, editorToken);
  await waitFor(() => late.synced);
  check(
    "deleting the page",
    (await editor("DELETE", `${base}/pages/${page.body.id}`)).status === 204,
  );
  check(
    "deleted page's connection is rejected",
    await waitFor(() => late.failures.length > 0),
    late.failures.join(","),
  );
  late.provider.destroy();
  await sleep(2500); // past the store debounce: the row must not come back
  check("deleted page's document row is gone", !(await documentExists(pageDoc)));

  // Concurrent owner demotions never leave a project without an owner.
  await dev("PATCH", `${base}/members/${editorMe.id}`, { role: "owner" });
  const [a, b] = await Promise.all([
    dev("PATCH", `${base}/members/${devMe.id}`, { role: "viewer" }),
    editor("PATCH", `${base}/members/${editorMe.id}`, { role: "viewer" }),
  ]);
  const statuses = [a.status, b.status].sort();
  check(
    "concurrent demotions: one succeeds, one is last_owner",
    statuses[0] === 200 && statuses[1] === 409,
    statuses.join(","),
  );

  // Cleanup: whoever is still owner deletes the projects.
  const owner = a.status === 200 ? editor : dev;
  await owner("DELETE", base);
  await dev("DELETE", `/projects/${secret.body.id}`);
  await db.end();

  console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error("e2e crashed:", error);
  process.exit(2);
});
