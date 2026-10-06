import { zodResolver } from "@hookform/resolvers/zod";
import { UserAdd01Icon } from "@hugeicons/core-free-icons";
import { type InviteMember, inviteMemberSchema, ROLES, type Role } from "@shared/schemas";
import { useId, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useAuth } from "react-oidc-context";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { useAddMember, useMembers, useRemoveMember, useUpdateMember } from "@/api/queries";
import type { Member, Project } from "@/api/types";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Icon } from "@/components/icon";
import { RoleBadge } from "@/components/role-badge";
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
import { toastError } from "@/lib/notify";
import { initials } from "@/shell/UserMenu";

const ROLE_ITEMS = ROLES.map((role) => ({
  label: role.charAt(0).toUpperCase() + role.slice(1),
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
          <DialogTitle>Share “{project.name}”</DialogTitle>
          <DialogDescription>
            {isOwner
              ? "Invite people who have signed in to scribble at least once."
              : "Only owners can invite people or change roles."}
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
      <SelectTrigger size="sm" aria-label={label} className="w-24">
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
        toast.success(`Added ${member.name} as ${member.role}`);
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
                ? "No user with this email yet. They need to sign in once first."
                : "Already a member of this project.",
          });
        } else {
          toastError(error, "Could not add the member");
        }
      },
    });

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex items-start gap-2">
      <Field data-invalid={emailError ? true : undefined} className="flex-1">
        <FieldLabel htmlFor={emailId} className="sr-only">
          Email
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
          <RoleSelect value={field.value} onChange={field.onChange} label="Role for the invite" />
        )}
      />
      <Button type="submit" size="sm" disabled={addMember.isPending}>
        {addMember.isPending ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <Icon icon={UserAdd01Icon} data-icon="inline-start" />
        )}
        Invite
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
      <p className="text-xs text-destructive">Could not load members: {members.error.message}</p>
    );
  }

  return (
    <>
      <ScrollArea className="max-h-72">
        <ul aria-label="Members" className="flex flex-col gap-1 pr-2">
          {members.data.map((member) => {
            const isMe = member.userId === myId;
            return (
              <li key={member.userId} className="flex items-center gap-2 py-0.5">
                <Avatar className="size-7">
                  <AvatarFallback className="text-[0.625rem]">
                    {initials(member.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-xs font-medium">
                    {member.name}
                    {isMe && <span className="font-normal text-muted-foreground"> (you)</span>}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{member.email}</span>
                </div>
                {isOwner ? (
                  <RoleSelect
                    value={member.role}
                    label={`Role of ${member.name}`}
                    disabled={update.isPending}
                    onChange={(role) =>
                      update.mutate(
                        { userId: member.userId, role },
                        {
                          onSuccess: () => toast.success(`${member.name} is now ${role}`),
                          onError: (error) => toastError(error, "Could not change the role"),
                        },
                      )
                    }
                  />
                ) : (
                  <RoleBadge role={member.role} />
                )}
                {(isOwner || isMe) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-16"
                    onClick={() => setRemoving(member)}
                  >
                    {isMe ? "Leave" : "Remove"}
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
        title={leaving ? `Leave “${project.name}”?` : `Remove ${removing?.name ?? ""}?`}
        description={
          leaving
            ? "You lose access to this project until an owner invites you again."
            : "They lose access to this project, including any page they have open."
        }
        confirmLabel={leaving ? "Leave project" : "Remove"}
        destructive
        onConfirm={() => {
          const member = removing;
          if (!member) {
            return;
          }
          remove.mutate(member.userId, {
            onSuccess: () => {
              if (member.userId === myId) {
                toast.success(`You left “${project.name}”`);
                closeDialog();
                onLeft();
              } else {
                toast.success(`Removed ${member.name}`);
              }
            },
            onError: (error) => toastError(error, "Could not remove the member"),
          });
        }}
      />
    </>
  );
}
