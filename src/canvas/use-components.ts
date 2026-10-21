// The project's components on an open page (components.ts): the list with
// this tab's pending master writes on top, as the editor draws instances;
// saving a block as a component; writing a master changed through an
// instance. Master documents are opened for one write and closed
// (src/collab/component-doc.ts) — never kept open beside the page.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { useAuth } from "react-oidc-context";
import { toast } from "sonner";
import { useApi } from "@/api/ApiProvider";
import { keys, useComponents } from "@/api/queries";
import type { Component } from "@/api/types";
import { writeMasterPatch, writeNewMaster } from "@/collab/component-doc";
import { toastError } from "@/lib/notify";
import {
  type ComponentIndex,
  componentForm,
  componentIndex,
  componentName,
  componentTint,
  masterNode,
  type PendingMaster,
  type ProjectComponent,
  withPending,
} from "./components";
import type { StyledNode } from "./doc";
import type { ShapeNode } from "./geometry";
import { type PaletteComponent, TINTS } from "./palette";

// This tab's writes the list may not show yet (by component id), and the
// mounted lists to tell when they change.
const pending = new Map<string, PendingMaster>();
const listeners = new Set<() => void>();

function remember(id: string, write: Omit<PendingMaster, "at">): void {
  const before = pending.get(id);
  pending.set(id, {
    master: write.master ?? before?.master,
    patch: { ...before?.patch, ...write.patch },
    at: Date.now(),
  });
  for (const listener of listeners) listener();
}

// The palette's and the smart block's view of a component.
export function paletteComponent(component: ProjectComponent): PaletteComponent {
  return {
    id: component.id,
    name: component.name,
    form: componentForm(component),
    tint: componentTint(component, TINTS.gray),
  };
}

// The components as the page draws them: `index` for the editor (instances
// show their masters), `palette` for the palette (those with a master: the
// others have nothing to put in yet). `live`: read again every 30 s.
export function useProjectComponents(projectId: string, { live = false } = {}) {
  const query = useComponents(projectId, { live });
  const [version, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(bump);
    return () => void listeners.delete(bump);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` marks this tab's pending writes.
  const index: ComponentIndex = useMemo(() => {
    const { list, settled } = withPending(query.data ?? [], pending, Date.now());
    for (const id of settled) pending.delete(id);
    return componentIndex(list);
  }, [query.data, version]);
  const palette = useMemo(
    () => [...index.values()].filter((c) => c.master).map(paletteComponent),
    [index],
  );
  return { index, palette, list: query.data };
}

// «Сохранить как компонент»: a component named after the block, its master
// written into its document, then the block made its instance (`instance`:
// the editor's makeInstance, one undo step). If any step fails the
// component is deleted again.
export function useSaveComponent(projectId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const auth = useAuth();
  const token = useRef(auth.user?.access_token ?? "");
  token.current = auth.user?.access_token ?? "";
  const busy = useRef(false);
  return useCallback(
    async (
      block: StyledNode & ShapeNode,
      instance: (component: ProjectComponent) => boolean,
    ): Promise<void> => {
      if (busy.current) return;
      busy.current = true;
      const name = componentName(block);
      let created: Component | undefined;
      try {
        created = await api.post<Component>(`/projects/${projectId}/components`, { name });
        const master = masterNode(block);
        await writeNewMaster(created.id, master, () => token.current);
        const listed = { ...created, master };
        const [component] = componentIndex([listed]).values();
        // Listed at once, its master laid over as pending: the server derives
        // it a few seconds later, and only a master the server lists settles
        // the write (listed here with one, it would settle at once and a read
        // coming back before the server stored it would drop the master).
        remember(created.id, { master, patch: {} });
        const unlisted: Component = { ...created, master: null };
        queryClient.setQueryData<Component[]>(keys.components(projectId), (list) => [
          ...(list ?? []),
          unlisted,
        ]);
        if (!component || !instance(component)) throw new Error("Блок уже не на странице");
        await queryClient.invalidateQueries({ queryKey: keys.components(projectId), exact: true });
        toast.success(`«${name}» — компонент проекта`);
      } catch (error) {
        if (created) {
          pending.delete(created.id);
          await api.delete(`/projects/${projectId}/components/${created.id}`).catch(() => {});
          void queryClient.invalidateQueries({
            queryKey: keys.components(projectId),
            exact: true,
          });
        }
        toastError(error, "Не удалось сохранить компонент");
      } finally {
        busy.current = false;
      }
    },
    [api, projectId, queryClient],
  );
}

// A master changed through an instance (the editor's onComponentEdit): kept
// as pending (the page goes on showing it), written into the component's
// document, then the list is read again. An undo on the page does not undo
// it — the notice says so.
export function useEditMaster(projectId: string, names: () => ComponentIndex) {
  const queryClient = useQueryClient();
  const auth = useAuth();
  const token = useRef(auth.user?.access_token ?? "");
  token.current = auth.user?.access_token ?? "";
  return useCallback(
    (id: string, patch: Record<string, unknown>) => {
      remember(id, { patch });
      const name = names().get(id)?.name ?? "компонент";
      void writeMasterPatch(id, patch, () => token.current).then(
        () => {
          toast(`Изменён компонент «${name}» — во всех экземплярах`, {
            id: `component-edit:${id}`,
          });
          void queryClient.invalidateQueries({
            queryKey: keys.components(projectId),
            exact: true,
          });
        },
        (error: unknown) => {
          pending.delete(id);
          for (const listener of listeners) listener();
          toastError(error, `Компонент «${name}» не изменился`);
        },
      );
    },
    [names, projectId, queryClient],
  );
}
