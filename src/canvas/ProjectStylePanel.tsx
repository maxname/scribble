import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useCreatePreset, useDeletePreset, usePresets } from "@/api/queries";
import { NameDialog } from "@/components/name-dialog";
import { toastError } from "@/lib/notify";
import { ColorProjectContext } from "./ColorPicker";
import { ShapeIcons } from "./IconLibrary";
import { StylePanel, type StylePanelProps } from "./StylePanel";
import { parseStyleObject, type StylePreset } from "./style";

type Props = Omit<
  StylePanelProps,
  "projectPresets" | "onSavePreset" | "onDeletePreset" | "icons"
> & {
  projectId: string;
  // The selected shapes' icons (asset ids) and how to change them.
  icons?: { ids: readonly string[]; onChange(ids: string[]): void };
};

// The properties panel wired to the project's saved style presets.
export function ProjectStylePanel({ projectId, icons, ...props }: Props) {
  const presets = usePresets(projectId);
  const createPreset = useCreatePreset(projectId);
  const deletePreset = useDeletePreset(projectId);
  const [saving, setSaving] = useState(false);

  const projectPresets = useMemo<StylePreset[]>(
    () =>
      (presets.data ?? []).map((preset) => ({
        id: preset.id,
        name: preset.name,
        style: parseStyleObject(preset.style),
      })),
    [presets.data],
  );

  const colorProject = useMemo(() => ({ projectId, canEdit: true }), [projectId]);

  // The panel is only shown to editors: they may save project colours.
  return (
    <ColorProjectContext.Provider value={colorProject}>
      <StylePanel
        {...props}
        icons={
          icons && (
            <ShapeIcons
              projectId={projectId}
              ids={icons.ids}
              onChange={icons.onChange}
              disabled={props.disabled}
            />
          )
        }
        projectPresets={projectPresets}
        onSavePreset={() => setSaving(true)}
        onDeletePreset={(preset) =>
          deletePreset.mutate(preset.id, {
            onSuccess: () => toast.success(`Стиль «${preset.name}» удалён`),
            onError: (error) => toastError(error, "Не удалось удалить стиль"),
          })
        }
      />
      <NameDialog
        open={saving}
        onOpenChange={setSaving}
        title="Сохранить стиль"
        description="Все участники проекта смогут применить его в разделе «Стили»."
        label="Название стиля"
        submitLabel="Сохранить"
        pending={createPreset.isPending}
        onSubmit={(name) =>
          createPreset.mutate(
            { name, style: props.style },
            {
              onSuccess: () => setSaving(false),
              onError: (error) => toastError(error, "Не удалось сохранить стиль"),
            },
          )
        }
      />
    </ColorProjectContext.Provider>
  );
}
