// References stay within their page (decisions R4 and R3): a block's `ref`
// and a sequence participant's `ref` name a block of the same page, and
// project components (`componentRef`) come in a later stage. Pages saved by
// the version that referred across pages (96a58ea…5d3dec7) may hold
// references to blocks of other pages (`refPage`), component instances and
// the caches that version wrote into the page (`lostRef`, `refPage`); pages
// imported from a .scribble v3 file carry the same (shared/project-remap.ts).
// `referencesToLocal` is the conversion step (shared/page-schema.ts) that
// makes those local copies.
import type { MigrationContext } from "./page-schema.ts";

// The fields only the cross-page version wrote: dropped wherever they are.
const CACHES = ["refPage", "lostRef"] as const;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// A component instance, and a reference to anything but a node of this page
// (another page's block, or one deleted since), become local copies: the
// block keeps the name, form and icons it was drawn with (that version kept
// them in the block's own fields), a participant its name, kind and icon. A
// reference to a node of this page stays; the caches go. It reads only the
// page itself (it has no page id: a target present here is taken as this
// page's), so it is the same on every replica; a second run changes nothing.
export function referencesToLocal({ list, write }: MigrationContext): void {
  const nodes = list();
  const here = new Set(nodes.map(([id]) => id));
  const foreign = (ref: unknown) => typeof ref === "string" && !here.has(ref);
  for (const [id, node] of nodes) {
    const patch: Record<string, unknown> = {};
    for (const key of [...CACHES, "componentRef"]) {
      if (node.has(key)) patch[key] = undefined;
    }
    if (node.has("ref") && (node.has("componentRef") || foreign(node.get("ref")))) {
      patch.ref = undefined;
    }
    const sequence = node.get("sequence");
    if (node.get("type") === "sequence" && record(sequence)) {
      const participants = Array.isArray(sequence.participants) ? sequence.participants : [];
      let changed = false;
      const local = participants.map((participant: unknown) => {
        if (!record(participant)) return participant;
        const drop = [...CACHES, ...(foreign(participant.ref) ? ["ref"] : [])].filter(
          (key) => key in participant,
        );
        if (drop.length === 0) return participant;
        changed = true;
        return Object.fromEntries(
          Object.entries(participant).filter(([key]) => !drop.includes(key)),
        );
      });
      if (changed) patch.sequence = { ...sequence, participants: local };
    }
    if (Object.keys(patch).length > 0) write(id, patch);
  }
}
