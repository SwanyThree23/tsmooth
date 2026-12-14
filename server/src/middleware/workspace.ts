import { Pool } from 'pg';
import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export type WorkspaceRole = 'owner' | 'admin' | 'editor' | 'moderator' | 'viewer';

const PERMISSIONS: Record<string, WorkspaceRole[]> = {
  'manage:billing':       ['owner'],
  'delete:workspace':     ['owner'],
  'manage:workspace':     ['owner', 'admin'],
  'invite:members':       ['owner', 'admin'],
  'manage:members':       ['owner', 'admin'],
  'manage:destinations':  ['owner', 'admin', 'editor'],
  'edit:stream_metadata': ['owner', 'admin', 'editor'],
  'manage:content':       ['owner', 'admin', 'editor'],
  'trigger:ad_break':     ['owner', 'admin', 'editor'],
  'moderate:chat':        ['owner', 'admin', 'editor', 'moderator'],
  'manage:alerts':        ['owner', 'admin', 'editor', 'moderator'],
  'manage:polls':         ['owner', 'admin', 'editor', 'moderator'],
  'view:analytics':       ['owner', 'admin', 'editor', 'moderator', 'viewer'],
  'view:stream':          ['owner', 'admin', 'editor', 'moderator', 'viewer'],
};

export async function getUserWorkspaceRole(
  userId: string,
  workspaceId: string
): Promise<WorkspaceRole | null> {
  const { rows } = await pool.query(
    `SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
    [workspaceId, userId]
  );
  return rows[0]?.role ?? null;
}

export async function hasPermission(
  userId: string,
  workspaceId: string,
  action: string
): Promise<boolean> {
  const role = await getUserWorkspaceRole(userId, workspaceId);
  if (!role) return false;
  return PERMISSIONS[action]?.includes(role) ?? false;
}

export const requireWorkspaceRole =
  (action: string) =>
  async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const workspaceId = req.params.workspaceId ?? req.params.id;
    if (!workspaceId) {
      res.status(400).json({ error: 'Missing workspaceId' });
      return;
    }
    try {
      const ok = await hasPermission(req.user!.id, workspaceId, action);
      if (!ok) {
        res.status(403).json({ error: 'Insufficient workspace role' });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };

export async function logAudit(opts: {
  workspaceId: string;
  userId: string;
  action: string;
  resource?: string;
  resourceId?: string;
  oldValue?: unknown;
  newValue?: unknown;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}): Promise<void> {
  await pool.query(
    `INSERT INTO audit_logs
     (workspace_id, user_id, action, resource, resource_id, old_value, new_value, metadata, ip_address)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      opts.workspaceId,
      opts.userId,
      opts.action,
      opts.resource ?? null,
      opts.resourceId ?? null,
      opts.oldValue ? JSON.stringify(opts.oldValue) : null,
      opts.newValue ? JSON.stringify(opts.newValue) : null,
      JSON.stringify(opts.metadata ?? {}),
      opts.ipAddress ?? null,
    ]
  );
}
