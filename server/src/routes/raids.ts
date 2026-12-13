import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.post('/send', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { toStreamKey, viewerCount = 0, message = '' } = req.body as {
      toStreamKey: string; viewerCount?: number; message?: string;
    };
    if (!toStreamKey?.trim()) { res.status(400).json({ error: 'toStreamKey required' }); return; }

    const userRow = await pool.query('SELECT key_value FROM stream_keys WHERE user_id = $1', [req.user!.id]);
    const fromStreamKey: string = userRow.rows[0]?.key_value ?? String(req.user!.id);

    const { rows } = await pool.query(
      `INSERT INTO raids (from_stream_key, to_stream_key, viewer_count, message)
       VALUES ($1, $2, $3, $4) RETURNING id, sent_at`,
      [fromStreamKey, toStreamKey.trim(), Math.max(0, viewerCount), message?.trim() || null]
    );

    const io = req.app.get('io');
    if (io) {
      io.to(`stream:${toStreamKey.trim()}`).emit('raid:incoming', {
        from: fromStreamKey,
        viewerCount: Math.max(0, viewerCount),
        message: message?.trim() || null,
        ts: rows[0].sent_at,
      });
    }

    res.status(201).json({ success: true, data: { id: rows[0].id } });
  } catch (err) { next(err); }
});

router.get('/incoming', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userRow = await pool.query('SELECT key_value FROM stream_keys WHERE user_id = $1', [req.user!.id]);
    const streamKey: string = userRow.rows[0]?.key_value ?? '';
    if (!streamKey) { res.json({ success: true, data: [] }); return; }

    const { rows } = await pool.query(
      `SELECT id, from_stream_key AS "from", viewer_count AS "viewerCount", message, sent_at AS "ts"
       FROM raids WHERE to_stream_key = $1 ORDER BY sent_at DESC LIMIT 20`,
      [streamKey]
    );
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
});

export default router;
