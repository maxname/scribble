import { BUDGET_UNAVAILABLE } from "@shared/collab-limits";
import { accessRetryDelay } from "./access-retry";

// While Redis, where the collab server's replicas share each document's size
// total, does not answer, a replica may be unable to check a growing change
// against the size limit (shared/collab-limits.ts): it then closes the
// socket with BUDGET_UNAVAILABLE without taking the change. That is not a
// refusal (refusal.ts): the change may well fit. The copy is kept with it —
// shown as not saved — and the socket connects again later: its sync sends
// the change once more, taken once Redis answers. Not with the provider's
// own reconnect a second after the close (the server would turn it away just
// as fast), but after 2 s, then twice as long each time up to 30 s, half of
// each delay jittered (access-retry.ts), until my changes are saved.

// Whether the server closed the socket because it could not check a change's
// size for now.
export function sizeUnverified(code: number): boolean {
  return code === BUDGET_UNAVAILABLE.code;
}

// The parts of a HocuspocusProviderWebsocket used here (one provider's own:
// keeping it down keeps down every document on it).
export interface Reconnecting {
  connect(): unknown;
  disconnect(): void;
}

export interface BudgetRetry {
  // The socket closed with `code` (the provider's onDisconnect, which comes
  // before the socket plans its own reconnect): whether it is kept down and
  // connected again later.
  disconnected(code: number): boolean;
  // Every change of mine reached the server: the next outage starts over
  // from the first delay.
  saved(): void;
  stop(): void;
}

export function budgetRetry(
  socket: Reconnecting,
  { delay = accessRetryDelay }: { delay?: (attempt: number) => number } = {},
): BudgetRetry {
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    disconnected(code) {
      if (!sizeUnverified(code)) return false;
      // Heard twice when the provider owns its socket (its options are the
      // socket's too): one attempt.
      if (timer === undefined) {
        socket.disconnect();
        timer = setTimeout(() => {
          timer = undefined;
          socket.connect();
        }, delay(attempt++));
      }
      return true;
    },
    saved() {
      attempt = 0;
    },
    stop() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
