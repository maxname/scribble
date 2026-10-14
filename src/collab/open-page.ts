import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";
import { COLLAB_URL } from "./config";
import { type CollabRefusal, collabRefusal, REFUSAL_REASONS } from "./refusal";

const SYNC_TIMEOUT = 20_000;

export interface OpenPage {
  doc: Y.Doc;
  // Resolves once everything written has reached the server; fails when it
  // does not in time or the server refuses it as too large.
  flush(): Promise<void>;
  close(): void;
}

// A page document opened away from the canvas (the PNG archive reads pages,
// the diagram import writes a new one); resolves once it is in.
export function openPageDoc(id: string, token: () => string): Promise<OpenPage> {
  const doc = new Y.Doc();
  let closed = false;
  let refused: CollabRefusal | null = null;
  const refusedError = (refusal: CollabRefusal) =>
    new Error(`Страница не сохранилась: ${REFUSAL_REASONS[refusal]}.`);
  // The flush waiting for the server, if any.
  let failFlush: ((error: Error) => void) | null = null;
  return new Promise((resolve, reject) => {
    const close = () => {
      if (closed) return;
      closed = true;
      provider.destroy();
      doc.destroy();
    };
    const provider = new HocuspocusProvider({
      url: COLLAB_URL,
      name: `page:${id}`,
      document: doc,
      token,
      onSynced: () => {
        clearTimeout(timer);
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
                if (!provider.hasUnsyncedChanges) finish();
              };
              failFlush = finish;
              provider.on("unsyncedChanges", check);
              giveUp = setTimeout(() => finish(new Error("Страница не сохранилась")), SYNC_TIMEOUT);
            }),
          close,
        });
      },
      onAuthenticationFailed: () => {
        clearTimeout(timer);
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
      close();
      reject(new Error("Страница не загрузилась"));
    }, SYNC_TIMEOUT);
  });
}
