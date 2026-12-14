import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, optionalAuth, AuthRequest } from '../middleware/auth';
import { liveAccess } from '../middleware/streamAuth';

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

// Grants access only when the server can verify an active subscription to the stream's creator.
// One-time unlocks are written by the Stripe webhook, never by the client.
router.post('/grant', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamId } = req.body as { streamId?: number };
    if (!streamId) { res.status(400).json({ error: 'streamId required' }); return; }
    const userId = req.user!.id;

    const session = await pool.query<{ user_id: string }>(
      'SELECT user_id FROM stream_sessions WHERE id = $1',
      [streamId]
    );
    if (!session.rows[0]) { res.status(404).json({ error: 'Stream not found' }); return; }
    const creatorId = String(session.rows[0].user_id);

    if (creatorId !== userId) {
      const sub = await pool.query(
        `SELECT 1 FROM viewer_subscriptions
         WHERE creator_user_id = $1 AND viewer_user_id = $2 AND active = true`,
        [creatorId, userId]
      );
      if (!sub.rows.length) { res.status(402).json({ error: 'Subscription required' }); return; }
    }

    await pool.query(
      `INSERT INTO stream_access (user_id, stream_id, granted_via, expires_at)
       VALUES ($1,$2,'subscription',NULL)
       ON CONFLICT (user_id, stream_id)
       DO UPDATE SET granted_via='subscription', expires_at=NULL`,
      [userId, streamId]
    );

    res.json({ success: true });
  } catch (error) { next(error); }
});

// Public: whether the caller may watch this live stream, and which tier unlocks it.
router.get('/live/:streamKey', optionalAuth, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const access = await liveAccess(req.params.streamKey, req.user?.id ?? null);
    if (!access.exists) { res.status(404).json({ error: 'Stream not found' }); return; }
    res.json({ success: true, data: { required: access.required, hasAccess: access.hasAccess, creatorName: access.creatorName } });
  } catch (error) { next(error); }
});

export default router;
