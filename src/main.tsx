import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { type ReactNode, StrictMode, useCallback } from "react";
import { createRoot } from "react-dom/client";
import { AuthProvider } from "react-oidc-context";
import { BrowserRouter, useNavigate } from "react-router";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { App } from "./App";
import { ApiProvider } from "./api/ApiProvider";
import { ApiError } from "./api/client";
import { buildOidcConfig } from "./auth/config";
import { safeReturnTo } from "./auth/returnTo";
import "./index.css";

const oidcConfig = buildOidcConfig({
  authority: import.meta.env.VITE_OIDC_AUTHORITY ?? "http://localhost:8080/realms/scribble",
  clientId: import.meta.env.VITE_OIDC_CLIENT_ID ?? "scribble-web",
  origin: window.location.origin,
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      // Client errors (404, 403, ...) will not fix themselves; retry only 5xx/network.
      retry: (failures, error) =>
        !(error instanceof ApiError && error.status < 500) && failures < 2,
    },
  },
});

// Inside the router so the sign-in callback can navigate back to the page the
// user started from (and drop ?code&state from the URL).
function OidcProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const onSigninCallback = useCallback(
    (user?: { state?: unknown }) => {
      void navigate(safeReturnTo(user?.state), { replace: true });
    },
    [navigate],
  );
  return (
    <AuthProvider {...oidcConfig} onSigninCallback={onSigninCallback}>
      {children}
    </AuthProvider>
  );
}

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root element #root not found");
}

createRoot(container).render(
  <StrictMode>
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      storageKey="scribble-theme"
      // Its inline anti-flash script never runs in a client-rendered app (index.html
      // does that job); marking it as a data block keeps React from warning about it.
      scriptProps={{ type: "application/json" }}
    >
      <TooltipProvider>
        <BrowserRouter>
          <OidcProvider>
            <QueryClientProvider client={queryClient}>
              <ApiProvider>
                <App />
              </ApiProvider>
            </QueryClientProvider>
          </OidcProvider>
        </BrowserRouter>
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
);
