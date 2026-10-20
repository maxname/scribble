import { IconAlertCircle } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useAuth } from "react-oidc-context";
import { Outlet, useLocation } from "react-router";
import { Wordmark } from "@/components/brand";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/lib/document-title";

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
      <Backdrop>
        <div role="status" className="flex flex-col items-center gap-4">
          <Wordmark size={22} />
          <div className="h-0.75 w-40 overflow-hidden rounded-full bg-border">
            <div className="h-full w-2/5 animate-[progress_1.2s_ease-in-out_infinite] rounded-full bg-primary" />
          </div>
          <span className="text-muted-foreground text-[13px]">Входим через Keycloak…</span>
        </div>
      </Backdrop>
    );
  }

  if (auth.error) {
    return (
      <Backdrop title="Не удалось войти">
        <div className="flex w-90 flex-col gap-3.5 rounded-2xl border bg-card p-7 shadow-panel">
          <Wordmark size={20} />
          <div
            role="alert"
            className="flex gap-2.5 rounded-[10px] bg-destructive/9 px-3 py-2.5 text-[13px] text-destructive leading-[1.45]"
          >
            <Icon icon={IconAlertCircle} className="mt-px size-4 shrink-0" />
            <div className="flex flex-col gap-0.5">
              <span className="font-semibold">Не удалось войти</span>
              <span className="text-foreground" title={auth.error.message}>
                Сервер авторизации не ответил. Попробуйте ещё раз.
              </span>
            </div>
          </div>
          <Button className="w-full" onClick={signIn}>
            Войти снова
          </Button>
        </div>
      </Backdrop>
    );
  }

  if (!auth.isAuthenticated) {
    return (
      <Backdrop title="Вход" dots>
        <Sheets />
        <div className="relative flex w-95 flex-col items-center gap-2 rounded-2xl border bg-card px-8 pt-9 pb-7 shadow-[var(--panel-shadow),0_24px_48px_-24px_rgb(40_33_29/0.25)]">
          <Wordmark size={30} />
          <span className="mb-5 text-muted-foreground text-sm">Редактор архитектурных схем</span>
          <Button size="lg" className="w-full" onClick={signIn}>
            Войти
          </Button>
          <span className="mt-1.5 text-muted-foreground text-xs">Вход через Keycloak</span>
        </div>
      </Backdrop>
    );
  }

  return <Outlet />;
}

// The canvas tone (with its dot grid on the sign-in screen) behind the card;
// the tab is titled `title` (none: the app's name while signing in).
function Backdrop({
  title,
  dots,
  children,
}: {
  title?: string;
  dots?: boolean;
  children: ReactNode;
}) {
  useDocumentTitle(title);
  return (
    <div
      className={
        dots
          ? "relative flex h-svh items-center justify-center overflow-hidden bg-canvas bg-[radial-gradient(color-mix(in_oklab,var(--foreground)_13%,transparent)_1px,transparent_1.2px)] bg-size-[24px_24px] p-4"
          : "flex h-svh items-center justify-center bg-canvas p-4"
      }
    >
      {children}
    </div>
  );
}

// Two faded diagram sheets around the sign-in card.
function Sheets() {
  const box = "absolute h-9 rounded-[3px] border";
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 hidden md:block">
      <div className="absolute top-[17%] left-[12%] h-50 w-75 -rotate-3 border border-[#ddd8d5] bg-white opacity-55">
        <div className={`${box} top-6 left-6 w-27.5 border-[#7fa0da] bg-[#e6eefb]`} />
        <div className={`${box} top-27.5 left-6 w-27.5 border-[#6fb08c] bg-[#e3f2ea]`} />
        <div className={`${box} top-16.5 left-42.5 w-25 border-[#e39a62] bg-[#fdebdd]`} />
      </div>
      <div className="absolute right-[14%] bottom-[17%] h-52.5 w-80 rotate-[2.5deg] border border-[#ddd8d5] bg-white opacity-55">
        <div className="absolute top-5 left-5 h-15 w-70 rounded-[4px] bg-[#f3eefc]" />
        <div className={`${box} top-27.5 left-9 w-27.5 border-[#d2ae3c] bg-[#fcf3d2]`} />
        <div className={`${box} top-27.5 left-44 w-27.5 border-[#a8a09b] bg-white`} />
      </div>
    </div>
  );
}
