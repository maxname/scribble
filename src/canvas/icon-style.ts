// «Сохранить как стиль иконок»: the look icons get when added to a block. A
// personal preference, like the style for new nodes (style-defaults.ts).
import { type IconLook, parseIconLook } from "./icon-look";

const key = (userId: string) => `scribble-icon-style:${userId}`;

export function loadIconStyle(userId: string | undefined): IconLook | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(key(userId));
    return raw ? parseIconLook(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveIconStyle(userId: string | undefined, look: IconLook | null): void {
  if (!userId) return;
  try {
    if (look) localStorage.setItem(key(userId), JSON.stringify(look));
    else localStorage.removeItem(key(userId));
  } catch {
    // Storage full or blocked: the style just won't be remembered.
  }
}
