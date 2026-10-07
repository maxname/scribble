import { useAuth } from "react-oidc-context";
import { Outlet, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";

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
    return (
      <div className="flex h-svh items-center justify-center">
        <Spinner aria-label="Загрузка" />
      </div>
    );
  }

  if (!auth.isAuthenticated || auth.error) {
    return (
      <div className="flex h-svh items-center justify-center p-4">
        <Card className="w-full max-w-xs">
          <CardHeader>
            <CardTitle className="font-heading text-base">scribble</CardTitle>
            <CardDescription>
              {auth.error ? (
                <span role="alert" className="text-destructive">
                  Ошибка входа: {auth.error.message}
                </span>
              ) : (
                "Совместная работа над диаграммами. Войдите, чтобы открыть свои проекты."
              )}
            </CardDescription>
          </CardHeader>
          <CardFooter>
            <Button className="w-full" onClick={signIn}>
              {auth.error ? "Повторить" : "Войти"}
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  return <Outlet />;
}
