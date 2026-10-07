// Images of the project library as Pixi textures, loaded on first use and
// kept for the editor's lifetime. SVGs are rasterized once, large enough to
// stay sharp when zoomed in and in PNG exports; big PNGs are scaled down.
import { Texture } from "pixi.js";

// Longest side of a rasterized image, in pixels (an icon of 32 world px stays
// sharp up to 4× zoom / export scale 2 on a retina screen).
const RASTER = 128;

type Entry = { texture: Texture | null; loading: Promise<Texture | null> };

export class ImageCache {
  private readonly entries = new Map<string, Entry>();
  private destroyed = false;

  private readonly load: (id: string) => Promise<Blob>;
  // Called when an image finished loading (so the page redraws).
  private readonly onReady: () => void;

  constructor(load: (id: string) => Promise<Blob>, onReady: () => void) {
    this.load = load;
    this.onReady = onReady;
  }

  // The texture, or null while it loads (or when it failed); starts loading.
  get(id: string): Texture | null {
    return this.entry(id).texture;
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
    this.entries.clear();
  }

  private entry(id: string): Entry {
    const known = this.entries.get(id);
    if (known) {
      return known;
    }
    const entry: Entry = {
      texture: null,
      loading: this.load(id)
        .then(rasterize)
        .then((canvas) => {
          if (this.destroyed) {
            return null;
          }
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
