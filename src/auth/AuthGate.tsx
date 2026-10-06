import { useAuth } from "react-oidc-context";
import { Outlet, useLocation } from "react-router";

// Renders the app only for signed-in users. Signing in remembers the current
// path (see safeReturnTo) so deep links survive the Keycloak round-trip.
export function AuthGate() {
  const auth = useAuth();
  const location = useLocation();
  const signIn = () =>
    void auth.signinRedirect({
      state: { returnTo: `${location.pathname}${location.search}${location.hash}` },
    });

  if (auth.isLoading) {
    return <p className="centered">Loading…</p>;
  }

  if (auth.error) {
    return (
      <main className="centered">
        <h1>scribble</h1>
        <p role="alert">Authentication error: {auth.error.message}</p>
        <button type="button" onClick={signIn}>
          Try again
        </button>
      </main>
    );
  }

  if (!auth.isAuthenticated) {
    return (
      <main className="centered">
        <h1>scribble</h1>
        <p>Sign in to see your projects.</p>
        <button type="button" className="primary" onClick={signIn}>
          Sign in
        </button>
      </main>
    );
  }

  return <Outlet />;
}
