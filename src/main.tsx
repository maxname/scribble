import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AuthProvider } from "react-oidc-context";
import { App } from "./App";
import { buildOidcConfig } from "./auth/config";

const oidcConfig = buildOidcConfig({
  authority: import.meta.env.VITE_OIDC_AUTHORITY ?? "http://localhost:8080/realms/scribble",
  clientId: import.meta.env.VITE_OIDC_CLIENT_ID ?? "scribble-web",
  origin: window.location.origin,
});

// Drop ?code&state from the URL once the sign-in callback has been processed.
const onSigninCallback = () => {
  window.history.replaceState({}, document.title, window.location.pathname);
};

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root element #root not found");
}

createRoot(container).render(
  <StrictMode>
    <AuthProvider {...oidcConfig} onSigninCallback={onSigninCallback}>
      <App />
    </AuthProvider>
  </StrictMode>,
);
