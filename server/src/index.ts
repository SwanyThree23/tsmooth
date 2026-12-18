import express from 'express';
import 'express-async-errors';
import { Pool } from 'pg';
import jwt from 'jsonwebtoken';
import { canManageStream } from './middleware/streamAuth';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

// Routes
import authRoutes from './routes/auth';
import projectRoutes from './routes/projects';
import clientRoutes from './routes/clients';
import invoiceRoutes from './routes/invoices';
import videoRoutes from './routes/videos';
import taskRoutes from './routes/tasks';
import noteRoutes from './routes/notes';
import aiRoutes from './routes/ai';
import podcastRoutes from './routes/podcast';
import streamingRoutes from './routes/streaming';
import vdoRoutes from './routes/vdo';
import steamRoutes from './routes/steam';
import tipsRoutes from './routes/tips';
import watchPartyRoutes from './routes/watchparty';
import chatRoutes from './routes/chat';
import ingestRoutes from './routes/ingest';
import recordingsRoutes from './routes/recordings';
import stageRoutes from './routes/stage';
import destinationsRoutes from './routes/destinations';
import whipRoutes from './routes/whip';
import alertsRoutes from './routes/alerts';
import auraRoutes from './routes/aura';
import goldenWallRoutes from './routes/goldenwall';
import subscriptionsRoutes from './routes/subscriptions';
import paywallRoutes from './routes/paywall';
import analyticsRoutes from './routes/analytics';
import videoPostsRoutes from './routes/videoposts';
import tiersRoutes from './routes/tiers';
import characterBibleRoutes from './routes/characterbible';
import scheduleRoutes from './routes/schedule';
import giftshopRoutes from './routes/giftshop';
import clipsRoutes from './routes/clips';
import streamKeyRoutes from './routes/streamkey';
import profileRoutes from './routes/profile';
import userSettingsRoutes from './routes/usersettings';
import aiBgRoutes from './routes/aibg';
import goalRoutes from './routes/goal';
import chatCommandsRoutes from './routes/chatcommands';
import qaRoutes from './routes/qa';
import pollsRoutes from './routes/polls';
import reelsRoutes from './routes/reels';
import raidsRoutes from './routes/raids';
import brandKitRoutes from './routes/brandkit';
import sessionsRoutes from './routes/sessions';
import workspacesRoutes from './routes/workspaces';
import turnRoutes from './routes/turn';

import { errorHandler } from './middleware/errorHandler';

const app = express();
const httpServer = createServer(app);

const allowedOrigins = [
  process.env.FRONTEND_URL || 'http://localhost:5173',
  'http://localhost:5173',
  'http://localhost:3000',
];

const io = new Server(httpServer, {
  cors: { origin: allowedOrigins, credentials: true },
});

const PORT = process.env.PORT || 3001;

// Rate limiting
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 500 });

// Middleware
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(limiter);
// Raw body for Stripe webhooks and WHIP/WHEP
app.use('/api/tips/webhook', express.raw({ type: 'application/json' }));
app.use('/api/whip', express.raw({ type: ['application/sdp', 'application/trickle-ice-sdpfrag'] }));
app.use('/api/whep', express.raw({ type: 'application/sdp' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, '../public')));
}
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Socket.io — a valid JWT identifies the socket; anonymous viewers may watch and chat but not run host actions.
io.use((socket, next) => {
  const token = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
  const secret = process.env.JWT_SECRET;
  if (typeof token === 'string' && token && secret) {
    try {
      const decoded = jwt.verify(token, secret) as { id?: string };
      if (decoded.id) socket.data.userId = decoded.id;
    } catch { /* expired or invalid token: continue as anonymous viewer */ }
  }
  next();
});

// Watch-party and audio rooms have no stored owner; the first signed-in user to act as host claims the room.
const roomHosts = new Map<string, string>();

async function canHost(userId: string | undefined, roomId: string | undefined): Promise<boolean> {
  if (!userId || !roomId) return false;
  if (roomId.startsWith('stream:')) {
    try {
      return await canManageStream(roomId.slice('stream:'.length), userId, 'moderate:chat');
    } catch (err) {
      console.error('[socket canHost]', err);
      return false;
    }
  }
  const host = roomHosts.get(roomId);
  if (!host) { roomHosts.set(roomId, userId); return true; }
  return host === userId;
}

io.on('connection', (socket) => {
  const authedUser = (): string | undefined => socket.data.userId as string | undefined;
  const uid0 = authedUser();
  if (uid0) socket.join(`user:${uid0}`);
  console.log('Client connected:', socket.id);

  const streamRoomsJoined = new Set<string>();

  // Join a room (watch party or chat room)
  socket.on('room:join', (roomId: string) => {
    socket.join(roomId);
    console.log(`${socket.id} joined room: ${roomId}`);
    if (roomId.startsWith('stream:')) {
      streamRoomsJoined.add(roomId);
      const count = io.sockets.adapter.rooms.get(roomId)?.size ?? 0;
      io.to(roomId).emit('viewer:join', { room: roomId });
      io.to(roomId).emit('viewer:count', { viewers: count });
      socket.emit('streaming:viewers', count);
    }
  });

  socket.on('room:leave', (roomId: string) => {
    socket.leave(roomId);
    if (roomId.startsWith('stream:')) {
      streamRoomsJoined.delete(roomId);
      const count = io.sockets.adapter.rooms.get(roomId)?.size ?? 0;
      io.to(roomId).emit('viewer:leave', { room: roomId });
      io.to(roomId).emit('viewer:count', { viewers: count });
    }
  });

  // Watch party events
  socket.on('party:sync', async (data: { roomCode?: string }) => {
    if (data.roomCode && await canHost(authedUser(), data.roomCode)) socket.to(data.roomCode).emit('party:sync', data);
  });

  // Chat events
  socket.on('chat:typing', (data) => {
    socket.to(data.roomId).emit('chat:typing', { userId: data.userId, name: data.name });
  });
  socket.on('chat:message', (data: { roomId?: string; room?: string; source?: string; username?: string; text?: string; ts?: number }) => {
    const target = data.roomId ?? data.room;
    if (target) socket.to(target).emit('chat:message', { ...data, room: target, roomId: target, ts: data.ts ?? Date.now() });
  });
  socket.on('party:reaction', (data: { roomId?: string; emoji?: string }) => {
    if (data.roomId) socket.to(data.roomId).emit('party:reaction', { emoji: data.emoji });
  });
  // Viewer requests stage time — broadcast to host's room
  socket.on('stage:request', (data: { roomId?: string; name?: string; topic?: string; requestId?: string }) => {
    if (data.roomId) socket.to(data.roomId).emit('stage:request', { name: data.name, topic: data.topic, requestId: data.requestId || socket.id });
  });
  // Drama twist voting
  socket.on('twist:launch', async (data: { roomId?: string; poll?: unknown }) => {
    if (data.roomId && await canHost(authedUser(), data.roomId)) socket.to(data.roomId).emit('twist:launch', { poll: data.poll });
  });
  socket.on('twist:close', async (data: { roomId?: string; winnerIndex?: number }) => {
    if (data.roomId && Number.isInteger(data.winnerIndex) && await canHost(authedUser(), data.roomId)) {
      socket.to(data.roomId).emit('twist:close', { winnerIndex: data.winnerIndex });
    }
  });
  socket.on('twist:vote', (data: { roomId?: string; optionIndex?: number }) => {
    if (data.roomId) socket.to(data.roomId).emit('twist:vote', { optionIndex: data.optionIndex });
  });
  // Watch party synchronized scrubbing
  socket.on('party:seek', async (data: { roomId?: string; time?: number }) => {
    if (data.roomId && await canHost(authedUser(), data.roomId)) socket.to(data.roomId).emit('party:seek', { time: data.time });
  });

  // Audio room relay events
  socket.on('audio:promote', async (data: { roomId?: string; name?: string }) => {
    if (data.roomId && await canHost(authedUser(), `audioroom:${data.roomId}`)) socket.to(`audioroom:${data.roomId}`).emit('audio:promote', data);
  });
  socket.on('audio:mute', async (data: { roomId?: string; speakerId?: number }) => {
    if (data.roomId && await canHost(authedUser(), `audioroom:${data.roomId}`)) socket.to(`audioroom:${data.roomId}`).emit('audio:mute', data);
  });
  socket.on('audio:react', (data: { roomId?: string; emoji?: string }) => {
    if (data.roomId) socket.to(`audioroom:${data.roomId}`).emit('audio:react', { emoji: data.emoji });
  });
  socket.on('audio:end', async (data: { roomId?: string }) => {
    if (data.roomId && await canHost(authedUser(), `audioroom:${data.roomId}`)) socket.to(`audioroom:${data.roomId}`).emit('audio:end', {});
  });

  // Q&A: viewer asks a question → relay to host room
  socket.on('qa:question', (data: { roomId?: string; displayName?: string; question?: string; id?: string }) => {
    if (data.roomId) socket.to(data.roomId).emit('qa:question', data);
  });

  // Polls: host launches → relay to all viewers; vote tallies → relay to host
  socket.on('poll:launch', async (data: { roomId?: string; pollId?: string; question?: string; options?: string[] }) => {
    if (data.roomId && await canHost(authedUser(), data.roomId)) socket.to(data.roomId).emit('poll:launch', data);
  });
  socket.on('poll:vote', (data: { roomId?: string; pollId?: string; counts?: number[] }) => {
    if (data.roomId) socket.to(data.roomId).emit('poll:results', data);
  });
  socket.on('poll:close', async (data: { roomId?: string; pollId?: string }) => {
    if (data.roomId && await canHost(authedUser(), data.roomId)) socket.to(data.roomId).emit('poll:close', data);
  });

  // Viewer counts are computed server-side on room join/leave; tips are broadcast only by the Stripe webhook.
  socket.on('stream:status', (data: { isStreaming?: boolean; platforms?: string[] }) => {
    const uid = authedUser();
    if (uid) socket.emit('stream:status', { ...data, userId: uid });
  });

  socket.on('raid:send', async (data: { toStreamKey?: string; fromStreamKey?: string; from?: string; viewerCount?: number; message?: string }) => {
    if (data.toStreamKey && await canHost(authedUser(), data.fromStreamKey ? `stream:${data.fromStreamKey}` : undefined)) socket.to(`stream:${data.toStreamKey}`).emit('raid:incoming', { from: data.from, viewerCount: data.viewerCount, message: data.message, ts: new Date() });
  });

  // ── Stage: Hand raise / lower / bring ──────────────────────────────
  socket.on('hand:raise', (data: { roomId?: string; name?: string; participantId?: string }) => {
    if (data.roomId) {
      socket.to(data.roomId).emit('hand:raise', {
        participantId: data.participantId || socket.id,
        name: data.name || 'Guest',
        socketId: socket.id,
        raisedAt: Date.now(),
      });
    }
  });
  socket.on('hand:lower', (data: { roomId?: string; participantId?: string }) => {
    if (data.roomId) {
      socket.to(data.roomId).emit('hand:lower', {
        participantId: data.participantId || socket.id,
        socketId: socket.id,
      });
    }
  });
  socket.on('stage:bring', async (data: { roomId?: string; participantId?: string; name?: string }) => {
    if (data.roomId && await canHost(authedUser(), data.roomId)) {
      socket.to(data.roomId).emit('stage:bring', {
        participantId: data.participantId,
        name: data.name,
        bringAt: Date.now(),
      });
    }
  });
  // Participant reports measured round-trip latency
  socket.on('stage:latency', (data: { roomId?: string; latencyMs?: number; name?: string }) => {
    if (data.roomId) {
      socket.to(data.roomId).emit('stage:latency', {
        socketId: socket.id,
        name: data.name,
        latencyMs: data.latencyMs,
      });
    }
  });
  // Simple ping/pong latency measurement
  socket.on('ping:latency', (ts: number) => {
    socket.emit('pong:latency', ts);
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
    const uid = authedUser();
    if (uid) {
      for (const [room, host] of roomHosts) if (host === uid) roomHosts.delete(room);
    }
    for (const roomId of streamRoomsJoined) {
      const count = io.sockets.adapter.rooms.get(roomId)?.size ?? 0;
      io.to(roomId).emit('viewer:leave', { room: roomId });
      io.to(roomId).emit('viewer:count', { viewers: count });
    }
    streamRoomsJoined.clear();
  });
});

app.set('io', io);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/videos', videoRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/notes', noteRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/podcast', podcastRoutes);
app.use('/api/streaming', streamingRoutes);
app.use('/api/vdo', vdoRoutes);
app.use('/api/steam', steamRoutes);
app.use('/api/tips', tipsRoutes);
app.use('/api/watchparty', watchPartyRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/ingest', ingestRoutes);
app.use('/api/recordings', recordingsRoutes);
app.use('/api/stage', stageRoutes);
app.use('/api/destinations', destinationsRoutes);
app.use('/api/whip', whipRoutes);
app.use('/api/alerts', alertsRoutes);
app.use('/api/aura', auraRoutes);
app.use('/api/golden-wall', goldenWallRoutes);
app.use('/api/subscriptions', subscriptionsRoutes);
app.use('/api/paywall', paywallRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/video-posts', videoPostsRoutes);
app.use('/api/tiers', tiersRoutes);
app.use('/api/character-bible', characterBibleRoutes);
app.use('/api/schedule', scheduleRoutes);
app.use('/api/gift-shop', giftshopRoutes);
app.use('/api/clips', clipsRoutes);
app.use('/api/stream-key', streamKeyRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/user-settings', userSettingsRoutes);
app.use('/api/ai/background', aiBgRoutes);
app.use('/api/goal', goalRoutes);
app.use('/api/chat-commands', chatCommandsRoutes);
app.use('/api/qa', qaRoutes);
app.use('/api/polls', pollsRoutes);
app.use('/api/reels', reelsRoutes);
app.use('/api/raids', raidsRoutes);
app.use('/api/brand-kit', brandKitRoutes);
app.use('/api/sessions', sessionsRoutes);
app.use('/api/workspaces', workspacesRoutes);
app.use('/api/turn', turnRoutes);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), version: '2.0.0' });
});

// MediaMTX thumbnail proxy — streams a JPEG snapshot of the named path
app.get('/api/mediamtx/thumb/:pathName', async (req, res) => {
  const apiUrl = process.env.MEDIAMTX_API_URL ?? 'http://localhost:9997';
  const target = `${apiUrl}/v3/paths/${encodeURIComponent(req.params.pathName)}/thumbnail`;
  try {
    const r = await fetch(target);
    if (!r.ok) { res.status(502).end(); return; }
    const buf = await r.arrayBuffer();
    res.set('Content-Type', r.headers.get('content-type') ?? 'image/jpeg');
    res.set('Cache-Control', 'no-store');
    res.send(Buffer.from(buf));
  } catch { res.status(502).end(); }
});

// Public discover feed — live & recently-live streams with guest channel counts
const discoverPool = new Pool({ connectionString: process.env.DATABASE_URL });
app.get('/api/discover', async (_req, res) => {
  try {
    const { rows } = await discoverPool.query(`
      SELECT
        ss.stream_key,
        ss.started_at,
        ss.ended_at,
        u.name AS username,
        (SELECT COUNT(*) FROM stage_participants sp
          WHERE sp.stream_key = ss.stream_key AND sp.status = 'on_stage') AS guest_count
      FROM stream_sessions ss
      LEFT JOIN "User" u ON u.id = ss.user_id
      WHERE ss.started_at > NOW() - INTERVAL '24 hours'
      ORDER BY ss.ended_at NULLS FIRST, ss.started_at DESC
      LIMIT 20
    `);
    res.json(rows.map((r: Record<string, unknown>) => ({
      stream_key: r.stream_key,
      started_at: r.started_at,
      live: r.ended_at === null,
      username: r.username ?? 'Unknown',
      guest_count: parseInt(String(r.guest_count), 10) || 0,
    })));
  } catch { res.json([]); }
});

// Restream worker file download
app.get('/api/restream-worker/download', (_req, res) => {
  const workerPath = path.join(__dirname, '../../workers/restream.ts');
  res.download(workerPath, 'restream-worker.ts', err => {
    if (err) res.status(404).json({ error: 'Worker file not found' });
  });
});

if (process.env.NODE_ENV === 'production') {
  app.get('*', (_req, res) => {
    res.sendFile(path.join(__dirname, '../public/index.html'));
  });
}

app.use(errorHandler);

httpServer.listen(PORT, () => {
  console.log(`🚀 T-Smooth Productions Server v2.0 on port ${PORT}`);
  console.log(`📊 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🔌 WebSocket + LiveKit + Stripe ready`);
});

export { io };
