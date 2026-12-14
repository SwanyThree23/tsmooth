import { Router, Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';
import Stripe from 'stripe';
import { PrismaClient } from '@prisma/client';
import { createError } from '../middleware/errorHandler';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient();

const getStripe = () => {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw createError('Stripe not configured', 500);
  return new Stripe(key, { apiVersion: '2023-10-16' });
};

// Gifts are paid through Stripe Checkout; the webhook in tips.ts records and broadcasts them once paid.
router.post('/send', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { streamKey, amountCents, giftName, displayName } = req.body as {
      streamKey?: string; amountCents?: number; giftName?: string; displayName?: string;
    };
    if (!streamKey?.trim() || !Number.isInteger(amountCents) || (amountCents as number) < 50 || (amountCents as number) > 100000) {
      res.status(400).json({ error: 'streamKey and integer amountCents (50–100000) required' }); return;
    }
    const cents = amountCents as number;
    const key = streamKey.trim();

    const { rows } = await pool.query<{ owner_id: string | null }>(
      `SELECT COALESCE(sk.user_id::text, w.owner_id) AS owner_id
       FROM stream_keys sk LEFT JOIN workspaces w ON w.id = sk.workspace_id
       WHERE sk.key_value = $1`,
      [key]
    );
    const ownerId = rows[0]?.owner_id;
    if (!ownerId) { res.status(404).json({ error: 'Stream not found' }); return; }
    const creator = await prisma.user.findUnique({ where: { id: ownerId } });
    if (!creator?.stripeAccountId) { res.status(400).json({ error: 'Creator has not connected Stripe yet' }); return; }

    const platformFeeCents = Math.floor(cents * 0.10);
    const name = (displayName?.trim() || 'Anonymous').slice(0, 40);
    const gift = (giftName?.trim() || '🎁 Gift').slice(0, 40);
    const frontend = process.env.FRONTEND_URL || 'http://localhost:5173';

    const session = await getStripe().checkout.sessions.create({
      mode: 'payment',
      line_items: [{
        price_data: { currency: 'usd', unit_amount: cents, product_data: { name: gift } },
        quantity: 1,
      }],
      payment_intent_data: {
        application_fee_amount: platformFeeCents,
        transfer_data: { destination: creator.stripeAccountId },
      },
      metadata: { kind: 'gift', streamKey: key, giftName: gift, displayName: name, amountCents: String(cents) },
      success_url: `${frontend}/watch/${encodeURIComponent(key)}?gift=success`,
      cancel_url:  `${frontend}/watch/${encodeURIComponent(key)}`,
    });
    res.json({ success: true, data: { checkoutUrl: session.url } });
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
