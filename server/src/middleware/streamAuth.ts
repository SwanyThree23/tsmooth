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

const TIER_RANK: Record<string, number> = { free: 0, fan: 1, supporter: 2, rideordie: 3 };
const SUB_RANK: Record<string, number> = { Fan: 1, Supporter: 2, 'Ride or Die': 3 };

export type LiveAccess = { exists: boolean; required: string; hasAccess: boolean; creatorName: string | null };

// Live streams are gated by the owner's paywall_rules.live tier (default free).
export async function liveAccess(streamKey: string, userId: string | null): Promise<LiveAccess> {
  const { rows } = await pool.query<{ owner_id: string | null; rule: string | null; creator_name: string | null }>(
    `SELECT o.owner_id, us.paywall_rules->>'live' AS rule, u.name AS creator_name
     FROM (
       SELECT COALESCE(sk.user_id, w.owner_id) AS owner_id
       FROM stream_keys sk LEFT JOIN workspaces w ON w.id = sk.workspace_id
       WHERE sk.key_value = $1
     ) o
     LEFT JOIN user_settings us ON us.user_id = o.owner_id
     LEFT JOIN "User" u ON u.id = o.owner_id`,
    [streamKey],
  );
  const row = rows[0];
  if (!row?.owner_id) return { exists: false, required: 'free', hasAccess: false, creatorName: null };
  const required = row.rule && row.rule in TIER_RANK ? row.rule : 'free';
  const base = { exists: true, required, creatorName: row.creator_name };
  if (TIER_RANK[required] === 0) return { ...base, hasAccess: true };
  if (!userId) return { ...base, hasAccess: false };
  if (await canManageStream(streamKey, userId, 'view:stream')) return { ...base, hasAccess: true };
  const sub = await pool.query<{ tier: string }>(
    `SELECT tier FROM viewer_subscriptions
     WHERE creator_user_id = $1 AND viewer_user_id = $2 AND active = true`,
    [row.owner_id, userId],
  );
  const rank = SUB_RANK[sub.rows[0]?.tier ?? ''] ?? 0;
  return { ...base, hasAccess: rank >= TIER_RANK[required] };
}
