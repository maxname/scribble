import { IconCheck, IconCloudOff, IconRefresh } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { NEWER_PAGE } from "@/collab/newer-page";
import { type SavePill, type StatusPillKind, statusPill } from "@/collab/save-status";
import type { CollabStatus } from "@/collab/useCollabDoc";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/ui/spinner";

const PILLS: Record<StatusPillKind, { label: string; mark: ReactNode }> = {
  newer: { label: NEWER_PAGE, mark: <Icon icon={IconRefresh} className="size-3.5 text-warning" /> },
  readonly: { label: "Только просмотр", mark: null },
  connecting: { label: "Подключение…", mark: <Spinner className="size-3" /> },
  reconnecting: { label: "Переподключение…", mark: <Spinner className="size-3" /> },
  unsaved: {
    label: "Нет связи · правки не сохранены",
    mark: <Icon icon={IconCloudOff} className="size-3.5 text-destructive" />,
  },
  saving: { label: "Сохраняется…", mark: <Spinner className="size-3" /> },
  saved: { label: "Сохранено", mark: <Icon icon={IconCheck} className="size-3.5 text-success" /> },
};

// The status pill in the canvas' top-right corner: the connection, a page
// saved by a newer scribble (read-only until reloaded), viewers' «Только
// просмотр» and whether my changes are saved — nothing when all is well
// (save-status.ts `statusPill`).
export function CanvasStatus({
  status,
  readOnly,
  save,
  newer = false,
}: {
  status: CollabStatus;
  readOnly: boolean;
  save: SavePill;
  newer?: boolean;
}) {
  const kind = statusPill(status, readOnly, save, newer);
  const pill = kind && PILLS[kind];
  return (
    <div aria-live="polite" className="absolute top-3 right-3 flex items-center gap-1.5">
      {pill && (
        <span className="flex h-6.5 items-center gap-1.75 rounded-full border bg-card px-2.5 text-muted-foreground text-xs shadow-control">
          {pill.mark}
          {pill.label}
        </span>
      )}
    </div>
  );
}
