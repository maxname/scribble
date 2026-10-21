import type { StyledNode } from "@/canvas/doc";
import { type Proposal, resolver } from "./edits";

// A participant of a sequence the agent left local: it stands for no block
// on the page (the agent names participants after blocks to link them:
// src/canvas/convert.ts `linkParticipants`; one it found no block for is
// its own). The result card offers to add a block for it.
export interface LocalParticipant {
  sequence: string;
  participant: string;
  name: string;
}

// The local participants of the sequences an answer added or rewrote, in
// their order, read from the page as it is now: one linked since (a block
// made for it, or linked by hand) is not there any more, nor is a sequence
// gone since. A participant whose block was deleted keeps its link (it is
// lost, not local: undoing the deletion brings the block back).
export function localParticipants(
  proposal: Pick<Proposal, "edits" | "ids">,
  nodes: readonly StyledNode[],
): LocalParticipant[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const resolve = resolver(nodes, proposal.ids);
  const sequences = new Set<string>();
  for (const edit of proposal.edits) {
    const id =
      edit.op === "add" && edit.type === "sequence"
        ? proposal.ids[edit.key]
        : edit.op === "set" && edit.mermaid !== undefined
          ? resolve(edit.id)
          : null;
    if (id && byId.get(id)?.type === "sequence") sequences.add(id);
  }
  return [...sequences].flatMap((id) => {
    const node = byId.get(id);
    const participants = node?.type === "sequence" ? (node.sequence?.participants ?? []) : [];
    return participants
      .filter((participant) => !participant.ref)
      .map((participant) => ({
        sequence: id,
        participant: participant.id,
        name: participant.name,
      }));
  });
}
