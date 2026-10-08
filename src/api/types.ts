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
  // The first page's thumbnail (null: empty, or not computed yet).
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
