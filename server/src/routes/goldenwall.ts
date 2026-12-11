import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.get('/:streamId', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamId } = req.params;
    const result = await pool.query(
      `SELECT gw.id, u.username AS "user", gw.amount_cents, gw.message, gw.entry_type, gw.tier, gw.created_at
       FROM golden_wall_entries gw
       JOIN users u ON u.id = gw.user_id
       WHERE gw.stream_id = $1
       ORDER BY gw.created_at DESC
       LIMIT 100`,
      [streamId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) { next(error); }
});

router.post('/', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamId, amountCents, message, entryType, tier } = req.body as {
      streamId: number; amountCents: number; message?: string;
      entryType: 'tip'|'gift'; tier: 'Fan'|'Supporter'|'Ride or Die';
    };

    if (!streamId || !amountCents || amountCents < 1) throw createError('Invalid entry', 400);
    if (!['tip','gift'].includes(entryType)) throw createError('Invalid entry type', 400);
    if (!['Fan','Supporter','Ride or Die'].includes(tier)) throw createError('Invalid tier', 400);

    const userId = req.user!.id;

    const result = await pool.query(
      `INSERT INTO golden_wall_entries (user_id, stream_id, amount_cents, message, entry_type, tier)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, created_at`,
      [userId, streamId, amountCents, message || null, entryType, tier]
    );

    const entry = result.rows[0];
    const userRow = await pool.query('SELECT username FROM users WHERE id=$1', [userId]);
    const username = userRow.rows[0]?.username ?? 'Anonymous';

    const io = req.app.get('io');
    if (io) {
      io.to(`stream:${streamId}`).emit('golden_wall:entry', {
        id: entry.id,
        user: `@${username}`,
        amountCents,
        message,
        entryType,
        tier,
        ts: entry.created_at,
      });
    }

    res.status(201).json({ success: true, data: { id: entry.id } });
  } catch (error) { next(error); }
});

export default router;
