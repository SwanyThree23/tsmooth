import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.use(authenticate);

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
    const result = await pool.query(
      `UPDATE stage_participants SET status = 'on_stage', promoted_at = now()
       WHERE id = $1 RETURNING stream_key`,
      [req.params.id]
    );
    if (!result.rows.length) { res.status(404).json({ error: 'Participant not found' }); return; }
    await emitRoster(req, result.rows[0].stream_key);
    res.json({ success: true });
  } catch (error) { next(error); }
});

// Dismiss (remove from stage/queue)
router.post('/dismiss/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(
      `UPDATE stage_participants SET status = 'dismissed'
       WHERE id = $1 RETURNING stream_key`,
      [req.params.id]
    );
    if (!result.rows.length) { res.status(404).json({ error: 'Participant not found' }); return; }
    await emitRoster(req, result.rows[0].stream_key);
    res.json({ success: true });
  } catch (error) { next(error); }
});

export default router;
