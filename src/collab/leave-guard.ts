type Target = Pick<EventTarget, "addEventListener" | "removeEventListener">;

// Asks before the tab is closed or reloaded while something is not saved:
// every open document holds the guard while it has unsynced changes of
// mine, and the `beforeunload` listener is on only while anything holds it.
export function createLeaveGuard(target: Target) {
  const holders = new Set<object>();
  const ask = (event: Event) => {
    event.preventDefault();
    // Older browsers ask only when a return value is set.
    (event as BeforeUnloadEvent).returnValue = "";
  };
  return {
    // Returns the release (safe to call twice).
    hold(): () => void {
      const holder = {};
      if (holders.size === 0) target.addEventListener("beforeunload", ask);
      holders.add(holder);
      return () => {
        if (holders.delete(holder) && holders.size === 0) {
          target.removeEventListener("beforeunload", ask);
        }
      };
    },
  };
}

// The page's guard (none outside a browser).
export const leaveGuard = typeof window === "undefined" ? null : createLeaveGuard(window);
