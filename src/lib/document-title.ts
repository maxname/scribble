import { useEffect } from "react";

// The app's name, last in every title (and the whole title before a screen
// sets its own — index.html).
export const APP_TITLE = "scribble";

// The browser tab's title for what is shown, most specific first, then the
// app: «Page 1 · Платёжный шлюз — scribble». Missing or blank parts are left
// out; none at all is the app's name alone.
export function documentTitle(...parts: (string | null | undefined)[]): string {
  const shown = parts.map((part) => part?.trim()).filter(Boolean);
  return shown.length ? `${shown.join(" · ")} — ${APP_TITLE}` : APP_TITLE;
}

// Titles the browser tab while the calling screen shows, and follows its
// names as they change (a page or project renamed). Call it from the screen
// itself, not from what holds it: effects run children first, so a holder's
// title would win. A screen that goes leaves the app's name; the next one
// sets its own in the same commit.
export function useDocumentTitle(...parts: (string | null | undefined)[]) {
  const title = documentTitle(...parts);
  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(
    () => () => {
      document.title = APP_TITLE;
    },
    [],
  );
}
