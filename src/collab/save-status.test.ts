import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SAVE_IDLE,
  SAVED_FOR,
  SAVING_DELAY,
  type SavePill,
  type SaveStep,
  saveTracker,
  statusPill,
  trackSave,
} from "./save-status";

// Feeds (time, unsynced, online) samples through trackSave, like the hook.
function run(samples: [at: number, unsynced: number, online: boolean][]): SaveStep[] {
  let track = SAVE_IDLE;
  return samples.map(([at, unsynced, online]) => {
    const step = trackSave(track, { unsynced, online }, at);
    track = step.track;
    return step;
  });
}

describe("trackSave", () => {
  it("shows nothing when a change is saved quickly", () => {
    const steps = run([
      [0, 1, true],
      [120, 0, true],
    ]);
    expect(steps.map((step) => step.pill)).toEqual([null, null]);
    // The first sample asks to be woken when «Сохраняется…» would be due.
    expect(steps[0]?.wake).toBe(SAVING_DELAY);
    expect(steps[1]?.wake).toBeNull();
  });

  it("shows «Сохраняется…» after a second, then «Сохранено» for a while", () => {
    const steps = run([
      [0, 1, true],
      [SAVING_DELAY - 1, 2, true],
      [SAVING_DELAY, 2, true],
      [1500, 0, true],
      [1500 + SAVED_FOR - 1, 0, true],
      [1500 + SAVED_FOR, 0, true],
    ]);
    expect(steps.map((step) => step.pill)).toEqual([null, null, "saving", "saved", "saved", null]);
    expect(steps[3]?.wake).toBe(1500 + SAVED_FOR);
    expect(steps[5]?.wake).toBeNull();
  });

  it("says the changes are not saved as soon as the connection is lost", () => {
    const steps = run([
      [0, 1, true],
      [200, 1, false],
      [5000, 1, false],
      // Reconnected: the changes go out, then they are saved.
      [6000, 1, true],
      [6300, 0, true],
    ]);
    expect(steps.map((step) => step.pill)).toEqual([null, "unsaved", "unsaved", "saving", "saved"]);
  });

  it("goes straight back to «Сохраняется…» when editing goes on right after a save", () => {
    const steps = run([
      [0, 1, true],
      [SAVING_DELAY, 1, true],
      [1200, 0, true],
      [1400, 1, true],
    ]);
    expect(steps.map((step) => step.pill)).toEqual([null, "saving", "saved", "saving"]);
  });

  it("does not show «Сохранено» while offline", () => {
    const steps = run([
      [0, 1, true],
      [SAVING_DELAY, 1, true],
      [1200, 0, true],
      [1300, 0, false],
    ]);
    expect(steps.map((step) => step.pill)).toEqual([null, "saving", "saved", null]);
  });
});

describe("saveTracker", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports only pill changes, waking itself for the delays", () => {
    vi.useFakeTimers();
    const pills: SavePill[] = [];
    const tracker = saveTracker(
      (pill) => pills.push(pill),
      () => Date.now(),
    );
    tracker.set({ online: true });
    // A drag: many changes, each acknowledged quickly — nothing to show.
    for (let i = 0; i < 20; i++) {
      tracker.set({ unsynced: 1 });
      vi.advanceTimersByTime(10);
      tracker.set({ unsynced: 0 });
    }
    expect(pills).toEqual([]);

    // A slow save: «Сохраняется…» after a second, «Сохранено», then calm.
    tracker.set({ unsynced: 2 });
    vi.advanceTimersByTime(SAVING_DELAY);
    expect(pills).toEqual(["saving"]);
    tracker.set({ unsynced: 0 });
    expect(pills).toEqual(["saving", "saved"]);
    vi.advanceTimersByTime(SAVED_FOR);
    expect(pills).toEqual(["saving", "saved", null]);

    // The connection drops with a change on the way.
    tracker.set({ unsynced: 1 });
    tracker.set({ online: false });
    expect(pills.at(-1)).toBe("unsaved");
    tracker.stop();
  });
});

describe("statusPill", () => {
  it("keeps the canvas calm when all is saved", () => {
    expect(statusPill("synced", false, null)).toBeNull();
  });

  it("shows saving and saved for an editor", () => {
    expect(statusPill("synced", false, "saving")).toBe("saving");
    expect(statusPill("synced", false, "saved")).toBe("saved");
  });

  it("puts unsaved changes before the reconnecting notice", () => {
    expect(statusPill("disconnected", false, "unsaved")).toBe("unsaved");
    expect(statusPill("connecting", false, "unsaved")).toBe("unsaved");
    expect(statusPill("disconnected", false, null)).toBe("reconnecting");
    expect(statusPill("connecting", false, null)).toBe("connecting");
  });

  it("shows «Только просмотр» to viewers once synced", () => {
    expect(statusPill("synced", true, null)).toBe("readonly");
    expect(statusPill("connecting", true, null)).toBe("connecting");
  });

  it("says to reload a page saved by a newer scribble, to viewers too", () => {
    expect(statusPill("synced", true, null, true)).toBe("newer");
    expect(statusPill("synced", false, null, true)).toBe("newer");
    expect(statusPill("disconnected", true, null, true)).toBe("reconnecting");
    expect(statusPill("disconnected", true, "unsaved", true)).toBe("unsaved");
  });
});
