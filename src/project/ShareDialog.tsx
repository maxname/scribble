import { zodResolver } from "@hookform/resolvers/zod";
import { type InviteMember, inviteMemberSchema, ROLES, type Role } from "@shared/schemas";
import { IconUserPlus } from "@tabler/icons-react";
import { useId, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useAuth } from "react-oidc-context";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { useAddMember, useMembers, useRemoveMember, useUpdateMember } from "@/api/queries";
import type { Member, Project } from "@/api/types";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Icon } from "@/components/icon";
import { ROLE_LABEL, RoleBadge } from "@/components/role-badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage, toastError } from "@/lib/notify";
import { initials } from "@/shell/UserMenu";

const ROLE_ITEMS = ROLES.map((role) => ({
  label: ROLE_LABEL[role],
  value: role,
}));

interface ShareDialogProps {
  project: Project;
  open: boolean;
  onOpenChange(open: boolean): void;
  // The current user left the project.
  onLeft(): void;
}

export function ShareDialog({ project, open, onOpenChange, onLeft }: ShareDialogProps) {
  const isOwner = project.role === "owner";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Доступ к «{project.name}»</DialogTitle>
          <DialogDescription>
            {isOwner
              ? "Пригласить можно тех, кто хотя бы раз входил в scribble."
              : "Приглашать участников и менять роли могут только владельцы."}
          </DialogDescription>
        </DialogHeader>
        {isOwner && <InviteForm projectId={project.id} />}
        <Separator />
        <MemberList project={project} onLeft={onLeft} closeDialog={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function RoleSelect({
  value,
  onChange,
  label,
  disabled,
}: {
  value: Role;
  onChange(role: Role): void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <Select
      items={ROLE_ITEMS}
      value={value}
      disabled={disabled}
      onValueChange={(next) => next && onChange(next as Role)}
    >
      <SelectTrigger aria-label={label} className="w-28">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {ROLE_ITEMS.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function InviteForm({ projectId }: { projectId: string }) {
  const emailId = useId();
  const addMember = useAddMember(projectId);
  const form = useForm<InviteMember>({
    resolver: zodResolver(inviteMemberSchema),
    defaultValues: { email: "", role: "editor" },
  });
  const emailError = form.formState.errors.email;

  const onSubmit = (values: InviteMember) =>
    addMember.mutate(values, {
      onSuccess: (member) => {
        toast.success(`Участник ${member.name} добавлен: ${ROLE_LABEL[member.role].toLowerCase()}`);
        form.reset({ email: "", role: values.role });
      },
      onError: (error) => {
        if (
          error instanceof ApiError &&
          ["user_not_found", "already_member"].includes(error.code)
        ) {
          form.setError("email", {
            message:
              error.code === "user_not_found"
                ? "Пользователь с таким email не найден. Ему нужно хотя бы раз войти в scribble."
                : "Уже участник этого проекта.",
          });
        } else {
          toastError(error, "Не удалось добавить участника");
        }
      },
    });

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex items-start gap-2">
      <Field data-invalid={emailError ? true : undefined} className="flex-1">
        <FieldLabel htmlFor={emailId} className="sr-only">
          Электронная почта
        </FieldLabel>
        <Input
          id={emailId}
          type="email"
          placeholder="name@example.com"
          autoComplete="off"
          aria-invalid={emailError ? true : undefined}
          {...form.register("email")}
        />
        <FieldError errors={[emailError]} />
      </Field>
      <Controller
        control={form.control}
        name="role"
        render={({ field }) => (
          <RoleSelect value={field.value} onChange={field.onChange} label="Роль приглашённого" />
        )}
      />
      <Button type="submit" disabled={addMember.isPending}>
        {addMember.isPending ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <Icon icon={IconUserPlus} data-icon="inline-start" />
        )}
        Пригласить
      </Button>
    </form>
  );
}

function MemberList({
  project,
  onLeft,
  closeDialog,
}: {
  project: Project;
  onLeft(): void;
  closeDialog(): void;
}) {
  const members = useMembers(project.id);
  const update = useUpdateMember(project.id);
  const remove = useRemoveMember(project.id);
  const myId = useAuth().user?.profile.sub;
  const isOwner = project.role === "owner";
  const [removing, setRemoving] = useState<Member | null>(null);
  const leaving = removing?.userId === myId;

  if (members.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    );
  }
  if (members.isError) {
    return (
      <p className="text-xs text-destructive">
        Не удалось загрузить участников: {errorMessage(members.error)}
      </p>
    );
  }

  return (
    <>
      <ScrollArea className="max-h-72">
        <ul aria-label="Участники" className="flex flex-col gap-1 pr-2">
          {members.data.map((member) => {
            const isMe = member.userId === myId;
            return (
              <li key={member.userId} className="flex items-center gap-2 py-0.5">
                <Avatar className="size-8">
                  <AvatarFallback className="text-xs">{initials(member.name)}</AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">
                    {member.name}
                    {isMe && <span className="font-normal text-muted-foreground"> (вы)</span>}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{member.email}</span>
                </div>
                {isOwner ? (
                  <RoleSelect
                    value={member.role}
                    label={`Роль участника ${member.name}`}
                    disabled={update.isPending}
                    onChange={(role) =>
                      update.mutate(
                        { userId: member.userId, role },
                        {
                          onSuccess: () =>
                            toast.success(
                              `Роль участника ${member.name}: ${ROLE_LABEL[role].toLowerCase()}`,
                            ),
                          onError: (error) => toastError(error, "Не удалось изменить роль"),
                        },
                      )
                    }
                  />
                ) : (
                  <RoleBadge role={member.role} />
                )}
                {(isOwner || isMe) && (
                  <Button variant="ghost" className="w-20" onClick={() => setRemoving(member)}>
                    {isMe ? "Выйти" : "Удалить"}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </ScrollArea>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={
          leaving ? `Покинуть «${project.name}»?` : `Удалить ${removing?.name ?? ""} из проекта?`
        }
        description={
          leaving
            ? "Вы потеряете доступ к проекту, пока владелец снова вас не пригласит."
            : "Участник потеряет доступ к проекту, включая открытые страницы."
        }
        confirmLabel={leaving ? "Покинуть проект" : "Удалить"}
        destructive
        onConfirm={() => {
          const member = removing;
          if (!member) {
            return;
          }
          remove.mutate(member.userId, {
            onSuccess: () => {
              if (member.userId === myId) {
                toast.success(`Вы покинули проект «${project.name}»`);
                closeDialog();
                onLeft();
              } else {
                toast.success(`Участник ${member.name} удалён из проекта`);
              }
            },
            onError: (error) => toastError(error, "Не удалось удалить участника"),
          });
        }}
      />
    </>
  );
}
