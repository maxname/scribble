// What the «+ Вставить» palette puts in (its `onChoose`, a tile dropped on
// the canvas): the project's components as instances, catalog blocks with
// their icons — saved to the project's library once (iconify.ts), fetched
// after the block is in —, diagrams, copies of the project's diagrams
// (templates: this page's read from its document, another page's fetched
// from the server's index), a block for an icon; the agent and the diagram
// import it opens; the user's recent inserts (this browser, palette.ts
// `pushRecent`).
import { pageNodes } from "@shared/page-doc";
import type { RawNode } from "@shared/preview";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "react-oidc-context";
import { toast } from "sonner";
import { useApi } from "@/api/ApiProvider";
import { fetchTemplateNode, useAssets, useUploadAssets } from "@/api/queries";
import { toastError } from "@/lib/notify";
import { useActivePage } from "./active-page";
// Type-only: the editor (and Pixi.js) load lazily in their own chunk.
import type { CanvasEditor } from "./editor";
import type { Point } from "./geometry";
import { useUploadPicker } from "./IconLibrary";
import { iconifyEnabled, savedIcon, saveIconifyIcon } from "./iconify";
import { iconKind, itemKey, type PaletteItem, parseRecent, pushRecent } from "./palette";
import { templateCopy } from "./templates";

const recentKey = (userId: string) => `scribble-insert-recent:${userId}`;

function loadRecent(userId: string | undefined): string[] {
  if (!userId) return [];
  try {
    return parseRecent(JSON.parse(localStorage.getItem(recentKey(userId)) ?? "[]"));
  } catch {
    return [];
  }
}

function saveRecent(userId: string | undefined, keys: readonly string[]): void {
  if (!userId) return;
  try {
    localStorage.setItem(recentKey(userId), JSON.stringify(keys));
  } catch {
    // Storage full or blocked: the recent inserts just won't be remembered.
  }
}

export function useInsert({
  projectId,
  editor,
  onAgent,
  onImport,
}: {
  projectId: string;
  editor(): CanvasEditor | null;
  // «Спросить агента», «Попросить агента»: what to ask it.
  onAgent(text: string): void;
  // «Из текста», «из текста Mermaid →».
  onImport(): void;
}) {
  const api = useApi();
  const assets = useAssets(projectId).data;
  const assetsRef = useRef(assets ?? []);
  assetsRef.current = assets ?? [];
  const upload = useUploadAssets(projectId);
  const uploadRef = useRef(upload.mutateAsync);
  uploadRef.current = upload.mutateAsync;
  const userId = useAuth().user?.profile.sub;
  const [recent, setRecent] = useState<string[]>(() => loadRecent(userId));
  useEffect(() => setRecent(loadRecent(userId)), [userId]);
  const remember = (key: string) =>
    setRecent((keys) => {
      const next = pushRecent(keys, key);
      saveRecent(userId, next);
      return next;
    });

  // Iconify icons saved to the library this session (the library's list
  // catches up a moment later), and the ones being saved (once each).
  const saved = useRef(new Map<string, string>());
  const saving = useRef(new Map<string, Promise<string | null>>());
  const iconify = (id: string): Promise<string | null> => {
    const known = savedIcon(assetsRef.current, id) ?? saved.current.get(id);
    if (known) return Promise.resolve(known);
    if (!iconifyEnabled()) return Promise.resolve(null);
    const pending = saving.current.get(id);
    if (pending) return pending;
    const promise = saveIconifyIcon(id, assetsRef.current, (files) => uploadRef.current(files))
      .then((asset) => {
        saved.current.set(id, asset);
        return asset;
      })
      .catch(() => null)
      .finally(() => saving.current.delete(id));
    saving.current.set(id, promise);
    return promise;
  };
  // The editor's option is set once: it calls the latest.
  const iconifyRef = useRef(iconify);
  iconifyRef.current = iconify;

  // «Загрузить иконку»: uploaded to the library, then put in a block (named
  // by what was searched).
  const uploadName = useRef("");
  const picker = useUploadPicker(projectId, (records) => {
    const record = records[0];
    if (!record) return;
    const name = uploadName.current;
    editor()?.insertBlock({
      kind: iconKind(record.name),
      name,
      icons: [record.id],
      ...(!name && { edit: "end" as const }),
    });
  });

  // `drop`: where it was dropped on the canvas (world px).
  const insert = (item: PaletteItem, drop?: Point) => {
    const target = editor();
    if (!target) return;
    switch (item.kind) {
      // A project component: its instance (components.ts).
      case "component":
        if (target.insertComponent(item.component.id, drop)) remember(itemKey(item));
        return;
      case "template": {
        const { page, id } = item.template;
        const here = useActivePage.getState();
        const put = (node: RawNode | undefined) => {
          const copy = node && here.pageId ? templateCopy(node, page, here.pageId) : null;
          if (copy) editor()?.insertTemplate(copy, drop);
        };
        // This page's: as its document holds it now.
        if (page === here.pageId && here.doc) {
          put(pageNodes(here.doc).find((node) => node.id === id));
          return;
        }
        fetchTemplateNode(api, projectId, page, id).then(put, (error: unknown) =>
          toastError(error, "Не удалось вставить шаблон"),
        );
        return;
      }
      case "container":
        target.setTool("container");
        remember(itemKey(item));
        return;
      case "block": {
        const { block } = item;
        const known = block.icon
          ? (savedIcon(assetsRef.current, block.icon) ?? saved.current.get(block.icon))
          : undefined;
        const id = target.insertBlock({
          kind: block.kind,
          name: block.name,
          ...(block.preset && { preset: block.preset }),
          icons: known ? [known] : [],
          ...(!known && block.icon && iconifyEnabled() && { iconify: block.icon }),
          ...(drop && { drop }),
          // A generic block is named by its form: typed over straight away.
          ...(block.generic && { edit: "all" as const }),
        });
        if (id) remember(itemKey(item));
        return;
      }
      case "named":
        target.insertBlock({
          kind: "service",
          name: item.name,
          ...(drop && { drop }),
          edit: "end",
        });
        return;
      case "diagram":
        target.insertDiagram(item.diagram, drop);
        remember(itemKey(item));
        return;
      case "icon": {
        const id = target.insertBlock({
          kind: iconKind(item.asset.name),
          name: "",
          icons: [item.asset.id],
          ...(drop && { drop }),
          edit: "end",
        });
        if (id) remember(itemKey(item));
        return;
      }
      case "iconify":
        // The icon is what was picked: the block waits for it (put in
        // without it when Iconify fails).
        void iconify(item.icon).then((asset) => {
          if (!asset) toast.error("Не удалось загрузить иконку из Iconify");
          const id = editor()?.insertBlock({
            kind: iconKind(item.icon),
            name: "",
            icons: asset ? [asset] : [],
            ...(drop && { drop }),
            edit: "end",
          });
          if (id && asset) remember(`icon:${asset}`);
        });
        return;
      case "agent":
        onAgent(item.text);
        return;
      case "upload":
        uploadName.current = item.name;
        picker.open();
        return;
      case "import":
        onImport();
        return;
      case "selection":
        return;
    }
  };

  return {
    insert,
    recent,
    // The project's library (what a dragged icon's key stands for).
    assets: assetsRef.current,
    // For the editor's `iconifyIcon`.
    iconify: (id: string) => iconifyRef.current(id),
    // The upload's hidden file input (rendered by the page).
    uploadInput: picker.element,
  };
}
