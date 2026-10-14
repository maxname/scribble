import { zodResolver } from "@hookform/resolvers/zod";
import { type InviteMember, inviteMemberSchema, ROLES, type Role } from "@shared/schemas";
import { IconUserPlus } from "@tabler/icons-react";
import { cn } from "cn";
import { useId, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useAuth } from "react-oidc-context";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { useAddMember, useMembers, useRemoveMember, useUpdateMember } from "@/api/queries";
import type { Member, Project } from "@/api/types";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Icon } from "@/components/icon";
import { ROLE_LABEL } from "@/components/role-badge";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage, toastError } from "@/lib/notify";
import { userColor } from "@/lib/user-color";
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
      <DialogContent className="gap-0 p-0 sm:max-w-[540px]">
        <DialogHeader className="gap-1 px-5 pt-5 pr-12">
          <DialogTitle className="font-semibold text-[17px]">Доступ к «{project.name}»</DialogTitle>
          <DialogDescription className="text-[13px]">
            {isOwner
              ? "Пригласить можно тех, кто хотя бы раз входил в scribble"
              : "Приглашать участников и менять роли могут только владельцы"}
          </DialogDescription>
        </DialogHeader>
        {isOwner ? <InviteForm projectId={project.id} /> : <div className="h-4" />}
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
  className,
}: {
  value: Role;
  onChange(role: Role): void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Select
      items={ROLE_ITEMS}
      value={value}
      disabled={disabled}
      onValueChange={(next) => next && onChange(next as Role)}
    >
      <SelectTrigger aria-label={label} className={cn("w-30", className)}>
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
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex items-start gap-2 px-5 py-4">
      <Field data-invalid={emailError ? true : undefined} className="flex-1">
        <FieldLabel htmlFor={emailId} className="sr-only">
          Электронная почта
        </FieldLabel>
        <Input
          id={emailId}
          type="email"
          placeholder="Email коллеги"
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
      <div className="flex flex-col gap-2 px-5 pb-5">
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
      </div>
    );
  }
  if (members.isError) {
    return (
      <p className="px-5 pb-5 text-destructive text-xs">
        Не удалось загрузить участников: {errorMessage(members.error)}
      </p>
    );
  }

  return (
    <>
      <h3 className="px-5 pb-1.5 font-semibold text-muted-foreground text-xs">
        Участники · {members.data.length}
      </h3>
      <ScrollArea className="max-h-80">
        <ul aria-label="Участники" className="flex flex-col px-3 pb-3.5">
          {members.data.map((member) => {
            const isMe = member.userId === myId;
            return (
              <li
                key={member.userId}
                className="flex h-13 items-center gap-3 rounded-lg px-2 transition-colors hover:bg-muted/50"
              >
                <MemberAvatar member={member} me={isMe} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-sm">
                    <span className="truncate">{member.name}</span>
                    {isMe && (
                      <span className="shrink-0 rounded-full bg-muted px-1.5 font-medium text-[11px] text-muted-foreground">
                        вы
                      </span>
                    )}
                  </span>
                  <span className="truncate text-muted-foreground text-xs">{member.email}</span>
                </div>
                {isOwner && !isMe ? (
                  <RoleSelect
                    className="w-29 border-transparent bg-muted text-[13px] inset-shadow-none"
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
                  <span className="px-2.5 text-[13px] text-muted-foreground">
                    {ROLE_LABEL[member.role]}
                  </span>
                )}
                {(isOwner || isMe) && (
                  <Button
                    variant={isMe ? "outline" : "ghost"}
                    className={cn(
                      "font-normal text-[13px]",
                      isMe
                        ? "text-muted-foreground"
                        : "text-destructive hover:bg-destructive/10 hover:text-destructive",
                    )}
                    onClick={() => setRemoving(member)}
                  >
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

function MemberAvatar({ member, me }: { member: Member; me: boolean }) {
  const color = userColor(member.userId);
  return (
    <Avatar className="size-8">
      <AvatarFallback
        className={cn(
          "font-semibold text-[13px]",
          me && "bg-primary-soft text-primary-soft-foreground",
        )}
        style={me ? undefined : { background: color.bg, color: color.fg }}
      >
        {initials(member.name)}
      </AvatarFallback>
    </Avatar>
  );
}
