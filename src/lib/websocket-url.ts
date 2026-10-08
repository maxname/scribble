// A path ("/collab") becomes a WebSocket URL on this origin; absolute ws(s)://
// URLs are kept.
export function websocketUrl(value: string, location: Pick<Location, "protocol" | "host">): string {
  if (/^wss?:\/\//.test(value)) {
    return value;
  }
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}${value.startsWith("/") ? "" : "/"}${value}`;
}
