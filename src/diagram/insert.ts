import { useRef } from "react";
import { useAuth } from "react-oidc-context";
import { useNavigate } from "react-router";
import { useCreatePage, useUploadAssets } from "@/api/queries";
import { useActivePage } from "@/canvas/active-page";
import { addNode, type NewNode } from "@/canvas/doc";
import { openPageDoc } from "@/collab/open-page";
import type { Diagram } from "./model";

const MAX_IMAGE_BYTES = 512 * 1024;

// A picture redrawn as PNG (at most 256px on its longer side — icons show
// at 32px). As an <img> an SVG runs no scripts and loads nothing else.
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

export interface Prepared {
  nodes: { id: string; node: NewNode }[];
  width: number;
  height: number;
}

// Putting imported diagrams into the project: on the open page (to the right
// of what is there) or on a new page of their own; the source's pictures go
// to the project's images first.
export function useDiagramInsert(projectId: string) {
  const createPage = useCreatePage(projectId);
  const uploadAssets = useUploadAssets(projectId);
  const navigate = useNavigate();
  const auth = useAuth();
  const token = useRef("");
  token.current = auth.user?.access_token ?? "";

  // Data URL → library image id, for every picture in the diagrams. The
  // library takes PNG and safe SVG up to 512 KB: other pictures (JPEG, GIF,
  // WebP, big ones, SVGs it refuses) go in redrawn as PNG; one that still
  // fails is left out (its block stays without it) and counted.
  const uploadImages = async (
    diagrams: readonly Diagram[],
  ): Promise<{ ids: Map<string, string>; skipped: number }> => {
    const urls = [
      ...new Set(diagrams.flatMap((d) => d.nodes.flatMap((n) => (n.image ? [n.image] : [])))),
    ];
    const ids = new Map<string, string>();
    let skipped = 0;
    for (const [i, url] of urls.entries()) {
      const name = `drawio-${i + 1}`;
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
        const fits =
          (blob.type === "image/png" || blob.type === "image/svg+xml") &&
          blob.size <= MAX_IMAGE_BYTES;
        let id = fits ? await upload(blob).catch(() => undefined) : undefined;
        if (!id) id = await upload(await toPng(blob));
        if (id) ids.set(url, id);
        else skipped++;
      } catch {
        skipped++;
      }
    }
    return { ids, skipped };
  };

  const onPage = (prepared: Prepared) => {
    const editor = useActivePage.getState().editor;
    if (!editor) throw new Error("Откройте страницу, чтобы вставить диаграмму");
    editor.insertImported(prepared.nodes, prepared.width, prepared.height);
  };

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
