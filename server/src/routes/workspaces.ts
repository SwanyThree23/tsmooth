import { Router } from 'express';
import { Pool } from 'pg';
import { authenticate } from '../middleware/auth';
import {
  requireWorkspaceRole,
  getUserWorkspaceRole,
  logAudit,
} from '../middleware/workspace';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

// POST /api/workspaces — create workspace, auto-add owner
router.post('/', authenticate, async (req, res) => {
  const { name, plan } = req.body as { name: string; plan?: string };
  if (!name?.trim()) {
    res.status(400).json({ error: 'name is required' });
    return;
  }
  const baseSlug = slugify(name);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // unique slug: append random suffix if taken
    let slug = baseSlug;
    const existing = await client.query(
      `SELECT id FROM workspaces WHERE slug = $1`,
      [slug]
    );
    if (existing.rows.length) slug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;

    const { rows } = await client.query(
      `INSERT INTO workspaces (slug, name, plan, owner_id)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [slug, name.trim(), plan ?? 'free', req.user!.id]
    );
    const ws = rows[0];
    await client.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role, accepted_at)
       VALUES ($1, $2, 'owner', NOW())`,
      [ws.id, req.user!.id]
    );
    await client.query('COMMIT');
    await logAudit({ workspaceId: ws.id, userId: req.user!.id, action: 'workspace.created', newValue: { name, plan } });
    res.status(201).json(ws);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

// GET /api/workspaces/mine — all workspaces the authed user belongs to
router.get('/mine', authenticate, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT w.*, wm.role
     FROM workspaces w
     JOIN workspace_members wm ON wm.workspace_id = w.id
     WHERE wm.user_id = $1
     ORDER BY w.created_at DESC`,
    [req.user!.id]
  );
  res.json(rows);
});

// GET /api/workspaces/:id — single workspace with user role
router.get('/:id', authenticate, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT w.*, wm.role
     FROM workspaces w
     JOIN workspace_members wm ON wm.workspace_id = w.id
     WHERE w.id = $1 AND wm.user_id = $2`,
    [req.params.id, req.user!.id]
  );
  if (!rows[0]) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(rows[0]);
});

// GET /api/workspaces/by-slug/:slug
router.get('/by-slug/:slug', authenticate, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT w.*, wm.role
     FROM workspaces w
     JOIN workspace_members wm ON wm.workspace_id = w.id
     WHERE w.slug = $1 AND wm.user_id = $2`,
    [req.params.slug, req.user!.id]
  );
  if (!rows[0]) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(rows[0]);
});

// PATCH /api/workspaces/:id — update workspace
router.patch('/:id', authenticate, requireWorkspaceRole('manage:workspace'), async (req, res) => {
  const { name, avatar_url, brand_colors } = req.body as {
    name?: string; avatar_url?: string; brand_colors?: Record<string, string>;
  };
  const { rows: old } = await pool.query(`SELECT * FROM workspaces WHERE id = $1`, [req.params.id]);
  const { rows } = await pool.query(
    `UPDATE workspaces SET
       name = COALESCE($1, name),
       avatar_url = COALESCE($2, avatar_url),
       brand_colors = COALESCE($3, brand_colors),
       updated_at = NOW()
     WHERE id = $4 RETURNING *`,
    [name ?? null, avatar_url ?? null, brand_colors ? JSON.stringify(brand_colors) : null, req.params.id]
  );
  await logAudit({ workspaceId: req.params.id, userId: req.user!.id, action: 'workspace.updated', oldValue: old[0], newValue: rows[0] });
  res.json(rows[0]);
});

// DELETE /api/workspaces/:id
router.delete('/:id', authenticate, requireWorkspaceRole('delete:workspace'), async (req, res) => {
  await pool.query(`DELETE FROM workspaces WHERE id = $1`, [req.params.id]);
  res.json({ ok: true });
});

// ── Members ──────────────────────────────────────────────

// GET /api/workspaces/:id/members
router.get('/:id/members', authenticate, requireWorkspaceRole('view:analytics'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT wm.id, wm.user_id, wm.role, wm.invited_at, wm.accepted_at,
            u.name, u.email, u.avatar
     FROM workspace_members wm
     LEFT JOIN "User" u ON u.id = wm.user_id
     WHERE wm.workspace_id = $1
     ORDER BY CASE wm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'editor' THEN 2
              WHEN 'moderator' THEN 3 ELSE 4 END, wm.invited_at`,
    [req.params.id]
  );
  res.json(rows);
});

// PATCH /api/workspaces/:id/members/:uid — change role
router.patch('/:id/members/:uid', authenticate, requireWorkspaceRole('manage:members'), async (req, res) => {
  const { role } = req.body as { role: string };
  const validRoles = ['admin', 'editor', 'moderator', 'viewer'];
  if (!validRoles.includes(role)) {
    res.status(400).json({ error: 'Invalid role (cannot set owner via this endpoint)' });
    return;
  }
  const targetRole = await getUserWorkspaceRole(req.params.uid, req.params.id);
  if (targetRole === 'owner') {
    res.status(403).json({ error: 'Cannot change owner role' });
    return;
  }
  const { rows } = await pool.query(
    `UPDATE workspace_members SET role = $1
     WHERE workspace_id = $2 AND user_id = $3 RETURNING *`,
    [role, req.params.id, req.params.uid]
  );
  if (!rows[0]) { res.status(404).json({ error: 'Member not found' }); return; }
  await logAudit({ workspaceId: req.params.id, userId: req.user!.id, action: 'member.role_changed', resourceId: req.params.uid, oldValue: { role: targetRole }, newValue: { role } });
  res.json(rows[0]);
});

// DELETE /api/workspaces/:id/members/:uid — remove member
router.delete('/:id/members/:uid', authenticate, requireWorkspaceRole('manage:members'), async (req, res) => {
  const targetRole = await getUserWorkspaceRole(req.params.uid, req.params.id);
  if (targetRole === 'owner') {
    res.status(403).json({ error: 'Cannot remove owner' });
    return;
  }
  await pool.query(
    `DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
    [req.params.id, req.params.uid]
  );
  await logAudit({ workspaceId: req.params.id, userId: req.user!.id, action: 'member.removed', resourceId: req.params.uid });
  res.json({ ok: true });
});

// ── Invites ───────────────────────────────────────────────

// POST /api/workspaces/:id/invites
router.post('/:id/invites', authenticate, requireWorkspaceRole('invite:members'), async (req, res) => {
  const { email, role } = req.body as { email: string; role: string };
  if (!email?.includes('@')) {
    res.status(400).json({ error: 'Valid email required' });
    return;
  }
  const validRoles = ['admin', 'editor', 'moderator', 'viewer'];
  if (!validRoles.includes(role)) {
    res.status(400).json({ error: 'Invalid role' });
    return;
  }
  const { rows } = await pool.query(
    `INSERT INTO workspace_invites (workspace_id, email, role, invited_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING
     RETURNING *`,
    [req.params.id, email.toLowerCase().trim(), role, req.user!.id]
  );
  if (!rows[0]) {
    res.status(409).json({ error: 'Invite already pending for this email' });
    return;
  }
  await logAudit({ workspaceId: req.params.id, userId: req.user!.id, action: 'invite.sent', newValue: { email, role } });
  res.status(201).json(rows[0]);
});

// GET /api/workspaces/:id/invites
router.get('/:id/invites', authenticate, requireWorkspaceRole('invite:members'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT * FROM workspace_invites
     WHERE workspace_id = $1 AND accepted_at IS NULL AND expires_at > NOW()
     ORDER BY created_at DESC`,
    [req.params.id]
  );
  res.json(rows);
});

// DELETE /api/workspaces/:id/invites/:iid — revoke
router.delete('/:id/invites/:iid', authenticate, requireWorkspaceRole('invite:members'), async (req, res) => {
  await pool.query(
    `DELETE FROM workspace_invites WHERE id = $1 AND workspace_id = $2`,
    [req.params.iid, req.params.id]
  );
  res.json({ ok: true });
});

// POST /api/workspaces/accept-invite/:token — public route for accepting invite
router.post('/accept-invite/:token', authenticate, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT * FROM workspace_invites
     WHERE token = $1 AND accepted_at IS NULL AND expires_at > NOW()`,
    [req.params.token]
  );
  const invite = rows[0];
  if (!invite) { res.status(404).json({ error: 'Invite not found or expired' }); return; }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role, invited_by, accepted_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role, accepted_at = NOW()`,
      [invite.workspace_id, req.user!.id, invite.role, invite.invited_by]
    );
    await client.query(
      `UPDATE workspace_invites SET accepted_at = NOW() WHERE id = $1`,
      [invite.id]
    );
    await client.query('COMMIT');
    await logAudit({ workspaceId: invite.workspace_id, userId: req.user!.id, action: 'invite.accepted', newValue: { role: invite.role } });
    res.json({ workspaceId: invite.workspace_id, role: invite.role });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

// GET /api/workspaces/:id/audit
router.get('/:id/audit', authenticate, requireWorkspaceRole('manage:workspace'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT al.*, u.name as user_name
     FROM audit_logs al
     LEFT JOIN "User" u ON u.id = al.user_id
     WHERE al.workspace_id = $1
     ORDER BY al.created_at DESC
     LIMIT 100`,
    [req.params.id]
  );
  res.json(rows);
});

export default router;
