import { ACCESS_UNVERIFIED } from "@shared/collab-access";

// While the database does not answer, the collab server cannot confirm a
// client's access: it turns authentication away with ACCESS_UNVERIFIED (and
// closes connections left unconfirmed too long with that code, so they
// reconnect and authenticate). That is not a refusal: the client
// authenticates again by itself — 2 s after the first time, then twice as
// long each time up to 30 s, half of each delay jittered so clients do not
// come back all at once — until the database answers. Refusals (the access
// is gone or changed, the token expired) are not retried: the document shows
// as «unauthorized», and a renewed token is sent when it comes
// (useCollabDoc).

export const ACCESS_RETRY_MIN_MS = 2_000;
export const ACCESS_RETRY_MAX_MS = 30_000;

// How long to wait before the attempt after `attempt` failed ones (0: the
// first retry): between half of the delay and the delay.
export function accessRetryDelay(attempt: number, random: () => number = Math.random): number {
  const delay = Math.min(ACCESS_RETRY_MAX_MS, ACCESS_RETRY_MIN_MS * 2 ** attempt);
  return Math.round(delay / 2 + (delay / 2) * random());
}

// Whether the server turned the client away only for now (its reason for a
// failed authentication).
export function deniedForNow(reason: string): boolean {
  return reason === ACCESS_UNVERIFIED.reason;
}

// The parts of a HocuspocusProvider used here.
export interface Reauthenticating {
  readonly isAuthenticated: boolean;
  sendToken(): Promise<void>;
  startSync(): void;
}

export interface AccessRetry {
  // The provider was turned away for `reason`: whether it will try again.
  denied(reason: string): boolean;
  // It is in: the next outage starts over from the first delay.
  authenticated(): void;
  stop(): void;
}

// Authenticates the provider again on the same socket (as with a renewed
// token) after access the server could not confirm. Not while the socket is
// down: the provider authenticates when it reconnects, and is turned away
// again (and retried) if the database still fails.
export function accessRetry(
  provider: Reauthenticating,
  {
    delay = accessRetryDelay,
    connected = () => true,
  }: { delay?: (attempt: number) => number; connected?: () => boolean } = {},
): AccessRetry {
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    denied(reason) {
      if (!deniedForNow(reason)) return false;
      cancel();
      timer = setTimeout(() => {
        timer = undefined;
        if (provider.isAuthenticated || !connected()) return;
        provider
          .sendToken()
          .then(() => provider.startSync())
          .catch(() => {});
      }, delay(attempt++));
      return true;
    },
    authenticated() {
      attempt = 0;
      cancel();
    },
    stop: cancel,
  };
}
