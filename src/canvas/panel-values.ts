import type { NodeStyle, TextAlign, VerticalAlign } from "./style";

// What the properties panel shows in its fields (StylePanel.tsx), as pure
// functions: the fields several selected nodes disagree on («Смешано»), the
// text position's name, a stroke's width as written, the port protocols.

// The style fields on which the given nodes differ (JSON-equal values agree),
// in NodeStyle's order. One node or none: nothing is mixed.
export function mixedStyleKeys(styles: readonly NodeStyle[]): (keyof NodeStyle)[] {
  const [first, ...rest] = styles;
  if (!first || rest.length === 0) return [];
  return (Object.keys(first) as (keyof NodeStyle)[]).filter((key) =>
    rest.some((style) => JSON.stringify(style[key]) !== JSON.stringify(first[key])),
  );
}

// The word a mixed field shows.
export const MIXED = "Смешано";

const HORIZONTAL: Record<TextAlign, string> = {
  left: "Слева",
  center: "По центру",
  right: "Справа",
};
const VERTICAL: Record<VerticalAlign, string> = {
  top: "сверху",
  middle: "по центру",
  bottom: "снизу",
};

// «Положение текста»: «Слева, по центру», «По центру, сверху»; the middle
// of the block is «По центру».
export function textPositionName(align: TextAlign, vertical: VerticalAlign): string {
  if (align === "center" && vertical === "middle") return "По центру";
  return `${HORIZONTAL[align]}, ${VERTICAL[vertical]}`;
}

// A width as the panel writes it: «1,5 px», «2 px».
export function widthLabel(width: number): string {
  return `${String(Number(width.toFixed(2))).replace(".", ",")} px`;
}

// The widths the block panel's border list offers (px), thinnest first.
export const BORDER_WIDTHS: readonly number[] = [0.5, 1, 1.5, 2, 3, 4];

// The border list's tick for a width: the listed width it is, else none (a
// stored 2,5 px shows as it is on the field and is ticked nowhere).
export function listedBorderWidth(width: number, mixed: boolean): number | null {
  if (mixed) return null;
  return BORDER_WIDTHS.find((listed) => Math.abs(listed - width) < 0.001) ?? null;
}

// Protocols offered for a block's port, the commonest first.
export const PORT_PROTOCOLS: readonly string[] = [
  "HTTP",
  "HTTPS",
  "REST",
  "gRPC",
  "WebSocket",
  "SQL",
  "PostgreSQL",
  "MySQL",
  "Redis",
  "Kafka",
  "AMQP",
  "MQTT",
  "S3",
  "LDAP",
  "OIDC",
  "SFTP",
  "SMTP",
  "TCP",
  "UDP",
  "TLS",
  "mTLS",
];

// The port's «Протокол» list: «Нет», the port's own protocol when it is not
// a known one (typed earlier, or by the agent) so it stays chosen, the known
// protocols and «Свой…» (a field for another one).
export function protocolItems(current: string | undefined): { value: string; label: string }[] {
  const known = PORT_PROTOCOLS.find(
    (protocol) => protocol.toLowerCase() === current?.trim().toLowerCase(),
  );
  const own = current?.trim() && !known ? [{ value: current.trim(), label: current.trim() }] : [];
  return [
    { value: NO_PROTOCOL, label: "Нет" },
    ...own,
    ...PORT_PROTOCOLS.map((protocol) => ({ value: protocol, label: protocol })),
    { value: OWN_PROTOCOL, label: "Свой…" },
  ];
}

// The list's value for the port's protocol: the known spelling, its own, or
// NO_PROTOCOL.
export function protocolValue(current: string | undefined): string {
  const trimmed = current?.trim() ?? "";
  if (!trimmed) return NO_PROTOCOL;
  return (
    PORT_PROTOCOLS.find((protocol) => protocol.toLowerCase() === trimmed.toLowerCase()) ?? trimmed
  );
}

// The list's values for «Нет» and «Свой…» (no protocol is spelled so).
export const NO_PROTOCOL = "·none";
export const OWN_PROTOCOL = "·own";
