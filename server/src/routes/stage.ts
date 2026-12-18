import { Router, Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, optionalAuth, AuthRequest } from '../middleware/auth';
import { canManageStream, streamKeyOwner } from '../middleware/streamAuth';
import { PLAN_LIMITS } from './tiers';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const MAX_WAITING = 50;

type Participant = {
  id: string; stream_key: string; user_id: string | null; name: string; role: string;
  status: string; slot: number | null; publishing: boolean;
};

export async function stageParticipant(id: string): Promise<Participant | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows } = await pool.query<Participant>(
    'SELECT id, stream_key, user_id, name, role, status, slot, publishing FROM stage_participants WHERE id = $1',
    [id]
  );
  return rows[0] ?? null;
}

// The host's own feed is one panel, so guests get panel_limit - 1 slots (Free = solo).
export async function panelLimitFor(streamKey: string): Promise<number> {
  const { rows } = await pool.query<{ tier_limit: number | null; ws_plan: string | null }>(
    `SELECT ct.panel_limit AS tier_limit, w.plan AS ws_plan
     FROM stream_keys sk
     LEFT JOIN workspaces w ON w.id = sk.workspace_id
     LEFT JOIN creator_tiers ct ON ct.user_id = COALESCE(sk.user_id, w.owner_id)
     WHERE sk.key_value = $1`,
    [streamKey]
  );
  const r = rows[0];
  if (!r) return 1;
  return Math.max(r.tier_limit ?? 1, PLAN_LIMITS[r.ws_plan ?? 'free']?.panelLimit ?? 1);
}

async function roster(streamKey: string) {
  const [people, room, panelLimit] = await Promise.all([
    pool.query(
      `SELECT id, name, role, status, slot, publishing, joined_at, hand_raised_at
       FROM stage_participants WHERE stream_key = $1 AND status IN ('waiting', 'on_stage')
       ORDER BY slot NULLS LAST, joined_at`,
      [streamKey]
    ),
    pool.query<{ focus_id: string | null }>('SELECT focus_id FROM stage_rooms WHERE stream_key = $1', [streamKey]),
    panelLimitFor(streamKey),
  ]);
  return {
    streamKey,
    onStage: people.rows.filter(r => r.status === 'on_stage'),
    waiting: people.rows.filter(r => r.status === 'waiting'),
    focusId: room.rows[0]?.focus_id ?? null,
    panelLimit,
  };
}

export async function emitRoster(app: Request['app'], streamKey: string) {
  const data = await roster(streamKey);
  app.get('io')?.to(`stream:${streamKey}`).emit('stage:roster', data);
  return data;
}

// Cuts the guest's WebRTC publish at MediaMTX so a dismissed guest disappears from every screen at once.
async function kickPublisher(streamKey: string, participantId: string) {
  const api = process.env.MEDIAMTX_API_URL;
  if (!api) return;
  try {
    // MediaMTX path names keep their slashes in the API URL; both parts are validated ids.
    const r = await fetch(`${api}/v3/paths/get/stage/${encodeURIComponent(streamKey)}/${encodeURIComponent(participantId)}`);
    if (!r.ok) return;
    const body = await r.json() as { source?: { type?: string; id?: string } };
    if (body.source?.type?.toLowerCase() === 'webrtcsession' && body.source.id) {
      await fetch(`${api}/v3/webrtcsessions/kick/${body.source.id}`, { method: 'POST' });
    }
  } catch { /* MediaMTX unreachable: the guest's client also stops on the roster update */ }
}

async function removeFromStage(app: Request['app'], p: Participant) {
  await pool.query(
    `UPDATE stage_participants SET status = 'dismissed', slot = NULL, publishing = false WHERE id = $1`,
    [p.id]
  );
  await pool.query('UPDATE stage_rooms SET focus_id = NULL WHERE stream_key = $1 AND focus_id = $2', [p.stream_key, p.id]);
  await kickPublisher(p.stream_key, p.id);
  return emitRoster(app, p.stream_key);
}

// Public: viewers render the same panel grid, so the roster carries only public fields.
router.get('/roster', optionalAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { streamKey } = req.query as { streamKey?: string };
    if (!streamKey) { res.status(400).json({ error: 'streamKey required' }); return; }
    res.json({ success: true, data: await roster(streamKey) });
  } catch (error) { next(error); }
});

router.use(authenticate);

// A signed-in guest joins the waiting list from one device; the same user can join from several devices.
router.post('/join', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey, name, deviceId } = req.body as { streamKey?: string; name?: string; deviceId?: string };
    const cleanName = name?.trim().slice(0, 40);
    const device = (deviceId ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'default';
    if (!streamKey || !cleanName) { res.status(400).json({ error: 'streamKey and name required' }); return; }
    if (!(await streamKeyOwner(streamKey))) { res.status(404).json({ error: 'Stream not found' }); return; }
    const userId = req.user!.id;

    const existing = await pool.query<Participant>(
      `SELECT id, stream_key, user_id, name, role, status, slot, publishing FROM stage_participants
       WHERE stream_key = $1 AND user_id = $2 AND device_id = $3 AND status <> 'dismissed' LIMIT 1`,
      [streamKey, userId, device]
    );
    let participant = existing.rows[0];
    if (!participant) {
      const waiting = await pool.query<{ n: string }>(
        `SELECT COUNT(*) AS n FROM stage_participants WHERE stream_key = $1 AND status = 'waiting'`,
        [streamKey]
      );
      if (parseInt(waiting.rows[0].n, 10) >= MAX_WAITING) { res.status(429).json({ error: 'Waiting room is full' }); return; }
      const ins = await pool.query<Participant>(
        `INSERT INTO stage_participants (stream_key, name, role, user_id, device_id, status, hand_raised_at)
         VALUES ($1, $2, 'GUEST', $3, $4, 'waiting', now())
         RETURNING id, stream_key, user_id, name, role, status, slot, publishing`,
        [streamKey, cleanName, userId, device]
      );
      participant = ins.rows[0];
      req.app.get('io')?.to(`stream:${streamKey}`).emit('stage:request', {
        name: cleanName, topic: 'Wants to join stage', requestId: participant.id,
      });
    }
    await emitRoster(req.app, streamKey);
    res.status(201).json({ success: true, data: { id: participant.id, status: participant.status, slot: participant.slot } });
  } catch (error) { next(error); }
});

router.post('/leave/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const p = await stageParticipant(req.params.id);
    if (!p || p.user_id !== req.user!.id) { res.status(404).json({ error: 'Participant not found' }); return; }
    await removeFromStage(req.app, p);
    res.json({ success: true });
  } catch (error) { next(error); }
});

router.post('/promote/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const p = await stageParticipant(req.params.id);
    if (!p || p.status === 'dismissed') { res.status(404).json({ error: 'Participant not found' }); return; }
    if (!(await canManageStream(p.stream_key, req.user!.id, 'moderate:chat'))) { res.status(403).json({ error: 'Not your stream' }); return; }
    if (p.status === 'on_stage') { res.json({ success: true, data: { slot: p.slot } }); return; }

    const limit = await panelLimitFor(p.stream_key);
    const taken = await pool.query<{ slot: number }>(
      `SELECT slot FROM stage_participants WHERE stream_key = $1 AND status = 'on_stage' AND slot IS NOT NULL`,
      [p.stream_key]
    );
    const used = new Set(taken.rows.map(r => r.slot));
    let slot = 0;
    for (let s = 1; s < limit; s++) if (!used.has(s)) { slot = s; break; }
    if (!slot) {
      res.status(409).json({ error: limit <= 1 ? 'Your plan is solo-only — upgrade to add guest panels' : `All ${limit - 1} guest panels are full`, panelLimit: limit });
      return;
    }
    // Re-checks the slot in the same statement so two concurrent promotes can't share a panel.
    const upd = await pool.query(
      `UPDATE stage_participants SET status = 'on_stage', promoted_at = now(), slot = $2, hand_raised_at = NULL
       WHERE id = $1 AND status = 'waiting'
         AND NOT EXISTS (SELECT 1 FROM stage_participants o WHERE o.stream_key = $3 AND o.status = 'on_stage' AND o.slot = $2)`,
      [p.id, slot, p.stream_key]
    );
    if (!upd.rowCount) { res.status(409).json({ error: 'Panel was just taken — try again' }); return; }
    await emitRoster(req.app, p.stream_key);
    res.json({ success: true, data: { slot } });
  } catch (error) { next(error); }
});

router.post('/dismiss/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const p = await stageParticipant(req.params.id);
    if (!p) { res.status(404).json({ error: 'Participant not found' }); return; }
    if (!(await canManageStream(p.stream_key, req.user!.id, 'moderate:chat'))) { res.status(403).json({ error: 'Not your stream' }); return; }
    await removeFromStage(req.app, p);
    res.json({ success: true });
  } catch (error) { next(error); }
});

// Host spotlights one panel (or clears it); every device follows.
router.post('/focus', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey, participantId } = req.body as { streamKey?: string; participantId?: string | null };
    if (!streamKey) { res.status(400).json({ error: 'streamKey required' }); return; }
    if (!(await canManageStream(streamKey, req.user!.id, 'moderate:chat'))) { res.status(403).json({ error: 'Not your stream' }); return; }
    let focus: string | null = null;
    if (participantId && participantId !== 'host') {
      const p = await stageParticipant(participantId);
      if (!p || p.stream_key !== streamKey || p.status !== 'on_stage') { res.status(404).json({ error: 'Not on stage' }); return; }
      focus = p.id;
    }
    await pool.query(
      `INSERT INTO stage_rooms (stream_key, focus_id, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (stream_key) DO UPDATE SET focus_id = EXCLUDED.focus_id, updated_at = now()`,
      [streamKey, focus]
    );
    await emitRoster(req.app, streamKey);
    res.json({ success: true });
  } catch (error) { next(error); }
});

// Host asks a guest's device to mute its mic; the guest can unmute themselves.
router.post('/mute/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const p = await stageParticipant(req.params.id);
    if (!p || p.status !== 'on_stage') { res.status(404).json({ error: 'Not on stage' }); return; }
    if (!(await canManageStream(p.stream_key, req.user!.id, 'moderate:chat'))) { res.status(403).json({ error: 'Not your stream' }); return; }
    req.app.get('io')?.to(`stream:${p.stream_key}`).emit('stage:mute', { participantId: p.id });
    res.json({ success: true });
  } catch (error) { next(error); }
});

router.post('/raise-hand/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const p = await stageParticipant(req.params.id);
    if (!p || p.user_id !== req.user!.id || p.status !== 'waiting') { res.status(404).json({ error: 'Not found' }); return; }
    await pool.query('UPDATE stage_participants SET hand_raised_at = now() WHERE id = $1', [p.id]);
    req.app.get('io')?.to(`stream:${p.stream_key}`).emit('hand:raise', { participantId: p.id, name: p.name, raisedAt: Date.now() });
    await emitRoster(req.app, p.stream_key);
    res.json({ success: true });
  } catch (error) { next(error); }
});

router.post('/latency/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { latencyMs } = req.body as { latencyMs: number };
    if (typeof latencyMs !== 'number') { res.status(400).json({ error: 'latencyMs required' }); return; }
    const p = await stageParticipant(req.params.id);
    if (!p) { res.status(404).json({ error: 'Participant not found' }); return; }
    if (p.user_id !== req.user!.id && !(await canManageStream(p.stream_key, req.user!.id, 'moderate:chat'))) {
      res.status(403).json({ error: 'Forbidden' }); return;
    }
    await pool.query('UPDATE stage_participants SET latency_ms = $1 WHERE id = $2', [Math.trunc(latencyMs), p.id]);
    res.json({ success: true });
  } catch (error) { next(error); }
});

export default router;
