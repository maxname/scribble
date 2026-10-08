import { strFromU8, unzipSync } from "fflate";
import {
  type PageFile,
  type ProjectManifest,
  pageFileSchema,
  projectManifestSchema,
} from "../shared/project-file.ts";
import { StoreError } from "./db/errors.ts";

export interface ProjectFile {
  manifest: ProjectManifest;
  pages: PageFile[];
  // Icon bytes by their id in the file.
  assets: Map<string, Uint8Array>;
}

const broken = (why: string): never => {
  throw new StoreError("bad_file", `not a scribble project file: ${why}`);
};

// Opens and checks a .scribble file (shared/project-file.ts). Anything off —
// not a ZIP, no or a foreign manifest, another version, a missing or invalid
// page file — is a "bad_file" error; icons are checked when imported.
export function readProjectFile(bytes: Uint8Array): ProjectFile {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    return broken("not a zip archive");
  }
  const json = (path: string): unknown => {
    const file = files[path] ?? broken(`${path} is missing`);
    try {
      return JSON.parse(strFromU8(file));
    } catch {
      return broken(`${path} is not JSON`);
    }
  };
  const manifest = projectManifestSchema.safeParse(json("manifest.json"));
  if (!manifest.success) {
    return broken("unsupported manifest");
  }
  const pages = manifest.data.pages.map((page) => {
    const parsed = pageFileSchema.safeParse(json(page.file));
    return parsed.success ? parsed.data : broken(`${page.file} is invalid`);
  });
  const assets = new Map<string, Uint8Array>();
  for (const asset of manifest.data.assets) {
    const file = files[asset.file];
    if (file) assets.set(asset.id, file);
  }
  return { manifest: manifest.data, pages, assets };
}
