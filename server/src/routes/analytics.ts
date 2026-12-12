import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.get('/:streamId', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamId } = req.params;

    const zero = {
      revenue: { grossCents: 0, platformCents: 0, creatorCents: 0, tipTotal: 0, giftTotal: 0 },
      aura: { totalCalls: 0, byMode: {} as Record<string, number> },
      wall: { entryCount: 0, topTier: null as string | null },
    };

    let revenueRows: { type: string; total: string }[] = [];
    try {
      const r = await pool.query<{ type: string; total: string }>(
        `SELECT entry_type AS type, COALESCE(SUM(amount_cents),0)::text AS total
         FROM golden_wall_entries WHERE stream_id=$1 GROUP BY entry_type`,
        [streamId]
      );
      revenueRows = r.rows;
    } catch {
      res.json({ success: true, data: zero });
      return;
    }

    const tipTotal  = revenueRows.find(r => r.type === 'tip')  ? parseInt(revenueRows.find(r => r.type === 'tip')!.total,  10) : 0;
    const giftTotal = revenueRows.find(r => r.type === 'gift') ? parseInt(revenueRows.find(r => r.type === 'gift')!.total, 10) : 0;
    const grossCents    = tipTotal + giftTotal;
    const platformCents = Math.floor(grossCents * 0.10);
    const creatorCents  = grossCents - platformCents;

    let auraRows: { mode: string; cnt: string }[] = [];
    let auraTotalCalls = 0;
    try {
      const r = await pool.query<{ mode: string; cnt: string }>(
        `SELECT mode, COUNT(*)::text AS cnt FROM aura_sessions WHERE stream_id=$1 GROUP BY mode`,
        [streamId]
      );
      auraRows = r.rows;
      auraTotalCalls = auraRows.reduce((s, row) => s + parseInt(row.cnt, 10), 0);
    } catch { /* degrade gracefully */ }

    const byMode: Record<string, number> = {};
    auraRows.forEach(row => { byMode[row.mode] = parseInt(row.cnt, 10); });

    let entryCount = 0;
    let topTier: string | null = null;
    try {
      const r = await pool.query<{ tier: string; cnt: string }>(
        `SELECT tier, COUNT(*)::text AS cnt FROM golden_wall_entries WHERE stream_id=$1 GROUP BY tier ORDER BY cnt DESC LIMIT 1`,
        [streamId]
      );
      entryCount = revenueRows.reduce((s, row) => s + parseInt(row.total, 10) > 0 ? 1 : 0, 0);
      const countR = await pool.query<{ total: string }>(
        'SELECT COUNT(*)::text AS total FROM golden_wall_entries WHERE stream_id=$1',
        [streamId]
      );
      entryCount = parseInt(countR.rows[0]?.total ?? '0', 10);
      topTier = r.rows[0]?.tier ?? null;
    } catch { /* degrade gracefully */ }

    let subscriberCount = 0;
    let subRevenueCents = 0;
    try {
      const r = await pool.query<{ cnt: string; rev: string }>(
        `SELECT COUNT(*)::text AS cnt, COALESCE(SUM(amount_cents),0)::text AS rev
         FROM viewer_subscriptions WHERE creator_user_id=$1 AND active=true`,
        [req.user!.id]
      );
      subscriberCount = parseInt(r.rows[0]?.cnt ?? '0', 10);
      subRevenueCents = parseInt(r.rows[0]?.rev ?? '0', 10);
    } catch { /* degrade gracefully */ }

    res.json({
      success: true,
      data: {
        revenue: { grossCents, platformCents, creatorCents, tipTotal, giftTotal, subRevenueCents },
        aura: { totalCalls: auraTotalCalls, byMode },
        wall: { entryCount, topTier },
        subscriberCount,
      },
    });
  } catch (error) { next(error); }
});

export default router;
