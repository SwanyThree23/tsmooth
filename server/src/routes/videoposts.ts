import { Router, Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const MAX_DURATION_SECS = 600; // 10 minutes

function getS3() {
  if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY || !process.env.AWS_S3_BUCKET) {
    throw createError('S3 not configured', 503);
  }
  return new S3Client({ region: process.env.AWS_REGION || 'us-east-1' });
}

// Public: list ready posts for a creator profile page
router.get('/public', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { username } = req.query as { username?: string };
    if (!username) { res.status(400).json({ error: 'username required' }); return; }
    const result = await pool.query(
      `SELECT vp.id, vp.title, vp.description, vp.duration_secs, vp.status, vp.paywall, vp.view_count, vp.created_at
       FROM video_posts vp
       JOIN users u ON u.id = vp.user_id
       WHERE u.username = $1 AND vp.status = 'ready'
       ORDER BY vp.created_at DESC
       LIMIT 20`,
      [username]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) { next(error); }
});

router.use(authenticate);

// List video posts for a stream key
router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey } = req.query as { streamKey?: string };
    if (!streamKey) { res.status(400).json({ error: 'streamKey required' }); return; }
    const result = await pool.query(
      `SELECT id, title, description, duration_secs, size_bytes, status, paywall, view_count, created_at
       FROM video_posts WHERE stream_key = $1 ORDER BY created_at DESC`,
      [streamKey]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) { next(error); }
});

// Create a new video post and get a presigned upload URL
router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey, title, description, contentType, paywall } = req.body as {
      streamKey: string; title: string; description?: string;
      contentType?: string; paywall?: boolean;
    };
    if (!streamKey || !title) { res.status(400).json({ error: 'streamKey and title required' }); return; }

    const userId = req.user!.id;
    const ct = contentType || 'video/mp4';

    const result = await pool.query(
      `INSERT INTO video_posts (user_id, stream_key, title, description, paywall, status)
       VALUES ($1, $2, $3, $4, $5, 'uploading') RETURNING id`,
      [userId, streamKey, title, description ?? null, paywall ?? false]
    );
    const postId: string = result.rows[0].id;
    const s3Key = `videoposts/${userId}/${postId}/video.${ct.split('/')[1] || 'mp4'}`;

    await pool.query(`UPDATE video_posts SET s3_key = $1 WHERE id = $2`, [s3Key, postId]);

    const s3 = getS3();
    const cmd = new PutObjectCommand({
      Bucket: process.env.AWS_S3_BUCKET!,
      Key: s3Key,
      ContentType: ct,
    });
    const uploadUrl = await getSignedUrl(s3, cmd, { expiresIn: 3600 });

    res.status(201).json({ success: true, data: { id: postId, uploadUrl, s3Key } });
  } catch (error) { next(error); }
});

// Mark post ready after client has uploaded to S3
router.patch('/:id/ready', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { durationSecs, sizeBytes } = req.body as { durationSecs?: number; sizeBytes?: number };
    if (durationSecs && durationSecs > MAX_DURATION_SECS) {
      res.status(400).json({ error: 'Video exceeds 10-minute limit' }); return;
    }
    const result = await pool.query(
      `UPDATE video_posts SET status = 'ready', duration_secs = $2, size_bytes = $3, updated_at = now()
       WHERE id = $1 AND user_id = $4 RETURNING *`,
      [req.params.id, durationSecs ?? null, sizeBytes ?? null, req.user!.id]
    );
    if (!result.rows.length) { res.status(404).json({ error: 'Post not found' }); return; }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
});

// Update title/description/paywall
router.patch('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { title, description, paywall } = req.body as { title?: string; description?: string; paywall?: boolean };
    const result = await pool.query(
      `UPDATE video_posts SET
         title = COALESCE($2, title),
         description = COALESCE($3, description),
         paywall = COALESCE($4, paywall),
         updated_at = now()
       WHERE id = $1 AND user_id = $5 RETURNING *`,
      [req.params.id, title ?? null, description ?? null, paywall ?? null, req.user!.id]
    );
    if (!result.rows.length) { res.status(404).json({ error: 'Post not found' }); return; }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
});

// Delete a video post
router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(
      `DELETE FROM video_posts WHERE id = $1 AND user_id = $2 RETURNING s3_key`,
      [req.params.id, req.user!.id]
    );
    if (!result.rows.length) { res.status(404).json({ error: 'Post not found' }); return; }
    const s3Key: string | null = result.rows[0].s3_key;
    if (s3Key) {
      try {
        const s3 = getS3();
        await s3.send(new DeleteObjectCommand({ Bucket: process.env.AWS_S3_BUCKET!, Key: s3Key }));
      } catch { /* S3 delete failure is non-fatal */ }
    }
    res.json({ success: true });
  } catch (error) { next(error); }
});

export default router;
