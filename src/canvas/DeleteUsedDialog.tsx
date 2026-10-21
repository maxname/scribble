import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { plural } from "@/lib/plural";
import type { EditorState } from "./editor";

const SHOWN = 6;

// Deleting a block or a sheet other frames refer to: who refers to it, and
// whether to delete it only from the schema or everywhere (refs.ts).
export function DeleteUsedDialog({
  ask,
  onDelete,
  onCancel,
}: {
  ask: NonNullable<EditorState["deleteUsed"]>;
  onDelete(mode: "local" | "everywhere"): void;
  onCancel(): void;
}) {
  const [mode, setMode] = useState<"local" | "everywhere">("local");
  const name = ask.names.length === 1 ? `«${ask.names[0]}»` : `${ask.names.length} элемента`;
  const options = [
    {
      value: "local" as const,
      title: "Удалить только этот блок",
      text:
        ask.refs > 0
          ? "Ссылки останутся, но станут локальными — без связи с блоком."
          : "Переходы останутся и покажут, что лист удалён.",
    },
    {
      value: "everywhere" as const,
      title: "Удалить везде",
      text:
        ask.refs > 0
          ? `Ссылки пропадут вместе с блоком (${ask.refs}), переходы на лист — тоже.`
          : "Переходы на этот лист пропадут.",
    },
  ];
  return (
    <AlertDialog open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Удалить {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {ask.names.length === 1 ? "Используется" : "Используются"} в других местах этой страницы
            — {ask.referrers.length} {plural(ask.referrers.length, ["ссылка", "ссылки", "ссылок"])}.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="flex flex-col gap-1 rounded-lg border bg-muted/40 px-3 py-2 text-[13px]">
          {ask.referrers.slice(0, SHOWN).map((referrer) => (
            <li key={`${referrer.id}:${referrer.label}`} className="truncate">
              {referrer.label}
            </li>
          ))}
          {ask.referrers.length > SHOWN && (
            <li className="text-muted-foreground">и ещё {ask.referrers.length - SHOWN}</li>
          )}
        </ul>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="sr-only">Как удалить</legend>
          {options.map((option) => (
            <label
              key={option.value}
              data-checked={mode === option.value || undefined}
              className="flex cursor-pointer flex-col gap-0.5 rounded-lg border px-3 py-2 has-focus-visible:ring-2 has-focus-visible:ring-ring/50 data-checked:border-ring data-checked:ring-2 data-checked:ring-ring/20"
            >
              <input
                type="radio"
                name="delete-mode"
                className="sr-only"
                checked={mode === option.value}
                onChange={() => setMode(option.value)}
              />
              <span className="font-medium text-sm">{option.title}</span>
              <span className="text-muted-foreground text-xs">{option.text}</span>
            </label>
          ))}
        </fieldset>
        <AlertDialogFooter>
          <AlertDialogCancel>Отмена</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => onDelete(mode)}>
            Удалить
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
