import { useCallback, useState } from "react";
import { useAuth } from "react-oidc-context";
import { DEFAULT_STYLE, type NodeStyle, parseStyleObject } from "./style";

// The style for new nodes follows the last change made in the panel (like
// Excalidraw). It is a personal preference: kept per user in localStorage.

export function styleStorageKey(userId: string): string {
  return `scribble-canvas-style:${userId}`;
}

export function loadDefaultStyle(userId: string | undefined): NodeStyle {
  if (!userId) {
    return DEFAULT_STYLE;
  }
  try {
    const raw = localStorage.getItem(styleStorageKey(userId));
    return raw ? parseStyleObject(JSON.parse(raw)) : DEFAULT_STYLE;
  } catch {
    return DEFAULT_STYLE;
  }
}

function saveDefaultStyle(userId: string | undefined, style: NodeStyle): void {
  if (!userId) {
    return;
  }
  try {
    localStorage.setItem(styleStorageKey(userId), JSON.stringify(style));
  } catch {
    // Storage full or blocked: the defaults just won't survive a reload.
  }
}

export function useDefaultStyle(): [NodeStyle, (patch: Partial<NodeStyle>) => void] {
  const userId = useAuth().user?.profile.sub;
  const [style, setStyle] = useState(() => loadDefaultStyle(userId));
  const update = useCallback(
    (patch: Partial<NodeStyle>) =>
      setStyle((current) => {
        const next = { ...current, ...patch };
        saveDefaultStyle(userId, next);
        return next;
      }),
    [userId],
  );
  return [style, update];
}
