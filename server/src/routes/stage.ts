import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';
import { canManageStream } from '../middleware/streamAuth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.use(authenticate);

async function participantStreamKey(id: string): Promise<{ streamKey: string; userId: string | null } | null> {
  const { rows } = await pool.query<{ stream_key: string; user_id: string | null }>(
    'SELECT stream_key, user_id FROM stage_participants WHERE id = $1',
    [id]
  );
  return rows[0] ? { streamKey: rows[0].stream_key, userId: rows[0].user_id } : null;
}

async function emitRoster(req: AuthRequest, streamKey: string) {
  const result = await pool.query(
    `SELECT id, name, role, status, joined_at, promoted_at
     FROM stage_participants WHERE stream_key = $1 AND status NOT IN ('dismissed')
     ORDER BY joined_at`,
    [streamKey]
  );
  const onStage = result.rows.filter(r => r.status === 'on_stage');
  const waiting = result.rows.filter(r => r.status === 'waiting');
  const io = req.app.get('io');
  io?.to(`stream:${streamKey}`).emit('stage:roster', { streamKey, onStage, waiting });
  return { onStage, waiting };
}

// Get current roster
router.get('/roster', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey } = req.query as { streamKey?: string };
    if (!streamKey) { res.status(400).json({ error: 'streamKey required' }); return; }
    const data = await emitRoster(req, streamKey);
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

// Join as waiting
router.post('/join', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey, name, role } = req.body as { streamKey: string; name: string; role?: string };
    if (!streamKey || !name) { res.status(400).json({ error: 'streamKey and name required' }); return; }
    const result = await pool.query(
      `INSERT INTO stage_participants (stream_key, name, role) VALUES ($1, $2, $3) RETURNING *`,
      [streamKey, name, role || 'GUEST']
    );
    await emitRoster(req, streamKey);
    const io = req.app.get('io');
    io?.to(`stream:${streamKey}`).emit('stage:request', {
      name,
      topic: role || 'GUEST',
      requestId: String(result.rows[0].id),
    });
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
});

// Promote to on_stage
router.post('/promote/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const p = await participantStreamKey(req.params.id);
    if (!p) { res.status(404).json({ error: 'Participant not found' }); return; }
    if (!(await canManageStream(p.streamKey, req.user!.id, 'moderate:chat'))) { res.status(403).json({ error: 'Not your stream' }); return; }
    await pool.query(
      `UPDATE stage_participants SET status = 'on_stage', promoted_at = now() WHERE id = $1`,
      [req.params.id]
    );
    await emitRoster(req, p.streamKey);
    res.json({ success: true });
  } catch (error) { next(error); }
});

// Dismiss (remove from stage/queue)
router.post('/dismiss/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const p = await participantStreamKey(req.params.id);
    if (!p) { res.status(404).json({ error: 'Participant not found' }); return; }
    if (!(await canManageStream(p.streamKey, req.user!.id, 'moderate:chat'))) { res.status(403).json({ error: 'Not your stream' }); return; }
    await pool.query(
      `UPDATE stage_participants SET status = 'dismissed' WHERE id = $1`,
      [req.params.id]
    );
    await emitRoster(req, p.streamKey);
    res.json({ success: true });
  } catch (error) { next(error); }
});

// Raise hand — creates or updates participant record with hand_raised_at
router.post('/raise-hand', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey, name, role } = req.body as { streamKey: string; name: string; role?: string };
    if (!streamKey || !name) { res.status(400).json({ error: 'streamKey and name required' }); return; }
    const result = await pool.query(
      `INSERT INTO stage_participants (stream_key, name, role, user_id, status, hand_raised_at)
       VALUES ($1, $2, $3, $4, 'waiting', now())
       ON CONFLICT DO NOTHING
       RETURNING *`,
      [streamKey, name, role || 'GUEST', req.user!.id]
    );
    const participant = result.rows[0];
    if (!participant) {
      await pool.query(
        `UPDATE stage_participants SET hand_raised_at = now(), status = 'waiting'
         WHERE stream_key = $1 AND user_id = $2`,
        [streamKey, req.user!.id]
      );
    }
    const io = req.app.get('io');
    io?.to(`stream:${streamKey}`).emit('hand:raise', {
      participantId: participant?.id,
      name,
      userId: req.user!.id,
      raisedAt: Date.now(),
    });
    await emitRoster(req, streamKey);
    res.status(201).json({ success: true });
  } catch (error) { next(error); }
});

// Lower hand
router.post('/lower-hand/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(
      `UPDATE stage_participants SET hand_raised_at = NULL
       WHERE id = $1 AND user_id = $2 RETURNING stream_key`,
      [req.params.id, req.user!.id]
    );
    if (!result.rows.length) { res.status(404).json({ error: 'Not found' }); return; }
    const streamKey = result.rows[0].stream_key;
    const io = req.app.get('io');
    io?.to(`stream:${streamKey}`).emit('hand:lower', { participantId: req.params.id });
    await emitRoster(req, streamKey);
    res.json({ success: true });
  } catch (error) { next(error); }
});

// Record latency for a participant
router.post('/latency/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { latencyMs } = req.body as { latencyMs: number };
    if (typeof latencyMs !== 'number') { res.status(400).json({ error: 'latencyMs required' }); return; }
    const p = await participantStreamKey(req.params.id);
    if (!p) { res.status(404).json({ error: 'Participant not found' }); return; }
    if (p.userId !== req.user!.id && !(await canManageStream(p.streamKey, req.user!.id, 'moderate:chat'))) {
      res.status(403).json({ error: 'Forbidden' }); return;
    }
    await pool.query(
      `UPDATE stage_participants SET latency_ms = $1 WHERE id = $2`,
      [Math.trunc(latencyMs), req.params.id]
    );
    res.json({ success: true });
  } catch (error) { next(error); }
});

// Get raised hands for a stream (for host view)
router.get('/raised-hands', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey } = req.query as { streamKey?: string };
    if (!streamKey) { res.status(400).json({ error: 'streamKey required' }); return; }
    const { rows } = await pool.query(
      `SELECT id, name, role, status, joined_at, hand_raised_at, latency_ms
       FROM stage_participants
       WHERE stream_key = $1 AND hand_raised_at IS NOT NULL AND status != 'dismissed'
       ORDER BY hand_raised_at`,
      [streamKey]
    );
    res.json({ success: true, data: rows });
  } catch (error) { next(error); }
});

export default router;
