// The project's diagrams as «+ Вставить» templates (shared/page-diagrams.ts):
// the open page's from its live document (read once each time the palette
// mounts), every other page's from the index the server stores with it — no
// other page's document is opened for them.
import { pageDiagrams } from "@shared/page-diagrams";
import { pageNodes } from "@shared/page-doc";
import { useMemo } from "react";
import { useProjectTemplates } from "@/api/queries";
import { useActivePage } from "./active-page";
import type { PaletteTemplate } from "./palette";

// This page's first, then the others' in the pages' order.
export function usePaletteTemplates(projectId: string): PaletteTemplate[] {
  const pageId = useActivePage((state) => state.pageId);
  const doc = useActivePage((state) => state.doc);
  const others = useProjectTemplates(projectId).data;
  const here = useMemo(
    () =>
      pageId && doc
        ? pageDiagrams(pageNodes(doc)).map(
            ({ id, kind, name, count }): PaletteTemplate => ({
              page: pageId,
              id,
              kind,
              name,
              count,
            }),
          )
        : [],
    [pageId, doc],
  );
  return useMemo(
    () => [
      ...here,
      ...(others ?? [])
        .filter((template) => template.page !== pageId)
        .map(
          ({ page, id, kind, name, count }): PaletteTemplate => ({ page, id, kind, name, count }),
        ),
    ],
    [here, others, pageId],
  );
}
