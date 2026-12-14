import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { rows } = await pool.query(
      'SELECT stream_title_tpl, default_privacy, email_tips, email_subs, email_follows, email_raids, email_milestones, paywall_rules, aura_mode, aura_enabled FROM user_settings WHERE user_id = $1',
      [req.user!.id]
    );
    res.json({ success: true, data: rows[0] ?? null });
  } catch (err) { next(err); }
});

router.put('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { streamTitleTpl, defaultPrivacy, emailTips, emailSubs, emailFollows, emailRaids, emailMilestones, paywallRules, auraMode, auraEnabled } = req.body as {
      streamTitleTpl?: string; defaultPrivacy?: string; emailTips?: boolean; emailSubs?: boolean; emailFollows?: boolean; emailRaids?: boolean; emailMilestones?: boolean; paywallRules?: Record<string, string>; auraMode?: string; auraEnabled?: boolean;
    };
    if (auraMode !== undefined && !['SASSY', 'HYPE', 'CALM', 'KIND'].includes(auraMode)) {
      res.status(400).json({ error: 'auraMode must be SASSY, HYPE, CALM or KIND' }); return;
    }
    const { rows } = await pool.query(
      `INSERT INTO user_settings (user_id, stream_title_tpl, default_privacy, email_tips, email_subs, email_follows, email_raids, email_milestones, paywall_rules, aura_mode, aura_enabled, updated_at)
       VALUES ($1, COALESCE($2,'🔴 LIVE with {name}'), COALESCE($3,'public'), COALESCE($4,true), COALESCE($5,true), COALESCE($6,true), COALESCE($7,false), COALESCE($8,true), $9, COALESCE($10,'HYPE'), COALESCE($11,false), NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         stream_title_tpl  = COALESCE($2, user_settings.stream_title_tpl),
         default_privacy   = COALESCE($3, user_settings.default_privacy),
         email_tips        = COALESCE($4, user_settings.email_tips),
         email_subs        = COALESCE($5, user_settings.email_subs),
         email_follows     = COALESCE($6, user_settings.email_follows),
         email_raids       = COALESCE($7, user_settings.email_raids),
         email_milestones  = COALESCE($8, user_settings.email_milestones),
         paywall_rules     = COALESCE($9, user_settings.paywall_rules),
         aura_mode         = COALESCE($10, user_settings.aura_mode),
         aura_enabled      = COALESCE($11, user_settings.aura_enabled),
         updated_at        = NOW()
       RETURNING stream_title_tpl, default_privacy, email_tips, email_subs, email_follows, email_raids, email_milestones, paywall_rules, aura_mode, aura_enabled`,
      [userId, streamTitleTpl ?? null, defaultPrivacy ?? null, emailTips ?? null, emailSubs ?? null, emailFollows ?? null, emailRaids ?? null, emailMilestones ?? null, paywallRules ? JSON.stringify(paywallRules) : null, auraMode ?? null, auraEnabled ?? null]
    );
    res.json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
});

export default router;
