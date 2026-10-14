import { decodeProblem, MAX_ASSET_BYTES } from "@shared/image-size";
import { useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { useAuth } from "react-oidc-context";
import { useNavigate } from "react-router";
import { useApi } from "@/api/ApiProvider";
import { keys, useCreatePage, useUploadAssets } from "@/api/queries";
import type { AssetRecord } from "@/api/types";
import { type PageAccess, useActivePage } from "@/canvas/active-page";
import { addNode, type NewNode } from "@/canvas/doc";
import type { CanvasEditor } from "@/canvas/editor";
import { openPageDoc } from "@/collab/open-page";
import type { Diagram } from "./model";

// A picture redrawn as PNG (at most 256px on its longer side — icons show
// at 32px). As an <img> an SVG runs no scripts and loads nothing else. Only
// pictures that `decodeProblem` lets through get here (it decodes whole).
async function toPng(blob: Blob): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || 256;
    const h = img.naturalHeight || 256;
    const scale = Math.min(1, 256 / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((png) => (png ? resolve(png) : reject(new Error("png"))), "image/png"),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

// A short fingerprint of a picture's data URL (SHA-256, 16 hex digits).
async function fingerprint(url: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  return [...new Uint8Array(digest).slice(0, 8)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface Prepared {
  nodes: { id: string; node: NewNode }[];
  width: number;
  height: number;
}

// The nodes put on the open page; throws when it did not take them (the
// connection dropped, read-only), so the caller does not report success.
export function insertOnPage(
  editor: Pick<CanvasEditor, "insertImported"> | null,
  prepared: Prepared,
): void {
  if (!editor) throw new Error("Откройте страницу, чтобы вставить диаграмму");
  if (!editor.insertImported(prepared.nodes, prepared.width, prepared.height)) {
    throw new Error("Холст сейчас недоступен — нет связи. Попробуйте ещё раз.");
  }
}

// Why the open page cannot take a diagram now (null: it can).
export function onPageUnavailable(page: { editor: unknown; access: PageAccess }): string | null {
  if (!page.editor) return "Откройте страницу, чтобы вставить на неё";
  if (page.access === "view") return "Только просмотр — на эту страницу вставить нельзя";
  if (page.access === "offline") return "Нет связи с холстом — на эту страницу пока не вставить";
  return null;
}

// Putting imported diagrams into the project: on the open page (to the right
// of what is there) or on a new page of their own; the source's pictures go
// to the project's images first.
export function useDiagramInsert(projectId: string) {
  const createPage = useCreatePage(projectId);
  const uploadAssets = useUploadAssets(projectId);
  const navigate = useNavigate();
  const api = useApi();
  const queryClient = useQueryClient();
  const auth = useAuth();
  const token = useRef("");
  token.current = auth.user?.access_token ?? "";

  // Data URL → library image id, for every picture in the diagrams. Each
  // goes in named after a fingerprint of its data («drawio-<hash>»), so a
  // picture already in the library (an earlier or failed import of the same
  // file) is reused, not uploaded again. The library takes PNG and safe SVG
  // up to 512 KB: other pictures (JPEG, GIF, WebP, big ones, SVGs it refuses)
  // go in redrawn as PNG; one that still fails is left out (its block stays
  // without it) and counted — so is one too big to decode safely or of a kind
  // whose size cannot be read without decoding it (shared/image-size.ts).
  const uploadImages = async (
    diagrams: readonly Diagram[],
  ): Promise<{ ids: Map<string, string>; skipped: number }> => {
    const urls = [
      ...new Set(diagrams.flatMap((d) => d.nodes.flatMap((n) => (n.image ? [n.image] : [])))),
    ];
    const ids = new Map<string, string>();
    let skipped = 0;
    if (urls.length === 0) return { ids, skipped };
    const library = await queryClient.fetchQuery({
      queryKey: keys.assets(projectId),
      queryFn: () => api.get<AssetRecord[]>(`/projects/${projectId}/assets`),
      staleTime: 0,
    });
    const byName = new Map(
      library.map((asset) => [asset.name.replace(/\.(png|svg)$/i, ""), asset.id]),
    );
    for (const url of urls) {
      const name = `drawio-${await fingerprint(url)}`;
      const known = byName.get(name);
      if (known) {
        ids.set(url, known);
        continue;
      }
      const upload = async (blob: Blob) => {
        const svg = blob.type === "image/svg+xml";
        const file = new File([blob], `${name}.${svg ? "svg" : "png"}`, {
          type: svg ? "image/svg+xml" : "image/png",
        });
        const [record] = await uploadAssets.mutateAsync([file]);
        return record?.id;
      };
      try {
        const blob = await (await fetch(url)).blob();
        // Too big to decode safely, or of a kind whose size is unknown.
        if (decodeProblem(new Uint8Array(await blob.arrayBuffer()))) {
          skipped++;
          continue;
        }
        const fits =
          (blob.type === "image/png" || blob.type === "image/svg+xml") &&
          blob.size <= MAX_ASSET_BYTES;
        let id = fits ? await upload(blob).catch(() => undefined) : undefined;
        if (!id) id = await upload(await toPng(blob));
        if (id) {
          ids.set(url, id);
          byName.set(name, id);
        } else skipped++;
      } catch {
        skipped++;
      }
    }
    return { ids, skipped };
  };

  const onPage = (prepared: Prepared) => insertOnPage(useActivePage.getState().editor, prepared);

  // A new page with the nodes on it; returns its id.
  const newPage = async (name: string, prepared: Prepared): Promise<string> => {
    const page = await createPage.mutateAsync(name.slice(0, 120) || "Диаграмма");
    const opened = await openPageDoc(page.id, () => token.current);
    try {
      opened.doc.transact(() => {
        for (const { id, node } of prepared.nodes) addNode(opened.doc, node, id);
      });
      await opened.flush();
    } finally {
      opened.close();
    }
    return page.id;
  };

  const openPage = (pageId: string) => navigate(`/projects/${projectId}/pages/${pageId}`);

  return { uploadImages, onPage, newPage, openPage };
}
