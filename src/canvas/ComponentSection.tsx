// The panel's «Компонент» for an instance of a project component
// (components.ts): its name (renamed for the whole project), how many
// instances the page holds, «Отвязать» (a plain block with what it shows) and
// «Удалить компонент» (asked first; instances keep their copies).
import { IconTrash, IconUnlink } from "@tabler/icons-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/plural";
import { FieldRow, Section, TextField } from "./StylePanel";

export interface ComponentPanel {
  id: string;
  name: string;
  // Gone from the project's list: the instance shows its own copy.
  deleted: boolean;
  // Instances on this page.
  count: number;
  onRename(name: string): void;
  onUnlink(): void;
  onDelete(): void;
}

// «3 экземпляра».
export function instancesLabel(count: number): string {
  return `${count} ${plural(count, ["экземпляр", "экземпляра", "экземпляров"])}`;
}

export function ComponentSection({
  panel,
  disabled,
}: {
  panel: ComponentPanel;
  disabled: boolean;
}) {
  const [deleting, setDeleting] = useState(false);
  return (
    <Section title="Компонент" aside={panel.deleted ? "Компонент удалён" : undefined}>
      {panel.deleted ? (
        <FieldRow label="Имя">
          <span title={panel.name} className="min-w-0 truncate text-[13px]">
            {panel.name}
          </span>
        </FieldRow>
      ) : (
        <TextField
          key={panel.id}
          label="Имя"
          name="Имя компонента"
          value={panel.name}
          disabled={disabled}
          onCommit={(name) => name.trim() && panel.onRename(name.trim())}
        />
      )}
      <FieldRow label="На странице">
        <span className="text-[13px]">{instancesLabel(panel.count)}</span>
      </FieldRow>
      <div className="flex gap-1.5">
        <Button
          variant="outline"
          className="flex-1"
          disabled={disabled}
          title="Обычный блок с тем, что он показывает сейчас"
          onClick={panel.onUnlink}
        >
          <Icon icon={IconUnlink} data-icon="inline-start" />
          Отвязать
        </Button>
        {!panel.deleted && (
          <Button
            variant="outline"
            className="flex-1 text-destructive"
            disabled={disabled}
            onClick={() => setDeleting(true)}
          >
            <Icon icon={IconTrash} data-icon="inline-start" />
            Удалить
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Удалить компонент «${panel.name}»?`}
        description={`Экземпляры на схемах проекта останутся блоками с тем, что показывают сейчас. На этой странице — ${instancesLabel(panel.count)}.`}
        confirmLabel="Удалить компонент"
        destructive
        onConfirm={panel.onDelete}
      />
    </Section>
  );
}
