import { Pool } from 'pg';
import { hasPermission } from './workspace';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function streamKeyOwner(streamKey: string): Promise<{ userId: string | null; workspaceId: string | null } | null> {
  const { rows } = await pool.query<{ user_id: string | null; workspace_id: string | null }>(
    'SELECT user_id, workspace_id FROM stream_keys WHERE key_value = $1',
    [streamKey],
  );
  if (!rows[0]) return null;
  return { userId: rows[0].user_id, workspaceId: rows[0].workspace_id };
}

export async function canManageStream(streamKey: string, userId: string, action = 'edit:stream_metadata'): Promise<boolean> {
  const owner = await streamKeyOwner(streamKey);
  if (!owner) return false;
  if (owner.userId !== null && String(owner.userId) === userId) return true;
  if (owner.workspaceId) return hasPermission(userId, owner.workspaceId, action);
  return false;
}
