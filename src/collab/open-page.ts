import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";
import { COLLAB_URL } from "./config";

const SYNC_TIMEOUT = 20_000;

export interface OpenPage {
  doc: Y.Doc;
  // Resolves once everything written has reached the server.
  flush(): Promise<void>;
  close(): void;
}

// A page document opened away from the canvas (the PNG archive reads pages,
// the diagram import writes a new one); resolves once it is in.
export function openPageDoc(id: string, token: () => string): Promise<OpenPage> {
  const doc = new Y.Doc();
  return new Promise((resolve, reject) => {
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
              if (!provider.hasUnsyncedChanges) return done();
              const giveUp = setTimeout(
                () => fail(new Error("Страница не сохранилась")),
                SYNC_TIMEOUT,
              );
              const check = () => {
                if (!provider.hasUnsyncedChanges) {
                  clearTimeout(giveUp);
                  provider.off("unsyncedChanges", check);
                  done();
                }
              };
              provider.on("unsyncedChanges", check);
            }),
          close: () => {
            provider.destroy();
            doc.destroy();
          },
        });
      },
      onAuthenticationFailed: () => {
        clearTimeout(timer);
        provider.destroy();
        doc.destroy();
        reject(new Error("Нет доступа к странице"));
      },
    });
    const timer = setTimeout(() => {
      provider.destroy();
      doc.destroy();
      reject(new Error("Страница не загрузилась"));
    }, SYNC_TIMEOUT);
  });
}
