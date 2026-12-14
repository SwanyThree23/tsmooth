import { Router, Request, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { canManageStream } from '../middleware/streamAuth';

const router = Router();
const MTX_URL = process.env.MEDIAMTX_API_URL || 'http://localhost:8889';

// OBS 30+ publishes here: POST /api/whip/:streamKey
// Requires Authorization: Bearer <jwt>
router.post('/:streamKey', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { streamKey } = req.params;
    if (!(await canManageStream(streamKey, req.user!.id))) {
      res.status(403).json({ error: 'Not your stream key' });
      return;
    }
    const upstream = await fetch(`${MTX_URL}/${encodeURIComponent(streamKey)}/whip`, {
      method: 'POST',
      headers: { 'Content-Type': (req.headers['content-type'] as string) || 'application/sdp' },
      body: req.body as Buffer,
    });
    const body = await upstream.text();
    upstream.headers.forEach((v, k) => res.setHeader(k, v));
    res.status(upstream.status).send(body);
  } catch {
    res.status(502).json({ error: 'MediaMTX unreachable' });
  }
});

// WHEP for playback: POST /api/whep/:streamKey (public)
router.post('/whep/:streamKey', async (req: Request, res: Response) => {
  try {
    const { streamKey } = req.params;
    const upstream = await fetch(`${MTX_URL}/${encodeURIComponent(streamKey)}/whep`, {
      method: 'POST',
      headers: { 'Content-Type': (req.headers['content-type'] as string) || 'application/sdp' },
      body: req.body as Buffer,
    });
    const body = await upstream.text();
    upstream.headers.forEach((v, k) => res.setHeader(k, v));
    res.status(upstream.status).send(body);
  } catch {
    res.status(502).json({ error: 'MediaMTX unreachable' });
  }
});

export default router;
