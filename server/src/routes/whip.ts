import { Router, Response } from 'express';
import { Pool } from 'pg';
import { authenticate, optionalAuth, AuthRequest } from '../middleware/auth';
import { canManageStream, liveAccess } from '../middleware/streamAuth';
import { stageParticipant, emitRoster } from './stage';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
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
    res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/sdp');
    // OBS needs the WHIP resource URL (to end or trickle the session) and the ICE servers in Link.
    const sessionId = upstream.headers.get('location')?.split('/').pop();
    if (sessionId && /^[0-9a-f-]{36}$/i.test(sessionId)) {
      res.setHeader('Location', `/api/whip/${encodeURIComponent(streamKey)}/session/${sessionId}`);
    }
    const link = upstream.headers.get('link');
    if (link) res.setHeader('Link', link);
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
    res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/sdp');
    res.status(upstream.status).send(body);
  } catch {
    res.status(502).json({ error: 'MediaMTX unreachable' });
  }
});

async function proxySdp(url: string, req: AuthRequest, res: Response): Promise<number> {
  const upstream = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': (req.headers['content-type'] as string) || 'application/sdp' },
    body: req.body as Buffer,
  });
  const body = await upstream.text();
  // Only the SDP goes back: MediaMTX's session headers (Location, Link, framing) don't apply through the proxy.
  res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/sdp');
  res.status(upstream.status).send(body);
  return upstream.status;
}

// WHIP resource for OBS: PATCH (trickle ICE) and DELETE (stop) on the session Location above.
router.all('/:streamKey/session/:sessionId', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { streamKey, sessionId } = req.params;
    if (!['PATCH', 'DELETE'].includes(req.method) || !/^[0-9a-f-]{36}$/i.test(sessionId)) { res.sendStatus(405); return; }
    if (!(await canManageStream(streamKey, req.user!.id))) { res.status(403).json({ error: 'Not your stream key' }); return; }
    const upstream = await fetch(`${MTX_URL}/live/${encodeURIComponent(streamKey)}/whip/${sessionId}`, {
      method: req.method,
      headers: req.method === 'PATCH' ? { 'Content-Type': (req.headers['content-type'] as string) || 'application/trickle-ice-sdpfrag' } : {},
      body: req.method === 'PATCH' ? (req.body as Buffer) : undefined,
    });
    res.status(upstream.status).send(await upstream.text());
  } catch {
    if (!res.headersSent) res.status(502).json({ error: 'MediaMTX unreachable' });
  }
});

// Guest panel publish: only the signed-in owner of an on-stage participant may publish to stage/<key>/<id>.
router.post('/stage/:participantId', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const p = await stageParticipant(req.params.participantId);
    if (!p || p.user_id !== req.user!.id) { res.status(404).json({ error: 'Participant not found' }); return; }
    if (p.status !== 'on_stage') { res.status(403).json({ error: 'Not on stage yet' }); return; }
    const status = await proxySdp(`${MTX_URL}/stage/${encodeURIComponent(p.stream_key)}/${p.id}/whip`, req, res);
    if (status < 300) {
      await pool.query('UPDATE stage_participants SET publishing = true WHERE id = $1', [p.id]);
      await emitRoster(req.app, p.stream_key);
    }
  } catch {
    if (!res.headersSent) res.status(502).json({ error: 'MediaMTX unreachable' });
  }
});

// Guest panel playback: same paywall as the main stream.
router.post('/whep-stage/:participantId', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const p = await stageParticipant(req.params.participantId);
    if (!p || p.status !== 'on_stage') { res.status(404).json({ error: 'Not on stage' }); return; }
    const access = await liveAccess(p.stream_key, req.user?.id ?? null);
    if (!access.hasAccess) { res.status(402).json({ error: 'Subscription required', required: access.required }); return; }
    await proxySdp(`${MTX_URL}/stage/${encodeURIComponent(p.stream_key)}/${p.id}/whep`, req, res);
  } catch {
    if (!res.headersSent) res.status(502).json({ error: 'MediaMTX unreachable' });
  }
});

export default router;
