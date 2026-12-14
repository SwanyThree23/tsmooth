import { Router, Request, Response } from 'express';
import type { Server as IOServer } from 'socket.io';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';
import { canManageStream } from '../middleware/streamAuth';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const router = Router();

const voteRateMap = new Map<string, number>();

router.get('/:streamKey', async (req: Request, res: Response) => {
  const { streamKey } = req.params;
  try {
    const pollResult = await pool.query(
      `SELECT id, question, options FROM stream_polls WHERE stream_key=$1 AND closed=false ORDER BY created_at DESC LIMIT 1`,
      [streamKey]
    );
    if (pollResult.rows.length === 0) { res.json({ data: null }); return; }
    const poll = pollResult.rows[0] as { id: string; question: string; options: string[] };
    const votesResult = await pool.query(
      `SELECT option_idx, COUNT(*) as cnt FROM poll_votes WHERE poll_id=$1 GROUP BY option_idx`,
      [poll.id]
    );
    const counts = poll.options.map((_: string, i: number) => {
      const row = (votesResult.rows as { option_idx: number; cnt: string }[]).find(r => r.option_idx === i);
      return row ? parseInt(row.cnt, 10) : 0;
    });
    res.json({ data: { id: poll.id, question: poll.question, options: poll.options, counts } });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

router.post('/:streamKey', authenticate, async (req: AuthRequest, res: Response) => {
  const { streamKey } = req.params;
  const { question, options } = req.body as { question?: string; options?: string[] };
  const q = question?.trim() ?? '';
  if (q.length < 3 || q.length > 200 || !Array.isArray(options) || options.length < 2 || options.length > 4) {
    res.status(400).json({ error: 'question (3–200 chars) and 2–4 options required' }); return;
  }
  const cleanOpts = options.map((o: string) => o.trim()).filter(Boolean);
  if (cleanOpts.length < 2) { res.status(400).json({ error: 'Need at least 2 non-empty options' }); return; }
  try {
    if (!(await canManageStream(streamKey, req.user!.id, 'manage:polls'))) { res.status(403).json({ error: 'Not your stream' }); return; }
    await pool.query(`UPDATE stream_polls SET closed=true WHERE stream_key=$1 AND closed=false`, [streamKey]);
    const result = await pool.query(
      `INSERT INTO stream_polls(stream_key, user_id, question, options) VALUES($1,$2,$3,$4) RETURNING id`,
      [streamKey, req.user!.id, q, cleanOpts]
    );
    res.json({ data: { id: result.rows[0].id } });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

router.post('/:streamKey/:id/vote', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { optionIdx, viewerId } = req.body as { optionIdx?: number; viewerId?: string };
  if (optionIdx === undefined || typeof optionIdx !== 'number') {
    res.status(400).json({ error: 'optionIdx required' }); return;
  }
  const ratKey = `${id}:${viewerId ?? req.ip ?? 'anon'}`;
  if (voteRateMap.has(ratKey)) { res.status(409).json({ error: 'Already voted' }); return; }
  voteRateMap.set(ratKey, Date.now());
  try {
    await pool.query(
      `INSERT INTO poll_votes(poll_id, viewer_id, option_idx) VALUES($1,$2,$3) ON CONFLICT(poll_id,viewer_id) DO NOTHING`,
      [id, viewerId ?? req.ip ?? 'anon', optionIdx]
    );
    const { streamKey } = req.params;
    const io = req.app.get('io') as IOServer | undefined;
    if (io) io.to(`stream:${streamKey}`).emit('poll:vote', { optionIdx });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

router.patch('/:streamKey/close', authenticate, async (req: AuthRequest, res: Response) => {
  const { streamKey } = req.params;
  try {
    if (!(await canManageStream(streamKey, req.user!.id, 'manage:polls'))) { res.status(403).json({ error: 'Not your stream' }); return; }
    await pool.query(`UPDATE stream_polls SET closed=true WHERE stream_key=$1 AND closed=false`, [streamKey]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

router.patch('/:streamKey/:id/close', authenticate, async (req: AuthRequest, res: Response) => {
  const { streamKey, id } = req.params;
  try {
    if (!(await canManageStream(streamKey, req.user!.id, 'manage:polls'))) { res.status(403).json({ error: 'Not your stream' }); return; }
    await pool.query(`UPDATE stream_polls SET closed=true WHERE id=$1 AND stream_key=$2`, [id, streamKey]);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'DB error' }); return;
  }
});

export default router;
