import { IconArrowRight, IconArrowUpRight, IconLink } from "@tabler/icons-react";
import { cn } from "cn";
import { useRef, useState } from "react";
import { IconOutlineSequence } from "@/components/custom-icons";
import { Icon } from "@/components/icon";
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
import type { EditorState } from "./editor";
import { deleteChoices } from "./refs";

const SHOWN = 6;

const KIND_ICONS = {
  // A sequence's participant: the diagram's own glyph (the design's 3.5).
  participant: IconOutlineSequence,
  ref: IconLink,
  sheet: IconArrowRight,
} as const;

// Deleting a block or a sheet other frames refer to (the design's 3.5): who
// refers to it — each with ↗, which shows it instead —, and whether to
// delete it only from the schema or everywhere (refs.ts).
export function DeleteUsedDialog({
  ask,
  onDelete,
  onCancel,
  onShow,
}: {
  ask: NonNullable<EditorState["deleteUsed"]>;
  onDelete(mode: "local" | "everywhere"): void;
  onCancel(): void;
  onShow(id: string): void;
}) {
  const [mode, setMode] = useState<"local" | "everywhere">("local");
  // Opened with the dialog itself focused: no ring on the first referrer.
  const popup = useRef<HTMLDivElement>(null);
  // «в других фреймах» when every referrer sits on a sheet.
  const where = ask.referrers.every((referrer) => referrer.frame) ? "фреймах" : "местах";
  const name = ask.names.length === 1 ? `«${ask.names[0]}»` : `${ask.names.length} элемента`;
  const sheetsOnly = ask.referrers.every((referrer) => referrer.kind === "sheet");
  const subject =
    ask.names.length === 1 ? `${sheetsOnly ? "Лист" : "Блок"} используется` : "Используются";
  const choices = deleteChoices(ask.referrers);
  const options = [
    {
      value: "local" as const,
      title: sheetsOnly ? "Удалить только этот лист" : "Удалить только этот блок",
      text: choices.local,
    },
    { value: "everywhere" as const, title: "Удалить везде", text: choices.everywhere },
  ];
  return (
    <AlertDialog open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent
        ref={popup}
        initialFocus={popup}
        className="gap-0 p-0 data-[size=default]:max-w-[calc(100%-2rem)] data-[size=default]:sm:max-w-[460px]"
      >
        <AlertDialogHeader className="place-items-start gap-1.5 px-5 pt-5 text-left">
          <AlertDialogTitle className="text-base">Удалить {name}?</AlertDialogTitle>
          <AlertDialogDescription className="text-[13px]">
            {subject} в других {where} этой страницы.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="mx-5 mt-3.5 flex flex-col gap-1.5">
          {ask.referrers.slice(0, SHOWN).map((referrer) => (
            <li key={`${referrer.id}:${referrer.label}`}>
              <button
                type="button"
                title={`Показать: ${referrer.label}`}
                onClick={() => onShow(referrer.id)}
                className="flex h-10 w-full items-center gap-2.5 rounded-lg bg-muted px-2.5 text-left text-[13px] outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Icon
                  icon={KIND_ICONS[referrer.kind]}
                  className="size-4 shrink-0 text-muted-foreground"
                />
                <span className="min-w-0 flex-1 truncate">
                  {referrer.frame && (
                    <>
                      <b className="font-semibold">{referrer.frame}</b> ·{" "}
                    </>
                  )}
                  {referrer.what}
                </span>
                <Icon icon={IconArrowUpRight} className="size-4 shrink-0 text-muted-foreground" />
              </button>
            </li>
          ))}
          {ask.referrers.length > SHOWN && (
            <li className="px-2.5 text-[12px] text-muted-foreground">
              и ещё {ask.referrers.length - SHOWN}
            </li>
          )}
        </ul>
        <fieldset className="mx-5 mt-4 flex flex-col gap-0.5">
          <legend className="sr-only">Как удалить</legend>
          {options.map((option) => (
            <label
              key={option.value}
              data-checked={mode === option.value || undefined}
              className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 data-checked:bg-ring/7"
            >
              <input
                type="radio"
                name="delete-mode"
                className="sr-only"
                checked={mode === option.value}
                onChange={() => setMode(option.value)}
              />
              <span
                aria-hidden="true"
                className={cn(
                  "mt-px size-4 shrink-0 rounded-full bg-background",
                  mode === option.value
                    ? "border-[5px] border-primary"
                    : "border-[1.5px] border-input",
                )}
              />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium text-[13px]">{option.title}</span>
                <span className="text-muted-foreground text-xs leading-[1.45]">{option.text}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <AlertDialogFooter className="m-0 border-0 bg-transparent px-5 pt-4.5 pb-5">
          <AlertDialogCancel>Отмена</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-background hover:bg-destructive/90"
            onClick={() => onDelete(mode)}
          >
            Удалить
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
