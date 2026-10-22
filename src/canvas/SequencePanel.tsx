import {
  IconArrowUpRight,
  IconExternalLink,
  IconPlus,
  IconSelector,
  IconSquareRoundedPlus,
  IconTrash,
  IconUnlink,
} from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { IconCodeChevrons } from "@/components/custom-icons";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { plural } from "@/lib/plural";
import { DIAGRAM_INFO } from "./diagram";
import type { ElsewherePage } from "./participant-links";
import {
  BlockBadge,
  BlockWords,
  GroupedBlocks,
  ParticipantFigure,
  type PickerBlock,
  pickerBlocks,
  SearchField,
} from "./SequenceOverlay";
import { ChoiceSelect, FieldLabel, Section, Segmented, SwitchRow, TextField } from "./StylePanel";
import {
  FRAGMENT_INFO,
  FRAGMENT_OPS,
  type FragmentOp,
  MESSAGE_INFO,
  MESSAGE_KINDS,
  type MessageKind,
  messageNumber,
  PARTICIPANT_INFO,
  PARTICIPANT_KINDS,
  type Participant,
  type ParticipantKind,
  SEQ_DENSITIES,
  SEQ_DENSITY_INFO,
  SEQ_TONE_INFO,
  SEQ_TONES,
  type SeqDensity,
  type SeqItem,
  type SeqTone,
  type SequenceSettings,
} from "./sequence";

export interface SequencePanelProps {
  settings: SequenceSettings;
  item: SeqItem | null;
  participant: Participant | null;
  // The page's blocks a participant may stand for.
  blocks: readonly {
    id: string;
    name: string;
    kind: ParticipantKind;
    form: string;
    frame: string | null;
    icon?: string;
  }[];
  // The project's other pages and their blocks (the block index), and this
  // page's id: the «Блок» choice lists them after this page's.
  elsewhere: readonly ElsewherePage[];
  pageId: string | null;
  // Each participant with the block it stands for (null: its own).
  links: readonly {
    participant: string;
    name: string;
    block: {
      id: string;
      name: string;
      form: string;
      sheet: string | null;
      here: boolean;
      formatted: boolean;
      // Another page's block.
      page?: { id: string; name: string };
      icon?: string;
      // How many sheets show it.
      sheets: number;
    } | null;
    // Its block is no longer on the page (the link stays for an undo).
    lost?: boolean;
  }[];
  // In its edit mode (else the diagram as an object).
  editing: boolean;
  onEdit(): void;
  textOpen: boolean;
  onText(open: boolean): void;
  onPick(pick: { item?: string; participant?: string } | null): void;
  onAddParticipant(): void;
  onAddMessage(): void;
  onAddNote(): void;
  onAddDivider(): void;
  onWrap(op: FragmentOp): void;
  onAddElse(): void;
  onItem(
    id: string,
    patch: {
      text?: string;
      kind?: MessageKind;
      from?: string;
      to?: string;
      op?: FragmentOp;
      over?: string;
      numbered?: boolean;
    },
  ): void;
  onParticipant(
    id: string,
    patch: {
      name?: string;
      caption?: string;
      kind?: ParticipantKind;
      tone?: SeqTone;
      ref?: string | null;
      refPage?: string;
    },
  ): void;
  onMove(id: string, by: -1 | 1): void;
  onRemove(id: string): void;
  onNumbered(numbered: boolean): void;
  // Activation bars, how replies are drawn, the spacing.
  onDisplay(patch: {
    activations?: boolean;
    replies?: "dashed" | "solid";
    density?: SeqDensity;
  }): void;
  // `page`: another page's block (that page opens with it selected).
  onShowBlock(id: string, page?: string): void;
  onMakeBlock?(participant: string): void;
}

const FRAMES = ["фрейм", "фрейма", "фреймов"] as const;

const TONE_NAMES: Record<SeqTone, string> = {
  orange: "Оранжевый",
  blue: "Синий",
  violet: "Фиолетовый",
  green: "Зелёный",
  yellow: "Жёлтый",
  grey: "Серый",
};

const REPLY_ITEMS = [
  { value: "dashed", label: "Пунктир", content: <span className="text-xs">Пунктир</span> },
  { value: "solid", label: "Сплошные", content: <span className="text-xs">Сплошные</span> },
];

const DENSITY_ITEMS = SEQ_DENSITIES.map((density) => ({
  value: density,
  label: SEQ_DENSITY_INFO[density].name,
  content: <span className="text-xs">{SEQ_DENSITY_INFO[density].name}</span>,
}));

const MESSAGE_ITEMS = MESSAGE_KINDS.map((kind) => ({
  value: kind,
  label: MESSAGE_INFO[kind].name,
  content: <span className="text-xs">{MESSAGE_INFO[kind].name}</span>,
}));

// A row of the panel: its label in the 72 px column, the control beside it.
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="w-18 flex-none text-muted-foreground text-xs">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

// A full-width action of the panel: its icon, its words, a key on the right
// (the design's secondary buttons).
function Action({
  icon,
  children,
  hint,
  disabled,
  onClick,
}: {
  icon: Parameters<typeof Icon>[0]["icon"];
  children: ReactNode;
  hint?: string;
  disabled?: boolean;
  onClick(): void;
}) {
  return (
    <Button
      variant="outline"
      className="w-full justify-start text-[13px]"
      disabled={disabled}
      onClick={onClick}
    >
      <Icon icon={icon} data-icon="inline-start" />
      <span className="flex-1 truncate text-left">{children}</span>
      {hint && <span className="font-mono text-[11px] text-muted-foreground">{hint}</span>}
    </Button>
  );
}

// The panel of a sequence diagram (the design's 1.7, 2.1–2.6). As an object:
// its settings with «Открыть как Mermaid» and «Редактировать · Enter», then
// its links to blocks. In its edit mode with nothing picked: the same
// settings, «Добавить» and «Текст»; with something picked: that — a
// participant, a message, a fragment, a split, a note, a divider.
export function SequenceSections({
  panel,
  disabled,
}: {
  panel: SequencePanelProps;
  disabled: boolean;
}) {
  const { settings, item, participant, editing } = panel;
  const picked = item !== null || participant !== null;
  const people = settings.participants.length;
  const linked = panel.links.filter((link) => link.block !== null);
  const local = panel.links.filter((link) => link.block === null && !link.lost);
  const lost = panel.links.filter((link) => link.lost);
  const linkOf = (id: string) => panel.links.find((link) => link.participant === id);
  const textButton = (
    <Action icon={IconCodeChevrons} onClick={() => panel.onText(!panel.textOpen)}>
      {panel.textOpen ? "Скрыть текст" : DIAGRAM_INFO.sequence.text}
    </Action>
  );
  return (
    <>
      {!picked && (
        <Section title={DIAGRAM_INFO.sequence.name}>
          {/* As an object (1.7) only the numbers and the step; the rest of
              the display while it is edited (2.1). */}
          <SwitchRow
            label="Номера шагов"
            hint={editing ? "сквозная нумерация на фрейме" : undefined}
            checked={settings.numbered !== false}
            disabled={disabled}
            onChange={panel.onNumbered}
          />
          {editing && (
            <>
              <SwitchRow
                label="Активации"
                hint="полосы на линиях жизни"
                checked={settings.activations !== false}
                disabled={disabled}
                onChange={(activations) => panel.onDisplay({ activations })}
              />
              <Row label="Ответы">
                <Segmented
                  label="Ответы"
                  value={[settings.replies === "solid" ? "solid" : "dashed"]}
                  disabled={disabled}
                  onChange={([replies]) =>
                    (replies === "dashed" || replies === "solid") && panel.onDisplay({ replies })
                  }
                  items={REPLY_ITEMS}
                />
              </Row>
            </>
          )}
          <FieldLabel>Шаг</FieldLabel>
          <Segmented
            label="Шаг"
            value={[settings.density ?? "normal"]}
            disabled={disabled}
            onChange={([density]) => density && panel.onDisplay({ density: density as SeqDensity })}
            items={DENSITY_ITEMS}
          />
          {!editing && (
            <>
              {textButton}
              <Action
                icon={IconExternalLink}
                hint="Enter"
                disabled={disabled}
                onClick={panel.onEdit}
              >
                Редактировать
              </Action>
            </>
          )}
        </Section>
      )}

      {!editing && people > 0 && (
        <Section title="Связи с блоками" aside={`${linked.length} из ${people}`}>
          <div className="-mx-1 flex flex-col">
            {linked.map((link) => {
              const block = link.block;
              if (!block) return null;
              const place = linkPlace(link.name, block);
              return (
                <button
                  key={link.participant}
                  type="button"
                  aria-label={`${link.name} — ${place}`}
                  title={`${link.name} — ${place}`}
                  className="flex h-7 min-w-0 items-center gap-2 rounded-md px-1 text-left text-[13px] outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
                  onClick={() => panel.onShowBlock(block.id, block.page?.id)}
                >
                  <Icon icon={IconArrowUpRight} className="size-3.5 flex-none text-ring" />
                  <span className="min-w-0 flex-1 truncate">{link.name}</span>
                  <span className="max-w-[55%] flex-none truncate text-muted-foreground text-xs">
                    {place}
                  </span>
                </button>
              );
            })}
            {local.length > 0 && (
              <PlainLink
                names={local.map((link) => link.name)}
                place={local.length === 1 ? "локальный" : "локальные"}
              />
            )}
            {lost.length > 0 && (
              <PlainLink names={lost.map((link) => link.name)} place="связь потеряна" />
            )}
          </div>
        </Section>
      )}

      {editing && !picked && (
        <>
          <Section title="Добавить">
            <Action icon={IconPlus} disabled={disabled} onClick={panel.onAddParticipant}>
              Участник
            </Action>
            <Action icon={IconPlus} disabled={disabled} onClick={panel.onAddMessage}>
              Сообщение
            </Action>
            <FragmentMenu icon={IconPlus} disabled={disabled} onWrap={panel.onWrap}>
              Фрагмент alt / loop
            </FragmentMenu>
            <Action icon={IconPlus} disabled={disabled} onClick={panel.onAddNote}>
              Заметка
            </Action>
            <Action icon={IconPlus} disabled={disabled} onClick={panel.onAddDivider}>
              Разделитель
            </Action>
          </Section>
          <Section title="Текст">{textButton}</Section>
        </>
      )}

      {participant && (
        <ParticipantSections
          panel={panel}
          participant={participant}
          link={linkOf(participant.id)?.block ?? null}
          lost={linkOf(participant.id)?.lost ?? false}
          disabled={disabled}
        />
      )}

      {item?.type === "message" && (
        <MessageSections panel={panel} item={item} disabled={disabled} />
      )}

      {item?.type === "start" && (
        <Section title="Фрагмент">
          <Row label="Вид">
            <ChoiceSelect
              label="Вид фрагмента"
              items={FRAGMENT_OPS.map((op) => ({
                value: op,
                label: FRAGMENT_INFO[op].name,
              }))}
              value={item.op}
              disabled={disabled}
              onChange={(op) => panel.onItem(item.id, { op })}
            />
          </Row>
          <TextField
            key={`${item.id}-cond`}
            label="Условие"
            value={item.text}
            mono
            disabled={disabled}
            onCommit={(text) => panel.onItem(item.id, { text })}
          />
          {FRAGMENT_INFO[item.op].split && (
            <Action icon={IconPlus} disabled={disabled} onClick={panel.onAddElse}>
              {FRAGMENT_INFO[item.op].split === "и" ? "Ещё ветка «и»" : "Иначе"}
            </Action>
          )}
          <Action icon={IconTrash} disabled={disabled} onClick={() => panel.onRemove(item.id)}>
            Снять фрагмент
          </Action>
        </Section>
      )}

      {item?.type === "else" && (
        <Section title="Ветка">
          <TextField
            key={`${item.id}-cond`}
            label="Условие"
            value={item.text}
            mono
            disabled={disabled}
            onCommit={(text) => panel.onItem(item.id, { text })}
          />
          <Action icon={IconTrash} disabled={disabled} onClick={() => panel.onRemove(item.id)}>
            Удалить ветку
          </Action>
        </Section>
      )}

      {item?.type === "note" && (
        <Section title="Заметка">
          <TextField
            key={`${item.id}-text`}
            label="Текст"
            value={item.text}
            disabled={disabled}
            onCommit={(text) => panel.onItem(item.id, { text })}
          />
          <Row label="Участник">
            <ChoiceSelect
              label="Над участником"
              items={settings.participants.map((p) => ({ value: p.id, label: p.name }))}
              value={item.over}
              disabled={disabled}
              renderIcon={(id) => <FigureOf panel={panel} id={id} />}
              onChange={(over) => panel.onItem(item.id, { over })}
            />
          </Row>
        </Section>
      )}

      {item?.type === "divider" && (
        <Section title="Разделитель">
          <TextField
            key={`${item.id}-text`}
            label="Текст"
            value={item.text}
            disabled={disabled}
            onCommit={(text) => panel.onItem(item.id, { text })}
          />
        </Section>
      )}
    </>
  );
}

// Participants without a block (or whose block is gone) on one line.
function PlainLink({ names, place }: { names: string[]; place: string }) {
  const list = names.join(", ");
  return (
    <div
      className="flex h-7 min-w-0 items-center gap-2 px-1 text-[13px]"
      title={`${list} — ${place}`}
    >
      <span className="size-3.5 flex-none" />
      <span className="min-w-0 flex-1 truncate">{list}</span>
      <span className="flex-none text-muted-foreground text-xs">{place}</span>
    </div>
  );
}

// A participant's figure by its id (the «От», «Кому» and note choices).
function FigureOf({ panel, id }: { panel: SequencePanelProps; id: string }) {
  const p = panel.settings.participants.find((candidate) => candidate.id === id);
  return p ? <ParticipantFigure kind={p.kind} tone={p.tone} width={20} height={14} /> : null;
}

// A picked message (the design's 2.5): its type, words and own step number;
// who sends it to whom, with the block one of them stands for; wrapping it
// in a fragment.
function MessageSections({
  panel,
  item,
  disabled,
}: {
  panel: SequencePanelProps;
  item: Extract<SeqItem, { type: "message" }>;
  disabled: boolean;
}) {
  const { settings } = panel;
  const choices = settings.participants.map((p) => ({ value: p.id, label: p.name }));
  const number = messageNumber(settings, item.id);
  const numbersOff = settings.numbered === false;
  // One card: the end standing for a block elsewhere (the receiver first),
  // else one standing for a block on this frame.
  const ends = [...new Set([item.to, item.from])].flatMap((id) => {
    const link = panel.links.find((candidate) => candidate.participant === id);
    return link?.block ? [{ name: link.name, block: link.block }] : [];
  });
  const card = ends.find((end) => !end.block.here) ?? ends[0];
  return (
    <>
      <Section title="Сообщение">
        <FieldLabel>Тип</FieldLabel>
        <Segmented
          label="Тип сообщения"
          value={[item.kind]}
          disabled={disabled}
          onChange={([kind]) => kind && panel.onItem(item.id, { kind: kind as MessageKind })}
          items={MESSAGE_ITEMS}
        />
        <TextField
          key={`${item.id}-text`}
          label="Подпись"
          value={item.text}
          mono
          disabled={disabled}
          onCommit={(text) => panel.onItem(item.id, { text })}
        />
        <SwitchRow
          label="Номер шага"
          hint={
            numbersOff
              ? "номера шагов выключены"
              : number !== null
                ? `${number} · сквозная нумерация фрейма`
                : "без номера"
          }
          checked={!numbersOff && item.numbered !== false}
          disabled={disabled || numbersOff}
          onChange={(numbered) => panel.onItem(item.id, { numbered })}
        />
      </Section>
      <Section title="Участники">
        <Row label="От">
          <ChoiceSelect
            label="От"
            items={choices}
            value={item.from}
            disabled={disabled}
            renderIcon={(id) => <FigureOf panel={panel} id={id} />}
            onChange={(from) => panel.onItem(item.id, { from })}
          />
        </Row>
        <Row label="Кому">
          <ChoiceSelect
            label="Кому"
            items={choices}
            value={item.to}
            disabled={disabled}
            renderIcon={(id) => <FigureOf panel={panel} id={id} />}
            onChange={(to) => panel.onItem(item.id, { to })}
          />
        </Row>
        {card && (
          <button
            type="button"
            onClick={() => panel.onShowBlock(card.block.id, card.block.page?.id)}
            className="flex min-w-0 items-start gap-2 rounded-lg border border-ring/25 bg-ring/7 px-2.5 py-2 text-left text-xs leading-snug outline-none hover:bg-ring/12 focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <Icon icon={IconArrowUpRight} className="mt-px size-3.5 flex-none text-ring" />
            <span className="min-w-0">
              «{card.name}» — блок <b className="font-semibold">{card.block.name}</b>{" "}
              {blockWhere(card.block)}
            </span>
          </button>
        )}
      </Section>
      <Section title="Фрагмент">
        <FragmentMenu icon={IconSquareRoundedPlus} disabled={disabled} onWrap={panel.onWrap}>
          В фрагмент alt / loop
        </FragmentMenu>
      </Section>
    </>
  );
}

// «В фрагмент alt / loop»: a menu of the four fragments («Ветвление · alt»…)
// that wrap the picked item (or the diagram's last one).
function FragmentMenu({
  icon,
  disabled,
  onWrap,
  children,
}: {
  icon: Parameters<typeof Icon>[0]["icon"];
  disabled: boolean;
  onWrap(op: FragmentOp): void;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={<Button variant="outline" className="w-full justify-start text-[13px]" />}
      >
        <Icon icon={icon} data-icon="inline-start" />
        <span className="flex-1 truncate text-left">{children}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-(--anchor-width)">
        {FRAGMENT_OPS.map((op) => (
          <DropdownMenuItem key={op} onClick={() => onWrap(op)}>
            <span className="flex-1">{FRAGMENT_INFO[op].name}</span>
            <span className="font-mono text-[11px] text-muted-foreground">{op}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// A picked participant (the design's 2.6): its kind, name (a linked one
// takes its block's), caption and colour, then the block it stands for (or a
// choice of one).
function ParticipantSections({
  panel,
  participant,
  link,
  lost,
  disabled,
}: {
  panel: SequencePanelProps;
  participant: Participant;
  link: SequencePanelProps["links"][number]["block"];
  // Its block is gone (deleted without asking, as the agent does): the link
  // stays, so undoing the deletion brings it back.
  lost: boolean;
  disabled: boolean;
}) {
  const caption = PARTICIPANT_INFO[participant.kind].caption;
  return (
    <>
      <Section title="Участник">
        <Row label="Вид">
          <ChoiceSelect
            label="Вид участника"
            items={PARTICIPANT_KINDS.map((kind) => ({
              value: kind,
              label: PARTICIPANT_INFO[kind].name,
            }))}
            value={participant.kind}
            disabled={disabled}
            renderIcon={(kind) => (
              <ParticipantFigure kind={kind} tone={participant.tone} width={18} height={14} />
            )}
            onChange={(kind) => panel.onParticipant(participant.id, { kind })}
          />
        </Row>
        {!link && (
          <TextField
            key={`${participant.id}-name`}
            label="Имя"
            value={participant.name}
            disabled={disabled}
            onCommit={(name) => name.trim() && panel.onParticipant(participant.id, { name })}
          />
        )}
        <TextField
          key={`${participant.id}-caption`}
          label="Подпись"
          value={participant.caption ?? ""}
          placeholder={caption || "без подписи"}
          mono
          disabled={disabled}
          onCommit={(value) => panel.onParticipant(participant.id, { caption: value })}
        />
        <FieldLabel>Цвет</FieldLabel>
        <div className="flex justify-between">
          {SEQ_TONES.map((tone) => (
            <button
              key={tone}
              type="button"
              title={TONE_NAMES[tone]}
              aria-label={TONE_NAMES[tone]}
              aria-pressed={participant.tone === tone}
              disabled={disabled}
              onClick={() => panel.onParticipant(participant.id, { tone })}
              className="size-6 flex-none rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-45 aria-pressed:ring-[1.5px] aria-pressed:ring-ring aria-pressed:ring-offset-2 aria-pressed:ring-offset-sidebar"
              style={{
                background: SEQ_TONE_INFO[tone].fill,
                borderColor: SEQ_TONE_INFO[tone].border,
              }}
            />
          ))}
        </div>
      </Section>
      <Section
        title="Связь с блоком"
        aside={link ? `${link.sheets} ${plural(link.sheets, FRAMES)}` : undefined}
      >
        {link ? (
          <>
            <button
              type="button"
              aria-label={`Блок «${link.name}»`}
              onClick={() => panel.onShowBlock(link.id, link.page?.id)}
              className="flex min-w-0 items-center gap-2.5 rounded-lg border bg-card p-2.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <BlockBadge block={{ name: link.name, kind: participant.kind, icon: link.icon }} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-semibold text-[13px]" title={link.name}>
                  {link.name}
                </span>
                <span className="truncate text-[11px] text-muted-foreground">
                  {link.page
                    ? `страница «${link.page.name}»`
                    : link.here
                      ? "этот фрейм"
                      : (link.sheet ?? "на странице")}
                </span>
              </span>
              <Icon icon={IconArrowUpRight} className="size-3.5 flex-none text-ring" />
            </button>
            <Action
              icon={IconArrowUpRight}
              onClick={() => panel.onShowBlock(link.id, link.page?.id)}
            >
              Показать на схеме
            </Action>
            <Action
              icon={IconUnlink}
              disabled={disabled}
              onClick={() => panel.onParticipant(participant.id, { ref: null })}
            >
              Отвязать от блока
            </Action>
          </>
        ) : (
          <>
            <Row label="Блок">
              <BlockChoice
                panel={panel}
                lost={lost}
                disabled={disabled}
                onChoose={(block) =>
                  panel.onParticipant(participant.id, {
                    ref: block.id,
                    ...(block.page && { refPage: block.page }),
                  })
                }
              />
            </Row>
            {lost && (
              <span className="truncate text-[11px] text-muted-foreground">
                Блок удалён — имя и иконка сохранены
              </span>
            )}
          </>
        )}
        {!link && panel.onMakeBlock && (
          <Action
            icon={IconPlus}
            disabled={disabled}
            onClick={() => panel.onMakeBlock?.(participant.id)}
          >
            Добавить на схему
          </Action>
        )}
      </Section>
    </>
  );
}

// «со схемы «Принципиальная схема»» / «с этого фрейма» / «со страницы «X»».
function blockWhere(block: NonNullable<SequencePanelProps["links"][number]["block"]>): string {
  if (block.page) return `со страницы «${block.page.name}»`;
  if (block.here) return "с этого фрейма";
  return block.sheet ? `со схемы «${block.sheet}»` : "на странице";
}

// Where a participant's block is: «блок на этом фрейме», its name when the
// participant is named otherwise («Postgres Pro»), else its sheet, «Postgres
// · страница «Хранилища»» on another page.
function linkPlace(
  name: string,
  block: NonNullable<SequencePanelProps["links"][number]["block"]>,
): string {
  if (block.page) return `${block.name} · страница «${block.page.name}»`;
  if (block.here) return "блок на этом фрейме";
  if (block.name !== name) return block.name;
  return block.sheet ? `«${block.sheet}»` : "на странице";
}

// «Блок»: the participant's choice of a block — a button with «Не связан» /
// «Связь потеряна» opening a searched list of this page's blocks, then the
// other pages' by page (SequenceOverlay `GroupedBlocks`); a click links it.
function BlockChoice({
  panel,
  lost,
  disabled,
  onChoose,
}: {
  panel: SequencePanelProps;
  lost: boolean;
  disabled: boolean;
  onChoose(block: PickerBlock): void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const groups = pickerBlocks(panel, query);
  const none = panel.blocks.length + panel.elsewhere.length === 0;
  const row = (block: PickerBlock) => (
    <li key={block.key} className="flex">
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          onChoose(block);
        }}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <BlockBadge block={block} />
        <BlockWords block={block} />
      </button>
    </li>
  );
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setQuery("");
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            aria-label="Блок со схемы"
            className="w-full min-w-0 justify-between px-2.5 font-normal"
            disabled={disabled || none}
          >
            <span className="truncate">{lost ? "Связь потеряна" : "Не связан"}</span>
            <Icon icon={IconSelector} className="text-muted-foreground" />
          </Button>
        }
      />
      <PopoverContent align="end" className="w-72 gap-2 p-2">
        <SearchField
          label="Найти блок"
          placeholder="Блок или страница"
          value={query}
          autoFocus
          onChange={setQuery}
        />
        <div className="-mx-1 flex max-h-72 flex-col overflow-y-auto">
          <GroupedBlocks groups={groups} label="Блоки со схемы" row={row} />
        </div>
      </PopoverContent>
    </Popover>
  );
}
