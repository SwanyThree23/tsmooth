import { Router, Request, Response, NextFunction } from 'express';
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

// Public: list a creator's subscription tiers for their profile page
router.get('/tiers', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { username } = req.query as { username?: string };
    if (!username) { res.status(400).json({ error: 'username required' }); return; }
    const result = await pool.query(
      `SELECT cst.id, cst.tier_name AS name, cst.price_cents, cst.perks
       FROM creator_sub_tiers cst
       JOIN users u ON u.id = cst.creator_user_id
       WHERE u.username = $1 AND cst.active = true
       ORDER BY cst.price_cents ASC`,
      [username]
    );
    // Fallback to default tiers when creator hasn't customised
    const rows = result.rows.length > 0
      ? result.rows
      : [
          { id: 'fan',          name: 'Fan',          price_cents: 500,  perks: 'Support the creator' },
          { id: 'supporter',    name: 'Supporter',    price_cents: 1000, perks: 'Early access + shoutout' },
          { id: 'ride-or-die',  name: 'Ride or Die',  price_cents: 2000, perks: 'VIP access + private chat' },
        ];
    res.json({ success: true, data: rows });
  } catch (error) { next(error); }
});

router.get('/', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { rows } = await pool.query(
      `SELECT vs.id,
              COALESCE(u.display_name, u.username) AS "user",
              vs.tier,
              vs.created_at AS since,
              vs.amount_cents AS monthly_cents,
              vs.amount_cents AS ltv,
              vs.active
       FROM viewer_subscriptions vs
       JOIN users u ON u.id = vs.viewer_user_id
       WHERE vs.creator_user_id = $1
       ORDER BY vs.created_at DESC`,
      [userId]
    );
    const data = rows.map(r => ({
      id: r.id,
      user: r.user as string,
      tier: r.tier as 'Fan' | 'Supporter' | 'Ride or Die',
      since: (r.since as Date).toISOString(),
      monthlyCents: parseInt(r.monthly_cents as string, 10),
      ltv: parseInt(r.ltv as string, 10),
      active: r.active as boolean,
    }));
    res.json({ success: true, data });
  } catch (err) { next(err); }
});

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

router.post('/message', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const creatorId = req.user!.id;
    const { subscriberId, message } = req.body as { subscriberId?: string; message?: string };
    if (!subscriberId || !message?.trim()) {
      res.status(400).json({ error: 'subscriberId and message required' }); return;
    }
    const { rows } = await pool.query(
      `SELECT id FROM viewer_subscriptions
       WHERE creator_user_id=$1 AND viewer_user_id=$2 AND active=true`,
      [creatorId, subscriberId]
    );
    if (!rows.length) { res.status(403).json({ error: 'Not a subscriber' }); return; }
    res.json({ success: true });
  } catch (error) { next(error); }
});

export default router;
