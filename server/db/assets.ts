import type { Pool } from "pg";
import type { AssetMime } from "../assets.ts";
import { StoreError } from "./errors.ts";
import { type Db, lockProject, withTransaction } from "./tx.ts";

export interface AssetRecord {
  id: string;
  projectId: string;
  name: string;
  mime: AssetMime;
  size: number;
  createdAt: string;
}

export interface AssetFile {
  mime: AssetMime;
  data: Buffer;
}

interface AssetRow {
  id: string;
  project_id: string;
  name: string;
  mime: AssetMime;
  size: number;
  created_at: Date;
}

// Bounds storage per project (and keeps the library browsable).
export const MAX_ASSETS = 500;

const COLUMNS = "id, project_id, name, mime, size, created_at";

function toAsset(row: AssetRow): AssetRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    mime: row.mime,
    size: row.size,
    createdAt: row.created_at.toISOString(),
  };
}

// Metadata only: the bytes are fetched one by one (getAssetFile).
export async function listAssets(db: Db, projectId: string): Promise<AssetRecord[]> {
  const { rows } = await db.query<AssetRow>(
    `select ${COLUMNS} from assets where project_id = $1 order by created_at, id`,
    [projectId],
  );
  return rows.map(toAsset);
}

// Adds the image unless the project has MAX_ASSETS already. The project lock
// serializes concurrent uploads, so they cannot all see the last place free
// and overshoot the limit together.
export async function createAsset(
  pool: Pool,
  projectId: string,
  name: string,
  mime: AssetMime,
  data: Uint8Array,
  userId: string,
): Promise<AssetRecord> {
  return withTransaction(pool, async (client) => {
    if (!(await lockProject(client, projectId))) {
      throw new StoreError("not_found", "project not found");
    }
    const { rows } = await client.query<AssetRow>(
      `insert into assets (project_id, name, mime, data, size, created_by)
       select $1, $2, $3, $4, $5, $6
       where (select count(*) from assets where project_id = $1) < $7
       returning ${COLUMNS}`,
      [projectId, name, mime, Buffer.from(data), data.length, userId, MAX_ASSETS],
    );
    if (!rows[0]) {
      throw new StoreError("asset_limit", `a project can have at most ${MAX_ASSETS} images`);
    }
    return toAsset(rows[0]);
  });
}

export async function getAssetFile(
  db: Db,
  projectId: string,
  assetId: string,
): Promise<AssetFile | null> {
  const { rows } = await db.query<AssetFile>(
    "select mime, data from assets where id = $1 and project_id = $2",
    [assetId, projectId],
  );
  return rows[0] ?? null;
}

export async function deleteAsset(db: Db, projectId: string, assetId: string): Promise<boolean> {
  const { rowCount } = await db.query("delete from assets where id = $1 and project_id = $2", [
    assetId,
    projectId,
  ]);
  return rowCount === 1;
}
