import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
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

// List sessions for a stream key (with chunk count)
router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey } = req.query as { streamKey?: string };
    if (!streamKey) { res.status(400).json({ error: 'streamKey required' }); return; }
    const result = await pool.query(
      `SELECT s.id, s.stream_key, s.participant, s.role, s.started_at, s.ended_at,
              s.chunk_count, s.total_bytes, s.retain_until, s.s3_prefix,
              COALESCE(json_agg(c ORDER BY c.chunk_index) FILTER (WHERE c.id IS NOT NULL), '[]') AS chunks
       FROM recording_sessions s
       LEFT JOIN recording_chunks c ON c.session_id = s.id
       WHERE s.stream_key = $1
       GROUP BY s.id
       ORDER BY s.started_at DESC`,
      [streamKey]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) { next(error); }
});

// Start a new recording session
router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey, participant, role } = req.body as { streamKey: string; participant: string; role?: string };
    if (!streamKey || !participant) { res.status(400).json({ error: 'streamKey and participant required' }); return; }
    const result = await pool.query(
      `INSERT INTO recording_sessions (stream_key, participant, role)
       VALUES ($1, $2, $3) RETURNING *`,
      [streamKey, participant, role || 'GUEST']
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
});

// End a session
router.patch('/:id/end', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(
      `UPDATE recording_sessions SET ended_at = now() WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (!result.rows.length) { res.status(404).json({ error: 'Session not found' }); return; }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
});

// Add a chunk to a session
router.post('/:id/chunks', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { chunkIndex, startedAt, durationSecs, sizeBytes, s3Key } = req.body as {
      chunkIndex: number; startedAt: string; durationSecs?: number; sizeBytes?: number; s3Key?: string;
    };
    const result = await pool.query(
      `INSERT INTO recording_chunks (session_id, chunk_index, started_at, duration_secs, size_bytes, s3_key)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (session_id, chunk_index) DO UPDATE
         SET duration_secs = EXCLUDED.duration_secs, size_bytes = EXCLUDED.size_bytes, s3_key = EXCLUDED.s3_key
       RETURNING *`,
      [req.params.id, chunkIndex, startedAt, durationSecs ?? null, sizeBytes ?? 0, s3Key ?? null]
    );
    // bump chunk_count + total_bytes on session
    await pool.query(
      `UPDATE recording_sessions
       SET chunk_count = (SELECT COUNT(*) FROM recording_chunks WHERE session_id = $1),
           total_bytes = (SELECT COALESCE(SUM(size_bytes),0) FROM recording_chunks WHERE session_id = $1)
       WHERE id = $1`,
      [req.params.id]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
});

// Save trim points on a chunk
router.post('/chunks/:chunkId/trim', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { inSecs, outSecs } = req.body as { inSecs: number; outSecs: number };
    const result = await pool.query(
      `UPDATE recording_chunks SET trim_in_secs = $1, trim_out_secs = $2 WHERE id = $3 RETURNING *`,
      [inSecs, outSecs, req.params.chunkId]
    );
    if (!result.rows.length) { res.status(404).json({ error: 'Chunk not found' }); return; }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
});

// Generate presigned S3 PUT URL for a recording chunk
router.get('/presign', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { sessionId, chunkIndex, contentType } = req.query as {
      sessionId?: string; chunkIndex?: string; contentType?: string;
    };
    if (!sessionId || !chunkIndex) { res.status(400).json({ error: 'sessionId and chunkIndex required' }); return; }
    const bucket = process.env.AWS_S3_BUCKET;
    if (!bucket) throw createError('S3 not configured', 503);
    const key = `recordings/${req.user!.id}/${sessionId}/chunk-${chunkIndex}.webm`;
    const s3 = getS3();
    const cmd = new PutObjectCommand({
      Bucket: bucket, Key: key,
      ContentType: contentType || 'video/webm',
    });
    const url = await getSignedUrl(s3, cmd, { expiresIn: 300 });
    res.json({ success: true, data: { url, s3Key: key } });
  } catch (error) { next(error); }
});

// Delete a session (cascades chunks)
router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await pool.query('DELETE FROM recording_sessions WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (error) { next(error); }
});

export default router;
