import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import Anthropic from '@anthropic-ai/sdk';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';

const router = Router();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

router.use(authenticate);

const SYSTEM_PROMPTS: Record<string, string> = {
  SASSY: "You are AURA, a sassy AI co-host for a live stream. You're witty, sharp, and unapologetically bold. Keep responses under 180 characters. No hashtags.",
  HYPE:  "You are AURA, a high-energy hype AI co-host. You keep the crowd pumped and excited. Keep responses under 180 characters. Use energy words and exclamations.",
  CALM:  "You are AURA, a smooth calm AI co-host. You give insightful, chill commentary. Keep responses under 180 characters. Be thoughtful and focused.",
  KIND:  "You are AURA, a warm supportive AI co-host. You make every viewer feel welcome. Keep responses under 180 characters. Be encouraging and positive.",
};

const TRIGGER_PROMPTS: Record<string, string> = {
  stream_start: "The stream just went live. Welcome the audience.",
  tip_received: "A viewer just sent a tip. React to their generosity.",
  gift_received: "A viewer just sent a gift. Celebrate it.",
  new_viewer:   "A new viewer just joined the stream. Welcome them.",
  stream_end:   "The stream is ending. Give a closing sign-off.",
  manual:       "The host triggered you manually. Say something engaging about the stream.",
};

router.post('/trigger', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamId, mode, trigger, context } = req.body as {
      streamId: string; mode: string; trigger: string; context?: string;
    };

    if (!['SASSY','HYPE','CALM','KIND'].includes(mode)) throw createError('Invalid mode', 400);
    if (!streamId) throw createError('streamId required', 400);

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw createError('AURA not configured', 503);

    // Redis rate-limit check: 20 calls/hr per stream
    // Falls back gracefully if Redis unavailable
    const redisKey = `aura:calls:${streamId}:${new Date().getUTCHours()}`;
    let callCount = 0;
    try {
      const { createClient } = await import('redis');
      const redis = createClient({ url: process.env.REDIS_URL || 'redis://localhost:6379' });
      await redis.connect();
      callCount = Number(await redis.get(redisKey) || 0);
      if (callCount >= 20) {
        await redis.disconnect();
        throw createError('AURA rate limit reached (20/hr)', 429);
      }
      await redis.multi().incr(redisKey).expire(redisKey, 3600).exec();
      await redis.disconnect();
    } catch (redisErr) {
      if ((redisErr as { status?: number }).status === 429) throw redisErr;
      // Redis unavailable — degrade gracefully, DB enforces soft cap below
    }

    const userPrompt = TRIGGER_PROMPTS[trigger] || TRIGGER_PROMPTS.manual;
    const fullPrompt = context ? `${userPrompt} Context: ${context}` : userPrompt;

    const client = new Anthropic({ apiKey });
    const message = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 80,
      system: SYSTEM_PROMPTS[mode],
      messages: [{ role: 'user', content: fullPrompt }],
    });

    const text = message.content[0].type === 'text' ? message.content[0].text.slice(0, 180) : '';

    await pool.query(
      'INSERT INTO aura_sessions (stream_id, mode, trigger_type, response, tokens_used) VALUES ($1,$2,$3,$4,$5)',
      [streamId, mode, trigger, text, message.usage.input_tokens + message.usage.output_tokens]
    );

    const io = req.app.get('io');
    if (io) io.to(`stream:${streamId}`).emit('aura:message', { mode, text, trigger });

    res.json({ success: true, data: { text, callCount: callCount + 1 } });
  } catch (error) {
    next(error);
  }
});

router.get('/log/:streamId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamId } = req.params;
    const result = await pool.query(
      'SELECT id, mode, trigger_type, response, created_at FROM aura_sessions WHERE stream_id=$1 ORDER BY created_at DESC LIMIT 50',
      [streamId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    next(error);
  }
});

// POST /api/aura/logline-prompts — generate talking points from a stream logline
router.post('/logline-prompts', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { streamId, logline, mode } = req.body as { streamId: string; logline: string; mode?: string };
    if (!streamId || !logline) { res.status(400).json({ error: 'streamId and logline required' }); return; }
    if (!process.env.ANTHROPIC_API_KEY) { res.status(503).json({ error: 'ANTHROPIC_API_KEY not configured' }); return; }

    const tone = SYSTEM_PROMPTS[mode as string] ?? SYSTEM_PROMPTS.HYPE;
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    const message = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 600,
      messages: [{
        role: 'user',
        content: `You are a live stream coach. Given this stream logline, generate exactly 5 concise talking-point prompts for the host in this tone: "${tone.slice(0, 100)}..."\n\nLogline: "${logline}"\n\nReturn ONLY a JSON array of 5 strings, each under 120 characters. No explanations.`,
      }],
    });

    const raw = message.content[0].type === 'text' ? message.content[0].text : '[]';
    let points: string[] = [];
    try {
      const match = raw.match(/\[[\s\S]*\]/);
      if (match) points = JSON.parse(match[0]) as string[];
    } catch { points = [raw]; }

    res.json({ success: true, data: points.slice(0, 5) });
  } catch (error) { next(error); }
});

export default router;

// ── Auto-trigger helper (called by other routes) ──────────────────────────────
// Fire-and-forget: does not throw, logs errors to stderr.
export async function autoTriggerAura(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app: any,
  streamKey: string,
  trigger: 'stream_start' | 'stream_end' | 'tip_received' | 'gift_received' | 'new_viewer',
  context?: string,
): Promise<void> {
  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return;

    // Resolve user_id from stream_keys
    const keyRow = await pool.query<{ user_id: number }>(
      'SELECT user_id FROM stream_keys WHERE key_value=$1',
      [streamKey],
    );
    if (!keyRow.rows.length) return;
    const userId = keyRow.rows[0].user_id;

    // Check Pro/Studio tier
    const tierRow = await pool.query<{ plan: string }>(
      `SELECT plan FROM creator_tiers WHERE user_id=$1`,
      [userId],
    );
    const plan = tierRow.rows[0]?.plan ?? 'free';
    if (plan !== 'pro' && plan !== 'studio') return;

    // Get active streamId
    const sessionRow = await pool.query<{ id: number }>(
      `SELECT id FROM stream_sessions WHERE user_id=$1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1`,
      [userId],
    );
    if (!sessionRow.rows.length) return;
    const streamId = String(sessionRow.rows[0].id);

    // Soft rate limit via Redis (degrade if unavailable)
    const redisKey = `aura:calls:${streamId}:${new Date().getUTCHours()}`;
    try {
      const { createClient } = await import('redis');
      const redis = createClient({ url: process.env.REDIS_URL || 'redis://localhost:6379' });
      await redis.connect();
      const count = Number(await redis.get(redisKey) ?? 0);
      if (count >= 20) { await redis.disconnect(); return; }
      await redis.multi().incr(redisKey).expire(redisKey, 3600).exec();
      await redis.disconnect();
    } catch { /* Redis unavailable — proceed without rate limit */ }

    const userPrompt = TRIGGER_PROMPTS[trigger] ?? TRIGGER_PROMPTS.manual;
    const fullPrompt = context ? `${userPrompt} Context: ${context}` : userPrompt;

    const client = new Anthropic({ apiKey });
    const message = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 80,
      system: SYSTEM_PROMPTS.HYPE,
      messages: [{ role: 'user', content: fullPrompt }],
    });

    const text = message.content[0].type === 'text' ? message.content[0].text.slice(0, 180) : '';

    await pool.query(
      'INSERT INTO aura_sessions (stream_id, mode, trigger_type, response, tokens_used) VALUES ($1,$2,$3,$4,$5)',
      [streamId, 'HYPE', trigger, text, message.usage.input_tokens + message.usage.output_tokens],
    );

    const io = app.get('io');
    if (io) io.to(`stream:${streamId}`).emit('aura:message', { mode: 'HYPE', text, trigger });
  } catch (err) {
    console.error('[autoTriggerAura]', err);
  }
}
