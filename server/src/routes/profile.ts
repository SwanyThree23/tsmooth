import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { rows } = await pool.query(
      'SELECT handle, display_name, bio, avatar_color, banner_color, show_tip_btn, show_sub_btn FROM user_profiles WHERE user_id = $1',
      [req.user!.id]
    );
    res.json({ success: true, data: rows[0] ?? null });
  } catch (err) { next(err); }
});

router.put('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { handle, displayName, bio, avatarColor, bannerColor, showTipBtn, showSubBtn } = req.body as {
      handle?: string; displayName?: string; bio?: string; avatarColor?: string; bannerColor?: string; showTipBtn?: boolean; showSubBtn?: boolean;
    };
    if (handle !== undefined && !/^[a-zA-Z0-9_]{1,30}$/.test(handle)) {
      res.status(400).json({ error: 'handle must be 1-30 alphanumeric/underscore chars' }); return;
    }
    const { rows } = await pool.query(
      `INSERT INTO user_profiles (user_id, handle, display_name, bio, avatar_color, banner_color, show_tip_btn, show_sub_btn, updated_at)
       VALUES ($1, COALESCE($2,'user'||$1), COALESCE($3,''), COALESCE($4,''), COALESCE($5,'#E0A800'), COALESCE($6,'#1A1A2E'), COALESCE($7,true), COALESCE($8,true), NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         handle        = COALESCE($2, user_profiles.handle),
         display_name  = COALESCE($3, user_profiles.display_name),
         bio           = COALESCE($4, user_profiles.bio),
         avatar_color  = COALESCE($5, user_profiles.avatar_color),
         banner_color  = COALESCE($6, user_profiles.banner_color),
         show_tip_btn  = COALESCE($7, user_profiles.show_tip_btn),
         show_sub_btn  = COALESCE($8, user_profiles.show_sub_btn),
         updated_at    = NOW()
       RETURNING handle, display_name, bio, avatar_color, banner_color, show_tip_btn, show_sub_btn`,
      [userId, handle ?? null, displayName ?? null, bio ?? null, avatarColor ?? null, bannerColor ?? null, showTipBtn ?? null, showSubBtn ?? null]
    );
    res.json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
});

export default router;
