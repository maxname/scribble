import { toast } from "sonner";

// User-facing text for an error. API errors are already localized (ApiError);
// a rejected fetch (offline, server down, CORS) surfaces as a TypeError.
export function errorMessage(error: unknown): string {
  if (error instanceof TypeError) {
    return "Не удалось связаться с сервером. Проверьте подключение.";
  }
  return error instanceof Error ? error.message : String(error);
}

// Mutation failures are shown as toasts.
export function toastError(error: unknown, title = "Что-то пошло не так") {
  toast.error(title, { description: errorMessage(error) });
}
