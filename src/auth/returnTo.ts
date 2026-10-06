// Where to go after sign-in. The value round-trips through the OIDC state, so
// only same-origin absolute paths are accepted (no "//evil.example" or URLs).
export function safeReturnTo(state: unknown): string {
  const returnTo =
    typeof state === "object" && state !== null && "returnTo" in state
      ? (state as { returnTo: unknown }).returnTo
      : undefined;
  if (typeof returnTo !== "string" || !returnTo.startsWith("/") || returnTo.startsWith("//")) {
    return "/";
  }
  return returnTo.includes("\\") ? "/" : returnTo;
}
