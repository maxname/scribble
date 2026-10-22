import { IconArrowsMove, IconX } from "@tabler/icons-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IconBundleLinks } from "@/components/custom-icons";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/plural";
import type { CanvasEditor, EditorState } from "./editor";
import { constrainOverlay } from "./overlay-placement";

// The hint by a block with crossing links (the design's 6.1): «10 связей из
// Kafka — собрать в пучок?», «Собрать» and ×. The editor says which block's
// hint is on screen and where on every drawn frame, so the pill follows the
// canvas; × closes it for that block, for everyone (it is in the page).
export function BundleHint({
  editor,
  hints,
}: {
  editor: CanvasEditor;
  hints: EditorState["bundleHints"];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<string | null>(null);
  const placeRef = useRef(() => {});
  placeRef.current = () => {
    const at = editor.bundleHintAt();
    setShown(at?.id ?? null);
    const pill = ref.current;
    const host = pill?.offsetParent;
    if (!at || !pill || !(host instanceof HTMLElement)) return;
    const { x, y } = constrainOverlay(
      { x: at.x, y: at.y },
      { width: pill.offsetWidth, height: pill.offsetHeight },
      { width: host.clientWidth, height: host.clientHeight },
    );
    pill.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  };
  useEffect(() => editor.onFrame(() => placeRef.current()), [editor]);
  // Placed again once it is drawn for another block (or the hints changed).
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed when these change
  useLayoutEffect(() => placeRef.current(), [shown, hints]);
  const hint = hints.find((candidate) => candidate.id === shown);
  if (!hint) return null;
  return (
    <div
      ref={ref}
      role="status"
      className="absolute top-0 left-0 z-20 flex h-7 max-w-120 items-center gap-1.75 whitespace-nowrap rounded-full border border-ring bg-card pr-1 pl-2 text-foreground text-xs shadow-control ring-3 ring-ring/14"
    >
      <Icon icon={IconBundleLinks} className="size-3.75 flex-none text-ring" />
      <span className="min-w-0 truncate">
        <b className="font-semibold">
          {hint.links} {plural(hint.links, ["связь", "связи", "связей"])} из {hint.name}
        </b>{" "}
        <span className="text-muted-foreground">— собрать в пучок?</span>
      </span>
      <Button
        size="xs"
        className="ml-0.5 h-5 rounded-[5px] px-1.75 text-[11.5px]"
        onClick={() => editor.gatherAt(hint.id)}
      >
        Собрать
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        className="size-5 rounded-full text-muted-foreground"
        aria-label="Больше не предлагать для этого блока"
        onClick={() => editor.closeBundleHint(hint.id)}
      >
        <Icon icon={IconX} />
      </Button>
    </div>
  );
}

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
