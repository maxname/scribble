import { IconChevronRight, IconFrame, IconPencil } from "@tabler/icons-react";
import { useEffect, useRef } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { initials } from "@/shell/UserMenu";
import { DIAGRAM_INFO, type DiagramKind } from "./diagram";
import type { DiagramPeer } from "./diagram-presence";
// Type-only: the editor (and Pixi.js) load lazily in their own chunk.
import type { CanvasEditor } from "./editor";
import { constrainOverlay } from "./overlay-placement";

// A diagram kind's icon (stroked in the current colour).
export function DiagramIcon({ kind, size = 14 }: { kind: DiagramKind; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="flex-none"
    >
      <path d={DIAGRAM_INFO[kind].icon} />
    </svg>
  );
}

// «Редактировать» centred over the selected diagram (the design's 1.7): it
// follows the canvas and keeps out of the way while something is dragged.
export function DiagramEditButton({ editor }: { editor: CanvasEditor }) {
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const place = () => {
      const box = editor.selectionScreenBox();
      const bar = barRef.current;
      const host = bar?.offsetParent;
      if (!box || !bar || !(host instanceof HTMLElement)) return;
      const { x, y } = constrainOverlay(
        { x: box.x + box.width / 2 - bar.offsetWidth / 2, y: box.y - bar.offsetHeight - 12 },
        { width: bar.offsetWidth, height: bar.offsetHeight },
        { width: host.clientWidth, height: host.clientHeight },
      );
      bar.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      bar.style.visibility = editor.busy ? "hidden" : "visible";
    };
    place();
    return editor.onFrame(place);
  }, [editor]);
  return (
    <div
      ref={barRef}
      className="absolute top-0 left-0 z-10 flex rounded-[10px] border bg-card p-0.75 shadow-toolbar"
    >
      <button
        type="button"
        className="flex h-7 items-center gap-1.5 rounded-md px-2 font-medium text-[12.5px] text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
        onClick={() => editor.enterDiagram()}
      >
        <Icon icon={IconPencil} className="size-3.75 text-primary" />
        Редактировать
        <span className="rounded-sm bg-muted px-1 font-mono text-[10.5px] text-muted-foreground">
          двойной клик · Enter
        </span>
      </button>
    </div>
  );
}

// «Редактировать · Enter» in the panel of a diagram selected as an object.
export function DiagramEditAction({ disabled, onEdit }: { disabled: boolean; onEdit(): void }) {
  return (
    <div className="border-sidebar-border border-t p-3">
      <Button className="w-full justify-start" disabled={disabled} onClick={onEdit}>
        <Icon icon={IconPencil} data-icon="inline-start" />
        <span className="flex-1 text-left">Редактировать</span>
        <span className="font-mono text-[11px] opacity-75">Enter</span>
      </Button>
    </div>
  );
}

// The breadcrumbs of the diagram being edited, at the canvas' top-left:
// «Оплата заказа › Последовательность · Esc — выйти» (the kind alone for a
// diagram on the page). A click leaves the diagram.
export function DiagramCrumbs({
  kind,
  frame,
  peers = [],
  onExit,
}: {
  kind: DiagramKind;
  frame: string | null;
  peers?: readonly DiagramPeer[];
  onExit(): void;
}) {
  return (
    <button
      type="button"
      title="Выйти из диаграммы"
      onClick={onExit}
      className="absolute top-3 left-4 z-10 flex h-7 max-w-[calc(100%-32px)] items-center gap-1.5 rounded-lg border bg-card px-2 text-[12.5px] shadow-panel outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {frame !== null && (
        <>
          <Icon icon={IconFrame} className="size-3.5 flex-none text-muted-foreground" />
          <span className="min-w-0 truncate text-muted-foreground" title={frame}>
            {frame}
          </span>
          <Icon icon={IconChevronRight} className="size-3 flex-none text-muted-foreground" />
        </>
      )}
      <span className="flex-none text-ring">
        <DiagramIcon kind={kind} />
      </span>
      <span className="flex-none font-semibold text-foreground">{DIAGRAM_INFO[kind].name}</span>
      {peers.length > 0 && (
        <span
          className="ml-1 flex shrink-0 items-center -space-x-1"
          title={`Правят эту диаграмму: ${peers.map((peer) => peer.name).join(", ")}`}
        >
          {peers.slice(0, 3).map((peer) => (
            <span
              key={peer.id}
              role="img"
              aria-label={`${peer.name} правит диаграмму`}
              className="flex size-5 items-center justify-center rounded-full border-2 border-card text-[9px] font-semibold text-white"
              style={{ background: peer.color }}
            >
              {initials(peer.name)}
            </span>
          ))}
          {peers.length > 3 && (
            <span className="flex size-5 items-center justify-center rounded-full border-2 border-card bg-muted text-[9px]">
              +{peers.length - 3}
            </span>
          )}
        </span>
      )}
      <span className="ml-1 flex-none rounded-sm bg-muted px-1 font-mono text-[10.5px] text-muted-foreground">
        Esc — выйти
      </span>
    </button>
  );
}
