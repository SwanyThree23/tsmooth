import { Router, Response } from 'express';
import { authenticate, optionalAuth, AuthRequest } from '../middleware/auth';
import { canManageStream, liveAccess } from '../middleware/streamAuth';

const router = Router();
// MediaMTX's WebRTC server (WHIP/WHEP), separate from its control API on MEDIAMTX_API_URL.
const MTX_URL = process.env.MEDIAMTX_WEBRTC_URL || 'http://127.0.0.1:8889';

// OBS 30+ publishes here: POST /api/whip/:streamKey
// Requires Authorization: Bearer <jwt>
router.post('/:streamKey', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { streamKey } = req.params;
    if (!(await canManageStream(streamKey, req.user!.id))) {
      res.status(403).json({ error: 'Not your stream key' });
      return;
    }
    const upstream = await fetch(`${MTX_URL}/live/${encodeURIComponent(streamKey)}/whip`, {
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

// WHEP playback: POST /api/whip/whep/:streamKey — public unless the creator paywalls live streams.
router.post('/whep/:streamKey', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { streamKey } = req.params;
    const access = await liveAccess(streamKey, req.user?.id ?? null);
    if (!access.exists) { res.status(404).json({ error: 'Stream not found' }); return; }
    if (!access.hasAccess) { res.status(402).json({ error: 'Subscription required', required: access.required }); return; }
    // Viewers read watch/<key>, the Opus-audio copy that deploy/mtx-hook.sh republishes from live/<key>.
    const upstream = await fetch(`${MTX_URL}/watch/${encodeURIComponent(streamKey)}/whep`, {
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
