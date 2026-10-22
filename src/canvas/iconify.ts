// Icon search in Iconify (https://iconify.design): over 200 open icon sets,
// searched by English name. A picked icon is saved to the project library as
// an SVG, so diagrams never depend on Iconify afterwards.
import { config } from "@/config";

export interface IconSet {
  name: string;
  license: string;
  // Multicoloured icons (logos); single-colour ones can be recoloured.
  palette: boolean;
}

export interface IconSearch {
  // "prefix:name", best matches first.
  icons: string[];
  sets: Record<string, IconSet>;
}

// At most this many results per search (the picker shows them in pages).
export const SEARCH_LIMIT = 240;

export const iconifyEnabled = () => config.iconifyUrl !== "";

export async function searchIcons(query: string, signal?: AbortSignal): Promise<IconSearch> {
  const url = `${config.iconifyUrl}/search?query=${encodeURIComponent(query)}&limit=${SEARCH_LIMIT}`;
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`Iconify: ${response.status}`);
  }
  return parseSearch(await response.json());
}

export function parseSearch(data: unknown): IconSearch {
  const { icons, collections } = (data ?? {}) as { icons?: unknown; collections?: unknown };
  const sets: Record<string, IconSet> = {};
  if (typeof collections === "object" && collections !== null) {
    for (const [prefix, raw] of Object.entries(collections)) {
      const info = (raw ?? {}) as {
        name?: unknown;
        license?: { title?: unknown };
        palette?: unknown;
      };
      sets[prefix] = {
        name: typeof info.name === "string" ? info.name : prefix,
        license: typeof info.license?.title === "string" ? info.license.title : "",
        palette: info.palette === true,
      };
    }
  }
  return {
    icons: Array.isArray(icons)
      ? icons.filter((id): id is string => typeof id === "string" && /^[\w-]+:[\w-]+$/.test(id))
      : [],
    sets,
  };
}

export function iconUrl(id: string): string {
  const [prefix, name] = id.split(":");
  return `${config.iconifyUrl}/${prefix}/${name}.svg`;
}

// The icon's SVG, sized by its viewBox: Iconify sizes icons in em, which an
// image has no font for.
export async function fetchIconSvg(id: string): Promise<string> {
  const response = await fetch(iconUrl(id));
  if (!response.ok) {
    throw new Error(`Iconify: ${response.status}`);
  }
  return sizedSvg(await response.text());
}

export function sizedSvg(svg: string): string {
  const box = /viewBox="([\d.\s-]+)"/.exec(svg)?.[1]?.trim().split(/\s+/).map(Number);
  const [, , w = 24, h = 24] = box ?? [];
  const scale = 128 / Math.max(w, h);
  return svg
    .replace(/\swidth="[^"]*"/, ` width="${round(w * scale)}"`)
    .replace(/\sheight="[^"]*"/, ` height="${round(h * scale)}"`);
}

const round = (value: number) => Math.round(value * 100) / 100;

// --- in the project library ---

// The name an Iconify icon is saved under in the project's library.
export const iconAssetName = (id: string) => `${id}.svg`;

// The library image an Iconify icon was saved as (found by its name).
export function savedIcon(
  assets: readonly { id: string; name: string }[],
  id: string,
): string | undefined {
  return assets.find((asset) => asset.name === iconAssetName(id))?.id;
}

// An Iconify icon in the project's library: the one saved before, else
// fetched and uploaded now (its SVG sized by its viewBox). Its asset id;
// throws when Iconify or the upload fails.
export async function saveIconifyIcon(
  id: string,
  assets: readonly { id: string; name: string }[],
  upload: (files: File[]) => Promise<readonly { id: string }[]>,
): Promise<string> {
  const known = savedIcon(assets, id);
  if (known) return known;
  const svg = await fetchIconSvg(id);
  const [record] = await upload([new File([svg], iconAssetName(id), { type: "image/svg+xml" })]);
  if (!record) throw new Error("upload: nothing saved");
  return record.id;
}

// Words that only tell variants apart (not worth suggesting).
const NOISE = new Set([
  "alt",
  "bold",
  "box",
  "circle",
  "color",
  "dark",
  "duotone",
  "fill",
  "filled",
  "icon",
  "light",
  "line",
  "logo",
  "original",
  "outline",
  "plain",
  "rounded",
  "sharp",
  "solid",
  "square",
  "thin",
  "twotone",
  "wordmark",
]);

// Other words to try: the most common words in the found icons' names that
// are not the query itself (postgres → postgresql, database, …).
export function suggestions(query: string, icons: readonly string[], count = 4): string[] {
  const asked = query.trim().toLowerCase();
  const tally = new Map<string, number>();
  for (const id of icons) {
    const words = new Set((id.split(":")[1] ?? "").split("-"));
    for (const word of words) {
      if (word.length < 3 || /^\d/.test(word) || NOISE.has(word) || word === asked) continue;
      tally.set(word, (tally.get(word) ?? 0) + 1);
    }
  }
  return [...tally.entries()]
    .filter(([, n]) => n > 1 || icons.length < 8)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, count)
    .map(([word]) => word);
}

// Iconify searches English names only.
export const hasCyrillic = (text: string) => /[а-яё]/i.test(text);
