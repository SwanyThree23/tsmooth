import { Router, Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';
import { autoTriggerAura } from './aura';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.post('/send', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { streamKey, amountCents, giftName, displayName } = req.body as {
      streamKey: string; amountCents: number; giftName?: string; displayName?: string;
    };
    if (!streamKey?.trim() || !amountCents || amountCents < 50) {
      res.status(400).json({ error: 'streamKey and amountCents (≥50) required' }); return;
    }
    const name = displayName?.trim() || 'Anonymous';
    const gift = giftName?.trim() || '🎁 Gift';
    const tier = amountCents >= 2000 ? 'Ride or Die' : amountCents >= 500 ? 'Supporter' : 'Fan';
    const io = req.app.get('io');
    if (io) {
      const payload = {
        id: Date.now(),
        user: `@${name}`,
        giftName: gift,
        amountCents,
        message: `${gift} from ${name}`,
        entryType: 'gift' as const,
        tier,
        ts: new Date().toISOString(),
      };
      io.to(`stream:${streamKey.trim()}`).emit('gift:received', payload);
      io.to(`stream:${streamKey.trim()}`).emit('golden_wall:entry', payload);
    }
    autoTriggerAura(req.app, streamKey.trim(), 'gift_received', `${gift} from ${name}`).catch(() => {});
    res.json({ success: true });
  } catch (err) { next(err); }
});

router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, icon, name, price_cents, active FROM gift_items WHERE user_id = $1 ORDER BY created_at ASC`,
      [req.user!.id]
    );
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
});

router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { icon = '🎁', name, priceCents } = req.body as { icon?: string; name: string; priceCents: number };
    if (!name?.trim() || !priceCents || priceCents < 50) {
      res.status(400).json({ error: 'name and priceCents (≥50) required' }); return;
    }
    const { rows } = await pool.query(
      `INSERT INTO gift_items (user_id, icon, name, price_cents) VALUES ($1,$2,$3,$4) RETURNING *`,
      [req.user!.id, icon, name.trim(), priceCents]
    );
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
});

router.put('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { name, priceCents, active, icon } = req.body as { name?: string; priceCents?: number; active?: boolean; icon?: string };
    const { rows } = await pool.query(
      `UPDATE gift_items SET
         name        = COALESCE($1, name),
         price_cents = COALESCE($2, price_cents),
         active      = COALESCE($3, active),
         icon        = COALESCE($4, icon)
       WHERE id = $5 AND user_id = $6 RETURNING *`,
      [name?.trim() ?? null, priceCents ?? null, active ?? null, icon ?? null, req.params.id, req.user!.id]
    );
    if (!rows[0]) { res.status(404).json({ error: 'Not found' }); return; }
    res.json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await pool.query(
      'DELETE FROM gift_items WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user!.id]
    );
    res.json({ success: true });
  } catch (err) { next(err); }
});

router.get('/leaderboard', authenticate, async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { rows } = await pool.query<{ display_name: string | null; total_gifted: string }>(
      `SELECT gw.display_name, SUM(gw.amount_cents) AS total_gifted
       FROM golden_wall_entries gw
       WHERE gw.entry_type = 'gift'
       GROUP BY gw.display_name
       ORDER BY total_gifted DESC
       LIMIT 20`
    );
    const data = rows.map(r => ({
      user: { name: r.display_name ?? 'anonymous' },
      totalGifted: parseInt(r.total_gifted, 10),
    }));
    res.json({ success: true, data });
  } catch (err) { next(err); }
});

export default router;
