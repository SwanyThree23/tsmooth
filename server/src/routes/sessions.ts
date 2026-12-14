import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';
import { canManageStream } from '../middleware/streamAuth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.post('/start', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { streamKey } = req.body as { streamKey?: string };
    if (!streamKey) { res.status(400).json({ error: 'streamKey required' }); return; }
    if (!(await canManageStream(streamKey, userId))) { res.status(403).json({ error: 'Not your stream key' }); return; }

    const existing = await pool.query<{ id: number }>(
      `SELECT id FROM stream_sessions WHERE user_id=$1 AND stream_key=$2 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1`,
      [userId, streamKey]
    );
    if (existing.rows.length > 0) {
      res.json({ success: true, data: { id: existing.rows[0].id } });
      return;
    }

    const r = await pool.query<{ id: number }>(
      `INSERT INTO stream_sessions (user_id, stream_key, workspace_id)
       SELECT $1, $2, workspace_id FROM stream_keys WHERE key_value = $2
       RETURNING id`,
      [userId, streamKey]
    );
    res.json({ success: true, data: { id: r.rows[0].id } });
  } catch (err) { next(err); }
});

router.post('/end', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { sessionId } = req.body as { sessionId?: number };
    if (!sessionId) { res.status(400).json({ error: 'sessionId required' }); return; }

    await pool.query(
      `UPDATE stream_sessions SET ended_at=NOW() WHERE id=$1 AND user_id=$2 AND ended_at IS NULL`,
      [sessionId, userId]
    );
    res.json({ success: true });
  } catch (err) { next(err); }
});

router.get('/active', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { streamKey } = req.query as { streamKey?: string };
    if (!streamKey) { res.status(400).json({ error: 'streamKey required' }); return; }

    const r = await pool.query<{ id: number }>(
      `SELECT id FROM stream_sessions WHERE user_id=$1 AND stream_key=$2 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1`,
      [userId, streamKey]
    );
    res.json({ success: true, data: r.rows[0] ? { id: r.rows[0].id } : null });
  } catch (err) { next(err); }
});

export default router;
