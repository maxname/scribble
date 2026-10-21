// Drawing a sequence diagram (sequence.ts) into a node's decor: fragments
// under everything, the lifelines, activations, messages with their numbers
// and words, notes, dividers, and the participants' heads on top — the
// library's figures in the participant's tone.
import {
  type Container,
  type FillGradient,
  Graphics,
  Sprite,
  Text,
  TextStyle,
  type Texture,
} from "pixi.js";
import { type DiagramInk, PRINT_INK } from "./desk-diagrams";
import type { Box, Point } from "./geometry";
import {
  FRAGMENT_INFO,
  type LaidMessage,
  PARTICIPANT_INFO,
  SEQ_FIGURE,
  SEQ_TONE_INFO,
  type SequenceLayout,
} from "./sequence";
import { emptyPlace, HEAD_NAME, MESSAGE_LABEL, messageLabelAnchor } from "./sequence-edit";
import { shapeDrawing, shapeTones } from "./shapes";
import { FONT_STACKS, resolveColor } from "./style";

const INK = 0x3b3430;
const REPLY = 0x8a817c;
const VIOLET = 0x6d28d9;
// An empty diagram's place, not being edited.
const MUTED = 0xa39a94;
const color = (hex: string) => resolveColor(hex, false);
const flat = (points: readonly Point[]) => points.flatMap((p) => [p.x, p.y]);

export interface SequenceSelection {
  item?: string;
  participant?: string;
  // A participant whose head is being dragged elsewhere: its place is shown
  // dashed (the head follows the pointer over the canvas).
  moving?: string;
}

type Gradient = (direction: "south" | "east", from: number, to: number) => FillGradient;

export function drawSequence(
  decor: Container,
  layout: SequenceLayout,
  resolution: number,
  selection: SequenceSelection | null,
  gradient: Gradient,
  image?: (id: string) => Texture | null,
  // Lying on the dark desk outside a sheet: what lies on the bare desk is
  // lifted to read there (desk-diagrams.ts).
  ink: DiagramInk = PRINT_INK,
): void {
  const label = (
    value: string,
    size: number,
    weight: string,
    fill: number,
    family: "sans" | "mono" = "mono",
    extra: Partial<ConstructorParameters<typeof TextStyle>[0]> = {},
  ) => {
    const t = new Text({
      text: value,
      style: new TextStyle({
        fontFamily: FONT_STACKS[family],
        fontSize: size,
        fontWeight: weight as "400",
        fill,
        ...extra,
      }),
    });
    t.resolution = resolution;
    return t;
  };
  const under = new Graphics();
  const lines = new Graphics();
  const over = new Graphics();
  decor.addChild(under, lines, over);
  const words: Text[] = [];

  // An empty diagram not being edited: its first participant's place, muted
  // (being edited, the page shows it over the canvas with its card).
  if (layout.participants.length === 0 && selection === null) {
    const place = emptyPlace(layout.origin, layout);
    dashedBox(under, place.head, ink.line(MUTED));
    const { x, top, bottom } = place.lifeline;
    for (let y = top + 4; y < bottom; y += 9) {
      under.moveTo(x, y).lineTo(x, Math.min(bottom, y + 5));
    }
    under.stroke({ width: 1.2, color: ink.line(MUTED), alpha: 0.6 });
    const name = label("Участник", 12, "500", ink.words(MUTED), "sans");
    name.position.set(x - name.width / 2, place.head.y + (place.head.height - name.height) / 2);
    words.push(name);
  }

  // Fragments: a tinted frame, its operator on a tag, the condition beside
  // it, dashed splits with their conditions.
  for (const fragment of layout.fragments) {
    const info = FRAGMENT_INFO[fragment.start.op];
    const { box } = fragment;
    const fill = ink.fill(color(info.fill));
    const border = ink.line(color(info.border));
    const condition = ink.wordsOn(color(info.tag), fill);
    under
      .roundRect(box.x, box.y, box.width, box.height, 10)
      .fill({ color: fill, alpha: 0.85 })
      .stroke({ width: 1.2, color: border });
    for (const split of fragment.splits) {
      for (let x = box.x + 1; x < box.x + box.width - 1; x += 11) {
        under
          .moveTo(x, split.y)
          .lineTo(Math.min(x + 6, box.x + box.width - 1), split.y)
          .stroke({ width: 1.2, color: border });
      }
      if (split.item.text) {
        const splitText = label(split.item.text, 11, "500", condition);
        splitText.position.set(box.x + 10, split.y + 5);
        words.push(splitText);
      }
    }
    const tag = label(fragment.start.op.toUpperCase(), 10, "700", 0xffffff, "sans", {
      letterSpacing: 0.6,
    });
    const tagWidth = tag.width + 16;
    over.roundRect(box.x + 8, box.y + 8, tagWidth, 20, 5).fill(color(info.tag));
    tag.position.set(box.x + 16, box.y + 18 - tag.height / 2);
    words.push(tag);
    if (fragment.start.text) {
      const text = label(fragment.start.text, 11, "500", condition);
      text.position.set(box.x + 8 + tagWidth + 7, box.y + 18 - text.height / 2);
      words.push(text);
    }
    if (selection?.item === fragment.start.id) {
      over.roundRect(box.x - 2, box.y - 2, box.width + 4, box.height + 4, 12).stroke({
        width: 1.5,
        color: VIOLET,
      });
    }
  }

  // Lifelines: dotted, in the participant's tone.
  for (const head of layout.participants) {
    const tone = SEQ_TONE_INFO[head.participant.tone];
    for (let y = layout.lifelineTop; y <= layout.lifelineBottom; y += 6) {
      under.circle(head.x, y, 0.8).fill({ color: ink.line(color(tone.border)), alpha: 0.6 });
    }
  }

  // Activations: narrow bars with a light gradient and a highlight.
  for (const bar of layout.activations) {
    const tone = SEQ_TONE_INFO[bar.tone];
    const height = Math.max(8, bar.y2 - bar.y1);
    lines
      .roundRect(bar.x, bar.y1, 12, height, 3)
      .fill(gradient("east", 0xffffff, color(tone.fill)))
      .stroke({ width: 1.2, color: color(tone.border) });
    if (height > 12) {
      lines
        .moveTo(bar.x + 3.2, bar.y1 + 5)
        .lineTo(bar.x + 3.2, bar.y1 + height - 5)
        .stroke({ width: 1.6, color: 0xffffff, alpha: 0.8, cap: "round" });
    }
  }

  // Messages.
  for (const message of layout.messages) {
    drawMessage(lines, message, ink);
    const selected = selection?.item === message.item.id;
    const text = label(message.item.text || " ", MESSAGE_LABEL.size, "500", color("#28211d"));
    const number =
      message.number !== null ? label(String(message.number), 9.5, "700", 0xffffff, "sans") : null;
    const width = (number ? 23 : 0) + text.width + 6;
    const anchor = messageLabelAnchor(message);
    const left = anchor.align === "left" ? anchor.x : anchor.x - width / 2;
    const middle = anchor.y;
    const pill = MESSAGE_LABEL.height;
    over
      .roundRect(
        left - (number ? 0 : 6),
        middle - pill / 2,
        width + (number ? 0 : 6),
        pill,
        pill / 2,
      )
      .fill({ color: 0xffffff, alpha: 0.9 });
    if (number) {
      const tone = SEQ_TONE_INFO[message.tone];
      over.circle(left + 8.5, middle, 10.5).fill(0xffffff);
      over.circle(left + 8.5, middle, 8.5).fill(color(tone.number));
      number.position.set(left + 8.5 - number.width / 2, middle - number.height / 2);
      words.push(number);
    }
    text.position.set(left + (number ? 23 : 0), middle - text.height / 2);
    words.push(text);
    if (selected) {
      const x1 = Math.min(message.x1, message.x2) - 6;
      const x2 = Math.max(message.x1, message.x2, left + width) + 6;
      const top = middle - 13;
      const bottom = message.self ? message.y + 24 : message.y + 7;
      over.roundRect(x1, top, x2 - x1, bottom - top, 6).stroke({ width: 1.5, color: VIOLET });
    }
  }

  // Notes: a yellow sheet with a folded corner.
  for (const note of layout.notes) {
    const { box } = note;
    const fold = 12;
    over
      .poly(
        flat([
          { x: box.x, y: box.y },
          { x: box.x + box.width, y: box.y },
          { x: box.x + box.width, y: box.y + box.height - fold },
          { x: box.x + box.width - fold, y: box.y + box.height },
          { x: box.x, y: box.y + box.height },
        ]),
      )
      .fill(color("#fcf0be"));
    over
      .poly(
        flat([
          { x: box.x + box.width, y: box.y + box.height - fold },
          { x: box.x + box.width - fold, y: box.y + box.height - fold },
          { x: box.x + box.width - fold, y: box.y + box.height },
        ]),
      )
      .fill(color("#e9d58a"));
    const text = label(note.item.text, 11.5, "400", color("#5c4500"), "sans", {
      wordWrap: true,
      wordWrapWidth: box.width - 24,
      lineHeight: 16,
    });
    text.position.set(box.x + 10, box.y + 8);
    words.push(text);
    if (selection?.item === note.item.id) {
      over.roundRect(box.x - 3, box.y - 3, box.width + 6, box.height + 6, 5).stroke({
        width: 1.5,
        color: VIOLET,
      });
    }
  }

  // Dividers: a dashed rule across with its words in the middle.
  for (const divider of layout.dividers) {
    const left = (layout.participants[0]?.x ?? 0) - 70;
    const right = (layout.participants.at(-1)?.x ?? left + 140) + 70;
    for (let x = left; x < right; x += 9) {
      under
        .moveTo(x, divider.y)
        .lineTo(Math.min(x + 5, right), divider.y)
        .stroke({ width: 1, color: ink.line(color("#c9c1bc")) });
    }
    if (divider.item.text) {
      const text = label(divider.item.text, 11, "500", color("#57504b"), "sans");
      const cx = (left + right) / 2;
      over
        .roundRect(cx - text.width / 2 - 8, divider.y - 10, text.width + 16, 20, 10)
        .fill(0xffffff)
        .stroke({
          width: 1,
          color: selection?.item === divider.item.id ? VIOLET : color("#e3dedc"),
        });
      text.position.set(cx - text.width / 2, divider.y - text.height / 2);
      words.push(text);
    }
  }

  // Heads: the figure, the name and the caption.
  for (const head of layout.participants) {
    const { participant } = head;
    const tone = SEQ_TONE_INFO[participant.tone];
    if (selection?.moving === participant.id) {
      // Dragged elsewhere: its place, dashed.
      const box = head.head;
      dashedBox(
        over,
        { x: box.x + 10, y: box.y + 4, width: box.width - 20, height: box.height - 8 },
        VIOLET,
      );
      continue;
    }
    const figure: Box = {
      x: head.x - SEQ_FIGURE.width / 2,
      y: head.head.y + 54 - SEQ_FIGURE.height,
      width: SEQ_FIGURE.width,
      height: SEQ_FIGURE.height,
    };
    const icon = participant.icons?.[0];
    const texture = icon ? image?.(icon) : null;
    if (texture) {
      const sprite = new Sprite(texture);
      const scale = Math.min(figure.width / texture.width, figure.height / texture.height);
      sprite.scale.set(scale);
      sprite.position.set(
        figure.x + (figure.width - sprite.width) / 2,
        figure.y + (figure.height - sprite.height) / 2,
      );
      decor.addChild(sprite);
    } else {
      drawFigure(
        over,
        PARTICIPANT_INFO[participant.kind].shape,
        figure,
        color(tone.fill),
        color(tone.border),
        gradient,
      );
    }
    const name = label(
      participant.name,
      HEAD_NAME.size,
      "600",
      ink.words(color("#28211d")),
      "sans",
    );
    name.position.set(head.x - name.width / 2, head.head.y + HEAD_NAME.top);
    words.push(name);
    const caption = participant.caption ?? PARTICIPANT_INFO[participant.kind].caption;
    if (caption) {
      const sub = label(caption, 10, "500", ink.words(color("#706762")));
      sub.position.set(head.x - sub.width / 2, head.head.y + 77);
      words.push(sub);
    }
    if (selection?.participant === participant.id) {
      const box = head.head;
      over.roundRect(box.x, box.y - 2, box.width, box.height + 2, 8).stroke({
        width: 1.5,
        color: VIOLET,
      });
    }
  }
  // Pixi's addChild() reads its first child: an empty diagram has no words.
  if (words.length > 0) decor.addChild(...words);
}

// A dashed rounded box.
function dashedBox(g: Graphics, box: Box, color: number): void {
  const r = 8;
  const { x, y, width, height } = box;
  const segments: [Point, Point][] = [
    [
      { x: x + r, y },
      { x: x + width - r, y },
    ],
    [
      { x: x + width, y: y + r },
      { x: x + width, y: y + height - r },
    ],
    [
      { x: x + width - r, y: y + height },
      { x: x + r, y: y + height },
    ],
    [
      { x, y: y + height - r },
      { x, y: y + r },
    ],
  ];
  for (const [a, b] of segments) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    for (let t = 0; t < length; t += 8) {
      const u = Math.min(length, t + 4.5);
      g.moveTo(a.x + ((b.x - a.x) * t) / length, a.y + ((b.y - a.y) * t) / length).lineTo(
        a.x + ((b.x - a.x) * u) / length,
        a.y + ((b.y - a.y) * u) / length,
      );
    }
  }
  g.moveTo(x + width - r, y)
    .arc(x + width - r, y + r, r, -Math.PI / 2, 0)
    .moveTo(x + width, y + height - r)
    .arc(x + width - r, y + height - r, r, 0, Math.PI / 2)
    .moveTo(x + r, y + height)
    .arc(x + r, y + height - r, r, Math.PI / 2, Math.PI)
    .moveTo(x, y + r)
    .arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  g.stroke({ width: 1.5, color, alpha: 0.8 });
}

function drawMessage(g: Graphics, message: LaidMessage, ink: DiagramInk): void {
  const reply = message.item.kind === "reply";
  const head = ink.line(INK);
  const stroke = {
    width: reply ? 1.4 : 1.5,
    color: ink.line(reply ? REPLY : INK),
    cap: "round" as const,
  };
  const dashed = message.dashed;
  const y = message.y;
  let path: Point[];
  if (message.self) {
    const x = message.x1;
    path = [
      { x, y },
      { x: x + 26, y },
      { x: x + 33, y: y + 3 },
      { x: x + 36, y: y + 9 },
      { x: x + 33, y: y + 15 },
      { x: x + 26, y: y + 18 },
      { x: x + 7, y: y + 18 },
    ];
  } else {
    path = [
      { x: message.x1, y },
      { x: message.x2, y },
    ];
  }
  if (dashed) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1] as Point;
      const b = path[i] as Point;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      for (let t = 0; t < length; t += 9) {
        const u = Math.min(length, t + 5);
        g.moveTo(a.x + ((b.x - a.x) * t) / length, a.y + ((b.y - a.y) * t) / length).lineTo(
          a.x + ((b.x - a.x) * u) / length,
          a.y + ((b.y - a.y) * u) / length,
        );
      }
    }
    g.stroke(stroke);
  } else {
    g.poly(flat(path), false).stroke({ ...stroke, join: "round" });
  }
  // The head: filled for a call, open for a reply or an asynchronous one.
  const end = path.at(-1) as Point;
  const before = path.at(-2) as Point;
  const angle = Math.atan2(end.y - before.y, end.x - before.x);
  const at = (along: number, across: number) => ({
    x: end.x + Math.cos(angle) * along - Math.sin(angle) * across,
    y: end.y + Math.sin(angle) * along + Math.cos(angle) * across,
  });
  if (message.item.kind === "sync") {
    g.poly(flat([at(0, 0), at(-9, -4.2), at(-7.3, 0), at(-9, 4.2)]))
      .fill(head)
      .stroke({ width: 1, color: head, join: "round" });
  } else {
    g.poly(flat([at(-8.5, -4), at(0, 0), at(-8.5, 4)]), false).stroke({
      ...stroke,
      width: 1.6,
      join: "round",
    });
  }
}

// A library figure (shapes.ts) in a tone: faces filled (the main one with a
// light gradient), the body and details outlined.
function drawFigure(
  g: Graphics,
  kind: Parameters<typeof shapeDrawing>[0],
  box: Box,
  fill: number,
  border: number,
  gradient: Gradient,
): void {
  const drawing = shapeDrawing(kind, box);
  const tones = shapeTones(fill, border);
  const { x, y, rx, ry } = drawing.shadow;
  g.ellipse(x, y, rx, ry).fill({ color: 0x28211d, alpha: 0.07 });
  for (const mark of drawing.marks) {
    const stroke = mark.stroke ?? "border";
    for (const path of mark.paths) {
      const points = flat(path.points);
      if (mark.fill === "border") g.poly(points).fill(border);
      else if (mark.fill) {
        g.poly(points).fill(
          mark.fill === "fill"
            ? mark.gradient
              ? gradient("south", tones.top, fill)
              : fill
            : tones[mark.fill],
        );
      }
      if (stroke === "none") continue;
      g.poly(points, path.closed).stroke({
        width: 1.5 * (mark.width ?? 1),
        color: stroke === "white" ? 0xffffff : border,
        alpha: mark.alpha ?? 1,
        join: "round",
        cap: "round",
      });
    }
  }
}
