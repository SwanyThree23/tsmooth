import { Router, Response } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const router = Router();

router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT id, title, target_cents, raised_cents, active, created_at
       FROM stream_goals WHERE user_id=$1 AND active=true ORDER BY created_at DESC LIMIT 1`,
      [req.user!.id]
    );
    res.json({ data: result.rows[0] ?? null });
  } catch {
    res.status(500).json({ error: 'DB error' });
  }
});

router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  const { title, targetCents } = req.body as { title?: string; targetCents?: number };
  if (!targetCents || targetCents < 100) {
    res.status(400).json({ error: 'targetCents (min 100) required' }); return;
  }
  try {
    await pool.query(`UPDATE stream_goals SET active=false WHERE user_id=$1`, [req.user!.id]);
    const result = await pool.query(
      `INSERT INTO stream_goals(user_id,title,target_cents,raised_cents,active)
       VALUES($1,$2,$3,0,true) RETURNING id`,
      [req.user!.id, (title?.trim() || 'Stream Goal'), targetCents]
    );
    res.json({ data: { id: result.rows[0].id } });
  } catch {
    res.status(500).json({ error: 'DB error' });
  }
});

router.put('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  const { targetCents, title } = req.body as { targetCents?: number; title?: string };
  if (!targetCents || targetCents < 100) {
    res.status(400).json({ error: 'targetCents (min 100) required' }); return;
  }
  try {
    const result = await pool.query(
      `UPDATE stream_goals SET target_cents=$1${title ? ', title=$3' : ''}
       WHERE id=$2 AND user_id=${title ? '$4' : '$3'} RETURNING id, target_cents`,
      title
        ? [targetCents, req.params.id, title.trim(), req.user!.id]
        : [targetCents, req.params.id, req.user!.id]
    );
    if (!result.rows.length) { res.status(404).json({ error: 'Not found' }); return; }
    res.json({ data: result.rows[0] });
  } catch {
    res.status(500).json({ error: 'DB error' });
  }
});

router.patch('/:id/progress', authenticate, async (req: AuthRequest, res: Response) => {
  const { addCents } = req.body as { addCents?: number };
  if (!addCents || addCents < 0) { res.status(400).json({ error: 'addCents required' }); return; }
  try {
    const result = await pool.query(
      `UPDATE stream_goals SET raised_cents=raised_cents+$1
       WHERE id=$2 AND user_id=$3 RETURNING raised_cents, target_cents`,
      [addCents, req.params.id, req.user!.id]
    );
    if (!result.rows.length) { res.status(404).json({ error: 'Not found' }); return; }
    res.json({ data: result.rows[0] });
  } catch {
    res.status(500).json({ error: 'DB error' });
  }
});

router.delete('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  await pool.query(`UPDATE stream_goals SET active=false WHERE id=$1 AND user_id=$2`, [req.params.id, req.user!.id]);
  res.json({ ok: true });
});

export default router;
