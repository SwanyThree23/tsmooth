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
    await pool.query(
      `INSERT INTO stream_keys (user_id, key_value) VALUES ($1,$2)
       ON CONFLICT (user_id) WHERE workspace_id IS NULL DO NOTHING`,
      [userId, generateKey()]
    );
    const { rows } = await pool.query<{ key_value: string; publish_secret: string }>(
      'SELECT key_value, publish_secret FROM stream_keys WHERE user_id = $1 AND workspace_id IS NULL',
      [userId]
    );
    res.json({ success: true, data: { key: rows[0].key_value, publishKey: `${rows[0].key_value}?s=${rows[0].publish_secret}` } });
  } catch (err) { next(err); }
});

router.post('/rotate', async (req: AuthRequest, res: Response, next: NextFunction) => {
  const client = await pool.connect();
  try {
    const userId = req.user!.id;
    const key = generateKey();
    await client.query('BEGIN');
    const prev = await client.query<{ key_value: string }>(
      'SELECT key_value FROM stream_keys WHERE user_id = $1 AND workspace_id IS NULL FOR UPDATE',
      [userId]
    );
    const { rows } = await client.query<{ publish_secret: string }>(
      `INSERT INTO stream_keys (user_id, key_value, rotated_at)
       VALUES ($1,$2,NOW())
       ON CONFLICT (user_id) WHERE workspace_id IS NULL
       DO UPDATE SET key_value=$2, rotated_at=NOW(), publish_secret=encode(gen_random_bytes(16), 'hex')
       RETURNING publish_secret`,
      [userId, key]
    );
    const oldKey = prev.rows[0]?.key_value;
    if (oldKey) await client.query('UPDATE destinations SET stream_key = $1 WHERE stream_key = $2', [key, oldKey]);
    await client.query('COMMIT');
    res.json({ success: true, data: { key, publishKey: `${key}?s=${rows[0].publish_secret}` } });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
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
