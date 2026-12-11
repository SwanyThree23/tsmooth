import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { rows } = await pool.query(
      `SELECT id, title, description, start_time, duration_mins, platforms, tier, registered_count
       FROM scheduled_streams WHERE user_id = $1 ORDER BY start_time ASC`,
      [userId]
    );
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
});

router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { title, description = '', startTime, durationMins = 60, platforms = ['seewhy'], tier = 'public' } = req.body as {
      title: string; description?: string; startTime: string; durationMins?: number; platforms?: string[]; tier?: string;
    };
    if (!title?.trim() || !startTime) { res.status(400).json({ error: 'title and startTime required' }); return; }
    const { rows } = await pool.query(
      `INSERT INTO scheduled_streams (user_id, title, description, start_time, duration_mins, platforms, tier)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [userId, title.trim(), description.trim(), new Date(startTime), durationMins, platforms, tier]
    );
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    await pool.query(
      'DELETE FROM scheduled_streams WHERE id = $1 AND user_id = $2',
      [req.params.id, userId]
    );
    res.json({ success: true });
  } catch (err) { next(err); }
});

export default router;
