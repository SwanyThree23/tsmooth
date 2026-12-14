import { Router, Request, Response, NextFunction } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { canManageStream } from '../middleware/streamAuth';

const router = Router();

// In-memory SSE subscribers keyed by streamKey
const subscribers = new Map<string, Set<Response>>();

function broadcast(streamKey: string, event: object) {
  const subs = subscribers.get(streamKey);
  if (!subs) return;
  const data = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of subs) {
    try { res.write(data); } catch { subs.delete(res); }
  }
}

// SSE stream — OBS browser source connects here (public, no JWT)
router.get('/stream/:streamKey', (req: Request, res: Response) => {
  const { streamKey } = req.params;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.flushHeaders();

  if (!subscribers.has(streamKey)) subscribers.set(streamKey, new Set());
  subscribers.get(streamKey)!.add(res);

  // Keep-alive ping every 20s
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { clearInterval(ping); } }, 20000);

  req.on('close', () => {
    clearInterval(ping);
    subscribers.get(streamKey)?.delete(res);
  });
});

// Trigger an alert (host or webhook calls this)
router.post('/trigger', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey, type, message, amount, username } = req.body as {
      streamKey: string; type: 'tip' | 'follow' | 'sub' | 'raid';
      message?: string; amount?: number; username: string;
    };
    if (!streamKey || !type || !username) {
      res.status(400).json({ error: 'streamKey, type, username required' });
      return;
    }
    if (!(await canManageStream(streamKey, req.user!.id, 'manage:alerts'))) {
      res.status(403).json({ error: 'Not your stream' });
      return;
    }
    const event = { type, username, message, amount, ts: Date.now() };
    broadcast(streamKey, event);
    res.json({ success: true, data: event });
  } catch (err) {
    next(err);
  }
});

// Unified chat ingest — external platforms POST here (YouTube/Twitch webhook relay)
router.post('/chat', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamKey, source, username, text, avatarUrl } = req.body as {
      streamKey: string; source: 'youtube' | 'twitch' | 'tiktok' | 'kick';
      username: string; text: string; avatarUrl?: string;
    };
    if (!streamKey || !source || !username || !text) {
      res.status(400).json({ error: 'streamKey, source, username, text required' });
      return;
    }
    if (!(await canManageStream(streamKey, req.user!.id, 'moderate:chat'))) {
      res.status(403).json({ error: 'Not your stream' });
      return;
    }
    const io = req.app.get('io');
    io?.to(`stream:${streamKey}`).emit('chat:external', { source, username, text, avatarUrl, ts: Date.now() });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
