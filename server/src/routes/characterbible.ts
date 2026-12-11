import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

function getS3() {
  if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY || !process.env.AWS_S3_BUCKET) {
    throw createError('S3 not configured', 503);
  }
  return new S3Client({ region: process.env.AWS_REGION || 'us-east-1' });
}

router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(
      `SELECT id, name, archetype, description, s3_key, photo_url, created_at
       FROM character_bible WHERE user_id = $1 ORDER BY created_at ASC`,
      [req.user?.id]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) { next(error); }
});

router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { name, archetype, description } = req.body as { name: string; archetype?: string; description?: string };
    if (!name?.trim()) { res.status(400).json({ error: 'name required' }); return; }
    const result = await pool.query(
      `INSERT INTO character_bible (user_id, name, archetype, description)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, archetype, description, s3_key, photo_url, created_at`,
      [req.user?.id, name.trim(), archetype || 'Host/Creator', description?.trim() || null]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
});

router.post('/:id/photo-url', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { contentType } = req.body as { contentType?: string };
    const check = await pool.query(
      'SELECT id FROM character_bible WHERE id = $1 AND user_id = $2',
      [id, req.user?.id]
    );
    if (!check.rows.length) { res.status(404).json({ error: 'not found' }); return; }
    const ext = (contentType || 'image/jpeg').split('/')[1] || 'jpg';
    const s3Key = `character-bible/${req.user?.id}/${id}/photo.${ext}`;
    const s3 = getS3();
    const cmd = new PutObjectCommand({
      Bucket: process.env.AWS_S3_BUCKET,
      Key: s3Key,
      ContentType: contentType || 'image/jpeg',
    });
    const uploadUrl = await getSignedUrl(s3, cmd, { expiresIn: 3600 });
    const photoUrl = `https://${process.env.AWS_S3_BUCKET}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${s3Key}`;
    res.json({ success: true, data: { uploadUrl, s3Key, photoUrl } });
  } catch (error) { next(error); }
});

router.patch('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { name, archetype, description, s3Key, photoReady } = req.body as {
      name?: string; archetype?: string; description?: string;
      s3Key?: string; photoReady?: boolean;
    };
    const check = await pool.query(
      'SELECT id FROM character_bible WHERE id = $1 AND user_id = $2',
      [id, req.user?.id]
    );
    if (!check.rows.length) { res.status(404).json({ error: 'not found' }); return; }

    const fields: string[] = [];
    const vals: unknown[] = [];
    let idx = 1;
    if (name !== undefined) { fields.push(`name = $${idx++}`); vals.push(name.trim()); }
    if (archetype !== undefined) { fields.push(`archetype = $${idx++}`); vals.push(archetype); }
    if (description !== undefined) { fields.push(`description = $${idx++}`); vals.push(description.trim() || null); }
    if (photoReady && s3Key) {
      const photoUrl = `https://${process.env.AWS_S3_BUCKET}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${s3Key}`;
      fields.push(`s3_key = $${idx++}`); vals.push(s3Key);
      fields.push(`photo_url = $${idx++}`); vals.push(photoUrl);
    }
    if (!fields.length) { res.status(400).json({ error: 'nothing to update' }); return; }
    fields.push(`updated_at = now()`);
    vals.push(id);
    const result = await pool.query(
      `UPDATE character_bible SET ${fields.join(', ')} WHERE id = $${idx} RETURNING id, name, archetype, description, s3_key, photo_url, created_at`,
      vals
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
});

router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'DELETE FROM character_bible WHERE id = $1 AND user_id = $2 RETURNING s3_key',
      [id, req.user?.id]
    );
    if (!result.rows.length) { res.status(404).json({ error: 'not found' }); return; }
    const { s3_key } = result.rows[0] as { s3_key: string | null };
    if (s3_key) {
      try {
        const s3 = getS3();
        await s3.send(new DeleteObjectCommand({ Bucket: process.env.AWS_S3_BUCKET, Key: s3_key }));
      } catch { /* non-fatal */ }
    }
    res.json({ success: true });
  } catch (error) { next(error); }
});

export default router;
