import { Router, Request, Response } from 'express';
import crypto from 'crypto';

const router = Router();
const TTL_SECONDS = 3600;

// coturn "use-auth-secret" REST credentials: username = expiry:tag, credential = base64(HMAC-SHA1(secret, username)).
router.get('/ice', (_req: Request, res: Response) => {
  const iceServers: { urls: string | string[]; username?: string; credential?: string }[] = [
    { urls: process.env.STUN_URL || 'stun:stun.l.google.com:19302' },
  ];
  const secret = process.env.TURN_SECRET;
  const urls = (process.env.TURN_URLS ?? '').split(',').map(u => u.trim()).filter(Boolean);
  if (secret && urls.length) {
    const username = `${Math.floor(Date.now() / 1000) + TTL_SECONDS}:seewhy`;
    const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
    iceServers.push({ urls, username, credential });
  }
  res.setHeader('Cache-Control', 'private, max-age=600');
  res.json({ iceServers, ttl: TTL_SECONDS });
});

export default router;
