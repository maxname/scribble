// Whether my edits reached the server, for the canvas' status pill.
// Saves that take under a second show nothing; a slower one shows
// «Сохраняется…» and then «Сохранено» for a moment; a lost connection with
// edits not yet saved says so at once. Otherwise the canvas stays calm.
import type { CollabStatus } from "./useCollabDoc";

// How long unsaved changes wait before «Сохраняется…» shows.
export const SAVING_DELAY = 1000;
// How long «Сохранено» stays after a save that was shown.
export const SAVED_FOR = 2000;

export interface SaveTrack {
  // When the current run of unsaved changes began (null: all saved).
  since: number | null;
  // That run is shown (as «Сохраняется…» or as not saved).
  shown: boolean;
  // When the last shown run was saved.
  savedAt: number | null;
}

export const SAVE_IDLE: SaveTrack = { since: null, shown: false, savedAt: null };

export type SavePill = "saving" | "saved" | "unsaved" | null;

export interface SaveStep {
  track: SaveTrack;
  pill: SavePill;
  // When the pill may change with no new input (null: only on input).
  wake: number | null;
}

// The pill at `now`: `unsynced` = my changes the server has not acknowledged
// yet, `online` = connected and synced.
export function trackSave(
  track: SaveTrack,
  { unsynced, online }: SaveInput,
  now: number,
): SaveStep {
  const recentlySaved = track.savedAt !== null && now - track.savedAt < SAVED_FOR;
  if (unsynced > 0) {
    const since = track.since ?? now;
    // Offline: at once. Right after a shown save: straight back to saving,
    // so typing on does not blink the pill.
    const shown = track.shown || !online || now - since >= SAVING_DELAY || recentlySaved;
    return {
      track: { since, shown, savedAt: null },
      pill: !online ? "unsaved" : shown ? "saving" : null,
      wake: shown ? null : since + SAVING_DELAY,
    };
  }
  const savedAt = track.since === null ? track.savedAt : track.shown ? now : null;
  const saved = online && savedAt !== null && now - savedAt < SAVED_FOR;
  return {
    track: { since: null, shown: false, savedAt },
    pill: saved ? "saved" : null,
    wake: saved && savedAt !== null ? savedAt + SAVED_FOR : null,
  };
}

export interface SaveInput {
  unsynced: number;
  online: boolean;
}

// trackSave over time, for a document's provider events: `set` on every
// change of the input (cheap — every keystroke and drag step), `onPill` only
// when the pill changes, so React re-renders only then. Due delays wake it.
export function saveTracker(onPill: (pill: SavePill) => void, now: () => number = Date.now) {
  let track = SAVE_IDLE;
  let input: SaveInput = { unsynced: 0, online: false };
  let pill: SavePill = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wakeAt: number | null = null;
  const check = () => {
    const step = trackSave(track, input, now());
    track = step.track;
    if (step.pill !== pill) {
      pill = step.pill;
      onPill(pill);
    }
    if (step.wake === wakeAt) return;
    clearTimeout(timer);
    wakeAt = step.wake;
    if (wakeAt !== null) {
      timer = setTimeout(
        () => {
          wakeAt = null;
          check();
        },
        Math.max(0, wakeAt - now()),
      );
    }
  };
  return {
    set(next: Partial<SaveInput>) {
      input = { ...input, ...next };
      check();
    },
    stop() {
      clearTimeout(timer);
      wakeAt = null;
    },
  };
}

export type StatusPillKind =
  | "newer"
  | "readonly"
  | "connecting"
  | "reconnecting"
  | "unsaved"
  | "saving"
  | "saved";

// The one pill over the canvas: my unsaved changes first, then the
// connection, a page saved by a newer scribble (`newer`: reload to edit it),
// «Только просмотр» for viewers, then saving (nothing when all is saved). An
// unauthorized page shows its own screen instead.
export function statusPill(
  status: CollabStatus,
  readOnly: boolean,
  save: SavePill,
  newer = false,
): StatusPillKind | null {
  if (save === "unsaved") return "unsaved";
  if (status === "connecting") return "connecting";
  if (status === "disconnected") return "reconnecting";
  if (status !== "synced") return null;
  if (newer) return "newer";
  return readOnly ? "readonly" : save;
}
