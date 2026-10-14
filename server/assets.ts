// Checks uploaded images (pure): the type comes from the bytes, not from what
// the client claims, SVGs that could run code or load anything from
// elsewhere are refused (icons need neither), and so are pictures too big to
// decode safely, whatever their file size (shared/image-size.ts).
import { isPng, MAX_ASSET_BYTES, pngSize, sizeProblem, svgProblem } from "../shared/image-size.ts";

export { MAX_ASSET_BYTES };

export type AssetMime = "image/png" | "image/svg+xml";

export type ImageCheck = { ok: true; mime: AssetMime } | { ok: false; reason: string };

// Things an icon never needs and a hostile SVG would use: scripts, event
// handlers, embedded documents, javascript: URLs, and external references
// (images, fonts, stylesheets loaded from elsewhere).
const UNSAFE_SVG = [
  /<script\b/i,
  /<foreignObject\b/i,
  /<(iframe|embed|object|audio|video)\b/i,
  /\son[a-z]+\s*=/i,
  /javascript:/i,
  /(href|src)\s*=\s*["']?\s*(https?:|\/\/|data:text\/html)/i,
  /url\(\s*["']?\s*(https?:|\/\/)/i,
  /@import/i,
  /<!ENTITY/i,
];

export function checkImage(bytes: Uint8Array): ImageCheck {
  if (bytes.length === 0) {
    return { ok: false, reason: "файл пустой" };
  }
  if (bytes.length > MAX_ASSET_BYTES) {
    return { ok: false, reason: "файл больше 512 КБ" };
  }
  if (isPng(bytes)) {
    const size = pngSize(bytes);
    const problem = size ? sizeProblem(size) : "заголовок PNG повреждён";
    return problem ? { ok: false, reason: problem } : { ok: true, mime: "image/png" };
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, reason: "поддерживаются только PNG и SVG" };
  }
  // Optional BOM, XML declaration, comments and doctype before the root.
  const start = text
    .replace(/^﻿/, "")
    .replace(/^\s*(<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|\s)*/i, "");
  if (!/^<svg[\s>]/i.test(start)) {
    return { ok: false, reason: "поддерживаются только PNG и SVG" };
  }
  if (UNSAFE_SVG.some((pattern) => pattern.test(text))) {
    return { ok: false, reason: "SVG со скриптами или внешними ссылками не поддерживается" };
  }
  const problem = svgProblem(start);
  return problem ? { ok: false, reason: problem } : { ok: true, mime: "image/svg+xml" };
}
