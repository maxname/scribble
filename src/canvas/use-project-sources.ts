import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "react-oidc-context";
import type * as Y from "yjs";
import { openProjectDoc } from "@/collab/open-page";
import { ProjectSourcePool } from "./project-source-pool";
import { EMPTY_SOURCES } from "./project-sources";

const EMPTY = { sources: EMPTY_SOURCES, error: null };
const emptySnapshot = () => EMPTY;
const noSubscription = () => () => {};
export function useProjectSources(
  pages: readonly { id: string; name: string }[],
  components: readonly { id: string; name: string }[],
  current: { id: string; doc: Y.Doc | null },
) {
  const token = useRef("");
  token.current = useAuth().user?.access_token ?? "";
  const [pool, setPool] = useState<ProjectSourcePool | null>(null);
  // Construct subscriptions in an effect: strict-mode mount/cleanup is safe.
  useEffect(() => {
    if (!current.doc) return;
    const next = new ProjectSourcePool({ id: current.id, doc: current.doc }, (name, signal) =>
      openProjectDoc(name, () => token.current, signal),
    );
    setPool(next);
    return () => next.close();
  }, [current.id, current.doc]);
  const pageKey = JSON.stringify(pages.map(({ id, name }) => ({ id, name })));
  const componentKey = JSON.stringify(components.map(({ id, name }) => ({ id, name })));
  useEffect(() => {
    pool?.reconcile(JSON.parse(pageKey), JSON.parse(componentKey));
  }, [pool, pageKey, componentKey]);
  const state = useSyncExternalStore(
    pool?.subscribe ?? noSubscription,
    pool?.getSnapshot ?? emptySnapshot,
  );
  const retry = useCallback(() => pool?.retry(), [pool]);
  return { ...state, retry };
}
