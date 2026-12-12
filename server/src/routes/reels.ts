import { Router, Response } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const router = Router();

router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT id, title, clip_ids, created_at FROM clip_reels WHERE user_id=$1 ORDER BY created_at DESC`,
      [req.user!.id]
    );
    res.json({ data: result.rows });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  const { title, clipIds } = req.body as { title?: string; clipIds?: string[] };
  if (!title?.trim() || !Array.isArray(clipIds) || clipIds.length === 0) {
    res.status(400).json({ error: 'title and clipIds required' }); return;
  }
  try {
    const result = await pool.query(
      `INSERT INTO clip_reels(user_id, title, clip_ids) VALUES($1,$2,$3) RETURNING id`,
      [req.user!.id, title.trim(), clipIds]
    );
    res.json({ data: { id: result.rows[0].id } });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

router.delete('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    await pool.query(`DELETE FROM clip_reels WHERE id=$1 AND user_id=$2`, [id, req.user!.id]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

export default router;
