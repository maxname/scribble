import { useAuth } from "react-oidc-context";
import { Link, Outlet } from "react-router";

export function Layout() {
  const auth = useAuth();
  const profile = auth.user?.profile;

  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand">
          scribble
        </Link>
        <span className="muted">{profile?.preferred_username ?? profile?.email}</span>
        <button type="button" onClick={() => void auth.signoutRedirect()}>
          Sign out
        </button>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}

export function NotFound() {
  return (
    <section>
      <h1>Not found</h1>
      <p>
        This page does not exist. <Link to="/">Back to projects</Link>
      </p>
    </section>
  );
}
