// Projects with content made without the UI: a .scribble file built here
// (shared/project-file.ts) and imported (`createProject({ pages })`).

import { randomUUID } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import type { StoredNode } from "./api.ts";

export interface FilePage {
  name: string;
  // In z-order, as a page file holds them.
  nodes: StoredNode[];
}

// A .scribble file holding these pages, without icons or styles. Version 1 on
// purpose (its pages follow page schema 0 and are converted on import), so
// the browser tests import an old file too.
export function projectFile(name: string, pages: readonly FilePage[]): Uint8Array {
  const manifest = {
    format: "scribble",
    version: 1,
    exportedAt: new Date().toISOString(),
    project: { name },
    pages: pages.map((page, index) => ({ name: page.name, file: `pages/${index + 1}.json` })),
    assets: [],
    presets: [],
    colors: [],
  };
  return zipSync({
    "manifest.json": strToU8(JSON.stringify(manifest)),
    ...Object.fromEntries(
      pages.map((page, index) => [
        `pages/${index + 1}.json`,
        strToU8(JSON.stringify({ nodes: page.nodes })),
      ]),
    ),
  });
}

// A borderless block: its picture is exactly its box.
const BLOCK = { strokeStyle: "none", fillStyle: "solid", fillColor: "#dbeafe", shadow: false };
// As new frames are drawn (src/canvas/style.ts FRAME_STYLE).
const FRAME = { strokeColor: "#ddd8d5", strokeWidth: 1, fillStyle: "solid", fillColor: "paper" };
export const BLOCK_SIZE = { width: 160, height: 96 };
const GAP = 64;

// `count` blocks in rows of four from (x, y), each joined to the next by a
// line, in `parent` (a frame) or on the page. The picture of them all is
// `blocksExtent(count)` (the lines run between the blocks, inside it).
export function blocks(count: number, x: number, y: number, parent?: string): StoredNode[] {
  const nodes: StoredNode[] = [];
  for (let index = 0; index < count; index++) {
    nodes.push({
      id: randomUUID(),
      type: "rect",
      x: x + (index % 4) * (BLOCK_SIZE.width + GAP),
      y: y + Math.floor(index / 4) * (BLOCK_SIZE.height + GAP),
      ...BLOCK_SIZE,
      ...BLOCK,
      text: `Блок ${index + 1}`,
      ...(parent && { parent }),
    });
  }
  const lines = nodes.slice(1).map((node, index) => {
    const from = nodes[index] as StoredNode;
    return {
      id: randomUUID(),
      type: "line",
      x1: (from.x ?? 0) + BLOCK_SIZE.width / 2,
      y1: (from.y ?? 0) + BLOCK_SIZE.height / 2,
      x2: (node.x ?? 0) + BLOCK_SIZE.width / 2,
      y2: (node.y ?? 0) + BLOCK_SIZE.height / 2,
      startBinding: { nodeId: from.id, side: null },
      endBinding: { nodeId: node.id, side: null },
      routing: "orthogonal",
    };
  });
  return [...nodes, ...lines];
}

// The world size of `count` blocks laid out by `blocks`.
export function blocksExtent(count: number): { width: number; height: number } {
  const columns = Math.min(4, count);
  const rows = Math.ceil(count / 4);
  return {
    width: columns * BLOCK_SIZE.width + (columns - 1) * GAP,
    height: rows * BLOCK_SIZE.height + (rows - 1) * GAP,
  };
}

// A page of frames side by side, each holding `perFrame` blocks.
export function framesPage(name: string, frames: readonly string[], perFrame: number): FilePage {
  const extent = blocksExtent(perFrame);
  const width = extent.width + 2 * GAP;
  const height = extent.height + 2 * GAP;
  return {
    name,
    nodes: frames.flatMap((frameName, index) => {
      const id = randomUUID();
      const x = index * (width + GAP);
      return [
        {
          id,
          type: "frame",
          frameType: "schema",
          x,
          y: 0,
          width,
          height,
          text: frameName,
          ...FRAME,
        },
        ...blocks(perFrame, x + GAP, GAP, id),
      ];
    }),
  };
}
