import { useRef } from "react";
import { useAuth } from "react-oidc-context";
import { useNavigate } from "react-router";
import { useCreatePage, useUploadAssets } from "@/api/queries";
import { useActivePage } from "@/canvas/active-page";
import { addNode, type NewNode } from "@/canvas/doc";
import { openPageDoc } from "@/collab/open-page";
import type { Diagram } from "./model";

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

  // Data URL → library image id, for every picture in the diagrams.
  const uploadImages = async (diagrams: readonly Diagram[]): Promise<Map<string, string>> => {
    const urls = [
      ...new Set(diagrams.flatMap((d) => d.nodes.flatMap((n) => (n.image ? [n.image] : [])))),
    ];
    const ids = new Map<string, string>();
    if (urls.length === 0) return ids;
    const files = await Promise.all(
      urls.map(async (url, i) => {
        const blob = await (await fetch(url)).blob();
        const type = blob.type === "image/svg+xml" ? "image/svg+xml" : "image/png";
        return new File([blob], `drawio-${i + 1}.${type === "image/png" ? "png" : "svg"}`, {
          type,
        });
      }),
    );
    const records = await uploadAssets.mutateAsync(files);
    for (const [i, record] of records.entries()) ids.set(urls[i] as string, record.id);
    return ids;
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
