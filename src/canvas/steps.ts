// Step numbers (pure, the design's sheet 12): a numbered circle on a line or
// at a block («1», «2», «3a» for a sub-step) says in what order things
// happen; «Описание шагов» under the schema gathers the frame's steps in
// order, each with its own words (kept in the list itself), so a document can
// refer to them by number.
import type { StyledNode } from "./doc";
import { descendants, type FrameTree } from "./frames";

const STEP = /^\d{1,3}[a-zа-я]?$/i;

// A step number from untrusted data (null: none).
export function parseStep(value: unknown): string | null {
  return typeof value === "string" && STEP.test(value.trim()) ? value.trim().toLowerCase() : null;
}

// «2» before «3», «3» before «3a» before «3b», «10» after «9».
export function compareSteps(a: string, b: string): number {
  const number = (step: string) => Number.parseInt(step, 10);
  return number(a) - number(b) || a.localeCompare(b);
}

// The next step after the frame's last one («4» after «3a»).
export function nextStep(steps: readonly string[]): string {
  const last = steps.reduce((max, step) => Math.max(max, Number.parseInt(step, 10)), 0);
  return String(last + 1);
}

export interface StepsSettings {
  // The words for each step, by its number.
  descriptions?: Record<string, string>;
}

export interface StepRow {
  step: string;
  text: string;
}

export const MAX_STEP_TEXT = 500;

export function parseSteps(value: unknown): StepsSettings {
  const raw = (typeof value === "object" && value !== null ? value : {}) as {
    descriptions?: unknown;
  };
  if (typeof raw.descriptions !== "object" || raw.descriptions === null) return {};
  const descriptions: Record<string, string> = {};
  for (const [step, text] of Object.entries(raw.descriptions).slice(0, 200)) {
    const key = parseStep(step);
    if (key && typeof text === "string" && text.trim()) {
      descriptions[key] = text.slice(0, MAX_STEP_TEXT);
    }
  }
  return Object.keys(descriptions).length > 0 ? { descriptions } : {};
}

// Every step on the list's frame (on lines and blocks), once, in order.
export function frameSteps(
  list: StyledNode,
  nodes: readonly StyledNode[],
  tree: FrameTree,
): string[] {
  const frame = tree.parent.get(list.id);
  const inside = frame ? descendants(tree, [frame]) : null;
  const steps = new Set<string>();
  for (const node of nodes) {
    if (inside && !inside.has(node.id)) continue;
    if (!inside && tree.parent.has(node.id)) continue;
    if (node.step) steps.add(node.step);
  }
  return [...steps].sort(compareSteps);
}

export function stepRows(settings: StepsSettings, steps: readonly string[]): StepRow[] {
  return steps.map((step) => ({ step, text: settings.descriptions?.[step] ?? "" }));
}
