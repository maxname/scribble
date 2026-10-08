import { StoreError } from "./errors.ts";
import type { Db } from "./tx.ts";

export interface ColorRecord {
  id: string;
  projectId: string;
  color: string;
  createdAt: string;
}

interface ColorRow {
  id: string;
  project_id: string;
  color: string;
  created_at: Date;
}

// A palette row or two; bounds storage per project.
export const MAX_COLORS = 48;

const COLUMNS = "id, project_id, color, created_at";

function toColor(row: ColorRow): ColorRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    color: row.color,
    createdAt: row.created_at.toISOString(),
  };
}

export async function listColors(db: Db, projectId: string): Promise<ColorRecord[]> {
  const { rows } = await db.query<ColorRow>(
    `select ${COLUMNS} from project_colors where project_id = $1 order by created_at, id`,
    [projectId],
  );
  return rows.map(toColor);
}

// Saving a colour the project already has returns the existing one.
export async function createColor(
  db: Db,
  projectId: string,
  color: string,
  userId: string,
): Promise<ColorRecord> {
  const value = color.toLowerCase();
  const { rows } = await db.query<ColorRow>(
    `with existing as (
       select ${COLUMNS} from project_colors where project_id = $1 and color = $2
     ), inserted as (
       insert into project_colors (project_id, color, created_by)
       select $1, $2, $3
       where not exists (select 1 from existing)
         and (select count(*) from project_colors where project_id = $1) < $4
       on conflict (project_id, color) do nothing
       returning ${COLUMNS}
     )
     select * from inserted union all select * from existing`,
    [projectId, value, userId, MAX_COLORS],
  );
  if (!rows[0]) {
    throw new StoreError("color_limit", `a project can have at most ${MAX_COLORS} colours`);
  }
  return toColor(rows[0]);
}

export async function deleteColor(db: Db, projectId: string, colorId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    "delete from project_colors where id = $1 and project_id = $2",
    [colorId, projectId],
  );
  return rowCount === 1;
}
