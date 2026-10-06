import { useAuth } from "react-oidc-context";
import { SharedNote } from "./collab/SharedNote";

const COLLAB_URL = import.meta.env.VITE_COLLAB_URL ?? "ws://127.0.0.1:1234";
const NOTE_DOCUMENT = "shared-note";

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
      <SharedNote name={NOTE_DOCUMENT} url={COLLAB_URL} />
    </main>
  );
}
