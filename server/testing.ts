// Fixtures for tests (not used by the app).
import {
  EXPORT_SLICE_BYTES,
  type ExportAsset,
  type ExportPlan,
  type ExportSource,
  type ExportStyles,
} from "./export.ts";

// A project as the database holds it: pages as their stored documents (null:
// never stored).
export interface StoredProject extends ExportStyles {
  name: string;
  pages: { id?: string; name: string; state: Uint8Array | null }[];
  assets: ExportAsset[];
}

let planned = 0;

// What the export reads of `project` (server/db/export.ts, in memory): its
// plan (page ids unique across calls), and its pages in slices of
// `sliceBytes` and icons as asked for — as `project` is when they are read,
// not as planned, and only what fits the room asked for —, each read counted
// in `reads`.
export function memoryExport(project: StoredProject, sliceBytes = EXPORT_SLICE_BYTES) {
  const pageIds = project.pages.map((page) => page.id ?? `page-${++planned}`);
  const reads = { slices: 0, assetBatches: 0 };
  const plan: ExportPlan = {
    name: project.name,
    pages: project.pages.map((page, index) => ({
      id: pageIds[index] as string,
      name: page.name,
      bytes: page.state?.length ?? 0,
    })),
    assets: project.assets.map(({ id, name, mime, data }) => ({
      id,
      name,
      mime,
      bytes: data.length,
    })),
    presets: project.presets,
    colors: project.colors,
  };
  const source: ExportSource = {
    async page(pageId, room, each) {
      const state = project.pages[pageIds.indexOf(pageId)]?.state;
      if (!state || state.length > room) return state?.length ?? 0;
      for (let at = 0; at < state.length; at += sliceBytes) {
        reads.slices++;
        // A copy, as read from the database (handed over to the worker).
        await each(state.slice(at, at + sliceBytes), state.length);
      }
      return state.length;
    },
    async assets(ids, room) {
      const found = project.assets.filter((asset) => ids.includes(asset.id));
      const bytes = found.reduce((sum, asset) => sum + asset.data.length, 0);
      if (bytes > room) return { bytes, files: new Map() };
      reads.assetBatches++;
      return { bytes, files: new Map(found.map((asset) => [asset.id, asset.data.slice()])) };
    },
  };
  return { plan, source, reads };
}
