import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.use(authenticate);

type StreamRow = { live: boolean; started_at: string | null };
type KeyRow = { key_value: string };

async function getStreamKey(userId: number | string): Promise<string | null> {
  const r = await pool.query<KeyRow>(
    'SELECT key_value FROM stream_keys WHERE user_id=$1',
    [userId],
  );
  return r.rows[0]?.key_value ?? null;
}

router.get('/status', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const key = await getStreamKey(userId);

    if (!key) {
      res.json({ success: true, data: { isStreaming: false, viewers: 0 } });
      return;
    }

    const r = await pool.query<StreamRow>(
      'SELECT live, started_at FROM ingest_state WHERE stream_key=$1',
      [key],
    );
    const row = r.rows[0];
    res.json({
      success: true,
      data: {
        isStreaming: row?.live ?? false,
        startedAt: row?.started_at ?? null,
        viewers: 0,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/start', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const key = await getStreamKey(userId);

    if (key) {
      await pool.query(
        `INSERT INTO ingest_state (stream_key, live, started_at, updated_at)
         VALUES ($1, true, NOW(), NOW())
         ON CONFLICT (stream_key) DO UPDATE
           SET live=true, started_at=COALESCE(ingest_state.started_at, NOW()), updated_at=NOW()`,
        [key],
      );
    }

    const io = req.app.get('io');
    io.emit('stream:status', { userId, isStreaming: true });

    res.json({ success: true, data: { isStreaming: true } });
  } catch (error) {
    next(error);
  }
});

router.post('/stop', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const key = await getStreamKey(userId);

    if (key) {
      await pool.query(
        `UPDATE ingest_state SET live=false, updated_at=NOW() WHERE stream_key=$1`,
        [key],
      );
    }

    const io = req.app.get('io');
    io.emit('stream:status', { userId, isStreaming: false });

    res.json({ success: true, data: { isStreaming: false } });
  } catch (error) {
    next(error);
  }
});

router.post('/viewers', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { count } = req.body as { count?: number };
    const userId = req.user!.id;

    const io = req.app.get('io');
    io.emit('viewer:count', { userId, viewers: count ?? 0 });

    res.json({ success: true, data: { viewers: count ?? 0 } });
  } catch (error) {
    next(error);
  }
});

export default router;
