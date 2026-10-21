// A data-model object drawn (Pixi): its tables — white, a header tinted by
// their tone (facts yellow, the rest blue) with a table glyph, the name and
// the schema; rows with the column's name (bold for a key), PK / FK badges
// and the type on the right; «+ ещё N колонок» or «N колонок · развернуть»
// — and the relations between them (crow's feet or UML's 1 / *). Laid out by
// er-diagram.ts, in the object's own units from its corner (the drawing's
// root sits there). One drawing per object, kept across redraws: its words
// are Pixi Texts reused while they say the same in the same style (picking
// a column or moving the object rebuilds no text), their styles shared.
import { Container, Graphics, Text, TextStyle } from "pixi.js";
import { plural } from "@/lib/plural";
import {
  monoWidth,
  sansWidth,
  TABLE_COLORS,
  TABLE_FONT,
  TABLE_HEADER,
  TABLE_RADIUS,
  TABLE_ROW,
  tableTone,
} from "./er";
import {
  BADGE,
  type ErLayout,
  type ErPick,
  type ErRoute,
  type ErSettings,
  erHighlights,
} from "./er-diagram";
import type { Point } from "./geometry";
import { FONT_STACKS, resolveColor } from "./style";
import { ellipsize } from "./text";

const color = (value: string) => resolveColor(value, false);
const COLUMNS = ["колонка", "колонки", "колонок"] as const;
const PICK = color(TABLE_COLORS.pick);

// Text styles by their look, shared by every drawing.
const styles = new Map<string, TextStyle>();
function styleOf(size: number, weight: string, fill: number, mono: boolean): TextStyle {
  const key = `${size}|${weight}|${fill}|${mono}`;
  let style = styles.get(key);
  if (!style) {
    style = new TextStyle({
      fontFamily: mono ? FONT_STACKS.mono : FONT_STACKS.sans,
      fontSize: size,
      fontWeight: weight as "400",
      fill,
    });
    styles.set(key, style);
  }
  return style;
}

export class ErDrawing {
  readonly root = new Container();
  private readonly back = new Graphics();
  private readonly lines = new Graphics();
  private readonly front = new Graphics();
  private readonly words = new Container();
  // The texts drawn last, by their look and words: taken again when the
  // same words in the same look are drawn, the rest destroyed.
  private texts = new Map<string, Text[]>();

  constructor() {
    this.root.addChild(this.back, this.lines, this.front, this.words);
  }

  // Draws `laid` (er-diagram.ts `layoutEr` of `settings`, with the picked
  // column drawn) at `corner` (world, the object's top-left), its words
  // rasterized at `resolution`; `picked`: what is picked in it.
  draw(
    settings: ErSettings,
    laid: ErLayout,
    corner: Point,
    resolution: number,
    picked: ErPick | null,
  ): void {
    this.root.position.set(corner.x, corner.y);
    for (const g of [this.back, this.lines, this.front]) g.clear();
    const old = this.texts;
    const taken = new Map<string, Text[]>();
    const label = (
      words: string,
      size: number,
      weight: string,
      fill: number,
      at: Point,
      anchor: 0 | 0.5 | 1 = 0,
      mono = true,
    ) => {
      const key = `${size}|${weight}|${fill}|${mono}\u0001${words}`;
      let text = old.get(key)?.pop();
      if (!text) {
        text = new Text({ text: words, style: styleOf(size, weight, fill, mono) });
        text.anchor.set(anchor === 1 ? 1 : anchor === 0.5 ? 0.5 : 0, 0.5);
        this.words.addChild(text);
      }
      text.anchor.x = anchor;
      if (text.resolution !== resolution) text.resolution = resolution;
      text.position.set(at.x, at.y);
      taken.set(key, [...(taken.get(key) ?? []), text]);
      return text;
    };
    const ink = color(TABLE_COLORS.text);
    const muted = color(TABLE_COLORS.muted);
    const rule = color(TABLE_COLORS.rule);
    const lit = erHighlights(settings, picked);

    for (const r of laid.routes) this.drawRoute(r, settings, picked, label);

    for (const table of laid.tables) {
      const { box: b, rows } = table;
      const tone = tableTone(table.table);
      const border = color(tone.border);
      const chosen = picked?.table === table.id && !picked.relation;
      this.back.roundRect(b.x, b.y, b.width, b.height, TABLE_RADIUS).fill(0xffffff);
      // The header: the box's top, rounded at its corners only.
      const r = TABLE_RADIUS;
      this.back
        .moveTo(b.x, b.y + TABLE_HEADER)
        .lineTo(b.x, b.y + r)
        .arcTo(b.x, b.y, b.x + r, b.y, r)
        .lineTo(b.x + b.width - r, b.y)
        .arcTo(b.x + b.width, b.y, b.x + b.width, b.y + r, r)
        .lineTo(b.x + b.width, b.y + TABLE_HEADER)
        .closePath()
        .fill(color(tone.header));
      const count = rows.columns.length + (rows.more > 0 || rows.folded ? 1 : 0);
      for (let i = 1; i < Math.max(1, count); i++) {
        this.back
          .rect(b.x + 1, b.y + TABLE_HEADER + i * TABLE_ROW - 0.5, b.width - 2, 1)
          .fill(rule);
      }
      this.back.rect(b.x, b.y + TABLE_HEADER - 0.5, b.width, 1).fill(border);
      // The header's words: a table glyph, the name, the schema on the right.
      const hy = b.y + TABLE_HEADER / 2;
      this.front
        .roundRect(b.x + 10, hy - 5.5, 11, 11, 1.5)
        .moveTo(b.x + 10, hy - 1.5)
        .lineTo(b.x + 21, hy - 1.5)
        .moveTo(b.x + 14, hy - 1.5)
        .lineTo(b.x + 14, hy + 5.5)
        .stroke({ width: 1.3, color: ink });
      const schema = table.table.schema ?? "";
      const schemaWidth = schema ? monoWidth(schema, TABLE_FONT.schema) : 0;
      // The name first: the schema gets what is left (a third at least).
      const room = b.width - 37 - (schema ? Math.min(schemaWidth, b.width / 3) + 16 : 0);
      const name = cut(table.table.name, room, TABLE_FONT.name);
      if (name) label(name, TABLE_FONT.name, "600", ink, { x: b.x + 27, y: hy });
      if (schema) {
        const left = b.width - 37 - 16 - monoWidth(name, TABLE_FONT.name);
        const shown = cut(schema, left, TABLE_FONT.schema);
        if (shown) {
          label(shown, TABLE_FONT.schema, "400", muted, { x: b.x + b.width - 10, y: hy }, 1);
        }
      }
      // The rows.
      const types = Math.min(table.types, b.width * 0.45);
      const columnsLit = lit.get(table.id);
      rows.columns.forEach((column, i) => {
        const top = b.y + TABLE_HEADER + i * TABLE_ROW;
        const mid = top + TABLE_ROW / 2;
        if ((chosen && picked?.column === column.id) || columnsLit?.has(column.id)) {
          this.back
            .rect(b.x + 1, top + 0.5, b.width - 2, TABLE_ROW - 1)
            .fill(color(TABLE_COLORS.highlight));
        }
        if (types > 0) {
          const type = cut(column.type, types, TABLE_FONT.type);
          if (type)
            label(type, TABLE_FONT.type, "400", muted, { x: b.x + b.width - 10, y: mid }, 1);
        }
        let right = b.x + b.width - 10 - (types > 0 ? types + 8 : 0);
        for (const key of [column.fk ? "FK" : null, column.pk ? "PK" : null]) {
          if (!key) continue;
          const colors = key === "PK" ? TABLE_COLORS.pk : TABLE_COLORS.fk;
          const width = key === "PK" ? BADGE.pk : BADGE.fk;
          right -= width;
          this.back.roundRect(right, mid - 8, width, 16, 3).fill(color(colors.fill));
          label(
            key,
            TABLE_FONT.badge,
            "600",
            color(colors.text),
            { x: right + width - 4, y: mid },
            1,
          );
          if (key === "PK") {
            // A key: its bow and its bit.
            const kx = right + 4;
            const ky = mid - 5.5;
            const k = 11 / 24;
            this.front
              .circle(kx + 8 * k, ky + 15 * k, 4 * k)
              .moveTo(kx + 11 * k, ky + 12 * k)
              .lineTo(kx + 20 * k, ky + 3 * k)
              .moveTo(kx + 17 * k, ky + 6 * k)
              .lineTo(kx + 20 * k, ky + 9 * k)
              .stroke({ width: 1.1, color: color(colors.text), cap: "round" });
          }
          right -= BADGE.gap;
        }
        const words = cut(column.name, right - 8 - (b.x + 10), TABLE_FONT.column);
        if (words) {
          label(words, TABLE_FONT.column, column.pk ? "700" : "500", ink, { x: b.x + 10, y: mid });
        }
      });
      const below = b.y + TABLE_HEADER + rows.columns.length * TABLE_ROW + TABLE_ROW / 2;
      const total = table.table.columns.length;
      const more = rows.folded
        ? `${total} ${plural(total, COLUMNS)} · развернуть`
        : rows.more > 0
          ? `+ ещё ${rows.more} ${plural(rows.more, COLUMNS)}`
          : rows.columns.length === 0
            ? settings.keysOnly && total > 0
              ? "Нет ключей"
              : "Нет колонок"
            : null;
      if (more) {
        const words =
          sansWidth(more, TABLE_FONT.more) <= b.width - 20 ? more : more.split(" · ")[0];
        label(words ?? more, TABLE_FONT.more, "400", muted, { x: b.x + 10, y: below }, 0, false);
      }
      this.front.roundRect(b.x, b.y, b.width, b.height, TABLE_RADIUS).stroke({
        width: chosen ? 2 : 1,
        color: chosen ? PICK : border,
        alignment: 0.5,
      });
    }
    for (const [, unused] of old) for (const text of unused) text.destroy();
    this.texts = taken;
  }

  private drawRoute(
    r: ErRoute,
    settings: ErSettings,
    picked: ErPick | null,
    label: (
      words: string,
      size: number,
      weight: string,
      fill: number,
      at: Point,
      anchor?: 0 | 0.5 | 1,
    ) => Text,
  ): void {
    const chosen = picked?.relation === r.relation.id;
    const stroke = chosen ? PICK : color(TABLE_COLORS.relation);
    const g = this.lines;
    g.poly(
      r.path.flatMap((p) => [p.x, p.y]),
      false,
    );
    const start = r.path[0] as Point;
    const end = r.path.at(-1) as Point;
    const ends = [
      { at: start, dir: r.fromDir, many: r.relation.cardinality !== "1:1" },
      { at: end, dir: r.toDir, many: r.relation.cardinality === "n:n" },
    ];
    for (const { at, dir, many } of ends) {
      if (settings.notation === "uml") {
        label(
          many ? "*" : "1",
          TABLE_FONT.relation,
          "400",
          stroke,
          {
            x: at.x + dir * 6,
            y: at.y - 9,
          },
          dir === 1 ? 0 : 1,
        );
      } else if (many) {
        // A crow's foot: two prongs into the line and a bar behind them.
        g.moveTo(at.x, at.y - 7).lineTo(at.x + 12 * dir, at.y);
        g.moveTo(at.x, at.y + 7).lineTo(at.x + 12 * dir, at.y);
        g.moveTo(at.x + 16 * dir, at.y - 7).lineTo(at.x + 16 * dir, at.y + 7);
      } else {
        // One: a double bar.
        g.moveTo(at.x + 6 * dir, at.y - 7).lineTo(at.x + 6 * dir, at.y + 7);
        g.moveTo(at.x + 11 * dir, at.y - 7).lineTo(at.x + 11 * dir, at.y + 7);
      }
    }
    g.stroke({ width: chosen ? 2 : 1.5, color: stroke, join: "round" });
    if (r.relation.label) {
      const a = r.path[1] as Point;
      const b = r.path[2] as Point;
      label(r.relation.label, TABLE_FONT.relation, "400", color(TABLE_COLORS.muted), {
        x: (a.x + b.x) / 2 + 6,
        y: (a.y + b.y) / 2,
      });
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.texts.clear();
  }
}

// Words cut with an ellipsis to `room` (px, mono at `size`).
function cut(words: string, room: number, size: number): string {
  return room <= 0 ? "" : ellipsize(words, room, (value) => monoWidth(value, size));
}
