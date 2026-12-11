import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import Stripe from 'stripe';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const TIER_PRICES: Record<string, number> = {
  'Fan': 500,
  'Supporter': 1000,
  'Ride or Die': 2000,
};

const getStripe = () => {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw createError('Stripe not configured', 500);
  return new Stripe(key, { apiVersion: '2023-10-16' });
};

router.get('/my', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const viewerId = req.user!.id;
    const result = await pool.query(
      `SELECT vs.id, vs.creator_user_id, u.username AS creator_name,
              vs.tier, vs.amount_cents, vs.active, vs.created_at
       FROM viewer_subscriptions vs
       JOIN users u ON u.id = vs.creator_user_id
       WHERE vs.viewer_user_id = $1
       ORDER BY vs.created_at DESC`,
      [viewerId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) { next(error); }
});

router.post('/subscribe', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { creatorUserId, tier } = req.body as { creatorUserId: number; tier: string };
    const viewerId = req.user!.id;
    const amountCents = TIER_PRICES[tier];
    if (!amountCents) throw createError('Invalid tier', 400);

    const existing = await pool.query(
      'SELECT id, active FROM viewer_subscriptions WHERE creator_user_id=$1 AND viewer_user_id=$2',
      [creatorUserId, viewerId]
    );
    if (existing.rows[0]?.active) throw createError('Already subscribed', 409);

    // Platform fee: 10% — Math.floor only
    const platformFee = Math.floor(amountCents * 0.10);
    const creatorAmount = amountCents - platformFee;

    const creator = await pool.query('SELECT stripe_account_id FROM users WHERE id=$1', [creatorUserId]);
    const stripeAccountId = creator.rows[0]?.stripe_account_id;

    let stripeSubId: string | null = null;

    if (stripeAccountId) {
      const stripe = getStripe();
      const price = await stripe.prices.create({
        unit_amount: creatorAmount,
        currency: 'usd',
        recurring: { interval: 'month' },
        product_data: { name: `SeeWhy LIVE — ${tier}` },
      }, { stripeAccount: stripeAccountId });

      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        line_items: [{ price: price.id, quantity: 1 }],
        success_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/seewhy/monetize?sub=success`,
        cancel_url:  `${process.env.FRONTEND_URL || 'http://localhost:5173'}/seewhy/monetize`,
      }, { stripeAccount: stripeAccountId });

      stripeSubId = session.id;
      res.json({ success: true, data: { checkoutUrl: session.url } });
      return;
    }

    await pool.query(
      `INSERT INTO viewer_subscriptions (creator_user_id, viewer_user_id, tier, amount_cents, stripe_sub_id, active)
       VALUES ($1,$2,$3,$4,$5,true)
       ON CONFLICT (creator_user_id, viewer_user_id)
       DO UPDATE SET tier=$3, amount_cents=$4, active=true, updated_at=NOW()`,
      [creatorUserId, viewerId, tier, amountCents, stripeSubId]
    );

    res.status(201).json({ success: true, data: { tier, amountCents } });
  } catch (error) { next(error); }
});

router.delete('/cancel/:creatorUserId', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const viewerId = req.user!.id;
    const { creatorUserId } = req.params;
    await pool.query(
      'UPDATE viewer_subscriptions SET active=false, updated_at=NOW() WHERE creator_user_id=$1 AND viewer_user_id=$2',
      [creatorUserId, viewerId]
    );
    res.json({ success: true });
  } catch (error) { next(error); }
});

export default router;
