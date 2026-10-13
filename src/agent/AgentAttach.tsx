import { type AgentAttachment, isImageAttachment } from "@shared/schemas";
import { IconAt, IconFileText, IconPhoto, IconX } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import type { StyledNode } from "@/canvas/doc";
import { layerName } from "@/canvas/layers";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const size = (file: AgentAttachment) => {
  if (isImageAttachment(file)) return file.image.data ? "картинка" : "картинка не сохранилась";
  const { length } = file.text;
  return length >= 1000 ? `${Math.round(length / 1000)} тыс. знаков` : `${length} знаков`;
};

export const imageUrl = (file: AgentAttachment) =>
  isImageAttachment(file) && file.image.data
    ? `data:${file.image.mime};base64,${file.image.data}`
    : null;

// An attached file: in the composer (with ×) and in a sent question.
export function AttachmentChip({
  file,
  onRemove,
}: {
  file: AgentAttachment;
  onRemove?: () => void;
}) {
  return (
    <span
      title={`${file.name} · ${size(file)}`}
      className="inline-flex h-6 max-w-full items-center gap-1 rounded-md border bg-card pr-1 pl-1.5 text-xs"
    >
      {imageUrl(file) ? (
        <img
          src={imageUrl(file) as string}
          alt=""
          className="size-4 shrink-0 rounded-[3px] object-cover"
        />
      ) : (
        <Icon
          icon={isImageAttachment(file) ? IconPhoto : IconFileText}
          className="size-3.5 shrink-0 text-muted-foreground"
        />
      )}
      <span className="truncate">{file.name}</span>
      {onRemove ? (
        <button
          type="button"
          aria-label={`Убрать ${file.name}`}
          onClick={onRemove}
          className="flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Icon icon={IconX} className="size-3" />
        </button>
      ) : (
        <span className="shrink-0 pr-0.5 text-muted-foreground">{size(file)}</span>
      )}
    </span>
  );
}

const SHOWN = 40;

// «Упомянуть элемент»: a searchable list of the page's blocks and frames; the
// pick goes into the message as a reference the agent and the chat resolve.
export function MentionButton({
  nodes,
  onPick,
}: {
  nodes: Map<string, StyledNode>;
  onPick(node: StyledNode): void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const items = useMemo(() => {
    const words = query.trim().toLowerCase();
    return [...nodes.values()]
      .filter((node) => node.type !== "line")
      .map((node) => ({ node, name: layerName(node) }))
      .filter(({ name }) => !words || name.toLowerCase().includes(words))
      .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }, [nodes, query]);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Упомянуть элемент"
            title="Упомянуть элемент"
          />
        }
      >
        <Icon icon={IconAt} />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-64 gap-1 p-1">
        <input
          // biome-ignore lint/a11y/noAutofocus: the popover opens to search
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            const first = items[0];
            if (event.key === "Enter" && first) {
              event.preventDefault();
              onPick(first.node);
              setOpen(false);
            }
          }}
          placeholder="Найти элемент…"
          aria-label="Найти элемент"
          className="h-8 rounded-md border border-input bg-card px-2 text-[13px] outline-none focus:border-ring"
        />
        <ul className="max-h-64 overflow-y-auto">
          {items.slice(0, SHOWN).map(({ node, name }) => (
            <li key={node.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(node);
                  setOpen(false);
                }}
                className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none hover:bg-accent focus-visible:bg-accent"
              >
                <span className="truncate">{name}</span>
                {node.type === "frame" && (
                  <span className="ml-auto shrink-0 text-muted-foreground text-xs">фрейм</span>
                )}
              </button>
            </li>
          ))}
          {items.length === 0 && (
            <li className="px-2 py-2 text-[12.5px] text-muted-foreground">Ничего не нашлось</li>
          )}
          {items.length > SHOWN && (
            <li className="px-2 py-1 text-muted-foreground text-xs">
              Ещё {items.length - SHOWN} — уточните поиск
            </li>
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
