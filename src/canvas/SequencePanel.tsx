import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconCode,
  IconTrash,
} from "@tabler/icons-react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/plural";
import { DiagramEditAction } from "./DiagramOverlay";
import { DIAGRAM_INFO } from "./diagram";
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
  SEQ_TONE_INFO,
  SEQ_TONES,
  type SeqItem,
  type SeqTone,
  type SequenceSettings,
} from "./sequence";

export interface SequencePanelProps {
  settings: SequenceSettings;
  item: SeqItem | null;
  participant: Participant | null;
  blocks: readonly { id: string; name: string }[];
  // Each participant with the block it stands for (null: its own).
  links: readonly {
    participant: string;
    name: string;
    block: { id: string; name: string; sheet: string | null; here: boolean } | null;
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
    },
  ): void;
  onMove(id: string, by: -1 | 1): void;
  onRemove(id: string): void;
  onNumbered(numbered: boolean): void;
  onShowBlock(id: string): void;
}

const PARTICIPANTS = ["участник", "участника", "участников"] as const;
const MESSAGES = ["сообщение", "сообщения", "сообщений"] as const;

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
  const local = panel.links.filter((link) => link.block === null);
  const choices = settings.participants.map((p) => ({ value: p.id, label: p.name }));
  const moves = (id: string, vertical = true) => (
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
        Удалить
      </Button>
    </div>
  );
  return (
    <>
      {!picked && (
        <Section
          title={DIAGRAM_INFO.sequence.name}
          aside={`${people} ${plural(people, PARTICIPANTS)} · ${messages} ${plural(messages, MESSAGES)}`}
        >
          <SwitchRow
            label="Номера шагов"
            hint="Сквозная нумерация сообщений"
            checked={settings.numbered !== false}
            disabled={disabled}
            onChange={panel.onNumbered}
          />
          <Button
            variant={panel.textOpen ? "secondary" : "outline"}
            className="w-full"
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
                  onClick={() => link.block && panel.onShowBlock(link.block.id)}
                >
                  <span className="w-full truncate text-[13px]" title={link.name}>
                    {link.name}
                  </span>
                  <span className="w-full truncate text-[11.5px] text-muted-foreground">
                    {link.block.here
                      ? "блок на этом фрейме"
                      : link.block.sheet
                        ? `${link.block.name} · «${link.block.sheet}»`
                        : `${link.block.name} · на странице`}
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
        <Section title="Участник" aside={PARTICIPANT_INFO[participant.kind].name}>
          <ChoiceSelect
            label="Вид"
            showLabel
            items={PARTICIPANT_KINDS.map((kind) => ({
              value: kind,
              label: PARTICIPANT_INFO[kind].name,
            }))}
            value={participant.kind}
            disabled={disabled || !!participant.ref}
            onChange={(kind) => panel.onParticipant(participant.id, { kind })}
          />
          <TextField
            key={`${participant.id}-name`}
            label="Имя"
            value={participant.name}
            disabled={disabled || !!participant.ref}
            onCommit={(name) => panel.onParticipant(participant.id, { name })}
          />
          <TextField
            key={`${participant.id}-caption`}
            label="Подпись"
            value={participant.caption ?? ""}
            placeholder={PARTICIPANT_INFO[participant.kind].name.toLowerCase()}
            mono
            disabled={disabled}
            onCommit={(caption) => panel.onParticipant(participant.id, { caption })}
          />
          <div className="flex items-center gap-2">
            <span className="w-18 shrink-0 text-muted-foreground text-xs">Цвет</span>
            <div className="flex flex-1 gap-1">
              {SEQ_TONES.map((tone) => (
                <button
                  key={tone}
                  type="button"
                  aria-label={tone}
                  aria-pressed={participant.tone === tone}
                  disabled={disabled}
                  onClick={() => panel.onParticipant(participant.id, { tone })}
                  className="size-6 rounded-full border-2 outline-none aria-pressed:ring-2 aria-pressed:ring-ring aria-pressed:ring-offset-1"
                  style={{
                    background: SEQ_TONE_INFO[tone].fill,
                    borderColor: SEQ_TONE_INFO[tone].border,
                  }}
                />
              ))}
            </div>
          </div>
          <ChoiceSelect
            label="Связь с блоком"
            showLabel
            items={[
              { value: "none", label: "Нет — свой участник" },
              ...panel.blocks.map((b) => ({ value: b.id, label: b.name })),
            ]}
            value={participant.ref ?? "none"}
            disabled={disabled}
            onChange={(ref) =>
              panel.onParticipant(participant.id, { ref: ref === "none" ? null : ref })
            }
          />
          {participant.ref && (
            <Button
              variant="outline"
              className="w-full"
              onClick={() => participant.ref && panel.onShowBlock(participant.ref)}
            >
              Показать на схеме
            </Button>
          )}
          {moves(participant.id, false)}
        </Section>
      )}

      {item?.type === "message" && (
        <Section title="Сообщение" aside={MESSAGE_INFO[item.kind].name}>
          <TextField
            key={`${item.id}-text`}
            label="Текст"
            value={item.text}
            mono
            disabled={disabled}
            onCommit={(text) => panel.onItem(item.id, { text })}
          />
          <FieldLabel>Тип</FieldLabel>
          <Segmented
            label="Тип сообщения"
            value={[item.kind]}
            disabled={disabled}
            onChange={([kind]) => kind && panel.onItem(item.id, { kind: kind as MessageKind })}
            items={MESSAGE_KINDS.map((kind) => ({
              value: kind,
              label: `${MESSAGE_INFO[kind].name} — ${MESSAGE_INFO[kind].hint}`,
              content: <span className="text-xs">{MESSAGE_INFO[kind].name}</span>,
            }))}
          />
          <ChoiceSelect
            label="От"
            showLabel
            items={choices}
            value={item.from}
            disabled={disabled}
            onChange={(from) => panel.onItem(item.id, { from })}
          />
          <ChoiceSelect
            label="Кому"
            showLabel
            items={choices}
            value={item.to}
            disabled={disabled}
            onChange={(to) => panel.onItem(item.id, { to })}
          />
          <span className="text-muted-foreground text-xs">Обернуть в…</span>
          <div className="grid grid-cols-4 gap-1">
            {FRAGMENT_OPS.map((op) => (
              <Button
                key={op}
                variant="outline"
                className="px-0 font-mono text-xs"
                disabled={disabled}
                onClick={() => panel.onWrap(op)}
              >
                {op}
              </Button>
            ))}
          </div>
          {moves(item.id)}
        </Section>
      )}

      {item?.type === "start" && (
        <Section title="Фрагмент" aside={FRAGMENT_INFO[item.op].name}>
          <Segmented
            label="Оператор"
            value={[item.op]}
            disabled={disabled}
            onChange={([op]) => op && panel.onItem(item.id, { op: op as FragmentOp })}
            items={FRAGMENT_OPS.map((op) => ({
              value: op,
              label: FRAGMENT_INFO[op].name,
              content: <span className="font-mono text-xs">{op}</span>,
            }))}
          />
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
              + {FRAGMENT_INFO[item.op].split === "и" ? "Ещё ветка «и»" : "Иначе"}
            </Button>
          )}
          <div className="flex gap-1">
            <Button
              variant="outline"
              size="icon"
              aria-label="Выше"
              disabled={disabled}
              onClick={() => panel.onMove(item.id, -1)}
            >
              <Icon icon={IconArrowUp} />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Ниже"
              disabled={disabled}
              onClick={() => panel.onMove(item.id, 1)}
            >
              <Icon icon={IconArrowDown} />
            </Button>
            <Button
              variant="outline"
              className="flex-1"
              disabled={disabled}
              onClick={() => panel.onRemove(item.id)}
            >
              Снять фрагмент
            </Button>
          </div>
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
          <ChoiceSelect
            label="Над участником"
            showLabel
            items={choices}
            value={item.over}
            disabled={disabled}
            onChange={(over) => panel.onItem(item.id, { over })}
          />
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
