import { createContext, type ReactNode, useContext, useLayoutEffect, useMemo, useRef } from "react";
import { useAuth } from "react-oidc-context";
import { type ApiClient, createApiClient } from "./client";

const API_URL = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:3000";

const ApiContext = createContext<ApiClient | null>(null);

// Provides one API client for the app. The access token is read lazily, so
// requests always use the token most recently renewed by react-oidc-context.
export function ApiProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const tokenRef = useRef(auth.user?.access_token);
  // A layout effect, not a passive one: React runs passive effects child-first,
  // so the screens' queries would otherwise fire before the token is set and
  // get a 401 right after sign-in.
  useLayoutEffect(() => {
    tokenRef.current = auth.user?.access_token;
  }, [auth.user?.access_token]);

  const signinSilent = auth.signinSilent;
  const client = useMemo(
    () =>
      createApiClient({
        baseUrl: API_URL,
        getToken: () => tokenRef.current,
        refreshToken: async () => {
          try {
            return (await signinSilent())?.access_token;
          } catch {
            return undefined;
          }
        },
      }),
    [signinSilent],
  );

  return <ApiContext.Provider value={client}>{children}</ApiContext.Provider>;
}

export function useApi(): ApiClient {
  const client = useContext(ApiContext);
  if (!client) {
    throw new Error("useApi must be used inside <ApiProvider>");
  }
  return client;
}
