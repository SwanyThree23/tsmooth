import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// SQL for the plan that actually applies: unpaid, un-granted rows count as free.
export const EFFECTIVE_PLAN_SQL = `CASE WHEN ct.stripe_sub_id IS NOT NULL OR ct.granted_by IS NOT NULL THEN ct.plan ELSE 'free' END`;

export const PLAN_LIMITS: Record<string, { panelLimit: number; features: string[] }> = {
  free:    { panelLimit: 1,  features: ['solo'] },
  creator: { panelLimit: 3,  features: ['paywall', 'videoposts'] },
  pro:     { panelLimit: 6,  features: ['paywall', 'videoposts', 'aura', 'audio_rooms'] },
  studio:  { panelLimit: 9,  features: ['paywall', 'videoposts', 'aura', 'audio_rooms', 'white_label', 'analytics'] },
};

router.use(authenticate);

// GET /api/tiers/me — current user's tier
router.get('/me', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const result = await pool.query(
      `SELECT ${EFFECTIVE_PLAN_SQL} AS plan, current_period_end FROM creator_tiers ct WHERE ct.user_id = $1`,
      [userId]
    );
    const row = result.rows[0] ?? { plan: 'free' };
    const meta = PLAN_LIMITS[row.plan as string] ?? PLAN_LIMITS.free;
    res.json({
      success: true,
      data: {
        plan: row.plan,
        panelLimit: meta.panelLimit,
        features: meta.features,
        currentPeriodEnd: row.current_period_end ?? null,
      },
    });
  } catch (error) { next(error); }
});

// PATCH /api/tiers/:userId — admin only. Plans change only through billing or an admin, never by the user themselves.
router.patch('/:userId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (req.user!.role !== 'admin') { res.status(403).json({ error: 'Admin only' }); return; }
    const { userId } = req.params;
    const { plan } = req.body as { plan: string };
    if (!plan || !PLAN_LIMITS[plan]) { res.status(400).json({ error: 'Invalid plan' }); return; }
    const panelLimit = PLAN_LIMITS[plan].panelLimit;
    await pool.query(
      `INSERT INTO creator_tiers (user_id, plan, panel_limit, granted_by, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (user_id) DO UPDATE
         SET plan = EXCLUDED.plan, panel_limit = EXCLUDED.panel_limit, granted_by = EXCLUDED.granted_by, updated_at = now()`,
      [userId, plan, panelLimit, req.user!.id]
    );
    res.json({ success: true, data: { userId, plan, panelLimit, features: PLAN_LIMITS[plan].features } });
  } catch (error) { next(error); }
});

export default router;
