import { useAuth } from "react-oidc-context";
import { toast } from "sonner";
import { useDeleteProject, useRemoveMember, useRenameProject } from "@/api/queries";
import type { Project } from "@/api/types";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { NameDialog } from "@/components/name-dialog";
import { toastError } from "@/lib/notify";
import { useTabActions } from "@/shell/tabs-routing";
import { ExportDialog } from "./ExportDialog";

export type ProjectAction = "rename" | "delete" | "leave" | "export";

// Rename, delete, leave and export a project: from its tab and from the
// Home list. `pageId`: the page open in the project (export offers it alone).
export function ProjectDialogs({
  project,
  action,
  pageId,
  onClose,
}: {
  project: Project;
  action: ProjectAction | null;
  pageId?: string;
  onClose(): void;
}) {
  const actions = useTabActions();
  const renameProject = useRenameProject(project.id);
  const deleteProject = useDeleteProject();
  const removeMember = useRemoveMember(project.id);
  const myId = useAuth().user?.profile.sub;
  const onOpenChange = (open: boolean) => !open && onClose();

  return (
    <>
      <ExportDialog
        project={project}
        pageId={pageId}
        open={action === "export"}
        onOpenChange={onOpenChange}
      />
      <NameDialog
        open={action === "rename"}
        onOpenChange={onOpenChange}
        title="Переименовать проект"
        label="Название проекта"
        submitLabel="Переименовать"
        initialName={project.name}
        pending={renameProject.isPending}
        onSubmit={(name) =>
          renameProject.mutate(name, {
            onSuccess: onClose,
            onError: (error) => toastError(error, "Не удалось переименовать проект"),
          })
        }
      />
      <ConfirmDialog
        open={action === "delete"}
        onOpenChange={onOpenChange}
        title={`Удалить «${project.name}»?`}
        description="Все страницы и компоненты будут удалены для всех участников. Это действие нельзя отменить."
        confirmLabel="Удалить проект"
        destructive
        onConfirm={() =>
          deleteProject.mutate(project.id, {
            onSuccess: () => {
              toast.success(`Проект «${project.name}» удалён`);
              actions.forget(project.id);
            },
            onError: (error) => toastError(error, "Не удалось удалить проект"),
          })
        }
      />
      <ConfirmDialog
        open={action === "leave"}
        onOpenChange={onOpenChange}
        title={`Покинуть «${project.name}»?`}
        description="Вы потеряете доступ к проекту, пока владелец снова вас не пригласит."
        confirmLabel="Покинуть проект"
        destructive
        onConfirm={() =>
          myId &&
          removeMember.mutate(myId, {
            onSuccess: () => {
              toast.success(`Вы покинули проект «${project.name}»`);
              actions.forget(project.id);
            },
            onError: (error) => toastError(error, "Не удалось покинуть проект"),
          })
        }
      />
    </>
  );
}
