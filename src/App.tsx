import { useAuth } from "react-oidc-context";

export function App() {
  const auth = useAuth();

  if (auth.isLoading) {
    return <p>Loading…</p>;
  }

  if (auth.error) {
    return (
      <main>
        <h1>scribble</h1>
        <p role="alert">Authentication error: {auth.error.message}</p>
        <button type="button" onClick={() => void auth.signinRedirect()}>
          Try again
        </button>
      </main>
    );
  }

  if (!auth.isAuthenticated) {
    return (
      <main>
        <h1>scribble</h1>
        <button type="button" onClick={() => void auth.signinRedirect()}>
          Sign in
        </button>
      </main>
    );
  }

  const profile = auth.user?.profile;
  return (
    <main>
      <h1>scribble</h1>
      <p>Signed in as {profile?.preferred_username ?? profile?.email ?? "unknown user"}</p>
      <button type="button" onClick={() => void auth.signoutRedirect()}>
        Sign out
      </button>
    </main>
  );
}
