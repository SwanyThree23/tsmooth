import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, title, stream_title, stream_date, duration_secs, in_pct, out_pct, published
       FROM stream_clips WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.user!.id]
    );
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
});

router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { title, streamTitle = '', streamDate, durationSecs = 60, inPct = 0, outPct = 100 } = req.body as {
      title: string; streamTitle?: string; streamDate?: string; durationSecs?: number; inPct?: number; outPct?: number;
    };
    if (!title?.trim()) { res.status(400).json({ error: 'title required' }); return; }
    const { rows } = await pool.query(
      `INSERT INTO stream_clips (user_id, title, stream_title, stream_date, duration_secs, in_pct, out_pct)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.user!.id, title.trim(), streamTitle, streamDate ? new Date(streamDate) : new Date(), durationSecs, inPct, outPct]
    );
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
});

router.put('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { title, inPct, outPct, published } = req.body as { title?: string; inPct?: number; outPct?: number; published?: boolean };
    const { rows } = await pool.query(
      `UPDATE stream_clips SET
         title     = COALESCE($1, title),
         in_pct    = COALESCE($2, in_pct),
         out_pct   = COALESCE($3, out_pct),
         published = COALESCE($4, published)
       WHERE id = $5 AND user_id = $6 RETURNING *`,
      [title?.trim() ?? null, inPct ?? null, outPct ?? null, published ?? null, req.params.id, req.user!.id]
    );
    if (!rows[0]) { res.status(404).json({ error: 'Not found' }); return; }
    res.json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await pool.query('DELETE FROM stream_clips WHERE id=$1 AND user_id=$2', [req.params.id, req.user!.id]);
    res.json({ success: true });
  } catch (err) { next(err); }
});

export default router;
