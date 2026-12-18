import { Router, Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import crypto from 'crypto';
import { authenticate, AuthRequest } from '../middleware/auth';
import { autoTriggerAura } from './aura';
import { clearStage, setPublishing } from './stage';

const router = Router();

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

function verifyHookSecret(req: Request, res: Response): boolean {
  const secret = process.env.MEDIAMTX_WEBHOOK_SECRET;
  if (!secret) {
    res.status(503).json({ error: 'Ingest webhook secret not configured' });
    return false;
  }
  const header = req.headers['x-mediamtx-secret'];
  const given = Buffer.from(typeof header === 'string' ? header : '');
  const expected = Buffer.from(secret);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    res.status(401).json({ error: 'Forbidden' });
    return false;
  }
  return true;
}

// A short OBS reconnect shouldn't drop guests, so the stage is cleared only if the host stays offline.
const STAGE_GRACE_MS = 2 * 60 * 1000;
const stageClearTimers = new Map<string, ReturnType<typeof setTimeout>>();

// ── Webhook from MediaMTX (no JWT — internal VPS traffic, secret header) ──────
router.post('/hook', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!verifyHookSecret(req, res)) return;

    const { key: rawKey, live } = req.body as { key: string; live: boolean };
    if (typeof rawKey !== 'string' || typeof live !== 'boolean') {
      res.status(400).json({ error: 'key (string) and live (boolean) required' });
      return;
    }
    // MediaMTX sends the full path e.g. "live/abc123" — strip the app prefix
    const key = rawKey.startsWith('live/') ? rawKey.slice(5) : rawKey;

    await pool.query(
      `INSERT INTO ingest_state (stream_key, live, started_at, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (stream_key) DO UPDATE
         SET live       = EXCLUDED.live,
             started_at = CASE WHEN EXCLUDED.live THEN now() ELSE ingest_state.started_at END,
             updated_at = now()`,
      [key, live, live ? new Date() : null]
    );

    if (!live) {
      await pool.query(
        `UPDATE stream_sessions SET ended_at = NOW()
         WHERE stream_key = $1 AND ended_at IS NULL`,
        [key]
      );
    }

    const io = req.app.get('io');
    io?.to(`stream:${key}`).emit('ingest:status', { key, live });

    autoTriggerAura(req.app, key, live ? 'stream_start' : 'stream_end').catch(() => {});

    const pending = stageClearTimers.get(key);
    if (pending) { clearTimeout(pending); stageClearTimers.delete(key); }
    if (live) {
      // Guests from a long-past session (e.g. the grace timer was lost to a restart) don't carry over.
      await pool.query(
        `UPDATE stage_participants SET status = 'dismissed', slot = NULL, publishing = false
         WHERE stream_key = $1 AND status IN ('waiting', 'on_stage') AND joined_at < now() - interval '12 hours'`,
        [key]
      );
    } else {
      const app = req.app;
      stageClearTimers.set(key, setTimeout(() => {
        stageClearTimers.delete(key);
        pool.query<{ live: boolean }>('SELECT live FROM ingest_state WHERE stream_key = $1', [key])
          .then(r => (r.rows[0]?.live ? undefined : clearStage(app, key)))
          .catch(err => console.error('[stage clear]', err));
      }, STAGE_GRACE_MS));
    }

    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

// ── Guest panel ready / not-ready from MediaMTX (deploy/mtx-hook.sh) ───────────
router.post('/stage-hook', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!verifyHookSecret(req, res)) return;
    const { path, ready } = req.body as { path?: string; ready?: boolean };
    const m = typeof path === 'string' ? /^stage\/([A-Za-z0-9_-]+)\/([0-9a-f-]{36})$/.exec(path) : null;
    if (!m || typeof ready !== 'boolean') { res.status(400).json({ error: 'path and ready required' }); return; }
    await setPublishing(req.app, m[1], m[2], ready);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

// ── MediaMTX HTTP auth (authMethod: http) ─────────────────────────────────────
// Local processes (API proxy, transcoder, restream worker) may do anything; from outside,
// only publishing to live/<key> with that key's secret (?s=…) is allowed.
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
router.post('/auth', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ip, action, path, query } = req.body as { ip?: string; action?: string; path?: string; query?: string };
    if (ip && LOOPBACK.has(ip)) { res.sendStatus(200); return; }
    const m = typeof path === 'string' ? /^live\/([A-Za-z0-9_-]+)$/.exec(path) : null;
    const given = new URLSearchParams(query ?? '').get('s') ?? '';
    if (action !== 'publish' || !m || !given) { res.sendStatus(401); return; }
    const { rows } = await pool.query<{ publish_secret: string }>(
      'SELECT publish_secret FROM stream_keys WHERE key_value = $1',
      [m[1]]
    );
    const expected = Buffer.from(rows[0]?.publish_secret ?? '');
    const got = Buffer.from(given);
    const ok = expected.length > 0 && expected.length === got.length && crypto.timingSafeEqual(expected, got);
    res.sendStatus(ok ? 200 : 401);
  } catch (error) {
    next(error);
  }
});

// ── Poll endpoint for Studio pill (JWT authenticated) ─────────────────────────
router.get('/status', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { key } = req.query as { key?: string };
    if (!key) {
      res.status(400).json({ error: 'key query param required' });
      return;
    }

    const result = await pool.query(
      'SELECT live, started_at FROM ingest_state WHERE stream_key = $1',
      [key]
    );

    const row = result.rows[0];
    res.json({
      success: true,
      data: {
        live: row?.live ?? false,
        startedAt: row?.started_at ?? null,
      },
    });
  } catch (error) {
    next(error);
  }
});

// ── MediaMTX live path stats proxy (bitrate, viewers) ─────────────────────────
router.get('/stats/:streamKey', authenticate, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const apiUrl = process.env.MEDIAMTX_API_URL;
    if (!apiUrl) {
      res.json({ success: true, data: { bitrate: 0, readers: 0 } });
      return;
    }
    const r = await fetch(`${apiUrl}/v3/paths/get/${encodeURIComponent(req.params.streamKey)}`);
    if (!r.ok) {
      res.json({ success: true, data: { bitrate: 0, readers: 0 } });
      return;
    }
    const body = await r.json() as { bytesReceived?: number; readers?: { count?: number } };
    res.json({
      success: true,
      data: {
        bitrate: Math.floor((body.bytesReceived ?? 0) * 8 / 1000),
        readers: body.readers?.count ?? 0,
      },
    });
  } catch (error) {
    next(error);
  }
});

// ── SSE endpoint: stream ingest status changes to DashboardPage ───────────────
router.get('/watch/:key', async (req: Request, res: Response) => {
  const { key } = req.params;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  let lastLive: boolean | null = null;
  const send = (live: boolean) => {
    if (live === lastLive) return;
    lastLive = live;
    res.write(`data: ${JSON.stringify({ key, live })}\n\n`);
  };

  const poll = async () => {
    try {
      const r = await pool.query<{ live: boolean }>('SELECT live FROM ingest_state WHERE stream_key=$1', [key]);
      send(r.rows[0]?.live ?? false);
    } catch { /* ignore */ }
  };

  await poll();
  const iv = setInterval(poll, 5000);

  req.on('close', () => {
    clearInterval(iv);
    res.end();
  });
});

export default router;
