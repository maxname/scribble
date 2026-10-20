import { IconArrowsSplit2, IconX } from "@tabler/icons-react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/plural";
import type { EditorState } from "./editor";

// The offer is anchored to the source. Dismissing writes the source's flag,
// so it stays dismissed after reopening the page and for collaborators too.
export function BundleSuggestion({
  suggestion,
  onCollect,
  onDismiss,
}: {
  suggestion: NonNullable<EditorState["bundleSuggestion"]>;
  onCollect(sourceId: string): void;
  onDismiss(sourceId: string): void;
}) {
  return (
    <div
      role="status"
      className="pointer-events-auto absolute z-20 flex max-w-72 items-center gap-1 rounded-lg border bg-popover p-1 shadow-md"
      style={{ left: suggestion.x, top: suggestion.y }}
    >
      <Button
        variant="ghost"
        size="sm"
        className="h-auto flex-1 justify-start gap-2 px-2 py-1.5 text-left"
        onClick={() => onCollect(suggestion.sourceId)}
      >
        <Icon icon={IconArrowsSplit2} className="size-4 shrink-0" />
        <span className="min-w-0">
          <span className="block text-xs font-medium">Собрать в пучок</span>
          <span className="block max-w-48 truncate text-[11px] font-normal text-muted-foreground">
            {suggestion.name} · {suggestion.count}{" "}
            {plural(suggestion.count, ["связь", "связи", "связей"])}
          </span>
        </span>
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Больше не предлагать для этого блока"
        onClick={() => onDismiss(suggestion.sourceId)}
      >
        <Icon icon={IconX} className="size-3.5" />
      </Button>
    </div>
  );
}
