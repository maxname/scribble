import { type Container, Graphics, Text, TextStyle } from "pixi.js";
import { TABLE_HEADER, TABLE_ROW } from "./er";
import { type ErPick, type ErSettings, erColumns, erRelationPath, layoutEr } from "./er-diagram";
import type { Point } from "./geometry";
import { FONT_STACKS } from "./style";

export function drawEr(
  decor: Container,
  settings: ErSettings,
  origin: Point,
  resolution: number,
  dark: boolean,
  picked: ErPick | null,
): void {
  const ink = dark ? 0xeee9e5 : 0x322a24;
  const muted = dark ? 0xaaa19a : 0x847970;
  const border = dark ? 0x62564e : 0xd7cec6;
  const paper = dark ? 0x302b27 : 0xffffff;
  const violet = dark ? 0xb69bf3 : 0x7654b0;
  const lines = new Graphics(),
    boxes = new Graphics();
  decor.addChild(lines, boxes);
  const label = (value: string, x: number, y: number, size = 12, color = ink, bold = false) => {
    const text = new Text({
      text: value,
      style: new TextStyle({
        fontFamily: FONT_STACKS.mono,
        fontSize: size,
        fontWeight: bold ? "600" : "400",
        fill: color,
      }),
    });
    text.resolution = resolution;
    text.position.set(x, y);
    decor.addChild(text);
    return text;
  };
  for (const relation of settings.relations) {
    const path = erRelationPath(settings, relation, origin);
    if (path.length < 2) continue;
    lines
      .poly(
        path.flatMap((p) => [p.x, p.y]),
        false,
      )
      .stroke({ color: muted, width: 1.5 });
    const first = path[0] as Point,
      last = path.at(-1) as Point;
    const a = path[1] as Point,
      b = path.at(-2) as Point;
    const ends = [
      { at: first, dir: Math.sign(a.x - first.x) || 1, many: relation.cardinality !== "1:1" },
      { at: last, dir: Math.sign(b.x - last.x) || 1, many: relation.cardinality === "n:n" },
    ];
    for (const { at, dir, many } of ends) {
      if (settings.notation === "uml")
        label(many ? "*" : "1", at.x + dir * 12 - 3, at.y - 18, 11, muted);
      else {
        if (many)
          for (const delta of [-6, 0, 6])
            lines.moveTo(at.x, at.y + delta).lineTo(at.x + dir * 12, at.y);
        else
          for (const delta of [6, 11])
            lines.moveTo(at.x + dir * delta, at.y - 6).lineTo(at.x + dir * delta, at.y + 6);
        lines.stroke({ color: muted, width: 1.5 });
      }
    }
    if (relation.label) label(relation.label, (a.x + b.x) / 2 + 6, (a.y + b.y) / 2 - 12, 10, muted);
  }
  for (const table of layoutEr(settings, origin).tables) {
    const b = table.box,
      selected = picked?.table === table.id;
    boxes
      .roundRect(b.x, b.y, b.width, b.height, 7)
      .fill(paper)
      .stroke({ color: selected ? violet : border, width: selected ? 2 : 1 });
    boxes
      .roundRect(b.x + 1, b.y + 1, b.width - 2, TABLE_HEADER - 1, 6)
      .fill(dark ? 0x41392f : 0xf4eee3);
    const title = table.table.schema
      ? `${table.table.schema}.${table.table.name}`
      : table.table.name;
    label(title.length > 27 ? `${title.slice(0, 26)}…` : title, b.x + 12, b.y + 9, 13, ink, true);
    const columns = erColumns(settings, table);
    columns.forEach((column, index) => {
      const rowY = b.y + TABLE_HEADER + index * TABLE_ROW;
      if (picked?.column === column.id && selected)
        boxes.rect(b.x + 1, rowY, b.width - 2, TABLE_ROW).fill(dark ? 0x493b59 : 0xf1eafa);
      if (index > 0)
        boxes
          .moveTo(b.x, rowY)
          .lineTo(b.x + b.width, rowY)
          .stroke({ color: border, width: 0.5 });
      const key = column.pk ? (column.fk ? "PK/FK" : "PK") : column.fk ? "FK" : "";
      label(
        key,
        b.x + 9,
        rowY + 6,
        9,
        key.includes("PK") ? (dark ? 0xe2c77a : 0x9b731b) : violet,
        true,
      );
      const name = column.name.length > 17 ? `${column.name.slice(0, 16)}…` : column.name;
      label(name, b.x + 43, rowY + 5, 11, ink);
      if (settings.showTypes) {
        const type = column.type.length > 11 ? `${column.type.slice(0, 10)}…` : column.type;
        const text = label(type, 0, rowY + 6, 10, muted);
        text.x = b.x + b.width - text.width - 10;
      }
    });
    if (!columns.length)
      label(
        settings.keysOnly ? "Нет ключей" : "Нет колонок",
        b.x + 12,
        b.y + TABLE_HEADER + 6,
        11,
        muted,
      );
  }
}
