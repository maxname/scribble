import { strToU8, zipSync } from "fflate";
import type { RawNode } from "../shared/preview.ts";
import {
  PROJECT_FILE_FORMAT,
  PROJECT_FILE_VERSION,
  type ProjectManifest,
} from "../shared/project-file.ts";

export interface ExportData {
  name: string;
  pages: { name: string; nodes: RawNode[] }[];
  assets: { id: string; name: string; mime: "image/png" | "image/svg+xml"; data: Uint8Array }[];
  presets: { name: string; style: Record<string, unknown> }[];
  colors: string[];
}

const EXTENSIONS = { "image/png": "png", "image/svg+xml": "svg" } as const;

// The .scribble file (shared/project-file.ts): manifest, page files, icons.
export function buildProjectFile(data: ExportData, now = new Date()): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const manifest: ProjectManifest = {
    format: PROJECT_FILE_FORMAT,
    version: PROJECT_FILE_VERSION,
    exportedAt: now.toISOString(),
    project: { name: data.name },
    pages: data.pages.map((page, index) => {
      const file = `pages/${index + 1}.json`;
      files[file] = strToU8(JSON.stringify({ nodes: page.nodes }));
      return { name: page.name, file };
    }),
    assets: data.assets.map((asset) => {
      const file = `icons/${asset.id}.${EXTENSIONS[asset.mime]}`;
      files[file] = asset.data;
      return { id: asset.id, name: asset.name, mime: asset.mime, file };
    }),
    presets: data.presets,
    colors: data.colors,
  };
  files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2));
  // Images are compressed already; JSON compresses well.
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, bytes]) => [
        path,
        [bytes, { level: path.startsWith("icons/") ? 0 : 6 }],
      ]),
    ),
  );
}
