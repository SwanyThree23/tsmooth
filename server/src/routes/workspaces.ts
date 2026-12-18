import { Router, Response } from 'express';
import { Pool } from 'pg';
import crypto from 'crypto';
import { authenticate, AuthRequest } from '../middleware/auth';
import {
  requireWorkspaceRole,
  getUserWorkspaceRole,
  logAudit,
} from '../middleware/workspace';

const ALG = 'aes-256-gcm';
function getEncKey(): Buffer {
  const hex = process.env.DEST_ENCRYPT_KEY || '';
  if (hex.length !== 64) throw new Error('DEST_ENCRYPT_KEY not configured');
  return Buffer.from(hex, 'hex');
}
function encryptField(plaintext: string): string {
  const key = getEncKey();
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALG, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
}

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
router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  // Plans come from billing or an admin, never from the client creating the workspace.
  const { name } = req.body as { name: string };
  const plan = 'free';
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
      [slug, name.trim(), plan, req.user!.id]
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
    const { rows: ws } = await client.query(`SELECT name, slug FROM workspaces WHERE id = $1`, [invite.workspace_id]);
    res.json({ workspaceId: invite.workspace_id, role: invite.role, workspace: ws[0] ?? null });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

// GET /api/workspaces/:id/streamkeys — list stream keys for workspace
router.get('/:id/streamkeys', authenticate, requireWorkspaceRole('manage:destinations'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, key_value, label, created_at, rotated_at,
            key_value || '?s=' || publish_secret AS publish_key,
            COALESCE(ist.live, false) AS live
     FROM stream_keys sk
     LEFT JOIN ingest_state ist ON ist.stream_key = sk.key_value
     WHERE sk.workspace_id = $1
     ORDER BY sk.created_at`,
    [req.params.id]
  );
  res.json(rows);
});

// POST /api/workspaces/:id/streamkeys — create a new stream key for the workspace
router.post('/:id/streamkeys', authenticate, requireWorkspaceRole('manage:destinations'), async (req, res) => {
  const { label } = req.body as { label?: string };
  const keyValue = 'sw_' + require('crypto').randomBytes(14).toString('hex');
  const keyLabel = (label?.trim() || 'Main').slice(0, 40);
  const client = await pool.connect();
  let rows;
  try {
    await client.query('BEGIN');
    const prev = await client.query<{ key_value: string }>(
      'SELECT key_value FROM stream_keys WHERE workspace_id = $1 AND label = $2 FOR UPDATE',
      [req.params.id, keyLabel]
    );
    ({ rows } = await client.query(
      `INSERT INTO stream_keys (key_value, workspace_id, label)
       VALUES ($1, $2, $3)
       ON CONFLICT (workspace_id, label) DO UPDATE SET key_value = EXCLUDED.key_value, rotated_at = NOW(),
         publish_secret = encode(gen_random_bytes(16), 'hex')
       RETURNING id, key_value, label, created_at, key_value || '?s=' || publish_secret AS publish_key`,
      [keyValue, req.params.id, keyLabel]
    ));
    const oldKey = prev.rows[0]?.key_value;
    if (oldKey) await client.query('UPDATE destinations SET stream_key = $1 WHERE stream_key = $2', [keyValue, oldKey]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  await logAudit({ workspaceId: req.params.id, userId: req.user!.id, action: 'streamkey.created', newValue: { label: keyLabel } });
  res.status(201).json(rows[0]);
});

// DELETE /api/workspaces/:id/streamkeys/:kid
router.delete('/:id/streamkeys/:kid', authenticate, requireWorkspaceRole('manage:destinations'), async (req, res) => {
  await pool.query(
    `DELETE FROM stream_keys WHERE id = $1 AND workspace_id = $2`,
    [req.params.kid, req.params.id]
  );
  res.json({ ok: true });
});

// GET /api/workspaces/:id/videoposts — video posts belonging to workspace stream keys
router.get('/:id/videoposts', authenticate, requireWorkspaceRole('view:analytics'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT vp.id, vp.title, vp.description, vp.duration_secs, vp.status,
            vp.pipeline_stage, vp.paywall, vp.view_count, vp.created_at, sk.key_value AS stream_key
     FROM video_posts vp
     JOIN stream_keys sk ON sk.key_value = vp.stream_key
     WHERE sk.workspace_id = $1
     ORDER BY vp.created_at DESC
     LIMIT 50`,
    [req.params.id]
  );
  res.json(rows);
});

// POST /api/workspaces/:id/videoposts — create new video post in draft
router.post('/:id/videoposts', authenticate, requireWorkspaceRole('manage:content'), async (req: AuthRequest, res: Response) => {
  const { title, description } = req.body as { title?: string; description?: string };
  if (!title?.trim()) { res.status(400).json({ error: 'title required' }); return; }
  const sk = await pool.query(
    `SELECT key_value FROM stream_keys WHERE workspace_id=$1 LIMIT 1`,
    [req.params.id]
  );
  if (!sk.rows.length) { res.status(400).json({ error: 'No stream key on workspace' }); return; }
  const { rows } = await pool.query(
    `INSERT INTO video_posts (user_id, stream_key, title, description, pipeline_stage, status, view_count)
     VALUES ($1, $2, $3, $4, 'draft', 'uploading', 0)
     RETURNING id, title, description, pipeline_stage, status, view_count, created_at`,
    [req.user!.id, sk.rows[0].key_value, title.trim().slice(0, 200), (description ?? '').trim()]
  );
  await logAudit({ workspaceId: req.params.id, userId: req.user!.id, action: 'create:videopost', metadata: { id: rows[0].id, title } });
  res.status(201).json({ ...rows[0], stream_key: sk.rows[0].key_value });
});

// PATCH /api/workspaces/:id/videoposts/:vid — update pipeline stage
router.patch('/:id/videoposts/:vid', authenticate, requireWorkspaceRole('manage:content'), async (req: AuthRequest, res: Response) => {
  const { pipeline_stage } = req.body as { pipeline_stage?: string };
  const validStages = ['draft', 'review', 'approved', 'published'];
  if (!pipeline_stage || !validStages.includes(pipeline_stage)) {
    res.status(400).json({ error: 'Invalid pipeline_stage' });
    return;
  }
  const { rows } = await pool.query(
    `UPDATE video_posts vp
     SET pipeline_stage = $1
     FROM stream_keys sk
     WHERE vp.id = $2
       AND vp.stream_key = sk.key_value
       AND sk.workspace_id = $3
     RETURNING vp.id, vp.pipeline_stage`,
    [pipeline_stage, req.params.vid, req.params.id]
  );
  if (!rows.length) { res.status(404).json({ error: 'Not found' }); return; }
  await logAudit({ workspaceId: req.params.id, userId: req.user!.id, action: 'update:videoposts', metadata: { id: req.params.vid, pipeline_stage } });
  res.json(rows[0]);
});

// GET /api/workspaces/:id/analytics/summary — aggregate revenue + sessions for workspace
router.get('/:id/analytics/summary', authenticate, requireWorkspaceRole('view:analytics'), async (req, res) => {
  const [revenueRes, sessionsRes, viewsRes] = await Promise.all([
    pool.query(
      `SELECT COALESCE(SUM(gwe.amount_cents),0)::int AS total_cents,
              COUNT(*)::int AS entry_count
       FROM golden_wall_entries gwe
       JOIN stream_sessions ss ON ss.id::text = gwe.stream_id::text
       JOIN stream_keys sk ON sk.key_value = ss.stream_key
       WHERE sk.workspace_id = $1`,
      [req.params.id]
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COALESCE(SUM(EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - started_at))),0)::int AS total_secs
       FROM stream_sessions ss
       JOIN stream_keys sk ON sk.key_value = ss.stream_key
       WHERE sk.workspace_id = $1`,
      [req.params.id]
    ),
    pool.query(
      `SELECT COALESCE(SUM(view_count),0)::int AS total_views, COUNT(*)::int AS post_count
       FROM video_posts vp
       JOIN stream_keys sk ON sk.key_value = vp.stream_key
       WHERE sk.workspace_id = $1`,
      [req.params.id]
    ),
  ]);
  const gross = revenueRes.rows[0].total_cents;
  const platform = Math.floor(gross * 0.10);
  res.json({
    revenue: { gross_cents: gross, platform_cents: platform, creator_cents: gross - platform, entry_count: revenueRes.rows[0].entry_count },
    streams: { total: sessionsRes.rows[0].total, total_secs: sessionsRes.rows[0].total_secs },
    content: { total_views: viewsRes.rows[0].total_views, post_count: viewsRes.rows[0].post_count },
  });
});

// GET /api/workspaces/:id/live-status — is any stream key for this workspace live?
router.get('/:id/live-status', authenticate, async (req, res) => {
  const role = await getUserWorkspaceRole(req.user!.id, req.params.id);
  if (!role) { res.status(403).json({ error: 'Forbidden' }); return; }
  const { rows } = await pool.query(
    `SELECT sk.key_value AS stream_key, COALESCE(ist.live, false) AS live, ist.started_at
     FROM stream_keys sk
     LEFT JOIN ingest_state ist ON ist.stream_key = sk.key_value
     WHERE sk.workspace_id = $1
     ORDER BY COALESCE(ist.live, false) DESC
     LIMIT 1`,
    [req.params.id]
  );
  const row = rows[0];
  res.json({ live: row?.live ?? false, stream_key: row?.stream_key ?? null, started_at: row?.started_at ?? null });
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

// ── Workspace Destinations (RTMP co-streaming) ───────────────────────────────
// SECURITY: rtmp_url_enc / key_enc never returned to client

// GET /api/workspaces/:id/destinations
router.get('/:id/destinations', authenticate, requireWorkspaceRole('manage:destinations'), async (req: AuthRequest, res: Response) => {
  const { rows } = await pool.query(
    `SELECT d.id, d.label, d.platform, d.enabled, d.reach, d.created_at,
            sk.key_value AS stream_key, sk.label AS stream_label
     FROM destinations d
     JOIN stream_keys sk ON sk.key_value = d.stream_key
     WHERE d.workspace_id = $1
     ORDER BY d.created_at DESC`,
    [req.params.id]
  );
  res.json(rows);
});

// POST /api/workspaces/:id/destinations
router.post('/:id/destinations', authenticate, requireWorkspaceRole('manage:destinations'), async (req: AuthRequest, res: Response) => {
  const { label, platform, rtmpUrl, rtmpKey, streamKey, reach } = req.body as {
    label: string; platform: string; rtmpUrl: string; rtmpKey: string; streamKey: string; reach?: number;
  };
  if (!label || !platform || !rtmpUrl || !rtmpKey || !streamKey) {
    res.status(400).json({ error: 'label, platform, rtmpUrl, rtmpKey, streamKey required' });
    return;
  }
  // Verify streamKey belongs to this workspace
  const skCheck = await pool.query(
    `SELECT key_value FROM stream_keys WHERE key_value = $1 AND workspace_id = $2`,
    [streamKey, req.params.id]
  );
  if (!skCheck.rows.length) { res.status(403).json({ error: 'Stream key not in workspace' }); return; }

  if (!process.env.DEST_ENCRYPT_KEY) { res.status(503).json({ error: 'DEST_ENCRYPT_KEY not configured' }); return; }
  const { rows } = await pool.query(
    `INSERT INTO destinations (user_id, workspace_id, stream_key, label, platform, rtmp_url_enc, key_enc, reach)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, label, platform, enabled, reach, created_at`,
    [req.user!.id, req.params.id, streamKey, label, platform, encryptField(rtmpUrl), encryptField(rtmpKey), reach ?? 0]
  );
  await logAudit({ workspaceId: req.params.id, userId: req.user!.id, action: 'create:destination', metadata: { id: rows[0].id, platform, label } });
  res.status(201).json(rows[0]);
});

// PATCH /api/workspaces/:id/destinations/:did/toggle — enable/disable
router.patch('/:id/destinations/:did/toggle', authenticate, requireWorkspaceRole('manage:destinations'), async (req: AuthRequest, res: Response) => {
  const { rows } = await pool.query(
    `UPDATE destinations SET enabled = NOT enabled
     WHERE id = $1 AND workspace_id = $2
     RETURNING id, enabled, label, platform`,
    [req.params.did, req.params.id]
  );
  if (!rows.length) { res.status(404).json({ error: 'Not found' }); return; }
  const io = req.app.get('io');
  io?.emit('dest:changed', { id: rows[0].id, enabled: rows[0].enabled });
  res.json(rows[0]);
});

// DELETE /api/workspaces/:id/destinations/:did
router.delete('/:id/destinations/:did', authenticate, requireWorkspaceRole('manage:destinations'), async (req: AuthRequest, res: Response) => {
  const { rowCount } = await pool.query(
    `DELETE FROM destinations WHERE id = $1 AND workspace_id = $2`,
    [req.params.did, req.params.id]
  );
  if (!rowCount) { res.status(404).json({ error: 'Not found' }); return; }
  await logAudit({ workspaceId: req.params.id, userId: req.user!.id, action: 'delete:destination', metadata: { id: req.params.did } });
  res.json({ ok: true });
});

// GET /api/workspaces/:id/stage — raised hands + roster for host
router.get('/:id/stage', authenticate, requireWorkspaceRole('moderate:chat'), async (req: AuthRequest, res: Response) => {
  const skRes = await pool.query(
    `SELECT key_value FROM stream_keys WHERE workspace_id = $1 ORDER BY created_at LIMIT 1`,
    [req.params.id]
  );
  if (!skRes.rows.length) { res.json({ onStage: [], waiting: [], raisedHands: [] }); return; }
  const streamKey = skRes.rows[0].key_value;
  const { rows } = await pool.query(
    `SELECT id, name, role, status, joined_at, promoted_at, hand_raised_at, latency_ms
     FROM stage_participants
     WHERE stream_key = $1 AND status != 'dismissed'
     ORDER BY joined_at`,
    [streamKey]
  );
  res.json({
    streamKey,
    onStage: rows.filter(r => r.status === 'on_stage'),
    waiting: rows.filter(r => r.status === 'waiting'),
    raisedHands: rows.filter(r => r.hand_raised_at !== null),
  });
});

// POST /api/workspaces/:id/script — AI stream script/outline generator
// GET /api/workspaces/:id/rooms — scheduled streams for workspace owner
// ?upcoming=true&limit=N  → next N upcoming only
// ?month=YYYY-MM          → all rooms in that calendar month
router.get('/:id/rooms', authenticate, requireWorkspaceRole('view:analytics'), async (req: AuthRequest, res: Response) => {
    const wsRow = await pool.query('SELECT owner_id FROM workspaces WHERE id = $1', [req.params.id]);
    if (!wsRow.rows.length) { res.status(404).json({ error: 'workspace not found' }); return; }
    const ownerId: string = wsRow.rows[0].owner_id;

    const { upcoming, limit, month } = req.query as { upcoming?: string; limit?: string; month?: string };
    let rows: Record<string, unknown>[];

    if (upcoming === 'true') {
      const lim = Math.min(parseInt(limit ?? '10', 10) || 10, 50);
      const r = await pool.query(
        `SELECT id, title, description, start_time AS scheduled_at, duration_mins, platforms, tier, registered_count AS guest_count
         FROM scheduled_streams WHERE user_id = $1 AND start_time >= NOW() ORDER BY start_time ASC LIMIT $2`,
        [ownerId, lim]
      );
      rows = r.rows;
    } else if (month) {
      const r = await pool.query(
        `SELECT id, title, description, start_time AS scheduled_at, duration_mins, platforms, tier, registered_count AS guest_count
         FROM scheduled_streams WHERE user_id = $1
           AND date_trunc('month', start_time) = date_trunc('month', $2::timestamptz)
         ORDER BY start_time ASC`,
        [ownerId, `${month}-01`]
      );
      rows = r.rows;
    } else {
      const r = await pool.query(
        `SELECT id, title, description, start_time AS scheduled_at, duration_mins, platforms, tier, registered_count AS guest_count
         FROM scheduled_streams WHERE user_id = $1 ORDER BY start_time ASC`,
        [ownerId]
      );
      rows = r.rows;
    }

    res.json(rows);
});

// PATCH /api/workspaces/:id/rooms/:rid — reschedule (update start_time)
router.patch('/:id/rooms/:rid', authenticate, requireWorkspaceRole('manage:content'), async (req: AuthRequest, res: Response) => {
    const wsRow = await pool.query('SELECT owner_id FROM workspaces WHERE id = $1', [req.params.id]);
    if (!wsRow.rows.length) { res.status(404).json({ error: 'workspace not found' }); return; }
    const ownerId: string = wsRow.rows[0].owner_id;

    const { start_time } = req.body as { start_time?: string };
    if (!start_time) { res.status(400).json({ error: 'start_time required' }); return; }

    const { rows } = await pool.query(
      `UPDATE scheduled_streams SET start_time = $1 WHERE id = $2 AND user_id = $3
       RETURNING id, title, start_time AS scheduled_at, duration_mins`,
      [new Date(start_time), req.params.rid, ownerId]
    );
    if (!rows.length) { res.status(404).json({ error: 'room not found' }); return; }
    res.json(rows[0]);
});

// GET /api/workspaces/:id/activity — recent tip/gift events for the workspace owner
router.get('/:id/activity', authenticate, requireWorkspaceRole('view:analytics'), async (req: AuthRequest, res: Response) => {
    const wsRow = await pool.query('SELECT owner_id FROM workspaces WHERE id = $1', [req.params.id]);
    if (!wsRow.rows.length) { res.status(404).json({ error: 'workspace not found' }); return; }
    const ownerId: string = wsRow.rows[0].owner_id;
    const keys = await workspaceStreamKeys(req.params.id);
    const lim = Math.min(parseInt((req.query.limit as string) ?? '20', 10) || 20, 100);
    const { rows } = await pool.query(
      `SELECT g.id, g.amount_cents, g.message, g.entry_type, g.tier, g.created_at,
              COALESCE(u.name, g.display_name) AS user_name
       FROM golden_wall_entries g
       LEFT JOIN "User" u ON u.id = g.user_id
       WHERE g.stream_key = ANY($1)
         OR g.stream_id IN (SELECT id FROM stream_sessions WHERE user_id = $2 LIMIT 500)
       ORDER BY g.created_at DESC LIMIT $3`,
      [keys, ownerId, lim]
    );
    res.json(rows);
});

// GET /api/workspaces/:id/sessions — recent stream sessions for the workspace owner
router.get('/:id/sessions', authenticate, requireWorkspaceRole('view:analytics'), async (req: AuthRequest, res: Response) => {
    const wsRow = await pool.query('SELECT owner_id FROM workspaces WHERE id = $1', [req.params.id]);
    if (!wsRow.rows.length) { res.status(404).json({ error: 'workspace not found' }); return; }
    const ownerId: string = wsRow.rows[0].owner_id;
    const keys = await workspaceStreamKeys(req.params.id);
    const lim = Math.min(parseInt((req.query.limit as string) ?? '10', 10) || 10, 50);
    const { rows } = await pool.query(
      `SELECT id, stream_key, started_at, ended_at,
              EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - started_at))::int AS duration_secs
       FROM stream_sessions WHERE stream_key = ANY($1) OR user_id = $2
       ORDER BY started_at DESC LIMIT $3`,
      [keys, ownerId, lim]
    );
    res.json(rows);
});

router.post('/:id/script', authenticate, requireWorkspaceRole('manage:content'), async (req: AuthRequest, res: Response) => {
  const { topic, format, tone } = req.body as { topic?: string; format?: string; tone?: string };
  if (!topic?.trim()) { res.status(400).json({ error: 'topic is required' }); return; }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) { res.status(503).json({ error: 'AI script writer not configured' }); return; }

  const fmtLabel = format === 'reel' ? 'Short-form reel (60–90s)' :
                   format === 'youtube' ? 'Long-form YouTube video (8–15 min)' :
                   'Live stream segment (10–20 min)';
  const toneLabel = tone === 'hype' ? 'high-energy and hype' :
                    tone === 'educational' ? 'educational and informative' :
                    tone === 'casual' ? 'casual and conversational' :
                    'professional and polished';

  const systemPrompt = `You are a professional content strategist helping a live-streaming creator plan their content.
Generate a structured content outline. Format your response as JSON with this exact shape:
{
  "hook": "Opening 1–2 sentences to grab attention",
  "intro": "Brief intro / who you are / what today covers",
  "sections": [
    { "title": "Section title", "points": ["point 1", "point 2"], "duration": "~X min" }
  ],
  "cta": "Closing call-to-action",
  "hashtags": ["tag1", "tag2", "tag3"]
}
Keep hooks punchy, sections actionable. No commentary outside the JSON.`;

  const userPrompt = `Format: ${fmtLabel}\nTone: ${toneLabel}\nTopic: ${topic.trim()}`;

  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey });
  const msg = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1024,
    system: systemPrompt,
    messages: [{ role: 'user', content: userPrompt }],
  });

  const rawText = msg.content[0].type === 'text' ? msg.content[0].text : '';
  let outline: unknown;
  try {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    outline = jsonMatch ? JSON.parse(jsonMatch[0]) : { raw: rawText };
  } catch {
    outline = { raw: rawText };
  }

  res.json({ outline, topic: topic.trim(), format, tone });
});

// ── Character Bible ────────────────────────────────────────

router.get('/:id/character', authenticate, requireWorkspaceRole('view:analytics'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  const { rows } = await pool.query(
    `SELECT id, name, archetype, description, photo_url, created_at FROM character_bible WHERE user_id=$1 ORDER BY created_at`,
    [ws.rows[0].owner_id]
  );
  res.json(rows);
});

router.post('/:id/character', authenticate, requireWorkspaceRole('manage:content'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  const { name, archetype, description, photo_url } = req.body as { name?: string; archetype?: string; description?: string; photo_url?: string };
  if (!name?.trim()) { res.status(400).json({ error: 'name required' }); return; }
  const { rows } = await pool.query(
    `INSERT INTO character_bible (user_id, name, archetype, description, photo_url)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ws.rows[0].owner_id, name.trim(), (archetype ?? 'Host/Creator').trim(), (description ?? '').trim(), photo_url ?? null]
  );
  res.status(201).json(rows[0]);
});

router.patch('/:id/character/:cid', authenticate, requireWorkspaceRole('manage:content'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  const { name, archetype, description, photo_url } = req.body as { name?: string; archetype?: string; description?: string; photo_url?: string };
  const updates: string[] = ['updated_at = NOW()'];
  const vals: unknown[] = [ws.rows[0].owner_id, req.params.cid];
  if (name !== undefined) { updates.push(`name=$${vals.length + 1}`); vals.push(name.trim()); }
  if (archetype !== undefined) { updates.push(`archetype=$${vals.length + 1}`); vals.push(archetype.trim()); }
  if (description !== undefined) { updates.push(`description=$${vals.length + 1}`); vals.push(description.trim()); }
  if (photo_url !== undefined) { updates.push(`photo_url=$${vals.length + 1}`); vals.push(photo_url || null); }
  const { rows } = await pool.query(
    `UPDATE character_bible SET ${updates.join(',')} WHERE user_id=$1 AND id=$2 RETURNING *`,
    vals
  );
  if (!rows.length) { res.status(404).json({ error: 'not found' }); return; }
  res.json(rows[0]);
});

router.delete('/:id/character/:cid', authenticate, requireWorkspaceRole('manage:content'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  await pool.query(`DELETE FROM character_bible WHERE user_id=$1 AND id=$2`, [ws.rows[0].owner_id, req.params.cid]);
  res.status(204).end();
});

// ── Brand Kit ──────────────────────────────────────────────

router.get('/:id/brandkit', authenticate, requireWorkspaceRole('view:analytics'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  const { rows } = await pool.query(`SELECT brand_kit FROM user_profiles WHERE user_id=$1`, [ws.rows[0].owner_id]);
  res.json(rows[0]?.brand_kit ?? {});
});

router.patch('/:id/brandkit', authenticate, requireWorkspaceRole('manage:workspace'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  const kit = req.body as Record<string, unknown>;
  await pool.query(
    `INSERT INTO user_profiles (user_id, handle, brand_kit)
     VALUES ($1, 'u_' || substr(md5($1), 1, 12), $2)
     ON CONFLICT (user_id) DO UPDATE SET brand_kit = EXCLUDED.brand_kit`,
    [ws.rows[0].owner_id, JSON.stringify(kit)]
  );
  res.json(kit);
});

// ── Stream metadata (title update) ────────────────────────

router.patch('/:id/stream-title', authenticate, requireWorkspaceRole('edit:stream_metadata'), async (req: AuthRequest, res: Response) => {
  const { title } = req.body as { title?: string };
  if (!title?.trim()) { res.status(400).json({ error: 'title required' }); return; }
  const sk = await pool.query(`SELECT key_value FROM stream_keys WHERE workspace_id=$1 LIMIT 1`, [req.params.id]);
  if (!sk.rows.length) { res.status(400).json({ error: 'No stream key' }); return; }
  await logAudit({ workspaceId: req.params.id, userId: req.user!.id, action: 'update:stream_title', metadata: { title } });
  res.json({ ok: true, title: title.trim(), stream_key: sk.rows[0].key_value });
});

// ── Stream Goals ───────────────────────────────────────────

router.get('/:id/goals', authenticate, requireWorkspaceRole('view:analytics'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  const { rows } = await pool.query(
    `SELECT id, title, target_cents, raised_cents, active, created_at
     FROM stream_goals WHERE user_id=$1 ORDER BY created_at DESC`,
    [ws.rows[0].owner_id]
  );
  res.json(rows);
});

router.post('/:id/goals', authenticate, requireWorkspaceRole('manage:content'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  const { title, target_cents } = req.body as { title?: string; target_cents?: number };
  if (!title?.trim() || !target_cents || target_cents < 100) {
    res.status(400).json({ error: 'title and target_cents >= 100 required' }); return;
  }
  const { rows } = await pool.query(
    `INSERT INTO stream_goals (user_id, title, target_cents)
     VALUES ($1, $2, $3) RETURNING *`,
    [ws.rows[0].owner_id, title.trim(), target_cents]
  );
  res.status(201).json(rows[0]);
});

router.patch('/:id/goals/:gid', authenticate, requireWorkspaceRole('manage:content'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  const { active, raised_cents } = req.body as { active?: boolean; raised_cents?: number };
  const updates: string[] = [];
  const vals: unknown[] = [ws.rows[0].owner_id, req.params.gid];
  if (active !== undefined) { updates.push(`active=$${vals.length + 1}`); vals.push(active); }
  if (raised_cents !== undefined && raised_cents >= 0) { updates.push(`raised_cents=$${vals.length + 1}`); vals.push(raised_cents); }
  if (!updates.length) { res.status(400).json({ error: 'nothing to update' }); return; }
  const { rows } = await pool.query(
    `UPDATE stream_goals SET ${updates.join(',')} WHERE user_id=$1 AND id=$2 RETURNING *`,
    vals
  );
  if (!rows.length) { res.status(404).json({ error: 'not found' }); return; }
  res.json(rows[0]);
});

router.delete('/:id/goals/:gid', authenticate, requireWorkspaceRole('manage:content'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  await pool.query(`DELETE FROM stream_goals WHERE user_id=$1 AND id=$2`, [ws.rows[0].owner_id, req.params.gid]);
  res.status(204).end();
});

// ── Chat Commands ──────────────────────────────────────────

router.get('/:id/chatcmds', authenticate, requireWorkspaceRole('view:analytics'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  const { rows } = await pool.query(
    `SELECT id, trigger, response, created_at FROM chat_commands WHERE user_id=$1 ORDER BY trigger`,
    [ws.rows[0].owner_id]
  );
  res.json(rows);
});

router.post('/:id/chatcmds', authenticate, requireWorkspaceRole('manage:content'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  const { trigger, response } = req.body as { trigger?: string; response?: string };
  if (!trigger?.trim() || !response?.trim()) {
    res.status(400).json({ error: 'trigger and response required' }); return;
  }
  const clean = '!' + trigger.trim().replace(/^!+/, '');
  if (clean.length < 2 || clean.length > 32 || response.trim().length > 500) {
    res.status(400).json({ error: 'trigger 1–31 chars after "!", response max 500 chars' }); return;
  }
  const { rows } = await pool.query(
    `INSERT INTO chat_commands (user_id, trigger, response)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, trigger) DO UPDATE SET response = EXCLUDED.response
     RETURNING *`,
    [ws.rows[0].owner_id, clean, response.trim()]
  );
  res.status(201).json(rows[0]);
});

router.delete('/:id/chatcmds/:cid', authenticate, requireWorkspaceRole('manage:content'), async (req: AuthRequest, res: Response) => {
  const ws = await pool.query(`SELECT owner_id FROM workspaces WHERE id=$1`, [req.params.id]);
  if (!ws.rows.length) { res.status(404).json({ error: 'not found' }); return; }
  await pool.query(`DELETE FROM chat_commands WHERE user_id=$1 AND id=$2`, [ws.rows[0].owner_id, req.params.cid]);
  res.status(204).end();
});

async function workspaceStreamKeys(workspaceId: string): Promise<string[]> {
  const { rows } = await pool.query<{ key_value: string }>(
    'SELECT key_value FROM stream_keys WHERE workspace_id = $1 ORDER BY id',
    [workspaceId]
  );
  return rows.map(r => r.key_value);
}

// ── Viewer Q&A ─────────────────────────────────────────────

router.get('/:id/qa', authenticate, requireWorkspaceRole('moderate:chat'), async (req: AuthRequest, res: Response) => {
  const keys = await workspaceStreamKeys(req.params.id);
  if (!keys.length) { res.json([]); return; }
  const { rows } = await pool.query(
    `SELECT id, display_name, question, answered, pinned, created_at
     FROM viewer_questions WHERE stream_key = ANY($1)
     ORDER BY pinned DESC, answered ASC, created_at DESC LIMIT 50`,
    [keys]
  );
  res.json(rows);
});

router.patch('/:id/qa/:qid', authenticate, requireWorkspaceRole('moderate:chat'), async (req: AuthRequest, res: Response) => {
  const { answered, pinned } = req.body as { answered?: boolean; pinned?: boolean };
  const updates: string[] = [];
  const vals: unknown[] = [req.params.qid, await workspaceStreamKeys(req.params.id)];
  if (answered !== undefined) { updates.push(`answered=$${vals.length + 1}`); vals.push(answered); }
  if (pinned !== undefined) { updates.push(`pinned=$${vals.length + 1}`); vals.push(pinned); }
  if (!updates.length) { res.status(400).json({ error: 'nothing to update' }); return; }
  const { rows } = await pool.query(
    `UPDATE viewer_questions SET ${updates.join(',')} WHERE id=$1 AND stream_key = ANY($2) RETURNING *`,
    vals
  );
  if (!rows.length) { res.status(404).json({ error: 'not found' }); return; }
  res.json(rows[0]);
});

// ── Polls ──────────────────────────────────────────────────

router.get('/:id/polls', authenticate, requireWorkspaceRole('moderate:chat'), async (req: AuthRequest, res: Response) => {
  const keys = await workspaceStreamKeys(req.params.id);
  if (!keys.length) { res.json([]); return; }
  const { rows } = await pool.query(
    `SELECT p.id, p.question, p.options, p.closed, p.created_at,
       (SELECT json_agg(json_build_object('option_idx', t.option_idx, 'cnt', t.cnt))
        FROM (SELECT option_idx, COUNT(*) AS cnt FROM poll_votes WHERE poll_id = p.id GROUP BY option_idx) t
       ) AS votes
     FROM stream_polls p
     WHERE p.stream_key = ANY($1)
     ORDER BY p.created_at DESC LIMIT 20`,
    [keys]
  );
  res.json(rows);
});

router.post('/:id/polls', authenticate, requireWorkspaceRole('manage:polls'), async (req: AuthRequest, res: Response) => {
  const keys = await workspaceStreamKeys(req.params.id);
  if (!keys.length) { res.status(404).json({ error: 'Workspace has no stream key' }); return; }
  const { question, options } = req.body as { question?: string; options?: string[] };
  if (!question?.trim() || question.trim().length < 3 || question.trim().length > 200 || !Array.isArray(options) || options.length < 2) {
    res.status(400).json({ error: 'question (3–200 chars) and at least 2 options required' }); return;
  }
  const cleanOpts = options.map((o: string) => o.trim()).filter(Boolean).slice(0, 4);
  if (cleanOpts.length < 2) { res.status(400).json({ error: 'at least 2 non-empty options required' }); return; }
  await pool.query(`UPDATE stream_polls SET closed=true WHERE stream_key=$1 AND closed=false`, [keys[0]]);
  const { rows } = await pool.query(
    `INSERT INTO stream_polls (stream_key, user_id, workspace_id, question, options)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [keys[0], req.user!.id, req.params.id, question.trim(), cleanOpts]
  );
  res.status(201).json(rows[0]);
});

router.patch('/:id/polls/:pid/close', authenticate, requireWorkspaceRole('manage:polls'), async (req: AuthRequest, res: Response) => {
  const { rows } = await pool.query(
    `UPDATE stream_polls SET closed=true WHERE id=$1 AND stream_key = ANY($2) RETURNING *`,
    [req.params.pid, await workspaceStreamKeys(req.params.id)]
  );
  if (!rows.length) { res.status(404).json({ error: 'not found' }); return; }
  res.json(rows[0]);
});

// ── Raids ──────────────────────────────────────────────────

router.get('/:id/raids', authenticate, requireWorkspaceRole('view:analytics'), async (req: AuthRequest, res: Response) => {
  const keys = await workspaceStreamKeys(req.params.id);
  if (!keys.length) { res.json({ incoming: [], outgoing: [] }); return; }
  const [inc, out] = await Promise.all([
    pool.query(
      `SELECT id, from_stream_key, viewer_count, message, sent_at
       FROM raids WHERE to_stream_key = ANY($1) ORDER BY sent_at DESC LIMIT 20`,
      [keys]
    ),
    pool.query(
      `SELECT id, to_stream_key, viewer_count, message, sent_at
       FROM raids WHERE from_stream_key = ANY($1) ORDER BY sent_at DESC LIMIT 20`,
      [keys]
    ),
  ]);
  res.json({ incoming: inc.rows, outgoing: out.rows });
});

export default router;
