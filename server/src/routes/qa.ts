import { Router, Request, Response } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const router = Router();

const qaRateMap = new Map<string, number>();

router.get('/:streamKey', authenticate, async (req: AuthRequest, res: Response) => {
  const { streamKey } = req.params;
  try {
    const result = await pool.query(
      `SELECT id, display_name, question, answered, pinned, created_at
       FROM viewer_questions WHERE stream_key=$1
       ORDER BY pinned DESC, created_at ASC`,
      [streamKey]
    );
    res.json({ data: result.rows });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

router.post('/:streamKey', async (req: Request, res: Response) => {
  const { streamKey } = req.params;
  const { displayName, question, viewerId } = req.body as { displayName?: string; question?: string; viewerId?: string };
  if (!displayName?.trim() || !question?.trim()) {
    res.status(400).json({ error: 'displayName and question required' }); return;
  }
  if (question.length > 300) {
    res.status(400).json({ error: 'Question too long (max 300 chars)' }); return;
  }
  const ratKey = `${streamKey}:${viewerId ?? req.ip ?? 'anon'}`;
  const last = qaRateMap.get(ratKey) ?? 0;
  if (Date.now() - last < 30_000) {
    res.status(429).json({ error: 'Please wait before asking another question' }); return;
  }
  qaRateMap.set(ratKey, Date.now());
  try {
    const result = await pool.query(
      `INSERT INTO viewer_questions(stream_key,display_name,question)
       VALUES($1,$2,$3) RETURNING id, display_name, question, answered, pinned, created_at`,
      [streamKey, displayName.trim().slice(0, 50), question.trim()]
    );
    const row = result.rows[0];
    const io = (req as Request & { app: { get: (k: string) => unknown } }).app.get('io');
    if (io) {
      (io as { to: (r: string) => { emit: (e: string, d: unknown) => void } })
        .to(`stream:${streamKey}`)
        .emit('qa:new', { id: row.id, user: row.display_name, question: row.question, answered: false, pinned: false });
    }
    res.json({ data: row });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

router.patch('/:streamKey/:id/answered', authenticate, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    await pool.query(`UPDATE viewer_questions SET answered=true WHERE id=$1`, [id]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

router.patch('/:streamKey/:id/pin', authenticate, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    await pool.query(`UPDATE viewer_questions SET pinned=NOT pinned WHERE id=$1`, [id]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

router.delete('/:streamKey/:id', authenticate, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    await pool.query(`DELETE FROM viewer_questions WHERE id=$1`, [id]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

export default router;
