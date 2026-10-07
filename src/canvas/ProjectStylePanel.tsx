import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useCreatePreset, useDeletePreset, usePresets } from "@/api/queries";
import { NameDialog } from "@/components/name-dialog";
import { toastError } from "@/lib/notify";
import { StylePanel, type StylePanelProps } from "./StylePanel";
import { parseStyleObject, type StylePreset } from "./style";

type Props = Omit<StylePanelProps, "projectPresets" | "onSavePreset" | "onDeletePreset"> & {
  projectId: string;
};

// The properties panel wired to the project's saved style presets.
export function ProjectStylePanel({ projectId, ...props }: Props) {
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

  return (
    <>
      <StylePanel
        {...props}
        projectPresets={projectPresets}
        onSavePreset={() => setSaving(true)}
        onDeletePreset={(preset) =>
          deletePreset.mutate(preset.id, {
            onSuccess: () => toast.success(`Deleted style “${preset.name}”`),
            onError: (error) => toastError(error, "Could not delete the style"),
          })
        }
      />
      <NameDialog
        open={saving}
        onOpenChange={setSaving}
        title="Save style"
        description="Everyone in the project can apply it from the Styles section."
        label="Style name"
        submitLabel="Save"
        pending={createPreset.isPending}
        onSubmit={(name) =>
          createPreset.mutate(
            { name, style: props.style },
            {
              onSuccess: () => setSaving(false),
              onError: (error) => toastError(error, "Could not save the style"),
            },
          )
        }
      />
    </>
  );
}
