import { Router, Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import Stripe from 'stripe';
import { authenticate, AuthRequest } from '../middleware/auth';
import { PrismaClient } from '@prisma/client';
import { createError } from '../middleware/errorHandler';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient();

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

// Public: subscription tiers are fixed platform-wide (Fan / Supporter / Ride or Die).
const DEFAULT_TIERS = [
  { id: 'fan',         name: 'Fan',         price_cents: 500,  perks: 'Support the creator' },
  { id: 'supporter',   name: 'Supporter',   price_cents: 1000, perks: 'Early access + shoutout' },
  { id: 'ride-or-die', name: 'Ride or Die', price_cents: 2000, perks: 'VIP access + private chat' },
];

router.get('/tiers', (req: Request, res: Response) => {
  const { username } = req.query as { username?: string };
  if (!username) { res.status(400).json({ error: 'username required' }); return; }
  res.json({ success: true, data: DEFAULT_TIERS });
});

router.get('/', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { rows } = await pool.query(
      `SELECT vs.id,
              u.name AS "user",
              vs.tier,
              vs.created_at AS since,
              vs.amount_cents AS monthly_cents,
              vs.amount_cents AS ltv,
              vs.active
       FROM viewer_subscriptions vs
       JOIN "User" u ON u.id = vs.viewer_user_id
       WHERE vs.creator_user_id = $1 AND (vs.active OR vs.stripe_sub_id IS NOT NULL)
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
      `SELECT vs.id, vs.creator_user_id, u.name AS creator_name,
              vs.tier, vs.amount_cents, vs.active, vs.created_at
       FROM viewer_subscriptions vs
       JOIN "User" u ON u.id = vs.creator_user_id
       WHERE vs.viewer_user_id = $1 AND (vs.active OR vs.stripe_sub_id IS NOT NULL)
       ORDER BY vs.created_at DESC`,
      [viewerId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) { next(error); }
});

const TIER_BY_ID: Record<string, string> = { fan: 'Fan', supporter: 'Supporter', 'ride-or-die': 'Ride or Die' };

router.post('/subscribe', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { creatorUserId, creatorUsername, tier: tierName, subTierId } = req.body as {
      creatorUserId?: string; creatorUsername?: string; tier?: string; subTierId?: string;
    };
    const viewerId = req.user!.id;
    const tier = tierName ?? (subTierId ? TIER_BY_ID[subTierId] : undefined);
    const amountCents = tier ? TIER_PRICES[tier] : undefined;
    if (!tier || !amountCents) throw createError('Invalid tier', 400);

    const creator = creatorUserId
      ? await prisma.user.findUnique({ where: { id: creatorUserId } })
      : creatorUsername
        ? await prisma.user.findFirst({ where: { name: creatorUsername } })
        : null;
    if (!creator) throw createError('Creator not found', 404);
    if (creator.id === viewerId) throw createError('Cannot subscribe to yourself', 400);
    if (!creator.stripeAccountId) throw createError('Creator has not connected Stripe yet', 400);

    const existing = await pool.query<{ active: boolean; pending_checkout_id: string | null }>(
      'SELECT active, pending_checkout_id FROM viewer_subscriptions WHERE creator_user_id=$1 AND viewer_user_id=$2',
      [creator.id, viewerId]
    );
    if (existing.rows[0]?.active) throw createError('Already subscribed', 409);

    const stripe = getStripe();
    // Expire any earlier unpaid checkout so a viewer can't end up paying for two subscriptions.
    const pendingId = existing.rows[0]?.pending_checkout_id;
    if (pendingId) await stripe.checkout.sessions.expire(pendingId).catch(() => null);

    const metadata = {
      kind: 'viewer_sub',
      creatorUserId: creator.id,
      viewerUserId: viewerId,
      tier,
      amountCents: String(amountCents),
    };

    // Tier prices are whole dollars, so Stripe's 10% application fee equals Math.floor(amountCents * 0.10).
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{
        price_data: {
          currency: 'usd',
          unit_amount: amountCents,
          recurring: { interval: 'month' },
          product_data: { name: `SeeWhy LIVE — ${tier}` },
        },
        quantity: 1,
      }],
      subscription_data: {
        application_fee_percent: 10,
        transfer_data: { destination: creator.stripeAccountId },
        metadata,
      },
      metadata,
      success_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/seewhy/monetize?sub=success`,
      cancel_url:  `${process.env.FRONTEND_URL || 'http://localhost:5173'}/seewhy/monetize`,
    });

    await pool.query(
      `INSERT INTO viewer_subscriptions (creator_user_id, viewer_user_id, tier, amount_cents, active, pending_checkout_id)
       VALUES ($1,$2,$3,$4,false,$5)
       ON CONFLICT (creator_user_id, viewer_user_id) DO UPDATE SET pending_checkout_id=$5, updated_at=NOW()`,
      [creator.id, viewerId, tier, amountCents, session.id]
    );

    res.json({ success: true, data: { checkoutUrl: session.url } });
  } catch (error) { next(error); }
});

router.delete('/cancel/:creatorUserId', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const viewerId = req.user!.id;
    const { creatorUserId } = req.params;
    const { rows } = await pool.query<{ stripe_sub_id: string | null }>(
      'SELECT stripe_sub_id FROM viewer_subscriptions WHERE creator_user_id=$1 AND viewer_user_id=$2 AND active=true',
      [creatorUserId, viewerId]
    );
    const stripeSubId = rows[0]?.stripe_sub_id;
    if (stripeSubId) {
      try {
        await getStripe().subscriptions.cancel(stripeSubId);
      } catch (err) {
        // Already canceled or deleted in Stripe (e.g. from the dashboard): still mark it inactive here.
        if (!(err instanceof Stripe.errors.StripeInvalidRequestError)) throw err;
      }
    }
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
