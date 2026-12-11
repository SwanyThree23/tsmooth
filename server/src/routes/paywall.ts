import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Check if the authenticated viewer has access to a stream
router.get('/check', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamId } = req.query as { streamId?: string };
    if (!streamId) { res.status(400).json({ error: 'streamId required' }); return; }
    const userId = req.user!.id;

    // Check DB access record (Redis is authoritative but DB is the durable fallback)
    const result = await pool.query(
      `SELECT id, granted_via, expires_at FROM stream_access
       WHERE user_id=$1 AND stream_id=$2
         AND (expires_at IS NULL OR expires_at > NOW())`,
      [userId, streamId]
    );

    const hasAccess = result.rows.length > 0;
    res.json({ success: true, data: { hasAccess, grantedVia: result.rows[0]?.granted_via ?? null } });
  } catch (error) { next(error); }
});

// Grant free preview access (called after countdown ends and user clicks unlock)
router.post('/grant', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamId, grantedVia, expiresInSeconds } = req.body as {
      streamId: number; grantedVia: 'subscription'|'one_time'|'free'; expiresInSeconds?: number;
    };
    if (!streamId || !grantedVia) { res.status(400).json({ error: 'streamId and grantedVia required' }); return; }
    const userId = req.user!.id;

    const expiresAt = expiresInSeconds
      ? new Date(Date.now() + expiresInSeconds * 1000).toISOString()
      : null;

    await pool.query(
      `INSERT INTO stream_access (user_id, stream_id, granted_via, expires_at)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id, stream_id)
       DO UPDATE SET granted_via=$3, expires_at=$4`,
      [userId, streamId, grantedVia, expiresAt]
    );

    res.json({ success: true });
  } catch (error) { next(error); }
});

export default router;
