// The "setup" project: signs every test user in through the Keycloak page
// once and saves the sign-in for the other projects (see support/auth.ts).
// It also makes sure the API knows each user (users are registered on their
// first request), so tests can invite them by email.

import { expect, test as setup } from "@playwright/test";
import { accessToken, saveSession, signInThroughKeycloak } from "./support/auth.ts";
import { API_URL, BASE_URL, USER_NAMES } from "./support/env.ts";

setup.beforeAll(async ({ request }) => {
  const health = await request.get(`${API_URL}/health`).catch(() => null);
  if (!health?.ok()) {
    throw new Error(
      `No API at ${API_URL}. Start the stack first: docker compose up -d, ` +
        `pnpm start:server and pnpm dev (${BASE_URL}).`,
    );
  }
});

for (const user of USER_NAMES) {
  setup(`sign in as ${user}`, async ({ page, request }) => {
    await signInThroughKeycloak(page, user);
    await saveSession(page, user);
    const me = await request.get(`${API_URL}/me`, {
      headers: { Authorization: `Bearer ${await accessToken(user)}` },
    });
    expect(me.status(), `GET /api/me as ${user}`).toBe(200);
  });
}
