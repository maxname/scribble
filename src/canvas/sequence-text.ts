// A sequence diagram as text (pure): Mermaid both ways — the editor beside
// the diagram writes it and reads it back on every change, keeping the ids
// of what stays the same — and a PlantUML import. Each item knows its line,
// so the caret in a line picks the message and the other way round.
import {
  type FragmentOp,
  MAX_ITEMS,
  MAX_PARTICIPANTS,
  type MessageKind,
  nextTone,
  type Participant,
  type ParticipantKind,
  parseSequence,
  type SeqItem,
  type SequenceSettings,
  sequenceDisplay,
} from "./sequence";

export interface TextError {
  line: number;
  message: string;
}

export interface SequenceText {
  text: string;
  // 1-based line of each item and participant.
  lines: Map<string, number>;
}

// Short names for the text: the participant's name when it is one word,
// else its letters («Order API» → «OA»), unique.
export function aliases(participants: readonly Participant[]): Map<string, string> {
  const taken = new Set<string>();
  const result = new Map<string, string>();
  for (const participant of participants) {
    const name = participant.name.trim();
    let alias = /^[\p{L}_][\p{L}\p{N}_]*$/u.test(name)
      ? name
      : name
          .split(/[^\p{L}\p{N}]+/u)
          .filter(Boolean)
          .map((word) => word[0]?.toUpperCase())
          .join("") || "P";
    if (!/^[\p{L}_]/u.test(alias)) alias = `P${alias}`;
    let unique = alias;
    for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = `${alias}${n}`;
    taken.add(unique.toLowerCase());
    result.set(participant.id, unique);
  }
  return result;
}

const ARROWS: Record<MessageKind, string> = { sync: "->>", reply: "-->>", async: "-)" };

export function toMermaid(settings: SequenceSettings): SequenceText {
  const names = aliases(settings.participants);
  const out: string[] = ["sequenceDiagram"];
  const lines = new Map<string, number>();
  if (settings.numbered !== false) out.push("  autonumber");
  for (const participant of settings.participants) {
    const alias = names.get(participant.id) as string;
    const keyword = participant.kind === "actor" ? "actor" : "participant";
    out.push(
      alias === participant.name
        ? `  ${keyword} ${alias}`
        : `  ${keyword} ${alias} as ${participant.name}`,
    );
    lines.set(participant.id, out.length);
  }
  if (settings.items.length > 0) out.push("");
  let depth = 1;
  const pad = () => "  ".repeat(depth);
  for (const item of settings.items) {
    switch (item.type) {
      case "message":
        out.push(
          `${pad()}${names.get(item.from)}${ARROWS[item.kind]}${names.get(item.to)}: ${item.text}`,
        );
        break;
      case "note":
        out.push(`${pad()}Note over ${names.get(item.over)}: ${item.text}`);
        break;
      case "divider":
        out.push(`${pad()}%% == ${item.text} ==`);
        break;
      case "start":
        out.push(`${pad()}${item.op} ${item.text}`.trimEnd());
        depth++;
        break;
      case "else":
        depth--;
        out.push(`${pad()}${"else"} ${item.text}`.trimEnd());
        depth++;
        break;
      case "end":
        depth = Math.max(1, depth - 1);
        out.push(`${pad()}end`);
        break;
    }
    lines.set(item.id, out.length);
  }
  // «and» in a par: the text uses Mermaid's word for it.
  const text = out
    .map((line, i) => {
      const id = [...lines].find(([, n]) => n === i + 1)?.[0];
      const item = settings.items.find((candidate) => candidate.id === id);
      if (item?.type !== "else") return line;
      const opener = openerOf(settings.items, item.id);
      return opener === "par" ? line.replace(/^(\s*)else\b/, "$1and") : line;
    })
    .join("\n");
  return { text, lines };
}

function openerOf(items: readonly SeqItem[], elseId: string): FragmentOp | null {
  const stack: FragmentOp[] = [];
  for (const item of items) {
    if (item.type === "start") stack.push(item.op);
    if (item.type === "end") stack.pop();
    if (item.id === elseId) return stack.at(-1) ?? null;
  }
  return null;
}

// A participant's kind guessed from its name (a new one written in text).
export function guessKind(name: string, actor: boolean): ParticipantKind {
  if (actor) return "actor";
  const lower = name.toLowerCase();
  if (/postgres|mysql|oracle|sql|mongo|redis|clickhouse|\bdb\b|база|бд|хранилищ/.test(lower))
    return "database";
  if (/kafka|rabbit|queue|nats|sqs|очеред|топик|topic|events/.test(lower)) return "queue";
  if (/банк|bank|внешн|external|gateway|шлюз|партн/.test(lower)) return "external";
  return "service";
}

export interface ParsedText {
  settings: SequenceSettings;
  errors: TextError[];
  // Each line's item or participant id.
  ids: Map<number, string>;
}

// Mermaid text of a sequence diagram: its first line (past blank lines and
// %% comments) is «sequenceDiagram».
export function isMermaidSequence(text: string): boolean {
  const first = text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith("%%"));
  return first !== undefined && /^sequenceDiagram\b/.test(first);
}

const FRAGMENT_WORDS: Record<string, FragmentOp> = {
  alt: "alt",
  opt: "opt",
  loop: "loop",
  par: "par",
  critical: "opt",
  break: "opt",
};

// Reads Mermaid's sequenceDiagram back; what matches `previous` (by the
// alias, by the position of the item of the same type) keeps its id, kind,
// tone and block.
export function parseMermaidSequence(
  source: string,
  previous: SequenceSettings,
  newId: () => string = () => crypto.randomUUID(),
): ParsedText {
  const errors: TextError[] = [];
  const ids = new Map<number, string>();
  const known = aliases(previous.participants);
  const byAlias = new Map(
    previous.participants.map((p) => [(known.get(p.id) as string).toLowerCase(), p]),
  );
  const participants: Participant[] = [];
  const alias = new Map<string, string>();
  const ensure = (name: string, line: number, label?: string, actor = false): string => {
    const key = name.toLowerCase();
    const existing = alias.get(key);
    if (existing) return existing;
    if (participants.length >= MAX_PARTICIPANTS) {
      errors.push({ line, message: `Не больше ${MAX_PARTICIPANTS} участников` });
    }
    const before = byAlias.get(key);
    const shown = label ?? before?.name ?? name;
    const participant: Participant = before
      ? { ...before, name: before.ref && !label ? before.name : shown }
      : {
          id: newId(),
          name: shown,
          kind: guessKind(shown, actor),
          tone: nextTone(participants),
        };
    if (before && actor && participant.kind !== "actor") participant.kind = "actor";
    participants.push(participant);
    alias.set(key, participant.id);
    return participant.id;
  };
  // Previous items by type, in order: reused ids keep selections and lines.
  const pools = new Map<string, string[]>();
  // Messages left out of the numbers stay so (Mermaid has no word for it).
  const unnumbered = new Set(
    previous.items.flatMap((item) =>
      item.type === "message" && item.numbered === false ? [item.id] : [],
    ),
  );
  for (const item of previous.items) {
    pools.set(item.type, [...(pools.get(item.type) ?? []), item.id]);
  }
  const used = new Set<string>();
  const reuse = (type: SeqItem["type"]) => {
    const pool = pools.get(type) ?? [];
    while (pool.length > 0) {
      const id = pool.shift() as string;
      if (!used.has(id)) {
        used.add(id);
        return id;
      }
    }
    return newId();
  };
  const items: SeqItem[] = [];
  let numbered = false;
  let header = false;
  let depth = 0;
  const raw = source.split("\n");
  raw.forEach((full, index) => {
    const line = index + 1;
    const text = full.trim();
    if (!text) return;
    const divider = /^%%\s*==\s*(.*?)\s*==\s*$/.exec(text);
    if (divider) {
      const id = reuse("divider");
      items.push({ type: "divider", id, text: divider[1] ?? "" });
      ids.set(line, id);
      return;
    }
    if (text.startsWith("%%")) return;
    if (!header) {
      if (/^sequenceDiagram\b/.test(text)) {
        header = true;
        return;
      }
      errors.push({ line, message: "Первая строка — sequenceDiagram" });
      header = true;
    }
    if (/^autonumber\b/.test(text)) {
      numbered = true;
      return;
    }
    const declared = /^(participant|actor)\s+([^\s]+?)(?:\s+as\s+(.+))?$/.exec(text);
    if (declared) {
      const id = ensure(declared[2] as string, line, declared[3]?.trim(), declared[1] === "actor");
      ids.set(line, id);
      return;
    }
    const note =
      /^note\s+(?:over|left of|right of)\s+([^,:\s]+)(?:\s*,\s*[^:]+)?\s*:\s*(.*)$/i.exec(text);
    if (note) {
      const id = reuse("note");
      items.push({ type: "note", id, over: ensure(note[1] as string, line), text: note[2] ?? "" });
      ids.set(line, id);
      return;
    }
    const word = /^(\w+)(?:\s+(.*))?$/.exec(text);
    const keyword = word?.[1]?.toLowerCase() ?? "";
    if (keyword in FRAGMENT_WORDS && !/->|-\)/.test(text)) {
      const id = reuse("start");
      items.push({
        type: "start",
        id,
        op: FRAGMENT_WORDS[keyword] as FragmentOp,
        text: word?.[2]?.trim() ?? "",
      });
      depth++;
      ids.set(line, id);
      return;
    }
    if ((keyword === "else" || keyword === "and") && !/->|-\)/.test(text)) {
      if (depth === 0) {
        errors.push({ line, message: `«${keyword}» вне фрагмента` });
        return;
      }
      const id = reuse("else");
      items.push({ type: "else", id, text: word?.[2]?.trim() ?? "" });
      ids.set(line, id);
      return;
    }
    if (keyword === "end" && !word?.[2]) {
      if (depth === 0) {
        errors.push({ line, message: "Лишний end" });
        return;
      }
      depth--;
      const id = reuse("end");
      items.push({ type: "end", id });
      ids.set(line, id);
      return;
    }
    if (
      keyword === "rect" ||
      keyword === "activate" ||
      keyword === "deactivate" ||
      keyword === "title"
    ) {
      return;
    }
    const message =
      /^([^\s\-+]+?)\s*(-->>|->>|--\)|-\)|-->|->|--x|-x)\s*[+-]?\s*([^\s:+-]+)\s*:\s*(.*)$/.exec(
        text,
      );
    if (message) {
      const arrow = message[2] as string;
      const kind: MessageKind = arrow.includes(")")
        ? "async"
        : arrow.startsWith("--")
          ? "reply"
          : "sync";
      const id = reuse("message");
      items.push({
        type: "message",
        id,
        from: ensure(message[1] as string, line),
        to: ensure(message[3] as string, line),
        text: message[4] ?? "",
        kind,
        ...(unnumbered.has(id) && { numbered: false as const }),
      });
      ids.set(line, id);
      return;
    }
    errors.push({ line, message: "Не понял строку: ждём «A->>B: текст», note, alt/else/end" });
  });
  if (depth > 0) errors.push({ line: raw.length, message: "Фрагмент не закрыт: нет end" });
  if (items.length > MAX_ITEMS)
    errors.push({ line: raw.length, message: "Слишком длинный сценарий" });
  // How the diagram is shown stays (numbers follow «autonumber»).
  const { numbered: _numbered, ...display } = sequenceDisplay({ ...previous });
  return {
    settings: parseSequence({
      ...display,
      participants,
      items,
      ...(!numbered && { numbered: false }),
    }),
    errors,
    ids,
  };
}

const PLANT_KINDS: Record<string, ParticipantKind> = {
  actor: "actor",
  participant: "service",
  boundary: "service",
  control: "service",
  entity: "service",
  database: "database",
  collections: "database",
  queue: "queue",
};

// PlantUML's sequence diagrams, turned into Mermaid (then read as usual):
// participants of every kind, -> --> ->> arrows, notes, alt/else/opt/loop/
// par/end, == dividers ==, autonumber.
export function plantUmlToMermaid(source: string): {
  text: string;
  kinds: Map<string, ParticipantKind>;
} {
  const out = ["sequenceDiagram"];
  const kinds = new Map<string, ParticipantKind>();
  const clean = (value: string) => value.trim().replace(/^"|"$/g, "");
  for (const full of source.split("\n")) {
    const text = full.trim();
    if (
      !text ||
      text.startsWith("'") ||
      /^@(start|end)uml/.test(text) ||
      /^(skinparam|title|hide|show)\b/.test(text)
    ) {
      continue;
    }
    if (/^autonumber\b/.test(text)) {
      out.push("  autonumber");
      continue;
    }
    const declared =
      /^(actor|participant|boundary|control|entity|database|collections|queue)\s+(.+?)(?:\s+as\s+(\S+))?(?:\s+#\w+)?$/.exec(
        text,
      );
    if (declared) {
      const first = clean(declared[2] as string);
      const second = declared[3] ? clean(declared[3]) : null;
      // «participant "Order API" as API» or «participant API as "Order API"».
      const quotedFirst = (declared[2] as string).trim().startsWith('"');
      const alias = second ? (quotedFirst ? second : first) : first.replace(/\s+/g, "_");
      const name = second ? (quotedFirst ? first : second) : first;
      kinds.set(alias.toLowerCase(), PLANT_KINDS[declared[1] as string] ?? "service");
      out.push(
        `  ${declared[1] === "actor" ? "actor" : "participant"} ${alias}${name !== alias ? ` as ${name}` : ""}`,
      );
      continue;
    }
    const divider = /^==\s*(.*?)\s*==$/.exec(text);
    if (divider) {
      out.push(`  %% == ${divider[1]} ==`);
      continue;
    }
    const note = /^note\s+(over|left of|right of)\s+([^:]+?)\s*:\s*(.*)$/i.exec(text);
    if (note) {
      out.push(`  Note over ${(note[2] as string).split(",")[0]?.trim()}: ${note[3]}`);
      continue;
    }
    const message = /^(\S+?)\s*(<?-+>>?|<?\.+>>?|->x)\s*(\S+?)\s*(?::\s*(.*))?$/.exec(text);
    if (message) {
      let [from, arrow, to] = [message[1] as string, message[2] as string, message[3] as string];
      if (arrow.startsWith("<")) [from, to] = [to, from];
      const reply = arrow.includes("--") || arrow.includes("..");
      const async = arrow.endsWith(">>");
      out.push(`  ${from}${async ? "-)" : reply ? "-->>" : "->>"}${to}: ${message[4] ?? ""}`);
      continue;
    }
    const block = /^(alt|else|opt|loop|par|and|group|critical|break|end)\b\s*(.*)$/.exec(text);
    if (block) {
      const word = block[1] === "group" ? "opt" : block[1];
      out.push(`  ${word}${block[2] ? ` ${block[2]}` : ""}`);
    }
  }
  return { text: out.join("\n"), kinds };
}
