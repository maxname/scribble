import { IconArrowsMove } from "@tabler/icons-react";
import { useEffect, useRef } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import type { CanvasEditor } from "./editor";

// The grip over a selected bundle's fork (6.3): dragged, the trunk follows on
// the grid; arrow keys move it a grid step. Placed on every drawn frame.
export function BundleGrip({ editor }: { editor: CanvasEditor }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const place = () => {
      const at = editor.bundleGripAt();
      const grip = ref.current;
      if (!grip) return;
      grip.style.visibility = at ? "visible" : "hidden";
      if (at) {
        grip.style.transform = `translate(${Math.round(at.x - grip.offsetWidth / 2)}px, ${Math.round(at.y - grip.offsetHeight / 2)}px)`;
      }
    };
    place();
    return editor.onFrame(place);
  }, [editor]);
  const keys: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  return (
    <Button
      ref={ref}
      variant="outline"
      size="icon-sm"
      aria-label="Переместить ствол пучка"
      title="Переместить ствол пучка · тяните или двигайте стрелками"
      // Colours only: a transition on transform would slide it in from the
      // corner when it appears and trail the canvas when it moves.
      className="absolute top-0 left-0 z-10 cursor-move touch-none border-primary text-primary shadow-control transition-colors"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        editor.grabTrunk(event.nativeEvent);
      }}
      onKeyDown={(event) => {
        const by = keys[event.key];
        if (!by) return;
        event.preventDefault();
        event.stopPropagation();
        editor.nudgeTrunk(by[0], by[1]);
      }}
    >
      <Icon icon={IconArrowsMove} />
    </Button>
  );
}
