import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError } from "../api/client";

interface QueryStateProps<T> {
  query: UseQueryResult<T>;
  // What the user is looking at, e.g. "project" -> "Project not found".
  what: string;
  children: (data: T) => ReactNode;
}

// Shared loading / error / not-found handling for a query.
export function QueryState<T>({ query, what, children }: QueryStateProps<T>) {
  if (query.isPending) {
    return <p className="muted">Loading…</p>;
  }
  if (query.isError) {
    const error = query.error;
    if (error instanceof ApiError && error.status === 404) {
      return (
        <p role="alert">
          {what.charAt(0).toUpperCase()}
          {what.slice(1)} not found, or you do not have access to it.
        </p>
      );
    }
    return (
      <div role="alert" className="error">
        <p>
          Could not load {what}: {error.message}
        </p>
        <button type="button" onClick={() => void query.refetch()}>
          Retry
        </button>
      </div>
    );
  }
  return <>{children(query.data)}</>;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
