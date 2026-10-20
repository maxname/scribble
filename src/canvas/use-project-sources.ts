import { useEffect, useRef, useState } from "react";
import { useAuth } from "react-oidc-context";
import type * as Y from "yjs";
import type { Component } from "@/api/types";
import { type OpenPage, openPageDoc, openProjectDoc } from "@/collab/open-page";
import { observeNodes } from "./doc";
import { EMPTY_SOURCES, type ProjectSources, type SourceDocument } from "./project-sources";

// Keep the project's sources live while its editor is open. Four connections
// start together; cancellation closes both pending and established providers.
export function useProjectSources(
  pages: readonly { id: string; name: string }[],
  components: readonly Component[],
  current: { id: string; doc: Y.Doc | null },
) {
  const token = useRef("");
  token.current = useAuth().user?.access_token ?? "";
  const [sources, setSources] = useState<ProjectSources>(EMPTY_SOURCES);
  const [error, setError] = useState<string | null>(null);
  const pageKey = JSON.stringify(pages.map(({ id, name }) => ({ id, name })));
  const componentKey = JSON.stringify(components.map(({ id, name }) => ({ id, name })));
  useEffect(() => {
    if (!current.doc) return;
    const abort = new AbortController();
    const opened: OpenPage[] = [];
    const stops: (() => void)[] = [];
    const pageList = JSON.parse(pageKey) as { id: string; name: string }[];
    const componentList = JSON.parse(componentKey) as { id: string; name: string }[];
    const loadedPages: SourceDocument[] = [];
    const loadedComponents: SourceDocument[] = [];
    const publish = () => {
      if (!abort.signal.aborted)
        setSources({ pages: [...loadedPages], components: [...loadedComponents] });
    };
    const own = pageList.find((page) => page.id === current.id);
    loadedPages.push({ id: current.id, name: own?.name ?? "Страница", doc: current.doc });
    stops.push(observeNodes(current.doc, publish));
    publish();
    setError(null);
    const jobs = [
      ...pageList
        .filter((page) => page.id !== current.id)
        .map((page) => ({ ...page, kind: "page" as const })),
      ...componentList.map((component) => ({ ...component, kind: "component" as const })),
    ];
    const worker = async () => {
      for (let job = jobs.shift(); job && !abort.signal.aborted; job = jobs.shift()) {
        try {
          const connection = await (job.kind === "page"
            ? openPageDoc(job.id, () => token.current, abort.signal)
            : openProjectDoc(`component:${job.id}`, () => token.current, abort.signal));
          if (abort.signal.aborted) {
            connection.close();
            return;
          }
          opened.push(connection);
          (job.kind === "page" ? loadedPages : loadedComponents).push({
            ...job,
            doc: connection.doc,
          });
          stops.push(observeNodes(connection.doc, publish));
          publish();
        } catch {
          if (!abort.signal.aborted)
            setError("Не все источники проекта загрузились. Существующие ссылки сохраняются.");
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
    return () => {
      abort.abort();
      for (const stop of stops) stop();
      for (const connection of opened) connection.close();
    };
  }, [pageKey, componentKey, current.id, current.doc]);
  return { sources, error };
}
