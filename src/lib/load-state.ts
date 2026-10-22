// What a view waiting on a query (TanStack Query) shows: its data, a failure
// when there is nothing to show (a failed refetch keeps the data it had), or
// a wait. Without the failure a 500 kept the view loading for ever.
export type LoadState = "ready" | "error" | "loading";

export function loadState(query: { data: unknown; isError: boolean }): LoadState {
  if (query.data !== undefined) return "ready";
  return query.isError ? "error" : "loading";
}
