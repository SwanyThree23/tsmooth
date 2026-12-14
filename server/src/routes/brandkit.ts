import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { rows } = await pool.query(
      'SELECT brand_kit FROM user_profiles WHERE user_id = $1',
      [req.user!.id]
    );
    res.json({ success: true, data: rows[0]?.brand_kit ?? null });
  } catch (err) { next(err); }
});

router.put('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const kit = req.body as Record<string, unknown>;
    await pool.query(
      `INSERT INTO user_profiles (user_id, handle, brand_kit, updated_at)
       VALUES ($1, 'u_' || substr(md5($1), 1, 12), $2, NOW())
       ON CONFLICT (user_id) DO UPDATE SET brand_kit = $2, updated_at = NOW()`,
      [req.user!.id, JSON.stringify(kit)]
    );
    res.json({ success: true });
  } catch (err) { next(err); }
});

export default router;
