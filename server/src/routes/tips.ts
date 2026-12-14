import { Router, Request, Response, NextFunction } from 'express';
import { PrismaClient } from '@prisma/client';
import Stripe from 'stripe';
import { Pool } from 'pg';
import { createError } from '../middleware/errorHandler';
import { authenticate, AuthRequest } from '../middleware/auth';
import { autoTriggerAura } from './aura';

const router = Router();
const prisma = new PrismaClient();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const getStripe = () => {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw createError('Stripe not configured', 500);
  return new Stripe(key, { apiVersion: '2023-10-16' });
};

// Create Stripe Connect onboarding link
router.post('/connect/onboard', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const stripe = getStripe();
    const userId = req.user!.id;
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw createError('User not found', 404);

    let accountId = user.stripeAccountId;

    if (!accountId) {
      const account = await stripe.accounts.create({
        type: 'express',
        email: user.email,
        capabilities: { transfers: { requested: true } },
      });
      accountId = account.id;
      await prisma.user.update({ where: { id: userId }, data: { stripeAccountId: accountId } });
    }

    const returnUrl = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/tips?connected=1`;
    const refreshUrl = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/tips?refresh=1`;

    const link = await stripe.accountLinks.create({
      account: accountId,
      return_url: returnUrl,
      refresh_url: refreshUrl,
      type: 'account_onboarding',
    });

    res.json({ success: true, data: { url: link.url } });
  } catch (error) {
    next(error);
  }
});

// Get Connect account status
router.get('/connect/status', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user?.stripeAccountId) {
      res.json({ success: true, data: { connected: false } });
      return;
    }

    const stripe = getStripe();
    const account = await stripe.accounts.retrieve(user.stripeAccountId);

    res.json({
      success: true,
      data: {
        connected: true,
        chargesEnabled: account.charges_enabled,
        payoutsEnabled: account.payouts_enabled,
        accountId: user.stripeAccountId,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Create payment intent for tip (90% to creator, 10% platform)
router.post('/create-payment-intent', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { amount, receiverId, message } = req.body;
    if (!amount || !receiverId) throw createError('Amount and receiverId required', 400);

    const amountCents = Math.round(parseFloat(amount) * 100);
    if (amountCents < 50) throw createError('Minimum tip is $0.50', 400);

    const receiver = await prisma.user.findUnique({ where: { id: receiverId } });
    if (!receiver?.stripeAccountId) throw createError('Creator not connected to Stripe', 400);

    const stripe = getStripe();
    const platformFeeCents = Math.floor(amountCents * 0.10);

    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountCents,
      currency: 'usd',
      application_fee_amount: platformFeeCents,
      transfer_data: { destination: receiver.stripeAccountId },
      metadata: {
        senderId: req.user!.id,
        receiverId,
        message: message || '',
      },
    });

    // Create pending tip record
    const tip = await prisma.tip.create({
      data: {
        amount: amountCents / 100,
        currency: 'usd',
        message,
        stripePaymentId: paymentIntent.id,
        status: 'pending',
        senderId: req.user!.id,
        receiverId,
      },
    });

    res.json({
      success: true,
      data: {
        clientSecret: paymentIntent.client_secret,
        tipId: tip.id,
        platformFee: platformFeeCents / 100,
        creatorAmount: (amountCents - platformFeeCents) / 100,
      },
    });
  } catch (error) {
    next(error);
  }
});

function tierFor(amountCents: number): 'Fan' | 'Supporter' | 'Ride or Die' {
  return amountCents >= 2000 ? 'Ride or Die' : amountCents >= 500 ? 'Supporter' : 'Fan';
}

async function recordWallEntry(
  app: Request['app'],
  streamKey: string,
  e: { stripeRef: string; userId: string | null; displayName: string | null; amountCents: number; message: string | null; entryType: 'tip' | 'gift' },
) {
  const tier = tierFor(e.amountCents);
  const session = await pool.query<{ id: number }>(
    'SELECT id FROM stream_sessions WHERE stream_key=$1 ORDER BY started_at DESC LIMIT 1',
    [streamKey]
  );
  // Stripe retries deliveries; the unique stripe_ref makes a repeat a no-op.
  const sessionId = session.rows[0]?.id ?? null;
  const { rows } = await pool.query<{ id: number; created_at: Date }>(
    `INSERT INTO golden_wall_entries (stripe_ref, user_id, display_name, stream_id, stream_key, amount_cents, message, entry_type, tier)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (stripe_ref) DO NOTHING
     RETURNING id, created_at`,
    [e.stripeRef, e.userId, e.displayName, sessionId, streamKey, e.amountCents, e.message, e.entryType, tier]
  );
  if (!rows.length) return null;
  const payload = {
    id: rows[0].id,
    user: `@${e.displayName ?? 'supporter'}`,
    amountCents: e.amountCents,
    message: e.message,
    entryType: e.entryType,
    tier,
    ts: rows[0].created_at,
  };
  const rooms = sessionId ? [`stream:${streamKey}`, `stream:${sessionId}`] : [`stream:${streamKey}`];
  app.get('io')?.to(rooms).emit('golden_wall:entry', payload);
  return payload;
}

// Stripe webhook for payment confirmation
router.post('/webhook', async (req: Request, res: Response, _next: NextFunction) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret || !sig) {
    return res.status(400).json({ error: 'Webhook secret not configured' });
  }

  let event: Stripe.Event;
  try {
    const stripe = getStripe();
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    return res.status(400).json({ error: `Webhook error: ${err instanceof Error ? err.message : 'invalid signature'}` });
  }

  try {
    if (event.type === 'payment_intent.succeeded') {
      const pi = event.data.object as Stripe.PaymentIntent;
      if (pi.metadata.receiverId) {
        await prisma.tip.updateMany({
          where: { stripePaymentId: pi.id },
          data: { status: 'completed' },
        });
        const keyRow = await pool.query<{ key_value: string }>(
          'SELECT key_value FROM stream_keys WHERE user_id::text = $1 ORDER BY id LIMIT 1',
          [pi.metadata.receiverId]
        );
        const streamKey = keyRow.rows[0]?.key_value;
        const recorded = streamKey
          ? await recordWallEntry(req.app, streamKey, {
              stripeRef: pi.id,
              userId: pi.metadata.senderId || null,
              displayName: null,
              amountCents: pi.amount,
              message: pi.metadata.message || null,
              entryType: 'tip',
            })
          : null;
        if (recorded || !streamKey) {
          const rooms = [`user:${pi.metadata.receiverId}`, ...(streamKey ? [`stream:${streamKey}`] : [])];
          req.app.get('io')?.to(rooms).emit('tip:received', {
            amount: pi.amount / 100,
            receiverId: pi.metadata.receiverId,
            message: pi.metadata.message,
          });
        }
        if (recorded && streamKey) {
          autoTriggerAura(req.app, streamKey, 'tip_received', `$${(pi.amount / 100).toFixed(2)}`).catch(() => {});
        }
      }
    }

    if (event.type === 'checkout.session.completed') {
      const cs = event.data.object as Stripe.Checkout.Session;
      const md = cs.metadata ?? {};
      if (md.kind === 'gift' && cs.payment_status === 'paid' && md.streamKey) {
        const amountCents = cs.amount_total ?? parseInt(md.amountCents ?? '0', 10);
        const payload = await recordWallEntry(req.app, md.streamKey, {
          stripeRef: cs.id,
          userId: null,
          displayName: md.displayName ?? 'Anonymous',
          amountCents,
          message: `${md.giftName} from ${md.displayName}`,
          entryType: 'gift',
        });
        if (payload) {
          req.app.get('io')?.to(`stream:${md.streamKey}`).emit('gift:received', { ...payload, giftName: md.giftName });
          autoTriggerAura(req.app, md.streamKey, 'gift_received', `${md.giftName} from ${md.displayName}`).catch(() => {});
        }
      }
      if (md.kind === 'viewer_sub' && md.creatorUserId && md.viewerUserId && md.tier) {
        const subId = typeof cs.subscription === 'string' ? cs.subscription : cs.subscription?.id ?? null;
        const existing = await pool.query<{ stripe_sub_id: string | null }>(
          'SELECT stripe_sub_id FROM viewer_subscriptions WHERE creator_user_id=$1 AND viewer_user_id=$2 AND active=true',
          [md.creatorUserId, md.viewerUserId]
        );
        const current = existing.rows[0]?.stripe_sub_id;
        if (current && subId && current !== subId) {
          // A second checkout completed for a creator the viewer already supports: stop the duplicate.
          await getStripe().subscriptions.cancel(subId);
          return res.json({ received: true, duplicate: true });
        }
        await pool.query(
          `INSERT INTO viewer_subscriptions (creator_user_id, viewer_user_id, tier, amount_cents, stripe_sub_id, active)
           VALUES ($1,$2,$3,$4,$5,true)
           ON CONFLICT (creator_user_id, viewer_user_id)
           DO UPDATE SET tier=$3, amount_cents=$4, stripe_sub_id=$5, active=true, pending_checkout_id=NULL, updated_at=NOW()`,
          [md.creatorUserId, md.viewerUserId, md.tier, parseInt(md.amountCents ?? '0', 10), subId]
        );
      }
    }

    if (event.type === 'customer.subscription.deleted') {
      const sub = event.data.object as Stripe.Subscription;
      await pool.query(
        'UPDATE viewer_subscriptions SET active=false, updated_at=NOW() WHERE stripe_sub_id=$1',
        [sub.id]
      );
    }
  } catch (err) {
    console.error('[stripe webhook]', err);
    return res.status(500).json({ error: 'Webhook handler failed' });
  }

  return res.json({ received: true });
});

// Get leaderboard
router.get('/leaderboard', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const topTippers = await prisma.tip.groupBy({
      by: ['senderId'],
      where: { status: 'completed' },
      _sum: { amount: true },
      _count: { id: true },
      orderBy: { _sum: { amount: 'desc' } },
      take: 20,
    });

    const results = await Promise.all(
      topTippers.map(async (entry: typeof topTippers[number]) => {
        const user = await prisma.user.findUnique({
          where: { id: entry.senderId },
          select: { id: true, name: true, avatar: true },
        });
        return {
          user,
          totalTipped: entry._sum.amount || 0,
          tipCount: entry._count.id,
        };
      })
    );

    res.json({ success: true, data: results });
  } catch (error) {
    next(error);
  }
});

// Get user's tip history
router.get('/history', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const tips = await prisma.tip.findMany({
      where: {
        OR: [{ senderId: req.user!.id }, { receiverId: req.user!.id }],
        status: 'completed',
      },
      include: {
        sender: { select: { id: true, name: true, avatar: true } },
        receiver: { select: { id: true, name: true, avatar: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ success: true, data: tips });
  } catch (error) {
    next(error);
  }
});

export default router;
