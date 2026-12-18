# CLAUDE.md — SeeWhy LIVE / T-Smooth Productions

## Security constraints (NEVER violate)

- **90/10 split**: platform fee = `Math.floor(cents * 0.10)`. `Math.round()` and `Math.ceil()` are FORBIDDEN for fee math.
- **RTMP keys** for Guest Destinations are server-side only. Never expose them in API responses or client state.
- **VDO.Ninja is AGPL** — take ideas, never copy source code.
- **User email** `ljswanson72@gmail.com` — private, never send to external services without explicit approval.
- **VPS**: `2.24.194.112` / `seewhylive.online`
- **Branch restriction**: only push to `claude/` prefixed branches. Pushing to `main` returns 403.

## Architecture

### Frontend
- React 18 + TypeScript + Vite
- SeeWhy LIVE module lives in `client/src/components/seewhy/`
- Color tokens via `design.ts` → `C.xxx`
- No Tailwind inside the seewhy module — inline CSS-in-JS only
- Route `/embed/:streamKey` → `EmbedPlayer.tsx` (public, no auth)
- Route `/alerts/:streamKey` → `AlertOverlay.tsx` (public, OBS browser source)
- Auth via `localStorage.getItem('token')`, Bearer header

### Backend
- Node.js + Express at `server/src/index.ts`
- PostgreSQL via `pg` Pool, parameterized queries only
- Socket.io for real-time (stream status, chat, stage roster, ingest status)
- Server-Sent Events for OBS alert overlays (`/api/alerts/stream/:streamKey`)

### Key env vars required
```
DEST_ENCRYPT_KEY=        # AES-256-GCM for destination RTMP keys (openssl rand -hex 32)
MEDIAMTX_WEBHOOK_SECRET= # for ingest hook verification
MEDIAMTX_API_URL=        # control API, http://127.0.0.1:9997 (stats, key test)
MEDIAMTX_WEBRTC_URL=     # WHIP/WHEP server, http://127.0.0.1:8889
TURN_SECRET=             # coturn static-auth-secret; empty = STUN only
TURN_URLS=               # e.g. turn:seewhylive.online:3478?transport=udp,turns:seewhylive.online:5349?transport=tcp
DATABASE_URL=
JWT_SECRET=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
ANTHROPIC_API_KEY=       # for AURA AI co-host
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_S3_BUCKET=
```

## Database migrations (run on VPS in order)
```bash
psql $DATABASE_URL -f server/migrations/000_prisma_base.sql
psql $DATABASE_URL -f server/migrations/001_ingest_state.sql
psql $DATABASE_URL -f server/migrations/003_recordings_stage.sql
psql $DATABASE_URL -f server/migrations/004_destinations.sql
psql $DATABASE_URL -f server/migrations/005_tiers_subscriptions.sql
psql $DATABASE_URL -f server/migrations/006_golden_wall.sql
psql $DATABASE_URL -f server/migrations/007_video_posts.sql
psql $DATABASE_URL -f server/migrations/008_character_bible.sql
psql $DATABASE_URL -f server/migrations/009_schedule_gifts_clips.sql
psql $DATABASE_URL -f server/migrations/010_goal_chatcmds.sql
psql $DATABASE_URL -f server/migrations/011_qa.sql
psql $DATABASE_URL -f server/migrations/012_polls_reels.sql
psql $DATABASE_URL -f server/migrations/013_raids.sql
psql $DATABASE_URL -f server/migrations/014_brandkit_paywall.sql
psql $DATABASE_URL -f server/migrations/015_stream_sessions.sql
psql $DATABASE_URL -f server/migrations/016_workspaces.sql
psql $DATABASE_URL -f server/migrations/021_workspace_stream_keys.sql
psql $DATABASE_URL -f server/migrations/022_video_pipeline_stage.sql
psql $DATABASE_URL -f server/migrations/023_stage_hands_dest_workspace.sql
psql $DATABASE_URL -f server/migrations/024_text_user_ids.sql
psql $DATABASE_URL -f server/migrations/025_aura_settings.sql
psql $DATABASE_URL -f server/migrations/026_publish_secret.sql
psql $DATABASE_URL -f server/migrations/027_stage_media.sql
```
User IDs are Prisma cuid strings (`"User".id`), so every user reference column is TEXT. There is no `users` table.
`scripts/deploy.sh` runs every `server/migrations/0*.sql` on each deploy (all are safe to re-run) and stops before reloading if one fails. Prisma's tables come from `000_prisma_base.sql`; never run `prisma db push` against the real DB — it drops every table the SQL migrations own.

## Platform tiers

| Tier    | Price   | Max panels | Features                               |
|---------|---------|-----------|----------------------------------------|
| Free    | $0      | 1         | Solo stream only                        |
| Creator | $19/mo  | 3         | 3-panel, paywall, video posts           |
| Pro     | $49/mo  | 6         | 6-panel, AURA AI, audio rooms           |
| Studio  | $149/mo | 9         | 9-panel, white-label embed, analytics   |

Viewer subscription tiers per creator: Fan $5/mo, Supporter $10/mo, Ride or Die $20/mo.

A creator's plan only counts when `creator_tiers.stripe_sub_id` (billing) or `granted_by` (admin, `PATCH /api/tiers/:userId`, role `admin`) is set — use `EFFECTIVE_PLAN_SQL` from `routes/tiers.ts`. Users can't set their own plan, and new workspaces are always `free`.

## Payment rules
- Platform earns exactly 10%: `Math.floor(amountCents * 0.10)`
- Creator receives: `amountCents - platformFeeCents`
- Stripe Connect required before creator can receive money
- Direct payment links: PayPal, CashApp, Venmo, Zelle, Chime — no platform fee on these (external redirect only)
- Paywall unlocks stored in Redis: key `stream-access:${userId}:${streamId}`

## AURA AI co-host
- Anthropic Claude API, model `claude-sonnet-4-6` (or latest sonnet)
- Max 180 chars per response — broadcast commentary, not essays
- Cap 20 API calls/hour/stream, tracked in Redis: `aura:calls:${streamId}:${hour}`
- Pro and Studio tiers only
- Personalities: SASSY, HYPE, CALM, KIND (full system prompt per mode)
- Triggers: stream start, tip received, gift received, new viewer, stream end

## Real-time (Socket.io rooms)
- Room key: `stream:${streamId}`
- Events: `ingest:status`, `stage:roster`, `chat:message`, `chat:external`, `tip:received`, `gift:received`, `aura:message`, `stream:ended`, `viewer:count`
- All socket events validate JWT before processing — never trust unauthenticated socket events

## MediaMTX (RTMP/WHIP/WHEP)
- RTMP ingest: `rtmp://localhost:1935/live/<streamKey>?s=<publish_secret>` — the stream key is public (watch links); OBS uses the publish key `<key>?s=<secret>`, which MediaMTX checks via `POST /api/ingest/auth`. Never put `publish_secret` in public responses
- `deploy/mtx-hook.sh` runs on `live/<key>` ready/not-ready: calls the ingest webhook and republishes to `watch/<key>` with Opus audio (WebRTC can't play AAC)
- Viewers read `watch/<key>`; MediaMTX only allows reads from localhost, so playback must go through the WHEP proxy (paywall). Open UDP 8189 for WebRTC media
- WHIP publish: `POST /api/whip/:streamKey` (JWT auth, proxies to MediaMTX)
- WHEP playback: `POST /api/whip/whep/:streamKey` (public unless the creator's `paywall_rules.live` requires a tier; optional JWT)
- Webhook: `POST /api/ingest/hook` (verified by `x-mediamtx-secret`)

## Restream worker
- `server/workers/restream.ts` — standalone Node.js, `pm2 start "npx ts-node server/workers/restream.ts" --name restream-worker`
- Polls `destinations` table every 10s
- FFmpeg: `ffmpeg -re -i rtmp://localhost:1935/live/<key> -c:v copy -c:a aac -b:a 128k -f flv <dest>`
- RTMP keys decrypted via AES-256-GCM before passing to FFmpeg

## Recording chunks
- DB tables: `recording_sessions` + `recording_chunks`
- 5-min chunks to S3; crash-safe (chunk-level granularity)
- Retention: 30 days default; countdown badge < 7 days amber, < 1 day crimson
- Clip trim: in/out handles stored in DB, applied at export time

## Multi-panel stage (guests)
- Guests open `/stage/:streamKey` (login + 21+ gate), test camera (falls back to audio-only, then watch-only) and join the green room per device (`device_id`, so a phone can be a second angle)
- Host promotes from PanelPage (`StageHostControls`); server enforces `panel_limit - 1` guest slots (host is one panel; Free = solo) and assigns `slot`
- On-stage guests WHIP-publish to MediaMTX `stage/<key>/<participantId>`; `mtx-hook.sh stage-ready/stage-notready` keeps `publishing` in sync (a dropped guest clears in ~15s), and the stage is cleared 2 min after the host's stream ends via `POST /api/whip/stage/:participantId`; every screen WHEP-reads each panel via `POST /api/whip/whep-stage/:participantId` (same paywall as the main stream)
- Shared room state: `GET /api/stage/roster` (public fields only) + `stage:roster` socket event; spotlight in `stage_rooms.focus_id`; dismiss kicks the publisher at MediaMTX
- Client: `stage/StageGrid.tsx` (layout engine), `StageView.tsx` (host + guest panels), `useStageRoom.ts` (roster, WHEP, real speaking detection)
- Restream/YouTube output carries only the host's OBS feed; compositing guests into it needs a compositor (e.g. LiveKit Egress) later
- ICE: `GET /api/turn/ice` returns STUN + short-lived coturn credentials; MediaMTX also accepts ICE over TCP 8189

## Panel grid layouts (Bigo-style expandable)
- 1 panel: full width
- 2 panels: side by side
- 3 panels: 2 top + 1 bottom centered
- 4-6 panels: CSS grid auto-fill
- 7-9 panels: 3×3 grid
- Click tile to expand/focus (spotlight mode)
- Host tile always gold-bordered

## Share to social
- Share sheet: Instagram, Facebook, TikTok, Snapchat, X/Twitter, YouTube, WhatsApp, copy link
- Share URL: `https://seewhylive.online/watch/:streamKey`
- OG meta tags on stream pages for social preview cards

## Golden Wall
- Real-time public display of tips/gifts in stream view
- Animated card entry (`goldWall` scale keyframe)
- Stored in `golden_wall_entries` table: userId, streamId, amountCents, message, createdAt
- Socket event: `golden_wall:entry`

## OBS integration
- Alert overlay: `https://seewhylive.online/alerts/<streamKey>` (transparent background)
- Browser source CSS: `body { background: transparent !important; }`
- SSE endpoint: `GET /api/alerts/stream/:streamKey`
- Alert types: tip, follow, sub, raid

## Embeddable player
- Route: `/embed/:streamKey`
- iframe + postMessage API: `PLAY`, `PAUSE`, `CHAT`, `VIEWER_COUNT`
- Signed audience token for Studio tier creators

## Audio rooms (Clubhouse-style)
- WebRTC data channels via TURN server
- Host starts room → receives WebRTC offer
- Speakers: manage via Socket.io signaling
- Listeners: receive mixed audio stream
- Speaker controls: mute, unmute, invite, remove

## Known gaps / waiting on user
- Supabase service-role key
- LiveKit key + secret + URL (for SFU)
- Stripe live keys (using test keys currently)
- S3 bucket name + region
- Real S3 upload wiring for recording chunks (DB schema exists, upload logic pending)
- YouTube/Twitch webhook relay for unified chat (endpoint exists, platform API keys needed)
- MediaMTX configured on VPS for WHIP/WHEP (`:8889`)

## Code style
- No comments unless WHY is non-obvious
- No `Math.round()` or `Math.ceil()` for money
- No `any` types in TypeScript
- Parameterized queries only (no raw SQL with user input)
- SeeWhy module: inline CSS-in-JS, no Tailwind, use `C.xxx` color tokens
