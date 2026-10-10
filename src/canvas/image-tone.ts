// What colours an icon is drawn in (pure, over RGBA pixels): a single colour
// (it can be recoloured) or several, and its main colour — the badge colour
// «Из иконки».

export interface Tone {
  mono: boolean;
  // The most common clearly coloured pixel colour, #rrggbb (null: only greys).
  main: string | null;
}

export function imageTone(data: Uint8ClampedArray): Tone {
  const counts = new Map<number, number>();
  let first: [number, number, number] | null = null;
  let mono = true;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] ?? 0;
    if (a < 128) continue;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    if (!first) {
      first = [r, g, b];
    } else if (
      mono &&
      Math.abs(r - first[0]) + Math.abs(g - first[1]) + Math.abs(b - first[2]) > 48
    ) {
      mono = false;
    }
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    // Clearly coloured, not near white or black.
    if (max - min < 40 || max < 40 || min > 225) continue;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best = -1;
  let main: string | null = null;
  for (const [key, n] of counts) {
    if (n > best) {
      best = n;
      const hex = (v: number) => ((v << 4) | 8).toString(16).padStart(2, "0");
      main = `#${hex((key >> 8) & 15)}${hex((key >> 4) & 15)}${hex(key & 15)}`;
    }
  }
  return { mono, main };
}

// The tone of an image at `url` (drawn small).
export async function urlTone(url: string): Promise<Tone> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 48;
  canvas.height = 48;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return { mono: false, main: null };
  context.drawImage(image, 0, 0, 48, 48);
  return imageTone(context.getImageData(0, 0, 48, 48).data);
}
