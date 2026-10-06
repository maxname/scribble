import { zodResolver } from "@hookform/resolvers/zod";
import { NAME_MAX, nameBodySchema } from "@shared/schemas";
import { useId } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

interface NameDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  description?: string;
  label: string;
  submitLabel: string;
  initialName?: string;
  pending: boolean;
  onSubmit(name: string): void;
}

// Create/rename dialog for projects, pages and components. Validates with the
// same zod schema as the API.
export function NameDialog({ open, onOpenChange, ...props }: NameDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        {/* Mounted only while open, so every opening starts with a fresh form. */}
        <NameForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function NameForm({
  title,
  description,
  label,
  submitLabel,
  initialName = "",
  pending,
  onSubmit,
}: Omit<NameDialogProps, "open" | "onOpenChange">) {
  const inputId = useId();
  const form = useForm({
    resolver: zodResolver(nameBodySchema),
    defaultValues: { name: initialName },
  });
  const error = form.formState.errors.name;

  return (
    <form onSubmit={form.handleSubmit((values) => onSubmit(values.name))} className="contents">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
          <Input
            id={inputId}
            autoFocus
            autoComplete="off"
            maxLength={NAME_MAX}
            aria-invalid={error ? true : undefined}
            {...form.register("name")}
          />
          <FieldError errors={[error]} />
        </Field>
      </FieldGroup>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" />}
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
