// Long work in the browser without freezing the page: turns for the event
// loop between steps, and cancellation that answers at once.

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

// `work`'s result, or the signal's reason as soon as it aborts: the caller
// moves on at once while `work` winds down by itself (it watches the same
// signal and cleans up after the step it is in).
export function untilAborted<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) {
    return work;
  }
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) {
      abort();
    } else {
      signal.addEventListener("abort", abort, { once: true });
    }
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
