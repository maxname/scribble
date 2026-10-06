import { toast } from "sonner";

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Mutation failures are shown as toasts; the server's message is user-facing.
export function toastError(error: unknown, title = "Something went wrong") {
  toast.error(title, { description: errorMessage(error) });
}
