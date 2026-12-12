import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import crypto from 'crypto';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const ALG = 'aes-256-gcm';

function getKey(): Buffer {
  const hex = process.env.DEST_ENCRYPT_KEY || '';
  if (hex.length !== 64) throw new Error('DEST_ENCRYPT_KEY must be 32-byte hex (64 chars)');
  return Buffer.from(hex, 'hex');
}

function encrypt(plaintext: string): string {
  const key = getKey();
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALG, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decrypt(encoded: string): string {
  const key = getKey();
  const [ivHex, tagHex, ctHex] = encoded.split(':');
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(tagHex, 'hex');
  const ct = Buffer.from(ctHex, 'hex');
  const decipher = crypto.createDecipheriv(ALG, key, iv);
  decipher.setAuthTag(authTag);
  return decipher.update(ct).toString('utf8') + decipher.final('utf8');
}

router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey } = req.query as { streamKey?: string };
    const userId = req.user!.id;
    const result = await pool.query(
      'SELECT id, label, platform, enabled, reach, created_at FROM destinations WHERE user_id=$1 AND stream_key=$2 ORDER BY created_at',
      [userId, streamKey ?? '']
    );
    res.json({
      success: true,
      data: result.rows.map(r => ({
        ...r,
        rtmp_url: 'rtmp://***/**',
        key: '****-****',
      })),
    });
  } catch (error) { next(error); }
});

router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey, label, platform, rtmpUrl, rtmpKey, reach } = req.body as {
      streamKey: string; label: string; platform: string;
      rtmpUrl: string; rtmpKey: string; reach?: number;
    };
    if (!streamKey || !label || !platform || !rtmpUrl || !rtmpKey) {
      res.status(400).json({ error: 'streamKey, label, platform, rtmpUrl, rtmpKey required' });
      return;
    }
    const userId = req.user!.id;
    const result = await pool.query(
      `INSERT INTO destinations (user_id, stream_key, label, platform, rtmp_url_enc, key_enc, reach)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [userId, streamKey, label, platform, encrypt(rtmpUrl), encrypt(rtmpKey), reach ?? 0]
    );
    res.json({ success: true, data: { id: result.rows[0].id } });
  } catch (error) { next(error); }
});

router.put('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { label } = req.body;
    if (!label || typeof label !== 'string' || label.trim().length === 0) {
      res.status(400).json({ success: false, error: 'label required' });
      return;
    }
    const result = await pool.query(
      'UPDATE destinations SET label=$1 WHERE id=$2 AND user_id=$3 RETURNING id, label',
      [label.trim(), req.params.id, userId]
    );
    if (!result.rowCount) { res.status(404).json({ error: 'Not found' }); return; }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
});

router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { rowCount } = await pool.query(
      'DELETE FROM destinations WHERE id=$1 AND user_id=$2',
      [req.params.id, userId]
    );
    if (!rowCount) { res.status(404).json({ error: 'Not found' }); return; }
    res.json({ success: true });
  } catch (error) { next(error); }
});

router.patch('/:id/toggle', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const result = await pool.query(
      'UPDATE destinations SET enabled = NOT enabled WHERE id=$1 AND user_id=$2 RETURNING id, enabled',
      [req.params.id, userId]
    );
    if (!result.rowCount) { res.status(404).json({ error: 'Not found' }); return; }
    const io = req.app.get('io');
    io?.emit('dest:changed', result.rows[0]);
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { next(error); }
});

// Internal helper used by restream worker — not an HTTP route
export function decryptDestination(row: { rtmp_url_enc: string; key_enc: string }) {
  return { rtmpUrl: decrypt(row.rtmp_url_enc), rtmpKey: decrypt(row.key_enc) };
}

export default router;
