import { Router, Response } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const router = Router();

router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT id, trigger, response FROM chat_commands WHERE user_id=$1 ORDER BY created_at ASC`,
      [req.user!.id]
    );
    res.json({ data: result.rows });
  } catch {
    res.status(500).json({ error: 'DB error' });
  }
});

router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  const { trigger, response } = req.body as { trigger?: string; response?: string };
  if (!trigger?.startsWith('!') || !response?.trim()) {
    res.status(400).json({ error: 'trigger must start with ! and response is required' }); return;
  }
  if (trigger.length > 32 || response.length > 500) {
    res.status(400).json({ error: 'trigger max 32 chars, response max 500 chars' }); return;
  }
  try {
    const result = await pool.query(
      `INSERT INTO chat_commands(user_id,trigger,response) VALUES($1,$2,$3)
       ON CONFLICT(user_id,trigger) DO UPDATE SET response=EXCLUDED.response
       RETURNING id`,
      [req.user!.id, trigger.toLowerCase(), response.trim()]
    );
    res.json({ data: { id: result.rows[0].id } });
  } catch {
    res.status(500).json({ error: 'DB error' });
  }
});

router.delete('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  await pool.query(`DELETE FROM chat_commands WHERE id=$1 AND user_id=$2`, [req.params.id, req.user!.id]);
  res.json({ ok: true });
});

export default router;
