import type { NodeStyleInput } from "../../shared/schemas.ts";
import { StoreError } from "./errors.ts";
import type { Db } from "./tx.ts";

export interface PresetRecord {
  id: string;
  projectId: string;
  name: string;
  style: NodeStyleInput;
  createdAt: string;
}

interface PresetRow {
  id: string;
  project_id: string;
  name: string;
  style: NodeStyleInput;
  created_at: Date;
}

// Keeps the preset palette usable (and bounds storage per project).
export const MAX_PRESETS = 100;

const COLUMNS = "id, project_id, name, style, created_at";

function toPreset(row: PresetRow): PresetRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    style: row.style,
    createdAt: row.created_at.toISOString(),
  };
}

export async function listPresets(db: Db, projectId: string): Promise<PresetRecord[]> {
  const { rows } = await db.query<PresetRow>(
    `select ${COLUMNS} from style_presets where project_id = $1 order by created_at, id`,
    [projectId],
  );
  return rows.map(toPreset);
}

// The count check and the insert are one statement; concurrent inserts may
// overshoot the limit by a few, which is harmless.
export async function createPreset(
  db: Db,
  projectId: string,
  name: string,
  style: NodeStyleInput,
  userId: string,
): Promise<PresetRecord> {
  const { rows } = await db.query<PresetRow>(
    `insert into style_presets (project_id, name, style, created_by)
     select $1, $2, $3, $4
     where (select count(*) from style_presets where project_id = $1) < $5
     returning ${COLUMNS}`,
    [projectId, name, JSON.stringify(style), userId, MAX_PRESETS],
  );
  if (!rows[0]) {
    throw new StoreError("preset_limit", `a project can have at most ${MAX_PRESETS} presets`);
  }
  return toPreset(rows[0]);
}

export async function deletePreset(db: Db, projectId: string, presetId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    "delete from style_presets where id = $1 and project_id = $2",
    [presetId, projectId],
  );
  return rowCount === 1;
}
