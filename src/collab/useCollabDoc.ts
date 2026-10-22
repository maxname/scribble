import { HocuspocusProvider, WebSocketStatus } from "@hocuspocus/provider";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "react-oidc-context";
import { toast } from "sonner";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { type AccessRetry, accessRetry } from "./access-retry";
import { type BudgetRetry, budgetRetry } from "./budget-retry";
import { leaveGuard } from "./leave-guard";
import { NEWER_PAGE, watchNewerPage } from "./newer-page";
import { collabRefusal, REFUSAL_MESSAGES } from "./refusal";
import { type SavePill, saveTracker } from "./save-status";

export type CollabStatus = "connecting" | "synced" | "unauthorized" | "disconnected";

interface CollabState {
  doc: Y.Doc | null;
  status: CollabStatus;
  // Viewers get a read-only connection: the server ignores their updates.
  // A page saved by a newer scribble (`newer`) is read-only here too.
  readOnly: boolean;
  // The page was saved by a newer scribble than this tab's
  // (newer-page.ts): not to be written until the tab is reloaded.
  newer: boolean;
  // Presence (who is here, cursors); read-only connections share it too.
  awareness: Awareness | null;
  // Whether my changes reached the server, for a status pill (save-status.ts):
  // «saving» when they wait over a second, «saved» for a moment after that,
  // «unsaved» when the connection is lost before they are in, else null.
  save: SavePill;
}

const INITIAL: CollabState = {
  doc: null,
  status: "connecting",
  readOnly: false,
  newer: false,
  awareness: null,
  save: null,
};

// Opens a shared Yjs document (`page:<id>` / `component:<id>`, or the
// presence-only `project:<id>`) on the
// Hocuspocus server, authenticating with the current OIDC access token. The
// server re-authorizes on reconnect (it drops connections after permission
// changes and once their token has expired) and on token sync, which is sent
// whenever the token is renewed (react-oidc renews it silently a minute
// before it expires). While the server cannot confirm the access (its
// database does not answer), the provider authenticates again by itself,
// later each time (access-retry.ts), shown as reconnecting; a refusal shows
// as «unauthorized». While my changes are not saved, closing or reloading the
// tab asks first. When the server refuses a change as too large
// (refusal.ts), the document is opened anew from the server's copy and a
// toast says what was lost. When it cannot check a change's size for now
// (its replicas' shared budget does not answer), the copy is kept with the
// change, shown as not saved, and connected again later each time
// (budget-retry.ts) until the change is in. A page saved by a newer scribble
// than this tab's is read-only, with a toast saying to reload
// (newer-page.ts).
export function useCollabDoc(name: string, url: string): CollabState {
  const auth = useAuth();
  const accessToken = auth.user?.access_token;
  const signedIn = Boolean(accessToken);

  // Read lazily so reconnects pick up the token refreshed by silent renew.
  const tokenRef = useRef(accessToken);
  useEffect(() => {
    tokenRef.current = accessToken;
  }, [accessToken]);

  const providerRef = useRef<HocuspocusProvider | null>(null);
  // Turned away, e.g. after reconnecting with a token that had just expired
  // (waking from sleep before the renewal came back).
  const deniedRef = useRef(false);
  const [state, setState] = useState<CollabState>(INITIAL);
  // Bumped to open the document anew after a refusal.
  const [generation, setGeneration] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new `generation` opens the document anew
  useEffect(() => {
    if (!signedIn) {
      return;
    }

    const doc = new Y.Doc();
    const update = (patch: Partial<Omit<CollabState, "doc">>) =>
      setState((current) => (current.doc === doc ? { ...current, ...patch } : current));
    setState({ ...INITIAL, doc });

    // My changes wait for the server's acknowledgement: the provider counts
    // them, with the sync handshake (nothing of mine to save on its own),
    // down to 0 once everything is in. Read-only connections never save.
    // This runs on every keystroke and drag step, so React hears only of
    // pill changes.
    let mine = false;
    let readOnly = false;
    // A page of a newer schema: read-only whatever the connection.
    let newer = false;
    let closed = false;
    let release: (() => void) | undefined;
    const saves = saveTracker((save) => update({ save }));
    let retry: AccessRetry | undefined;
    let again: BudgetRetry | undefined;
    const unsynced = (count: number) => {
      if (closed) return;
      if (count === 0) {
        mine = false;
        again?.saved();
      }
      const pending = mine && !readOnly ? count : 0;
      if (pending > 0) {
        release ??= leaveGuard?.hold();
      } else {
        release?.();
        release = undefined;
      }
      saves.set({ unsynced: pending });
    };
    const online = (status: CollabStatus) => {
      update({ status });
      if (!closed) saves.set({ online: status === "synced" });
    };

    const provider = new HocuspocusProvider({
      url,
      name,
      document: doc,
      token: () => tokenRef.current ?? "",
      onAuthenticated: ({ scope }) => {
        deniedRef.current = false;
        retry?.authenticated();
        readOnly = scope === "readonly";
        update({ readOnly: readOnly || newer });
      },
      onSynced: () => online("synced"),
      onAuthenticationFailed: ({ reason }) => {
        // Turned away for now (the server's database does not answer): it
        // tries again by itself.
        if (retry?.denied(reason)) {
          online("disconnected");
          return;
        }
        deniedRef.current = true;
        online("unauthorized");
      },
      onDisconnect: ({ event }) => {
        // The server could not check a change of mine against the size
        // limit: kept, and sent again with the sync of a later connection.
        again?.disconnected(event.code);
        online("disconnected");
      },
      // A refused change would be sent again with the reconnect's sync and
      // refused again: this copy is dropped (with the change) instead, and
      // the server's loaded — before the provider's reconnect timer fires.
      onClose: ({ event }) => {
        const refusal = collabRefusal(event.code);
        if (!refusal || closed) return;
        closed = true;
        const { title, description } = REFUSAL_MESSAGES[refusal];
        toast.error(title, { description });
        setGeneration((current) => current + 1);
      },
      onStatus: ({ status }) => {
        if (status === "connecting") {
          online("connecting");
        }
      },
      onUnsyncedChanges: ({ number }) => unsynced(number),
    });
    retry = accessRetry(provider, {
      connected: () =>
        provider.configuration.websocketProvider.status === WebSocketStatus.Connected,
    });
    // The provider's own socket (created from `url`).
    again = budgetRetry(provider.configuration.websocketProvider);
    providerRef.current = provider;
    deniedRef.current = false;
    update({ awareness: provider.awareness });
    // After the provider's own listener, which has counted the change.
    const onUpdate = (_update: Uint8Array, origin: unknown) => {
      if (origin === provider) return;
      mine = true;
      unsynced(provider.unsyncedChanges);
    };
    doc.on("update", onUpdate);
    // Pages only: one saved by a newer scribble is not written from here.
    const stopWatching = name.startsWith("page:")
      ? watchNewerPage(doc, (now) => {
          if (closed) return;
          newer = now;
          update({ newer, readOnly: readOnly || newer });
          if (newer) {
            toast.warning(NEWER_PAGE, {
              action: { label: "Обновить", onClick: () => window.location.reload() },
            });
          }
        })
      : undefined;

    return () => {
      // Closing (another page, the tab): the guard and the pill go with it.
      closed = true;
      stopWatching?.();
      retry?.stop();
      again?.stop();
      doc.off("update", onUpdate);
      saves.stop();
      release?.();
      providerRef.current = null;
      provider.destroy();
      doc.destroy();
      setState(INITIAL);
    };
  }, [signedIn, name, url, generation]);

  // Send renewed tokens to the server so it re-checks access and keeps the
  // connection open until the new token expires (onTokenSync). A document
  // that was turned away is authenticated again with the renewed token on the
  // same socket, and synced.
  const lastSentToken = useRef(accessToken);
  useEffect(() => {
    if (!accessToken || accessToken === lastSentToken.current) {
      return;
    }
    lastSentToken.current = accessToken;
    const provider = providerRef.current;
    if (provider?.isAuthenticated) {
      provider.sendToken().catch(() => {});
    } else if (provider && deniedRef.current) {
      deniedRef.current = false;
      provider
        .sendToken()
        .then(() => provider.startSync())
        .catch(() => {});
    }
  }, [accessToken]);

  return state;
}
