import { Router, Response, NextFunction } from 'express';
import Anthropic from '@anthropic-ai/sdk';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

router.use(authenticate);

router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { prompt } = req.body;
    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0 || prompt.length > 200) {
      res.status(400).json({ success: false, error: 'prompt required (max 200 chars)' });
      return;
    }

    const message = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 300,
      system: 'You are a stream background designer for a live streaming platform. Given a description, respond ONLY with a valid JSON object containing exactly these fields: { "gradient": "CSS linear-gradient(...) string", "name": "2-4 word name", "tags": ["tag1","tag2"] }. Use rich dark colors suitable for video streaming. The gradient must be a valid CSS linear-gradient() value with at least 2 stops.',
      messages: [{ role: 'user', content: `Design a stream background for: ${prompt.trim()}` }],
    });

    const text = message.content[0].type === 'text' ? message.content[0].text : '{}';
    const match = text.match(/\{[\s\S]*\}/);
    let parsed: { gradient?: string; name?: string; tags?: string[] } = {};
    try { parsed = JSON.parse(match?.[0] ?? '{}'); } catch { /* use defaults */ }

    res.json({
      success: true,
      data: {
        gradient: parsed.gradient || `linear-gradient(135deg, #0a0a0f 0%, #1a0a2e 50%, #0a1a0f 100%)`,
        name: parsed.name || prompt.trim().slice(0, 30),
        tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 4) : ['ai', 'generated'],
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
