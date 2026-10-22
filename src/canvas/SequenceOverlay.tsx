import {
  IconDatabase,
  IconLayoutRows,
  IconPlus,
  IconSearch,
  IconServer,
  IconUser,
} from "@tabler/icons-react";
import { cn } from "cn";
import {
  createContext,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ColorProjectContext } from "./ColorPicker";
import { DiagramIcon } from "./DiagramOverlay";
// Type-only: the editor (and Pixi.js) load lazily in their own chunk.
import type { CanvasEditor, Selection } from "./editor";
import { AssetImage } from "./IconLibrary";
import { TEXT_RENDERING } from "./label-layout";
import { linkKey, participantKey, pickerGroups } from "./participant-links";
import { ShapeMarks } from "./ShapeGlyph";
import {
  MESSAGE_INFO,
  MESSAGE_KINDS,
  type MessageKind,
  PARTICIPANT_INFO,
  type Participant,
  type ParticipantKind,
  SEQ_FIGURE,
  SEQ_HEAD,
  SEQ_HEAD_WIDTH,
  SEQ_TONE_INFO,
  type SeqTone,
} from "./sequence";
import {
  HEAD_CAPTION,
  HEAD_NAME,
  MESSAGE_LABEL,
  type SeqEditState,
  type SeqPlaces,
} from "./sequence-edit";
import { shapeDrawing } from "./shapes";
import { FONT_STACKS } from "./style";

type SequenceInfo = NonNullable<Selection["sequence"]>;

// A block a participant may stand for in the lists: this page's (`page`
// null) or another page's (from the block index).
export interface PickerBlock {
  key: string;
  id: string;
  page: string | null;
  name: string;
  kind: ParticipantKind;
  form: string;
  frame: string | null;
  // Its first icon (its tile in the lists).
  icon?: string;
}

export interface PickerGroups {
  here: PickerBlock[];
  pages: { id: string; name: string; blocks: PickerBlock[] }[];
}

// What the lists show for a diagram: this page's blocks, then the other
// pages' (participant-links.ts `pickerGroups`), all matching `query`; blocks
// a participant stands for already are left out unless `all`.
export function pickerBlocks(
  sequence: {
    settings: SequenceInfo["settings"];
    blocks: readonly SequenceInfo["blocks"][number][];
    elsewhere: SequenceInfo["elsewhere"];
    pageId: string | null;
  } | null,
  query: string,
  all = false,
): PickerGroups {
  if (!sequence) return { here: [], pages: [] };
  const taken = all
    ? new Set<string>()
    : new Set(
        sequence.settings.participants.flatMap((p) => participantKey(p, sequence.pageId) ?? []),
      );
  const index = { loaded: true, pages: sequence.elsewhere, get: () => null };
  const groups = pickerGroups(sequence.blocks, index, query, taken);
  return {
    here: groups.here.map((block) => ({ ...block, key: linkKey(null, block.id), page: null })),
    pages: groups.pages.map((page) => ({
      id: page.id,
      name: page.name,
      blocks: page.blocks.map((block) => ({
        key: linkKey(page.id, block.id),
        id: block.id,
        page: page.id,
        name: block.name,
        kind: block.kind,
        form: block.form,
        frame: block.frame,
        ...(block.icons[0] && { icon: block.icons[0] }),
      })),
    })),
  };
}

const countOf = (groups: PickerGroups) =>
  groups.here.length + groups.pages.reduce((sum, page) => sum + page.blocks.length, 0);

// The kinds a new participant is picked from in the «+» popover, as tiles
// (an icon over a short word).
const NEW_KINDS: readonly ParticipantKind[] = ["actor", "service", "database", "queue"];
const NEW_KIND_TILE: Record<
  ParticipantKind,
  { name: string; icon: Parameters<typeof Icon>[0]["icon"] }
> = {
  actor: { name: "Актор", icon: IconUser },
  service: { name: "Сервис", icon: IconServer },
  database: { name: "База", icon: IconDatabase },
  queue: { name: "Очередь", icon: IconLayoutRows },
  external: { name: "Внешняя", icon: IconServer },
};

// The project whose icons the block tiles show (the page's; the panel reads
// the project from ColorProjectContext).
export const SeqProjectContext = createContext<string | null>(null);

// Each kind's tone for its badge (a block's initials) in the lists.
const KIND_TONE: Record<ParticipantKind, SeqTone> = {
  actor: "orange",
  service: "blue",
  database: "green",
  queue: "yellow",
  external: "violet",
};

// Over the sequence being edited (the design's 2.1–2.5), following the
// canvas after every frame: the empty diagram's first place and its card,
// the «+» popover of a gap between heads, the popover by a pulled message,
// the words typed in place and the head being dragged.
export function SequenceOverlay({
  editor,
  edit,
  sequence,
  projectId,
  textOpen,
  onOpenText,
}: {
  editor: CanvasEditor;
  edit: SeqEditState;
  sequence: SequenceInfo | null;
  // The page's project (the blocks' icons in the lists).
  projectId: string;
  // The scenario's text is open beside the diagram (the card gives way).
  textOpen: boolean;
  // «или вставить текст Mermaid»: opens that text.
  onOpenText(): void;
}) {
  return (
    <SeqProjectContext.Provider value={projectId}>
      {edit.empty && !edit.insert && (
        <EmptySequence
          editor={editor}
          sequence={sequence}
          card={!textOpen}
          onOpenText={onOpenText}
        />
      )}
      {edit.insert && (
        <ParticipantPicker
          key={edit.insert.index}
          editor={editor}
          sequence={sequence}
          count={sequence?.settings.participants.length ?? 0}
        />
      )}
      {edit.draft && <MessageDraftPopover editor={editor} initial={edit.draft.kind} />}
      {edit.label && (
        <LabelField
          key={`${edit.label.kind}:${edit.label.id}`}
          editor={editor}
          kind={edit.label.kind}
          initial={edit.label.text}
        />
      )}
      {edit.drag && <HeadGhost editor={editor} participant={edit.drag.participant} />}
    </SeqProjectContext.Provider>
  );
}

// Calls `place` with where the overlays go after every render (what shows
// may have changed: words typed, a card shown) and every frame drawn.
function usePlaces(editor: CanvasEditor, place: (places: SeqPlaces) => void): void {
  const latest = useRef(place);
  latest.current = place;
  const run = () => {
    const places = editor.seqPlaces();
    if (places) latest.current(places);
  };
  useLayoutEffect(run);
  useLayoutEffect(
    () =>
      editor.onFrame(() => {
        const places = editor.seqPlaces();
        if (places) latest.current(places);
      }),
    [editor],
  );
}

const px = (n: number) => `${Math.round(n)}px`;

// A press in a popover leaves the focus in its field (its rows and buttons
// still get their clicks), so it does not close by losing it.
const keepFocus = (event: MouseEvent<HTMLElement>) => {
  if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
};

// --- an empty diagram (2.1) ---

// The first participant's place — a dashed head «Участник» (a click adds
// one) on a dashed lifeline — and the card: «+ Участник» (P), «Взять блоки
// со схемы», or Mermaid text (`card`: shown; not while that text is open).
function EmptySequence({
  editor,
  sequence,
  card: showCard,
  onOpenText,
}: {
  editor: CanvasEditor;
  sequence: SequenceInfo | null;
  card: boolean;
  onOpenText(): void;
}) {
  const head = useRef<HTMLButtonElement>(null);
  const lifeline = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  usePlaces(editor, ({ empty }) => {
    if (!empty || !head.current || !lifeline.current) return;
    Object.assign(head.current.style, {
      left: px(empty.head.x),
      top: px(empty.head.y),
      width: px(empty.head.width),
      height: px(empty.head.height),
    });
    Object.assign(lifeline.current.style, {
      left: px(empty.lifeline.x - 0.75),
      top: px(empty.lifeline.top),
      height: px(Math.max(0, empty.lifeline.bottom - empty.lifeline.top)),
    });
    if (!card.current) return;
    // Prefer the room to the right of the first participant. The card is
    // screen-sized, while the diagram can be fitted or panned: keep every
    // action inside the canvas even when that room is narrower than 380 px.
    const area = empty.card;
    const host = card.current.offsetParent;
    if (!(host instanceof HTMLElement)) return;
    card.current.style.width = px(
      Math.min(380, Math.max(260, host.clientWidth - area.x - 12), host.clientWidth - 24),
    );
    const width = card.current.offsetWidth;
    const height = card.current.offsetHeight;
    const left = Math.max(
      12,
      Math.min(host.clientWidth - width - 12, area.x + Math.max(0, (area.width - width) / 2)),
    );
    const top = Math.max(
      56,
      Math.min(host.clientHeight - height - 76, area.y + Math.max(8, (area.height - height) / 2)),
    );
    card.current.style.transform = `translate(${px(left)}, ${px(top)})`;
  });
  return (
    <>
      <div
        ref={lifeline}
        aria-hidden
        className="pointer-events-none absolute z-10 w-0 border-ring border-l-[1.5px] border-dashed opacity-45"
      />
      <button
        ref={head}
        type="button"
        title="Добавить участника · P"
        onClick={() => editor.addParticipant()}
        className="absolute z-10 flex flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border-[1.5px] border-ring border-dashed bg-transparent font-medium text-[11.5px] text-ring outline-none hover:bg-ring/6 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Icon icon={IconPlus} className="size-4 flex-none" />
        <span className="truncate px-1">Участник</span>
      </button>
      {showCard && (
        <section
          ref={card}
          aria-label="Пустая последовательность"
          className="absolute top-0 left-0 z-10 flex w-[380px] flex-col gap-3 rounded-[14px] border bg-card px-6 py-5.5 text-card-foreground shadow-panel"
        >
          <span
            aria-hidden
            className="flex size-9 items-center justify-center rounded-[9px] bg-primary-soft text-primary-soft-foreground"
          >
            <DiagramIcon kind="sequence" size={18} />
          </span>
          <h3 className="font-semibold text-base">Пустая последовательность</h3>
          <p className="m-0 text-[12.5px] text-muted-foreground leading-normal">
            Начните с участников — новых или блоков со схемы. Потом тяните сообщения от одной линии
            жизни к другой.
          </p>
          <div className="mt-1 flex flex-wrap gap-2">
            <Button onClick={() => editor.addParticipant()}>
              <Icon icon={IconPlus} data-icon="inline-start" />
              Участник
              <span className="ml-0.5 font-mono text-[10.5px] opacity-75">P</span>
            </Button>
            <BlocksPicker editor={editor} sequence={sequence} />
          </div>
          <button
            type="button"
            onClick={onOpenText}
            className="self-start rounded-sm text-[12px] text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            или вставить текст Mermaid · Ctrl V
          </button>
        </section>
      )}
    </>
  );
}

// «Взять блоки со схемы»: this page's blocks, then the other pages', searched
// and ticked, then «Добавить» — participants standing for them, this page's
// left to right, then the others in the order ticked.
function BlocksPicker({
  editor,
  sequence,
}: {
  editor: CanvasEditor;
  sequence: SequenceInfo | null;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<readonly PickerBlock[]>([]);
  const found = pickerBlocks(sequence, query);
  const none = countOf(pickerBlocks(sequence, "")) === 0;
  const add = () => {
    editor.addSeqBlocks(
      picked.flatMap((block) => (block.page ? [] : [block.id])),
      picked.flatMap((block) => (block.page ? [{ page: block.page, id: block.id }] : [])),
    );
    setOpen(false);
  };
  const row = (block: PickerBlock) => {
    const id = `seq-block-${block.key}`;
    return (
      <li key={block.key} className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-muted">
        <Checkbox
          id={id}
          aria-label={block.name}
          checked={picked.some((other) => other.key === block.key)}
          onCheckedChange={(on) =>
            setPicked((list) =>
              on ? [...list, block] : list.filter((other) => other.key !== block.key),
            )
          }
        />
        <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
          <BlockBadge block={block} />
          <BlockWords block={block} />
        </label>
      </li>
    );
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setQuery("");
          setPicked([]);
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            disabled={none}
            title={none ? "В проекте нет блоков" : undefined}
          >
            Взять блоки со схемы
          </Button>
        }
      />
      <PopoverContent align="start" className="w-80 gap-2 p-2">
        <SearchField
          label="Найти блок"
          placeholder="Блок или страница"
          value={query}
          onChange={setQuery}
          onKeyDown={(event) => {
            if (event.key === "Enter" && picked.length > 0) {
              event.preventDefault();
              add();
            }
          }}
        />
        <div className="-mx-1 flex max-h-72 flex-col overflow-y-auto">
          <GroupedBlocks groups={found} label="Блоки со схемы" row={row} />
        </div>
        <Button className="w-full" disabled={picked.length === 0} onClick={add}>
          Добавить{picked.length > 0 ? ` · ${picked.length}` : ""}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

// The lists' groups: this page's blocks («Эта страница» when other pages
// list some too), then «Другие страницы», each page under its name; «Ничего
// не нашлось» when empty. `row` draws a block as an <li>.
export function GroupedBlocks({
  groups,
  label,
  row,
}: {
  groups: PickerGroups;
  label: string;
  row(block: PickerBlock): ReactNode;
}) {
  const list = (name: string, blocks: readonly PickerBlock[]) => (
    <ul aria-label={name} className="m-0 flex list-none flex-col p-0">
      {blocks.map(row)}
    </ul>
  );
  if (countOf(groups) === 0) {
    return <p className="m-0 px-2.5 py-2 text-muted-foreground text-xs">Ничего не нашлось</p>;
  }
  return (
    <>
      {groups.here.length > 0 &&
        (groups.pages.length > 0 ? (
          <section className="flex flex-col pb-1">
            <ListTitle>Эта страница</ListTitle>
            {list(label, groups.here)}
          </section>
        ) : (
          list(label, groups.here)
        ))}
      {groups.pages.length > 0 && (
        <section aria-label="Другие страницы" className="flex flex-col">
          <ListTitle>Другие страницы</ListTitle>
          {groups.pages.map((page) => (
            <section key={page.id} className="flex flex-col pb-1">
              <span
                className="truncate px-1.5 pt-1 font-medium text-[12px] text-foreground"
                title={page.name}
              >
                {page.name}
              </span>
              {list(`Блоки страницы «${page.name}»`, page.blocks)}
            </section>
          ))}
        </section>
      )}
    </>
  );
}

// --- a new participant between heads (2.2) ---

// Blocks the «+» popover lists at most: this page's first, then the other
// pages' (trimmed in that order).
const PICKER_ROWS = 8;

// The groups cut to `limit` blocks, this page's first.
function firstBlocks(groups: PickerGroups, limit: number): PickerGroups {
  let left = limit;
  const take = (blocks: readonly PickerBlock[]) => {
    const kept = blocks.slice(0, Math.max(0, left));
    left -= kept.length;
    return kept;
  };
  const here = take(groups.here);
  const pages = groups.pages.flatMap((page) => {
    const blocks = take(page.blocks);
    return blocks.length > 0 ? [{ ...page, blocks }] : [];
  });
  return { here, pages };
}

// The «+» popover (260 px): the blocks matching what is typed — this page's,
// then «Другие страницы» by page —, then a new participant of that name by
// kind. ↑↓ choose, Enter takes it, Esc or a click elsewhere closes.
function ParticipantPicker({
  editor,
  sequence,
  count,
}: {
  editor: CanvasEditor;
  sequence: SequenceInfo | null;
  count: number;
}) {
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const groups = firstBlocks(pickerBlocks(sequence, query), PICKER_ROWS);
  const found = [...groups.here, ...groups.pages.flatMap((page) => page.blocks)];
  // Rows: the blocks found, then the kinds of a new one; a typed name that
  // fits a block picks it first, else a new service.
  const rows = [...found.map((block) => ({ block })), ...NEW_KINDS.map((kind) => ({ kind }))];
  const first = query.trim() && found.length > 0 ? 0 : found.length + NEW_KINDS.indexOf("service");
  const [active, setActive] = useState(first);
  useEffect(() => setActive(first), [first]);
  usePlaces(editor, ({ insert }) => {
    const el = panel.current;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!insert || !el || !parent) return;
    // Under the gap's line (its foot at `insert`), kept inside the canvas.
    const left = Math.min(
      Math.max(8, insert.x - el.offsetWidth / 2),
      parent.clientWidth - el.offsetWidth - 8,
    );
    const below = insert.y + 10;
    const top =
      below + el.offsetHeight > parent.clientHeight - 8
        ? Math.max(8, insert.y - 10 - el.offsetHeight)
        : below;
    el.style.transform = `translate(${px(left)}, ${px(top)})`;
  });
  const choose = (row: (typeof rows)[number] | undefined) => {
    if (!row) return;
    editor.insertSeqParticipant(
      "block" in row
        ? { block: row.block.id, ...(row.block.page && { page: row.block.page }) }
        : { name: query, kind: row.kind },
    );
  };
  const name = query.trim();
  const row = (block: PickerBlock) => {
    const i = found.indexOf(block);
    return (
      <li key={block.key} className="flex">
        <button
          type="button"
          aria-pressed={i === active}
          onMouseEnter={() => setActive(i)}
          onClick={() => choose(rows[i])}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left outline-none aria-pressed:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <BlockBadge block={block} />
          <BlockWords block={block} />
        </button>
      </li>
    );
  };
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Новый участник"
      // The search keeps the focus (a click on a row still picks it).
      onMouseDown={keepFocus}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          editor.closeSeqInsert();
        }
      }}
      className="absolute top-0 left-0 z-20 flex w-[260px] flex-col gap-1.5 rounded-xl border bg-popover p-1.5 text-popover-foreground text-sm shadow-float"
    >
      <SearchField
        label="Найти блок или назвать участника"
        placeholder="Блок или имя"
        value={query}
        autoFocus
        noIcon
        onChange={setQuery}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive((i) => (i + step + rows.length) % rows.length);
          } else if (event.key === "Enter") {
            event.preventDefault();
            choose(rows[active]);
          } else if (event.key === "Escape") {
            event.preventDefault();
            editor.closeSeqInsert();
          }
        }}
      />
      {found.length > 0 && (
        <div className="flex flex-col">
          {groups.pages.length === 0 && <ListTitle>Блоки со схемы</ListTitle>}
          <div className="-mx-1 flex max-h-64 flex-col overflow-y-auto">
            <GroupedBlocks groups={groups} label="Блоки со схемы" row={row} />
          </div>
        </div>
      )}
      <div className="flex flex-col">
        <ListTitle>
          {name ? (
            <span className="truncate" title={name}>
              Новый участник «{name}»
            </span>
          ) : (
            `Новый участник ${count + 1}`
          )}
        </ListTitle>
        <div className="grid grid-cols-4 gap-1">
          {NEW_KINDS.map((kind, j) => {
            const i = found.length + j;
            const tile = NEW_KIND_TILE[kind];
            return (
              <button
                key={kind}
                type="button"
                title={PARTICIPANT_INFO[kind].name}
                aria-label={tile.name}
                aria-pressed={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(rows[i])}
                className="flex h-13.5 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border text-[11px] outline-none hover:bg-muted aria-pressed:border-ring aria-pressed:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <Icon icon={tile.icon} className="size-4 flex-none" />
                <span className="max-w-full truncate px-0.5">{tile.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// --- a pulled message (2.4) ---

// By the pulled message's arrow (250 px): its words (mono, empty, focused)
// and its type; Enter writes it, Esc drops it, a click elsewhere keeps it.
function MessageDraftPopover({ editor, initial }: { editor: CanvasEditor; initial: MessageKind }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<MessageKind>(initial);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  usePlaces(editor, ({ draft }) => {
    const el = panel.current;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!draft || !el || !parent) return;
    // Over the arrow, its right edge 40 px past the arrow's head (the
    // design's 2.4); under it when there is no room above.
    const left = Math.min(
      Math.max(8, draft.x + 40 - el.offsetWidth),
      parent.clientWidth - el.offsetWidth - 8,
    );
    const above = draft.y - 20 - el.offsetHeight;
    const top =
      above < 8 ? Math.min(draft.y + 14, parent.clientHeight - el.offsetHeight - 8) : above;
    el.style.transform = `translate(${px(left)}, ${px(top)})`;
  });
  const finish = (write: boolean) => {
    if (done.current) return;
    done.current = true;
    if (write) editor.commitSeqDraft(text, kind);
    else editor.cancelSeqDraft();
  };
  const pick = (next: MessageKind) => {
    setKind(next);
    editor.typeSeqDraft(text, next);
    input.current?.focus({ preventScroll: true });
  };
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Новое сообщение"
      // The words keep the focus (a click on a type still picks it).
      onMouseDown={keepFocus}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) finish(true);
      }}
      className="absolute top-0 left-0 z-20 flex w-[250px] flex-col gap-2 rounded-xl border bg-popover p-2 text-popover-foreground shadow-float"
    >
      <input
        ref={input}
        aria-label="Подпись сообщения"
        placeholder="подпись"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          editor.typeSeqDraft(event.target.value, kind);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") {
            event.preventDefault();
            finish(true);
          } else if (event.key === "Escape") {
            event.preventDefault();
            finish(false);
          }
        }}
        className="h-8 rounded-lg border border-ring bg-background px-2 font-mono text-[12.5px] outline-none ring-3 ring-ring/18 placeholder:text-muted-foreground"
      />
      <div
        role="radiogroup"
        aria-label="Тип сообщения"
        className="flex h-8 gap-0.5 rounded-lg bg-muted p-0.75"
      >
        {MESSAGE_KINDS.map((option) => (
          // biome-ignore lint/a11y/useSemanticElements: a segmented control
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={kind === option}
            title={MESSAGE_INFO[option].hint}
            onClick={() => pick(option)}
            className="min-w-0 flex-1 basis-0 rounded-md text-[12.5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-checked:bg-card aria-checked:font-medium aria-checked:text-foreground aria-checked:shadow-control"
          >
            {MESSAGE_INFO[option].name}
          </button>
        ))}
      </div>
      <span className="text-[11px] text-muted-foreground">Enter — готово · Esc — отмена</span>
    </div>
  );
}

// --- words typed in place (2.5) ---

let measuring: CanvasRenderingContext2D | null = null;

function wordsWidth(text: string, font: string): number {
  if (!measuring) {
    measuring = document.createElement("canvas").getContext("2d");
    if (!measuring) return 0;
    measuring.textRendering = TEXT_RENDERING;
  }
  measuring.font = font;
  return measuring.measureText(text).width;
}

// A message's words (mono) or a participant's name, typed where the canvas
// shows them, at their size, on the sheet's white paper ringed with a halo —
// in both themes, as the diagram keeps its print colours (the design's
// 5.10); Enter or a click elsewhere keeps them, Esc drops the change.
function LabelField({
  editor,
  kind,
  initial,
}: {
  editor: CanvasEditor;
  kind: "message" | "participant";
  initial: string;
}) {
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const mono = kind === "message";
  const size = mono ? MESSAGE_LABEL.size : HEAD_NAME.size;
  const font = `${mono ? 500 : 600} ${size}px ${mono ? FONT_STACKS.mono : FONT_STACKS.sans}`;
  const width = Math.max(60, Math.ceil(wordsWidth(text || " ", font)) + 20);
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.select();
  }, []);
  const place = (label: SeqPlaces["label"]) => {
    const el = ref.current;
    if (!label || !el) return;
    const left =
      label.align === "left"
        ? label.x - 4 * label.zoom
        : label.x - (el.offsetWidth * label.zoom) / 2;
    el.style.transform = `translate(${px(left)}, ${px(label.y - (el.offsetHeight * label.zoom) / 2)}) scale(${label.zoom})`;
  };
  usePlaces(editor, ({ label }) => place(label));
  const finish = (value: string | null) => {
    if (done.current) return;
    done.current = true;
    editor.finishSeqLabel(value);
  };
  return (
    <input
      ref={ref}
      aria-label={mono ? "Подпись сообщения" : "Имя участника"}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        editor.typeSeqLabel(event.target.value);
      }}
      onBlur={() => finish(text)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          finish(text);
        } else if (event.key === "Escape") {
          event.preventDefault();
          finish(null);
        }
      }}
      className={cn(
        "absolute top-0 left-0 z-20 h-7.5 origin-top-left rounded-md border-(--document-ring) border-[1.5px] px-2 text-document-foreground outline-none ring-(--document-ring)/18 ring-3 [color-scheme:light]",
        mono ? "font-mono font-medium" : "text-center font-semibold",
      )}
      // The sheet's paper (a print colour, as the diagram's own).
      style={{ width, fontSize: size, textRendering: TEXT_RENDERING, background: "#ffffff" }}
    />
  );
}

// --- a head dragged elsewhere (2.3) ---

// The dragged head follows the pointer: a white card ringed in violet,
// slightly turned, lifted.
function HeadGhost({ editor, participant }: { editor: CanvasEditor; participant: Participant }) {
  const ref = useRef<HTMLDivElement>(null);
  usePlaces(editor, ({ drag }) => {
    const el = ref.current;
    if (!drag || !el) return;
    const scale = drag.width / SEQ_HEAD_WIDTH;
    el.style.transform = `translate(${px(drag.x)}, ${px(drag.y)}) rotate(-3deg) scale(${scale})`;
  });
  const caption = participant.caption ?? PARTICIPANT_INFO[participant.kind].caption;
  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute top-0 left-0 z-20 flex origin-top-left flex-col items-center rounded-[10px] border-(--document-ring) border-2 text-document-foreground shadow-float"
      // The sheet's paper (a print colour, as the diagram's own).
      style={{ width: SEQ_HEAD_WIDTH, height: SEQ_HEAD - 8, background: "#ffffff" }}
    >
      <div style={{ marginTop: HEAD_NAME.top - 6 - SEQ_FIGURE.height }}>
        <ParticipantFigure
          kind={participant.kind}
          tone={participant.tone}
          width={SEQ_FIGURE.width}
          height={SEQ_FIGURE.height}
        />
      </div>
      <span
        className="mt-1.5 max-w-full truncate px-1 font-semibold leading-tight"
        style={{ fontSize: HEAD_NAME.size }}
      >
        {participant.name}
      </span>
      {caption && (
        <span
          className="max-w-full truncate px-1 font-mono text-document-muted-foreground"
          style={{ fontSize: HEAD_CAPTION.size }}
        >
          {caption}
        </span>
      )}
    </div>
  );
}

// --- small parts ---

// A participant's figure (the library shape of its kind) in its tone.
export function ParticipantFigure({
  kind,
  tone,
  width,
  height,
}: {
  kind: ParticipantKind;
  tone: SeqTone;
  width: number;
  height: number;
}) {
  const colors = SEQ_TONE_INFO[tone];
  const drawing = shapeDrawing(PARTICIPANT_INFO[kind].shape, {
    x: 1,
    y: 1,
    width: width - 2,
    height: height - 2,
  });
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
      style={{ display: "block", flex: "none", overflow: "visible" }}
    >
      <ShapeMarks
        drawing={drawing}
        fill={Number.parseInt(colors.fill.slice(1), 16)}
        border={Number.parseInt(colors.border.slice(1), 16)}
        strokeWidth={width < 40 ? 1 : 1.5}
        shadow={width >= 40}
      />
    </svg>
  );
}

// A block's tile in the lists and the panel (the design's 2.2, 2.6): its
// first icon from the project's library, else its initials in white on its
// kind's tone.
export function BlockBadge({ block }: { block: Pick<PickerBlock, "name" | "kind" | "icon"> }) {
  const page = useContext(SeqProjectContext);
  const panel = useContext(ColorProjectContext);
  const project = page ?? panel?.projectId;
  if (block.icon && project) {
    return (
      <span aria-hidden className="flex size-6 flex-none overflow-hidden rounded-[7px]">
        <AssetImage projectId={project} assetId={block.icon} className="size-6" />
      </span>
    );
  }
  const tone = SEQ_TONE_INFO[KIND_TONE[block.kind]];
  return (
    <span
      aria-hidden
      className="flex size-6 flex-none items-center justify-center rounded-[7px] font-bold text-[9px] text-white"
      // The kind's tone: the diagram's own print colour.
      style={{ background: tone.number }}
    >
      {initials(block.name)}
    </span>
  );
}

// Its name, and «сервис · «Frame»» under it.
export function BlockWords({ block }: { block: Pick<PickerBlock, "name" | "kind" | "frame"> }) {
  const where = block.frame ? `«${block.frame}»` : "на странице";
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate font-medium text-[12.5px] leading-4" title={block.name}>
        {block.name}
      </span>
      <span className="truncate text-[11px] text-muted-foreground leading-3.5">
        {PARTICIPANT_INFO[block.kind].name.toLowerCase()} · {where}
      </span>
    </span>
  );
}

function initials(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const letters =
    words.length > 1
      ? `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`
      : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase() || "·";
}

export function ListTitle({ children }: { children: ReactNode }) {
  return (
    <span className="flex min-w-0 px-0.5 pb-1 font-medium text-[11px] text-muted-foreground">
      {children}
    </span>
  );
}

export function SearchField({
  label,
  placeholder,
  value,
  autoFocus,
  noIcon,
  onChange,
  onKeyDown,
}: {
  label: string;
  placeholder: string;
  value: string;
  autoFocus?: boolean;
  // Without the magnifier (the «+» popover, the design's 2.2).
  noIcon?: boolean;
  onChange(value: string): void;
  onKeyDown?(event: KeyboardEvent<HTMLInputElement>): void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus({ preventScroll: true });
  }, [autoFocus]);
  return (
    <label className="flex h-8 flex-none items-center gap-2 rounded-lg border border-input bg-background pr-2 pl-2.5 inset-shadow-field focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/18">
      {!noIcon && <Icon icon={IconSearch} className="size-3.5 flex-none text-muted-foreground" />}
      <input
        ref={ref}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation();
          onKeyDown?.(event);
        }}
        className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
      />
    </label>
  );
}
