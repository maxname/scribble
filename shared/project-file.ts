// The .scribble project file: a ZIP with `manifest.json`, one JSON file per
// page (its nodes as stored in the page document, in z-order) and the
// project's icons as files. Written by the export, read by the import (and
// by the browser to check a file before importing it).
import { z } from "zod";

export const PROJECT_FILE_FORMAT = "scribble";
export const PROJECT_FILE_VERSION = 1;
export const PROJECT_FILE_EXTENSION = ".scribble";
// The biggest file the import takes.
export const MAX_PROJECT_FILE_BYTES = 50 * 1024 * 1024;
// Bounds on what one file may hold.
export const MAX_FILE_PAGES = 200;
export const MAX_PAGE_NODES = 20_000;

const fileName = z.string().min(1).max(200);

export const projectManifestSchema = z.object({
  format: z.literal(PROJECT_FILE_FORMAT),
  version: z.literal(PROJECT_FILE_VERSION),
  exportedAt: z.string().max(64),
  project: z.object({ name: z.string().min(1).max(120) }),
  pages: z
    .array(z.object({ name: z.string().min(1).max(120), file: fileName }))
    .min(1)
    .max(MAX_FILE_PAGES),
  assets: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        name: z.string().min(1).max(120),
        mime: z.enum(["image/png", "image/svg+xml"]),
        file: fileName,
      }),
    )
    .max(500),
  // Saved project styles; validated again (nodeStyleSchema) when imported.
  presets: z
    .array(z.object({ name: z.string().min(1).max(120), style: z.record(z.string(), z.unknown()) }))
    .max(100),
  colors: z.array(z.string().regex(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i)).max(48),
});
export type ProjectManifest = z.infer<typeof projectManifestSchema>;

// A page file: nodes with their ids, as flat field records (doc.ts layout).
export const pageFileSchema = z.object({
  nodes: z
    .array(z.record(z.string(), z.unknown()).and(z.object({ id: z.string().min(1).max(64) })))
    .max(MAX_PAGE_NODES),
});
export type PageFile = z.infer<typeof pageFileSchema>;

// What a file holds, for the import dialog («2 страницы · 3 фрейма · 11 иконок»).
export interface ProjectFileSummary {
  name: string;
  pages: number;
  frames: number;
  icons: number;
  // Icons that blocks use but the file does not contain.
  missingIcons: number;
}

export function summarizeProjectFile(
  manifest: ProjectManifest,
  pages: readonly PageFile[],
): ProjectFileSummary {
  const included = new Set(manifest.assets.map((asset) => asset.id));
  const used = new Set<string>();
  let frames = 0;
  for (const page of pages) {
    for (const node of page.nodes) {
      if (node.type === "frame") frames++;
      if (Array.isArray(node.icons)) {
        for (const id of node.icons) if (typeof id === "string") used.add(id);
      }
    }
  }
  return {
    name: manifest.project.name,
    pages: manifest.pages.length,
    frames,
    icons: manifest.assets.length,
    missingIcons: [...used].filter((id) => !included.has(id)).length,
  };
}

// A file name for the project: "Q4 roadmap" → "q4-roadmap.scribble".
export function projectFileName(name: string, extension = PROJECT_FILE_EXTENSION): string {
  const slug = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${slug || "project"}${extension}`;
}
