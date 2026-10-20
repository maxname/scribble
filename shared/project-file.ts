// The .scribble project file: a ZIP with `manifest.json`, one JSON file per
// page (its nodes as stored in the page document, in z-order, and the page
// schema they follow) and the project's icons as files. Written by the
// export, read by the import (and by the browser to check a file before
// importing it).
//
// Version 3 adds original page ids and separate component master documents.
// Version 2+ page files carry `schema` (shared/page-schema.ts); version 1
// files have none: their pages follow schema 0. Pages are converted when
// they are imported (server/db/import.ts); a page of a newer schema than
// this scribble's is refused («too_new»).
import { strFromU8 } from "fflate";
import { z } from "zod";
import { MAX_DOCUMENT_BYTES } from "./collab-limits.ts";
import { MAX_ASSET_BYTES } from "./image-size.ts";
import { migrateNodes } from "./page-doc.ts";
import { PAGE_SCHEMA } from "./page-schema.ts";
import { unzipEntry, type ZipEntry, ZipError, zipEntries } from "./zip.ts";

export const PROJECT_FILE_FORMAT = "scribble";
// What the export writes; the import reads these.
export const PROJECT_FILE_VERSION = 3;
export const PROJECT_FILE_VERSIONS = [1, 2, 3] as const;
export const PROJECT_FILE_EXTENSION = ".scribble";
// The biggest file the import takes.
export const MAX_PROJECT_FILE_BYTES = 50 * 1024 * 1024;
// Bounds on what one file may hold. A project holds at most as many pages
// (server/db/pages.ts), so every project can be exported and imported again.
export const MAX_FILE_PAGES = 200;
export const MAX_FILE_ASSETS = 500;
export const MAX_FILE_COMPONENTS = 500;
export const MAX_PAGE_NODES = 20_000;
// Bounds on what it unpacks to (sizes as the archive declares them, checked
// before anything is inflated; an entry that outgrows its declared size is
// refused as it inflates). Icons over the library's limit are left out.
export const MAX_MANIFEST_BYTES = 1024 * 1024;
// A page file: as big as a page document may grow (shared/collab-limits.ts).
export const MAX_PAGE_FILE_BYTES = MAX_DOCUMENT_BYTES;
export const MAX_UNPACKED_BYTES = 256 * 1024 * 1024;
// Files in the archive at all (the manifest lists ≤ 1201; room for folders
// and the like a re-zipped file picks up).
export const MAX_ARCHIVE_ENTRIES = 4096;

const fileName = z.string().min(1).max(200);

export const projectManifestSchema = z.object({
  format: z.literal(PROJECT_FILE_FORMAT),
  version: z.literal(PROJECT_FILE_VERSIONS),
  exportedAt: z.string().max(64),
  project: z.object({ name: z.string().min(1).max(120) }),
  pages: z
    .array(
      z.object({
        id: z.string().min(1).max(64).optional(),
        name: z.string().min(1).max(120),
        file: fileName,
      }),
    )
    .min(1)
    .max(MAX_FILE_PAGES),
  components: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        name: z.string().min(1).max(120),
        file: fileName,
        deleted: z.boolean().optional(),
      }),
    )
    .max(MAX_FILE_COMPONENTS)
    .optional(),
  assets: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        name: z.string().min(1).max(120),
        mime: z.enum(["image/png", "image/svg+xml"]),
        file: fileName,
      }),
    )
    .max(MAX_FILE_ASSETS),
  // Saved project styles; validated again (nodeStyleSchema) when imported.
  presets: z
    .array(z.object({ name: z.string().min(1).max(120), style: z.record(z.string(), z.unknown()) }))
    .max(100),
  colors: z.array(z.string().regex(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i)).max(48),
});
export type ProjectManifest = z.infer<typeof projectManifestSchema>;

// A page file: nodes with their ids, as flat field records (doc.ts layout),
// and (version 2) the page schema they follow.
export const pageFileSchema = z.object({
  schema: z.number().int().min(0).optional(),
  nodes: z
    .array(z.record(z.string(), z.unknown()).and(z.object({ id: z.string().min(1).max(64) })))
    .max(MAX_PAGE_NODES),
});
export type PageFile = z.infer<typeof pageFileSchema>;
// A page as read from a file: the schema its nodes follow always said (0 for
// a version 1 file; a version 2 page without one counts as 0 too).
export type FilePage = PageFile & { schema: number };

// A file that is not a readable .scribble file («bad_file»), that unpacks
// to more than the bounds above («too_large»), or that holds pages saved by
// a newer scribble than this one («too_new»).
export class ProjectFileError extends Error {
  readonly code: "bad_file" | "too_large" | "too_new";

  constructor(code: ProjectFileError["code"], message: string) {
    super(message);
    this.name = "ProjectFileError";
    this.code = code;
  }
}

export interface ProjectArchive {
  manifest: ProjectManifest;
  pages: FilePage[];
  components?: FilePage[];
  // Icon bytes by their id in the file. Icons the file lacks or that are
  // over the library's limit are left out (blocks keep a placeholder).
  assets: Map<string, Uint8Array>;
}

const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

// Opens and checks a .scribble file, never unpacking more than the bounds
// above, in two passes: the manifest alone, then only the files it lists —
// pages, and icons unless `icons` is false (the browser's check does not need
// them); nothing else in the archive is inflated. Throws ProjectFileError.
export function readProjectArchive(bytes: Uint8Array, { icons = true } = {}): ProjectArchive {
  const broken = (why: string): never => {
    throw new ProjectFileError("bad_file", why);
  };
  const tooLarge = (why: string): never => {
    throw new ProjectFileError("too_large", why);
  };
  const unzip = <T>(read: () => T): T => {
    try {
      return read();
    } catch (error) {
      if (!(error instanceof ZipError)) throw error;
      return error.tooLarge ? tooLarge(error.message) : broken(error.message);
    }
  };
  const entries = unzip(() => zipEntries(bytes, MAX_ARCHIVE_ENTRIES));
  const entry = (path: string): ZipEntry | undefined => {
    const found = entries.get(path);
    return found === null ? broken(`${path} is in the archive twice`) : found;
  };
  const json = (found: ZipEntry): unknown => {
    const data = unzip(() => unzipEntry(bytes, found));
    try {
      return JSON.parse(strFromU8(data));
    } catch {
      return broken(`${found.name} is not JSON`);
    }
  };

  // The manifest alone.
  const head = entry("manifest.json") ?? broken("manifest.json is missing");
  if (head.size > MAX_MANIFEST_BYTES) {
    tooLarge(`manifest.json is larger than ${megabytes(MAX_MANIFEST_BYTES)}`);
  }
  const parsed = projectManifestSchema.safeParse(json(head));
  if (!parsed.success) {
    return broken("unsupported manifest");
  }
  const manifest = parsed.data;

  // Then what it lists, each file once, sizes checked before inflating any.
  const components = manifest.components ?? [];
  const listed = [...manifest.pages, ...components, ...manifest.assets].map((item) => item.file);
  const distinct = new Set(listed);
  if (distinct.size !== listed.length || distinct.has(head.name)) {
    broken("the manifest lists a file twice");
  }
  for (const items of [manifest.pages, components, manifest.assets]) {
    const ids = items.flatMap((item) => (item.id ? [item.id] : []));
    if (new Set(ids).size !== ids.length) broken("the manifest lists an id twice");
  }
  const pageEntries = [...manifest.pages, ...components].map((page) => {
    const found = entry(page.file) ?? broken(`${page.file} is missing`);
    if (found.size > MAX_PAGE_FILE_BYTES) {
      tooLarge(`${page.file} is larger than ${megabytes(MAX_PAGE_FILE_BYTES)}`);
    }
    return found;
  });
  const iconEntries = manifest.assets.flatMap((asset) => {
    const found = entry(asset.file);
    return found && found.size <= MAX_ASSET_BYTES ? [{ id: asset.id, found }] : [];
  });
  const total = [head, ...pageEntries, ...iconEntries.map((icon) => icon.found)].reduce(
    (sum, found) => sum + found.size,
    0,
  );
  if (total > MAX_UNPACKED_BYTES) {
    tooLarge(`the project unpacks to more than ${megabytes(MAX_UNPACKED_BYTES)}`);
  }

  const pages = pageEntries.map((found): FilePage => {
    const page = pageFileSchema.safeParse(json(found));
    if (!page.success) return broken(`${found.name} is invalid`);
    const schema = manifest.version === 1 ? 0 : (page.data.schema ?? 0);
    if (schema > PAGE_SCHEMA) {
      throw new ProjectFileError(
        "too_new",
        `${found.name} was saved by a newer version of scribble (page schema ${schema}, this one reads up to ${PAGE_SCHEMA})`,
      );
    }
    return { ...page.data, schema };
  });
  const assets = new Map<string, Uint8Array>();
  if (icons) {
    for (const { id, found } of iconEntries)
      assets.set(
        id,
        unzip(() => unzipEntry(bytes, found)),
      );
  }
  return {
    manifest,
    pages: pages.slice(0, manifest.pages.length),
    components: pages.slice(manifest.pages.length),
    assets,
  };
}

// What a file holds, for the import dialog («2 страницы · 3 фрейма · 11 иконок»).
export interface ProjectFileSummary {
  name: string;
  pages: number;
  frames: number;
  icons: number;
  // Icons that blocks use but the file does not contain.
  missingIcons: number;
}

// Pages of an older schema are counted as the import will have them
// (converted: migrateNodes); a page file without a schema counts as schema 0.
export function summarizeProjectFile(
  manifest: ProjectManifest,
  pages: readonly PageFile[],
): ProjectFileSummary {
  const included = new Set(manifest.assets.map((asset) => asset.id));
  const used = new Set<string>();
  let frames = 0;
  for (const page of pages) {
    for (const node of migrateNodes(page.nodes, page.schema ?? 0)) {
      if (node.type === "frame") frames++;
      if (Array.isArray(node.icons)) {
        for (const id of node.icons) if (typeof id === "string") used.add(id);
      }
      const sequence = node.sequence as { participants?: { icons?: unknown[] }[] } | undefined;
      if (Array.isArray(sequence?.participants))
        for (const participant of sequence.participants)
          if (Array.isArray(participant?.icons))
            for (const id of participant.icons) if (typeof id === "string") used.add(id);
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
