import { type PointerEvent as ReactPointerEvent, useCallback } from "react";
import { AGENT_WINDOW, type AgentWindow, useOutline } from "@/project/outline-store";

// Space kept under the window for the canvas toolbar, and the window's
// smallest height.
export const WINDOW_BOTTOM = 72;
const MIN_HEIGHT = 320;

// Keeps a dragged or resized window inside the canvas area, narrower than its
// usual minimum when the canvas is (it widens back as the canvas does).
export function clampWindow(
  box: Pick<AgentWindow, "width" | "right" | "top">,
  area: { width: number; height: number },
) {
  const width = Math.max(
    0,
    Math.min(Math.max(box.width, AGENT_WINDOW.min), AGENT_WINDOW.max, area.width - 16),
  );
  const right = Math.min(Math.max(box.right, 0), Math.max(0, area.width - width));
  const top = Math.min(Math.max(box.top, 0), Math.max(0, area.height - WINDOW_BOTTOM - MIN_HEIGHT));
  return { width, right, top };
}

// Pointer handlers for the window's header (moves it) and left edge
// (changes its width); the result is remembered (outline-store).
export function useWindowBox(area: () => HTMLElement | null) {
  const setAgent = useOutline((state) => state.setAgent);
  const start = useCallback(
    (event: ReactPointerEvent<HTMLElement>, mode: "move" | "resize") => {
      if (event.button !== 0) return;
      // Buttons in the header keep their clicks.
      if (mode === "move" && (event.target as HTMLElement).closest("button")) return;
      const parent = area();
      if (!parent) return;
      event.preventDefault();
      const from = { x: event.clientX, y: event.clientY };
      const box = { ...useOutline.getState().agent };
      const bounds = () => parent.getBoundingClientRect();
      const move = (e: PointerEvent) => {
        const dx = e.clientX - from.x;
        const dy = e.clientY - from.y;
        const next =
          mode === "move"
            ? { ...box, right: box.right - dx, top: box.top + dy }
            : { ...box, width: box.width - dx };
        setAgent(clampWindow(next, bounds()));
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    },
    [area, setAgent],
  );
  return {
    onMoveStart: (event: ReactPointerEvent<HTMLElement>) => start(event, "move"),
    onResizeStart: (event: ReactPointerEvent<HTMLElement>) => start(event, "resize"),
  };
}
