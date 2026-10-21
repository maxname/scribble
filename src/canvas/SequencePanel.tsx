import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconCode,
  IconSelector,
  IconTrash,
} from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { plural } from "@/lib/plural";
import { DiagramEditAction } from "./DiagramOverlay";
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

const PARTICIPANTS = ["участник", "участника", "участников"] as const;
const MESSAGES = ["сообщение", "сообщения", "сообщений"] as const;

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

// The panel of a sequence diagram. As an object: its settings, «Открыть как
// Mermaid», «Редактировать» and its links to blocks. In its edit mode with
// nothing picked: the same settings and «Добавить»; with something picked:
// that — a participant, a message, a fragment, a split, a note, a divider.
export function SequenceSections({
  panel,
  disabled,
}: {
  panel: SequencePanelProps;
  disabled: boolean;
}) {
  const { settings, item, participant, editing } = panel;
  const picked = item !== null || participant !== null;
  const messages = settings.items.filter((candidate) => candidate.type === "message").length;
  const people = settings.participants.length;
  const linked = panel.links.filter((link) => link.block !== null);
  const local = panel.links.filter((link) => link.block === null && !link.lost);
  const lost = panel.links.filter((link) => link.lost);
  const choices = settings.participants.map((p) => ({ value: p.id, label: p.name }));
  const linkOf = (id: string) => panel.links.find((link) => link.participant === id);
  const moves = (id: string, vertical = true, remove = "Удалить") => (
    <div className="flex gap-1">
      <Button
        variant="outline"
        size="icon"
        aria-label={vertical ? "Выше" : "Левее"}
        disabled={disabled}
        onClick={() => panel.onMove(id, -1)}
      >
        <Icon icon={vertical ? IconArrowUp : IconArrowLeft} />
      </Button>
      <Button
        variant="outline"
        size="icon"
        aria-label={vertical ? "Ниже" : "Правее"}
        disabled={disabled}
        onClick={() => panel.onMove(id, 1)}
      >
        <Icon icon={vertical ? IconArrowDown : IconArrowRight} />
      </Button>
      <Button
        variant="outline"
        className="flex-1"
        disabled={disabled}
        onClick={() => panel.onRemove(id)}
      >
        <Icon icon={IconTrash} data-icon="inline-start" />
        {remove}
      </Button>
    </div>
  );
  return (
    <>
      {!picked && (
        <Section title={DIAGRAM_INFO.sequence.name}>
          <span className="-mt-1 truncate text-[11px] text-muted-foreground">
            {people} {plural(people, PARTICIPANTS)} · {messages} {plural(messages, MESSAGES)}
          </span>
          <SwitchRow
            label="Номера шагов"
            hint="сквозная нумерация сообщений"
            checked={settings.numbered !== false}
            disabled={disabled}
            onChange={panel.onNumbered}
          />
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
          <FieldLabel>Шаг</FieldLabel>
          <Segmented
            label="Шаг"
            value={[settings.density ?? "normal"]}
            disabled={disabled}
            onChange={([density]) => density && panel.onDisplay({ density: density as SeqDensity })}
            items={DENSITY_ITEMS}
          />
          <Button
            variant={panel.textOpen ? "secondary" : "outline"}
            className="mt-1 w-full"
            onClick={() => panel.onText(!panel.textOpen)}
          >
            <Icon icon={IconCode} data-icon="inline-start" />
            {panel.textOpen ? "Скрыть текст" : DIAGRAM_INFO.sequence.text}
          </Button>
        </Section>
      )}

      {!editing && <DiagramEditAction disabled={disabled} onEdit={panel.onEdit} />}

      {!editing && people > 0 && (
        <Section title="Связи с блоками" aside={`${linked.length} из ${people}`}>
          {linked.map(
            (link) =>
              link.block && (
                <button
                  key={link.participant}
                  type="button"
                  className="-mx-1 flex min-w-0 flex-col items-start rounded-md px-1 py-0.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
                  onClick={() =>
                    link.block && panel.onShowBlock(link.block.id, link.block.page?.id)
                  }
                >
                  <span className="w-full truncate text-[13px]" title={link.name}>
                    {link.name}
                  </span>
                  <span className="w-full truncate text-[11.5px] text-muted-foreground">
                    {linkPlace(link.block)}
                  </span>
                </button>
              ),
          )}
          {local.length > 0 && (
            <div className="flex min-w-0 flex-col py-0.5">
              <span
                className="truncate text-[13px]"
                title={local.map((link) => link.name).join(", ")}
              >
                {local.map((link) => link.name).join(", ")}
              </span>
              <span className="text-[11.5px] text-muted-foreground">
                {local.length === 1 ? "локальный" : "локальные"}
              </span>
            </div>
          )}
          {lost.length > 0 && (
            <div className="flex min-w-0 flex-col py-0.5">
              <span
                className="truncate text-[13px]"
                title={lost.map((link) => link.name).join(", ")}
              >
                {lost.map((link) => link.name).join(", ")}
              </span>
              <span className="text-[11.5px] text-muted-foreground">Связь потеряна</span>
            </div>
          )}
        </Section>
      )}

      {editing && !picked && (
        <Section title="Добавить">
          <div className="grid grid-cols-2 gap-1">
            <Button variant="outline" disabled={disabled} onClick={panel.onAddParticipant}>
              Участник
            </Button>
            <Button variant="outline" disabled={disabled} onClick={panel.onAddMessage}>
              Сообщение
            </Button>
            <Button variant="outline" disabled={disabled} onClick={() => panel.onWrap("alt")}>
              Фрагмент
            </Button>
            <Button variant="outline" disabled={disabled} onClick={panel.onAddNote}>
              Заметка
            </Button>
            <Button
              variant="outline"
              className="col-span-2"
              disabled={disabled}
              onClick={panel.onAddDivider}
            >
              Разделитель
            </Button>
          </div>
        </Section>
      )}

      {participant && (
        <ParticipantSections
          panel={panel}
          participant={participant}
          link={linkOf(participant.id)?.block ?? null}
          lost={linkOf(participant.id)?.lost ?? false}
          disabled={disabled}
          moves={moves(participant.id, false)}
        />
      )}

      {item?.type === "message" && (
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
            {moves(item.id)}
          </Section>
          <Section title="Участники">
            <Row label="От">
              <ChoiceSelect
                label="От"
                items={choices}
                value={item.from}
                disabled={disabled}
                onChange={(from) => panel.onItem(item.id, { from })}
              />
            </Row>
            <Row label="Кому">
              <ChoiceSelect
                label="Кому"
                items={choices}
                value={item.to}
                disabled={disabled}
                onChange={(to) => panel.onItem(item.id, { to })}
              />
            </Row>
            {[...new Set([item.from, item.to])].map((id) => {
              const link = linkOf(id);
              return link?.block ? (
                <BlockInfo
                  key={id}
                  name={link.name}
                  block={link.block}
                  onShow={() => link.block && panel.onShowBlock(link.block.id)}
                />
              ) : null;
            })}
          </Section>
          <Section title="Фрагмент">
            <FieldLabel>Обернуть в фрагмент</FieldLabel>
            <div className="grid grid-cols-2 gap-1">
              {FRAGMENT_OPS.map((op) => (
                <FragmentButton
                  key={op}
                  op={op}
                  disabled={disabled}
                  onClick={() => panel.onWrap(op)}
                />
              ))}
            </div>
          </Section>
        </>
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
            <Button
              variant="outline"
              className="w-full"
              disabled={disabled}
              onClick={panel.onAddElse}
            >
              {FRAGMENT_INFO[item.op].split === "и" ? "+ Ещё ветка «и»" : "+ Иначе"}
            </Button>
          )}
          {moves(item.id, true, "Снять фрагмент")}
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
          <Button
            variant="outline"
            className="w-full"
            disabled={disabled}
            onClick={() => panel.onRemove(item.id)}
          >
            <Icon icon={IconTrash} data-icon="inline-start" />
            Удалить ветку
          </Button>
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
              items={choices}
              value={item.over}
              disabled={disabled}
              onChange={(over) => panel.onItem(item.id, { over })}
            />
          </Row>
          {moves(item.id)}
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
          {moves(item.id)}
        </Section>
      )}
    </>
  );
}

// A picked participant: its kind, name, caption and colour, then the block
// it stands for (or a choice of one).
function ParticipantSections({
  panel,
  participant,
  link,
  lost,
  disabled,
  moves,
}: {
  panel: SequencePanelProps;
  participant: Participant;
  link: SequencePanelProps["links"][number]["block"];
  // Its block is gone (deleted without asking, as the agent does): the link
  // stays, so undoing the deletion brings it back.
  lost: boolean;
  disabled: boolean;
  moves: ReactNode;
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
        <TextField
          key={`${participant.id}-name`}
          label="Имя"
          value={participant.name}
          disabled={disabled || (link?.formatted ?? false) || link?.page !== undefined}
          onCommit={(name) => name.trim() && panel.onParticipant(participant.id, { name })}
        />
        {link?.formatted && (
          <span className="truncate text-[11px] text-muted-foreground">
            Имя из блока с форматированием — правится на схеме
          </span>
        )}
        {link?.page && (
          <span className="truncate text-[11px] text-muted-foreground" title={link.page.name}>
            Имя из блока страницы «{link.page.name}»
          </span>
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
        <Row label="Цвет">
          <div className="flex flex-wrap gap-1">
            {SEQ_TONES.map((tone) => (
              <button
                key={tone}
                type="button"
                title={TONE_NAMES[tone]}
                aria-label={TONE_NAMES[tone]}
                aria-pressed={participant.tone === tone}
                disabled={disabled}
                onClick={() => panel.onParticipant(participant.id, { tone })}
                className="size-6 flex-none rounded-full border-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-45 aria-pressed:ring-2 aria-pressed:ring-ring aria-pressed:ring-offset-1"
                style={{
                  background: SEQ_TONE_INFO[tone].fill,
                  borderColor: SEQ_TONE_INFO[tone].border,
                }}
              />
            ))}
          </div>
        </Row>
        {moves}
      </Section>
      <Section title="Связь с блоком">
        {link ? (
          <>
            <BlockInfo name={participant.name} block={link} />
            <Button
              variant="outline"
              className="w-full"
              onClick={() => panel.onShowBlock(link.id, link.page?.id)}
            >
              Показать на схеме
            </Button>
            <Button
              variant="outline"
              className="w-full"
              disabled={disabled}
              onClick={() => panel.onParticipant(participant.id, { ref: null })}
            >
              Отвязать от блока
            </Button>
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
          <Button
            variant="secondary"
            className="w-full"
            disabled={disabled}
            onClick={() => panel.onMakeBlock?.(participant.id)}
          >
            Добавить на схему
          </Button>
        )}
      </Section>
    </>
  );
}

// «Postgres» — блок / База данных · со схемы «Принципиальная схема».
function BlockInfo({
  name,
  block,
  onShow,
}: {
  name: string;
  block: NonNullable<SequencePanelProps["links"][number]["block"]>;
  onShow?(): void;
}) {
  const where = block.page
    ? `со страницы «${block.page.name}»`
    : block.here
      ? "с этого фрейма"
      : block.sheet
        ? `со схемы «${block.sheet}»`
        : "на странице";
  const words = (
    <>
      <span className="w-full truncate text-[12.5px]" title={name}>
        «{name}» — блок
      </span>
      <span
        className="w-full truncate text-[11px] text-muted-foreground"
        title={`${block.form} · ${where}`}
      >
        {[block.form, where].filter(Boolean).join(" · ")}
      </span>
    </>
  );
  const box = "-mx-1 flex min-w-0 flex-col items-start rounded-md bg-muted/60 px-2 py-1 text-left";
  return onShow ? (
    <button
      type="button"
      onClick={onShow}
      className={`${box} outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50`}
    >
      {words}
    </button>
  ) : (
    <div className={box}>{words}</div>
  );
}

// Where a participant's block is: «блок на этом фрейме», «Postgres ·
// «PROD»», «Postgres · страница «Хранилища»».
function linkPlace(block: NonNullable<SequencePanelProps["links"][number]["block"]>): string {
  if (block.page) return `${block.name} · страница «${block.page.name}»`;
  if (block.here) return "блок на этом фрейме";
  return block.sheet ? `${block.name} · «${block.sheet}»` : `${block.name} · на странице`;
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

// A fragment by its name («Ветвление»; its keyword in the tooltip).
function FragmentButton({
  op,
  disabled,
  onClick,
}: {
  op: FragmentOp;
  disabled: boolean;
  onClick(): void;
}) {
  return (
    <Button
      variant="outline"
      className="min-w-0 px-2 text-xs"
      title={`${FRAGMENT_INFO[op].name} · ${op}`}
      disabled={disabled}
      onClick={onClick}
    >
      {FRAGMENT_INFO[op].name}
    </Button>
  );
}
