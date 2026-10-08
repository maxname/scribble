// What a project card shows (pure): every top-level frame of every page, the
// cover first among equals, or the first page's content when there are no
// frames.
import type { ShapesPreview } from "@shared/preview";
import type { Project } from "@/api/types";

export interface FrameThumb {
  pageId: string;
  pageName: string;
  frameId: string;
  name: string;
  preview: ShapesPreview;
}

export type CardThumbs =
  | { kind: "frames"; frames: FrameThumb[]; cover: number; pageCount: number }
  | { kind: "page"; pageId: string; preview: ShapesPreview }
  | { kind: "empty" };

export function projectFrames(project: Pick<Project, "pages">): FrameThumb[] {
  return project.pages.flatMap((page) =>
    (page.preview?.frames ?? []).map((frame) => ({
      pageId: page.id,
      pageName: page.name,
      frameId: frame.id,
      name: frame.name,
      preview: { aspect: frame.aspect, shapes: frame.shapes },
    })),
  );
}

// The cover's frame id: the chosen one while it still exists, else the first.
export function coverFrameId(project: Pick<Project, "pages" | "coverFrameId">): string | null {
  const frames = projectFrames(project);
  return (
    frames.find((frame) => frame.frameId === project.coverFrameId)?.frameId ??
    frames[0]?.frameId ??
    null
  );
}

export function cardThumbs(project: Pick<Project, "pages" | "coverFrameId">): CardThumbs {
  const frames = projectFrames(project);
  if (frames.length > 0) {
    const cover = Math.max(
      0,
      frames.findIndex((frame) => frame.frameId === project.coverFrameId),
    );
    return { kind: "frames", frames, cover, pageCount: project.pages.length };
  }
  const first = project.pages[0];
  if (first?.preview && first.preview.shapes.length > 0) {
    return { kind: "page", pageId: first.id, preview: first.preview };
  }
  return { kind: "empty" };
}

// Which of `count` frames the pointer is over, at `x` of `width` (equal
// zones); and which of at most `max` dots stands for it.
export function zoneAt(x: number, width: number, count: number): number {
  if (count <= 1 || width <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)));
}

export function dotFor(index: number, count: number, max = 8): number {
  if (count <= max) return index;
  return Math.min(max - 1, Math.floor((index / count) * max));
}
