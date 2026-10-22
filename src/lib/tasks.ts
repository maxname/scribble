// Long work in the browser without freezing the page: turns for the event
// loop between steps, and cancellation checked at each of them.

// A new task: input, painting and other work run before the caller goes on.
// Throws the signal's reason when it was aborted meanwhile.
export function nextTask(signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() =>
    signal?.throwIfAborted(),
  );
}

// For loops over many small steps: `await pace()` gives the event loop a turn
// once the current task has run for `budget` ms, and throws when aborted.
export function pacer(signal?: AbortSignal, budget = 12): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < budget) {
      signal?.throwIfAborted();
      return;
    }
    await nextTask(signal);
    since = performance.now();
  };
}
