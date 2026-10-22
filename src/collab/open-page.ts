import { HocuspocusProvider } from "@hocuspocus/provider";
import { isNewerPage } from "@shared/page-schema";
import * as Y from "yjs";
import { type BudgetRetry, budgetRetry } from "./budget-retry";
import { COLLAB_URL } from "./config";
import { NEWER_PAGE } from "./newer-page";
import { type CollabRefusal, collabRefusal, REFUSAL_REASONS } from "./refusal";

const SYNC_TIMEOUT = 20_000;

export interface OpenPage {
  doc: Y.Doc;
  // Resolves once everything written has reached the server; fails when it
  // does not in time or the server refuses it as too large. A change whose
  // size the server cannot check for now is sent again meanwhile, later
  // each time (budget-retry.ts).
  flush(): Promise<void>;
  close(): void;
}

// A page document opened away from the canvas (the PNG archive reads pages,
// the diagram import writes a new one, the agent writes the page it works
// on); resolves once it is in. A page saved by a newer scribble than this
// tab's is refused (rejects with NEWER_PAGE: this tab would write — and
// draw — what that version no longer reads). `signal` stops it while it is
// still opening (closed, rejects with its reason).
export function openPageDoc(
  id: string,
  token: () => string,
  signal?: AbortSignal,
): Promise<OpenPage> {
  return openDocument(`page:${id}`, token, signal);
}

// The same for any document of the project a page writes once and lets go:
// a page, or a component's master (`component:<id>`: components.ts), which
// is written, flushed and closed — never kept open beside the page.
export function openDocument(
  name: `page:${string}` | `component:${string}`,
  token: () => string,
  signal?: AbortSignal,
): Promise<OpenPage> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const doc = new Y.Doc();
  let closed = false;
  let refused: CollabRefusal | null = null;
  const refusedError = (refusal: CollabRefusal) =>
    new Error(`Страница не сохранилась: ${REFUSAL_REASONS[refusal]}.`);
  // The flush waiting for the server, if any.
  let failFlush: ((error: Error) => void) | null = null;
  let again: BudgetRetry | undefined;
  // The server could not check the size of what was written (yet).
  let unverified = false;
  return new Promise((resolve, reject) => {
    const close = () => {
      if (closed) return;
      closed = true;
      again?.stop();
      provider.destroy();
      doc.destroy();
    };
    // Opened, refused or given up: the signal no longer counts.
    const settled = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    };
    const stop = () => {
      settled();
      close();
      reject(signal?.reason);
    };
    const provider = new HocuspocusProvider({
      url: COLLAB_URL,
      name,
      document: doc,
      token,
      onSynced: () => {
        settled();
        // Saved by a newer scribble: not written (nor drawn) from here.
        if (isNewerPage(doc)) {
          close();
          reject(new Error(NEWER_PAGE));
          return;
        }
        resolve({
          doc,
          flush: () =>
            new Promise<void>((done, fail) => {
              if (refused) return fail(refusedError(refused));
              if (!provider.hasUnsyncedChanges) return done();
              let giveUp: ReturnType<typeof setTimeout> | undefined;
              const finish = (error?: Error) => {
                clearTimeout(giveUp);
                provider.off("unsyncedChanges", check);
                failFlush = null;
                if (error) fail(error);
                else done();
              };
              const check = () => {
                if (provider.hasUnsyncedChanges) return;
                unverified = false;
                again?.saved();
                finish();
              };
              failFlush = finish;
              provider.on("unsyncedChanges", check);
              giveUp = setTimeout(
                () =>
                  finish(
                    new Error(
                      unverified
                        ? "Страница не сохранилась: сервер сейчас не может проверить её размер. Попробуйте позже."
                        : "Страница не сохранилась",
                    ),
                  ),
                SYNC_TIMEOUT,
              );
            }),
          close,
        });
      },
      // What was written could not be checked against the size limit for
      // now: kept, and sent again later.
      onDisconnect: ({ event }) => {
        again ??= budgetRetry(provider.configuration.websocketProvider);
        if (again.disconnected(event.code)) unverified = true;
      },
      onAuthenticationFailed: () => {
        settled();
        close();
        reject(new Error("Нет доступа к странице"));
      },
      // A refused change would be sent again on reconnect and refused again:
      // the page is given up instead (after this event, not inside it).
      onClose: ({ event }) => {
        const refusal = collabRefusal(event.code);
        if (!refusal || refused) return;
        refused = refusal;
        failFlush?.(refusedError(refusal));
        setTimeout(close, 0);
      },
    });
    const timer = setTimeout(() => {
      settled();
      close();
      reject(new Error("Страница не загрузилась"));
    }, SYNC_TIMEOUT);
    signal?.addEventListener("abort", stop, { once: true });
  });
}
