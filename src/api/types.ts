// Response shapes of the REST API (server/db/*.ts records).
import type { PagePreview } from "@shared/preview";

export type Role = "owner" | "editor" | "viewer";

export interface Me {
  id: string;
  name: string;
  email: string;
}

export interface Project {
  id: string;
  name: string;
  role: Role;
  createdAt: string;
  updatedAt: string;
  // Every page in order with its thumbnail (frames included), for the card.
  pages: ProjectPagePreview[];
  // The frame chosen as the card's cover (null: the first one).
  coverFrameId: string | null;
}

export interface ProjectPagePreview {
  id: string;
  name: string;
  preview: PagePreview | null;
}

export interface Member {
  userId: string;
  name: string;
  email: string;
  role: Role;
}

export interface Page {
  id: string;
  projectId: string;
  name: string;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface Component {
  id: string;
  projectId: string;
  name: string;
  // Its master block as stored (shared/component-master.ts); null while its
  // document holds none, or before the server derived it.
  master: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

// `style` is validated by the API but parsed again before use (parseStyleObject).
export interface ProjectColorRecord {
  id: string;
  projectId: string;
  color: string;
  createdAt: string;
}

export interface StylePresetRecord {
  id: string;
  projectId: string;
  name: string;
  style: unknown;
  createdAt: string;
}

// An image in the project library (icons in shapes); the bytes are fetched
// separately (GET /projects/:pid/assets/:id).
export interface AssetRecord {
  id: string;
  projectId: string;
  name: string;
  mime: "image/png" | "image/svg+xml";
  size: number;
  createdAt: string;
}
