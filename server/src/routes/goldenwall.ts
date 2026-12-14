import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.get('/:streamId', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamId } = req.params;
    const result = await pool.query(
      `SELECT gw.id, COALESCE(u.name, gw.display_name, 'Anonymous') AS "user",
              gw.amount_cents, gw.message, gw.entry_type, gw.tier, gw.created_at
       FROM golden_wall_entries gw
       LEFT JOIN "User" u ON u.id = gw.user_id
       WHERE gw.stream_id = $1
       ORDER BY gw.created_at DESC
       LIMIT 100`,
      [streamId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) { next(error); }
});

export default router;
