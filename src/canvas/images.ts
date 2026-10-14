// Images of the project library as Pixi textures, loaded on first use and
// kept for the editor's lifetime. SVGs are rasterized once, large enough to
// stay sharp when zoomed in and in PNG exports; big PNGs are scaled down.
// Pictures too big to decode safely (shared/image-size.ts — e.g. stored
// before the server checked their size) are not decoded: not drawn.
import { decodeProblem } from "@shared/image-size";
import { Texture } from "pixi.js";

// Longest side of a rasterized image, in pixels (an icon of 32 world px stays
// sharp up to 4× zoom / export scale 2 on a retina screen).
const RASTER = 128;

type Entry = {
  texture: Texture | null;
  canvas: HTMLCanvasElement | null;
  loading: Promise<Texture | null>;
};

export class ImageCache {
  private readonly entries = new Map<string, Entry>();
  // Recoloured copies (single-colour icons), by "id color".
  private readonly tinted = new Map<string, Texture>();
  private destroyed = false;

  private readonly load: (id: string) => Promise<Blob>;
  // Called when an image finished loading (so the page redraws).
  private readonly onReady: () => void;

  constructor(load: (id: string) => Promise<Blob>, onReady: () => void) {
    this.load = load;
    this.onReady = onReady;
  }

  // The texture, or null while it loads (or when it failed); starts loading.
  // With `color` (#rrggbb), the image filled with it where it is not
  // transparent — a single-colour icon recoloured.
  get(id: string, color?: string): Texture | null {
    const entry = this.entry(id);
    if (!color || !entry.canvas) {
      return entry.texture;
    }
    const key = `${id} ${color}`;
    let texture = this.tinted.get(key);
    if (!texture) {
      texture = Texture.from(tint(entry.canvas, color));
      this.tinted.set(key, texture);
    }
    return texture;
  }

  // Waits for an image (e.g. before an export).
  async ready(id: string): Promise<Texture | null> {
    return this.entry(id).loading;
  }

  destroy(): void {
    this.destroyed = true;
    for (const { texture } of this.entries.values()) {
      texture?.destroy(true);
    }
    for (const texture of this.tinted.values()) {
      texture.destroy(true);
    }
    this.entries.clear();
    this.tinted.clear();
  }

  private entry(id: string): Entry {
    const known = this.entries.get(id);
    if (known) {
      return known;
    }
    const entry: Entry = {
      texture: null,
      canvas: null,
      loading: this.load(id)
        .then(rasterize)
        .then((canvas) => {
          if (this.destroyed) {
            return null;
          }
          entry.canvas = canvas;
          entry.texture = Texture.from(canvas);
          this.onReady();
          return entry.texture;
        })
        .catch(() => null), // missing or broken: the icon is just not drawn
    };
    this.entries.set(id, entry);
    return entry;
  }
}

// Draws an image file onto a canvas, its longest side RASTER px at most (SVGs
// exactly RASTER, they have no pixel size of their own worth keeping).
async function rasterize(blob: Blob): Promise<HTMLCanvasElement> {
  const problem = decodeProblem(new Uint8Array(await blob.arrayBuffer()));
  if (problem) {
    throw new Error(problem);
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const svg = blob.type === "image/svg+xml";
    const w = image.naturalWidth || RASTER;
    const h = image.naturalHeight || RASTER;
    const scale = svg ? RASTER / Math.max(w, h) : Math.min(1, RASTER / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("no 2d context");
    }
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// A copy of `source` in one colour, keeping its transparency.
function tint(source: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext("2d");
  if (context) {
    context.drawImage(source, 0, 0);
    context.globalCompositeOperation = "source-in";
    context.fillStyle = color.slice(0, 7);
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  return canvas;
}
