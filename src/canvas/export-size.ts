import type { Box } from "./geometry";

// PNG export's scale (pixels per world px) and the picture's size (pure).

export const EXPORT_SCALES = [1, 2, 3] as const;
export type ExportScale = (typeof EXPORT_SCALES)[number];
export const DEFAULT_EXPORT_SCALE: ExportScale = 2;
// The longest side a picture may have (keeps within GPU texture limits).
export const EXPORT_MAX_SIDE = 8192;

export const isExportScale = (value: unknown): value is ExportScale =>
  EXPORT_SCALES.includes(value as ExportScale);

export interface ExportOutput {
  // Pixels per world px: the scale, or less when the picture would be longer
  // than EXPORT_MAX_SIDE.
  resolution: number;
  // The world area drawn: from an output pixel's edge, whole world px wide
  // and high (the renderer drops a fraction of one).
  frame: Box;
  // The picture in pixels.
  width: number;
  height: number;
  // Smaller than the scale asked for.
  reduced: boolean;
}

const EPSILON = 1e-6;

function output(bounds: Box, resolution: number): Omit<ExportOutput, "reduced"> {
  // The left and top edges on an output pixel, so nothing is lost there…
  const x = Math.floor(bounds.x * resolution + EPSILON) / resolution;
  const y = Math.floor(bounds.y * resolution + EPSILON) / resolution;
  // …and whole world px to the right and bottom edges, so nothing is cut
  // there (at most a pixel or two of transparent edge).
  const width = Math.max(1, Math.ceil(bounds.x + bounds.width - x - EPSILON));
  const height = Math.max(1, Math.ceil(bounds.y + bounds.height - y - EPSILON));
  // As the renderer reads its picture back: rounded to whole pixels.
  return {
    resolution,
    frame: { x, y, width, height },
    width: Math.round(width * resolution),
    height: Math.round(height * resolution),
  };
}

// The picture of `bounds` (world px, as drawn) at `scale`.
export function exportOutput(
  bounds: Box,
  scale: number,
  maxSide: number = EXPORT_MAX_SIDE,
): ExportOutput {
  const longest = Math.max(bounds.width, bounds.height, EPSILON);
  let result = output(bounds, Math.min(scale, maxSide / longest));
  // Rounding out to whole px may add a pixel or two: a hair smaller then.
  for (let i = 0; i < 8 && Math.max(result.width, result.height) > maxSide; i++) {
    const over = Math.max(result.width, result.height);
    result = output(bounds, (result.resolution * maxSide) / over);
  }
  if (Math.max(result.width, result.height) > maxSide) {
    result = output(bounds, (result.resolution * (maxSide - 2)) / maxSide);
  }
  return { ...result, reduced: result.resolution < scale - EPSILON };
}

// «3200 × 1800 px».
export const formatPixels = ({ width, height }: { width: number; height: number }) =>
  `${width} × ${height} px`;
