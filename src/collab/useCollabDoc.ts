import { HocuspocusProvider } from "@hocuspocus/provider";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "react-oidc-context";
import * as Y from "yjs";

export type CollabStatus = "connecting" | "synced" | "unauthorized" | "disconnected";

interface CollabState {
  doc: Y.Doc | null;
  status: CollabStatus;
}

// Opens a shared Yjs document on the Hocuspocus server, authenticating with the
// current OIDC access token. The provider is torn down on unmount or sign-out.
export function useCollabDoc(name: string, url: string): CollabState {
  const auth = useAuth();
  const accessToken = auth.user?.access_token;
  const signedIn = Boolean(accessToken);

  // Read lazily so reconnects pick up the token refreshed by silent renew.
  const tokenRef = useRef(accessToken);
  useEffect(() => {
    tokenRef.current = accessToken;
  }, [accessToken]);

  const [state, setState] = useState<CollabState>({ doc: null, status: "connecting" });

  useEffect(() => {
    if (!signedIn) {
      return;
    }

    const doc = new Y.Doc();
    const setStatus = (status: CollabStatus) =>
      setState((current) => (current.doc === doc ? { doc, status } : current));
    setState({ doc, status: "connecting" });

    const provider = new HocuspocusProvider({
      url,
      name,
      document: doc,
      token: () => tokenRef.current ?? "",
      onSynced: () => setStatus("synced"),
      onAuthenticationFailed: () => setStatus("unauthorized"),
      onDisconnect: () => setStatus("disconnected"),
      onStatus: ({ status }) => {
        if (status === "connecting") {
          setStatus("connecting");
        }
      },
    });

    return () => {
      provider.destroy();
      doc.destroy();
      setState({ doc: null, status: "connecting" });
    };
  }, [signedIn, name, url]);

  return state;
}
