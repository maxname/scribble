import { DOCUMENT_TOO_LARGE, MESSAGE_TOO_BIG, UPDATE_TOO_LARGE } from "@shared/collab-limits";

// Why the server refused a change of mine (shared/collab-limits.ts): it was
// too large to send at once («update»), or it would have grown the document
// past its limit («document»).
export type CollabRefusal = "update" | "document";

// From the code the server closed the socket with; null for any other close.
// After a refusal the provider must not reconnect with this copy of the
// document: its sync step would carry the refused change again and be
// refused again, forever. The copy is dropped and the server's loaded anew,
// so only the refused change (and what was typed in the same instant) is lost.
export function collabRefusal(code: number): CollabRefusal | null {
  if (code === UPDATE_TOO_LARGE.code || code === MESSAGE_TOO_BIG) return "update";
  if (code === DOCUMENT_TOO_LARGE.code) return "document";
  return null;
}

export const REFUSAL_REASONS: Record<CollabRefusal, string> = {
  update: "сервер принимает не больше 16 МБ изменений за раз",
  document: "страница достигла предела в 32 МБ",
};

// The toast for a page open on the canvas, which is then loaded anew.
export const REFUSAL_MESSAGES: Record<CollabRefusal, { title: string; description: string }> = {
  update: {
    title: "Изменение не сохранено",
    description:
      "Сервер принимает не больше 16 МБ изменений за раз. Страница загружена заново — вставьте диаграмму частями.",
  },
  document: {
    title: "Изменение не сохранено",
    description:
      "Страница достигла предела в 32 МБ. Она загружена заново — удалите лишнее или перенесите часть схемы на другую страницу.",
  },
};
