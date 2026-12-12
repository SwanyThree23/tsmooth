import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import crypto from 'crypto';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

function generateKey(): string {
  return 'sw_live_' + crypto.randomBytes(12).toString('hex');
}

router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    let { rows } = await pool.query('SELECT key_value FROM stream_keys WHERE user_id = $1', [userId]);
    if (!rows[0]) {
      const key = generateKey();
      await pool.query(
        'INSERT INTO stream_keys (user_id, key_value) VALUES ($1,$2) ON CONFLICT (user_id) DO NOTHING',
        [userId, key]
      );
      ({ rows } = await pool.query('SELECT key_value FROM stream_keys WHERE user_id = $1', [userId]));
    }
    res.json({ success: true, data: { key: rows[0].key_value } });
  } catch (err) { next(err); }
});

router.post('/rotate', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const key = generateKey();
    await pool.query(
      `INSERT INTO stream_keys (user_id, key_value, rotated_at)
       VALUES ($1,$2,NOW())
       ON CONFLICT (user_id) DO UPDATE SET key_value=$2, rotated_at=NOW()`,
      [userId, key]
    );
    res.json({ success: true, data: { key } });
  } catch (err) { next(err); }
});

router.get('/test', async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const start = Date.now();
    let mediaMtxOk = false;
    try {
      const r = await fetch((process.env.MEDIAMTX_API_URL || 'http://localhost:8889') + '/v3/paths/list', {
        signal: AbortSignal.timeout(3000),
      });
      mediaMtxOk = r.ok;
    } catch { /* unreachable */ }
    res.json({ success: true, data: { reachable: mediaMtxOk, latencyMs: Date.now() - start } });
  } catch (err) { next(err); }
});

export default router;
