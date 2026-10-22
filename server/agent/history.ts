import { MAX_AGENT_IMAGES, MAX_SAVED_AGENT_MESSAGES } from "../../shared/schemas.ts";

// A saved conversation with the agent is the project's: any member continues
// it, so a save is merged into what is stored instead of replacing it. What
// was said, by whom and when stays as stored; a client only reports what
// became of an answer's edits since (the panel's own state), and adds new
// messages after the stored ones — its questions signed with the caller and
// the server's time.

export type Message = Record<string, unknown> & { id: string; role: string };

export interface Caller {
  id: string;
  name: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isMessage = (value: unknown): value is Message =>
  isRecord(value) &&
  typeof value.id === "string" &&
  (value.role === "user" || value.role === "assistant");

// JSON with sorted keys: stored messages come back from jsonb with their keys
// in another order.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// An answer's proposal after «Применить снова»: some of the same edits, in
// the same order (the ones that could not be written are left out), new ids
// for the same keys, more skipped. Anything else keeps the stored one — the
// page schema the edits were made for (`schema`, which decides whether they
// may be applied again) included: a save never changes it.
function followingProposal(stored: unknown, incoming: unknown): unknown {
  if (!isRecord(stored) || !isRecord(incoming)) return stored;
  const { edits, ids, skipped } = incoming;
  if (!Array.isArray(edits) || !Array.isArray(stored.edits)) return stored;
  const was = stored.edits.map(canonical);
  let at = 0;
  for (const edit of edits.map(canonical)) {
    while (at < was.length && was[at] !== edit) at++;
    if (at === was.length) return stored;
    at++;
  }
  if (!isRecord(ids) || !isRecord(stored.ids)) return stored;
  const keys = Object.keys(ids).sort();
  if (!same(keys, Object.keys(stored.ids).sort())) return stored;
  if (!Object.values(ids).every((id) => typeof id === "string" && uuidPattern.test(id))) {
    return stored;
  }
  if (typeof skipped !== "number" || !Number.isInteger(skipped) || skipped < 0) return stored;
  return { ...stored, edits, ids, skipped };
}

const defined = (fields: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

// What the panel changes on an answer once saved: its decision, the edits
// rolled back, what to outline, why something failed (gone when cleared).
const answerState = (message: Message) =>
  defined({
    decision: message.decision,
    rolledBack: message.rolledBack,
    touched: message.touched,
    error: message.error,
  });

const signed = (caller: Caller, now: Date) => ({ by: caller.name, at: now.toISOString() });

// A stored message with what the client may change on it: nothing but an
// answer's edits.
function continued(stored: Message, incoming: Message, caller: Caller, now: Date): Message {
  if (stored.role !== "assistant" || incoming.role !== "assistant") return stored;
  if (stored.proposal === undefined) return stored;
  const { proposal, rollback, decision, rolledBack, touched, error: _, ...fixed } = stored;
  const next: Message = {
    ...fixed,
    ...defined({ decision, rolledBack, touched }),
    ...answerState(incoming),
  };
  next.proposal = followingProposal(proposal, incoming.proposal);
  // Rolled back (more) now: signed by the caller.
  const rolled =
    isRecord(incoming.rollback) &&
    !same(incoming.rollback, rollback) &&
    (!same(incoming.rolledBack ?? [], rolledBack ?? []) || incoming.decision !== decision);
  if (rolled) next.rollback = signed(caller, now);
  else if (rollback !== undefined) next.rollback = rollback;
  return next;
}

// A message the server has not seen: a question is the caller's, asked now;
// an answer (only right after a question) is what the caller's stream gave,
// noted as added by them.
function added(incoming: Message, caller: Caller, now: Date): Message {
  const author = { id: caller.id, name: caller.name };
  if (incoming.role === "user") {
    const { id, text, selected, attachments } = incoming;
    return {
      id,
      role: "user",
      text,
      ...defined({ selected, attachments }),
      author,
      at: now.getTime(),
    };
  }
  const { id, text, proposal, rollback, startedAt, finishedAt } = incoming;
  return {
    id,
    role: "assistant",
    text,
    ...defined({ proposal, startedAt, finishedAt }),
    ...answerState(incoming),
    ...(isRecord(rollback) && { rollback: signed(caller, now) }),
    author,
  };
}

// Only the newest MAX_AGENT_IMAGES pictures keep their data (as the panel
// saves them; older ones keep their names).
function newestPictures(messages: Message[]): Message[] {
  let pictures = MAX_AGENT_IMAGES;
  return messages
    .toReversed()
    .map((message) => {
      if (!Array.isArray(message.attachments)) return message;
      const attachments = message.attachments.toReversed().map((file: unknown) => {
        if (!isRecord(file) || !isRecord(file.image)) return file;
        if (typeof file.image.data !== "string" || !file.image.data) return file;
        if (pictures > 0) {
          pictures--;
          return file;
        }
        return { ...file, image: { ...file.image, data: "" } };
      });
      return { ...message, attachments: attachments.toReversed() };
    })
    .toReversed();
}

// The conversation after a save: the stored messages in their order (none
// dropped, none moved), each with what the client may change on it, then
// the new ones; the newest MAX_SAVED_AGENT_MESSAGES of them.
export function mergeMessages(
  stored: readonly unknown[],
  incoming: readonly Message[],
  caller: Caller,
  now: Date,
): Message[] {
  const sent = new Map<string, Message>();
  for (const message of incoming) {
    if (isMessage(message) && !sent.has(message.id)) sent.set(message.id, message);
  }
  const known = new Set<string>();
  const merged: Message[] = [];
  for (const message of stored) {
    if (!isMessage(message)) continue;
    known.add(message.id);
    const update = sent.get(message.id);
    merged.push(update ? continued(message, update, caller, now) : message);
  }
  for (const message of sent.values()) {
    if (known.has(message.id)) continue;
    if (message.role === "assistant" && merged.at(-1)?.role !== "user") continue;
    merged.push(added(message, caller, now));
  }
  return newestPictures(merged).slice(-MAX_SAVED_AGENT_MESSAGES);
}

// The attached files' text in a conversation (pictures are counted apart).
export function attachedText(messages: readonly unknown[]): number {
  let total = 0;
  for (const message of messages) {
    if (!isRecord(message) || !Array.isArray(message.attachments)) continue;
    for (const file of message.attachments) {
      if (isRecord(file) && typeof file.text === "string") total += file.text.length;
    }
  }
  return total;
}
