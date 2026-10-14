import { HocuspocusProvider } from "@hocuspocus/provider";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "react-oidc-context";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

export type CollabStatus = "connecting" | "synced" | "unauthorized" | "disconnected";

interface CollabState {
  doc: Y.Doc | null;
  status: CollabStatus;
  // Viewers get a read-only connection: the server ignores their updates.
  readOnly: boolean;
  // Presence (who is here, cursors); read-only connections share it too.
  awareness: Awareness | null;
}

const INITIAL: CollabState = {
  doc: null,
  status: "connecting",
  readOnly: false,
  awareness: null,
};

// Opens a shared Yjs document (`page:<id>` / `component:<id>`, or the
// presence-only `project:<id>`) on the
// Hocuspocus server, authenticating with the current OIDC access token. The
// server re-authorizes on reconnect (it drops connections after permission
// changes and once their token has expired) and on token sync, which is sent
// whenever the token is renewed (react-oidc renews it silently a minute
// before it expires).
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

  useEffect(() => {
    if (!signedIn) {
      return;
    }

    const doc = new Y.Doc();
    const update = (patch: Partial<Omit<CollabState, "doc">>) =>
      setState((current) => (current.doc === doc ? { ...current, ...patch } : current));
    setState({ ...INITIAL, doc });

    const provider = new HocuspocusProvider({
      url,
      name,
      document: doc,
      token: () => tokenRef.current ?? "",
      onAuthenticated: ({ scope }) => {
        deniedRef.current = false;
        update({ readOnly: scope === "readonly" });
      },
      onSynced: () => update({ status: "synced" }),
      onAuthenticationFailed: () => {
        deniedRef.current = true;
        update({ status: "unauthorized" });
      },
      onDisconnect: () => update({ status: "disconnected" }),
      onStatus: ({ status }) => {
        if (status === "connecting") {
          update({ status: "connecting" });
        }
      },
    });
    providerRef.current = provider;
    deniedRef.current = false;
    update({ awareness: provider.awareness });

    return () => {
      providerRef.current = null;
      provider.destroy();
      doc.destroy();
      setState(INITIAL);
    };
  }, [signedIn, name, url]);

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
