import React, { useState, useEffect, useRef, useCallback, CSSProperties } from 'react';
import { C, DASHBOARD_CSS } from './design';
import { WorkspaceProvider, useWorkspace, Workspace, workspaceApi } from '../../context/WorkspaceContext';
import { socketService } from '../../services/socket';
import { connectWhep } from '../../services/whep';
import { streamLinks } from '../../services/streamKey';

// ── Helpers ─────────────────────────────────────────────

const s = (obj: CSSProperties): CSSProperties => obj;

// ── Mobile hooks ─────────────────────────────────────────

function useWindowWidth() {
  const [w, setW] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1200));
  useEffect(() => {
    const h = () => setW(window.innerWidth);
    window.addEventListener('resize', h, { passive: true });
    return () => window.removeEventListener('resize', h);
  }, []);
  return w;
}

function useSwipeNav(pageIds: string[], currentId: string, setPage: (p: string) => void) {
  const tx = useRef(0);
  const ty = useRef(0);
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    tx.current = e.touches[0].clientX;
    ty.current = e.touches[0].clientY;
  }, []);
  const onTouchEnd = useCallback((e: React.TouchEvent) => {
    const dx = e.changedTouches[0].clientX - tx.current;
    const dy = Math.abs(e.changedTouches[0].clientY - ty.current);
    if (Math.abs(dx) < 52 || dy > 44) return;
    const idx = pageIds.indexOf(currentId);
    if (dx < 0 && idx < pageIds.length - 1) setPage(pageIds[idx + 1]);
    else if (dx > 0 && idx > 0) setPage(pageIds[idx - 1]);
  }, [pageIds, currentId, setPage]);
  return { onTouchStart, onTouchEnd };
}

function useGlobalKeydown(key: string, handler: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== key.toLowerCase()) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (document.activeElement as HTMLElement)?.tagName ?? '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      handler();
    };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [key, handler]);
}

function buildIcs(events: { title: string; start: Date; durationMin: number; description?: string }[]): string {
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2)}@seewhylive.online`;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0',
    'PRODID:-//SeeWhy LIVE//Schedule//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...events.flatMap(ev => {
      const end = new Date(ev.start.getTime() + ev.durationMin * 60_000);
      return [
        'BEGIN:VEVENT', `UID:${uid()}`, `DTSTAMP:${fmt(new Date())}`,
        `DTSTART:${fmt(ev.start)}`, `DTEND:${fmt(end)}`,
        `SUMMARY:${ev.title.replace(/[,;\\]/g, '\\$&')}`,
        ...(ev.description ? [`DESCRIPTION:${ev.description.replace(/\n/g, '\\n')}`] : []),
        'END:VEVENT',
      ];
    }),
    'END:VCALENDAR',
  ].join('\r\n');
}

function downloadIcs(content: string, filename = 'schedule.ics') {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click();
  document.body.removeChild(a); URL.revokeObjectURL(url);
}

function initials(name: string) {
  return name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
}

function planColor(plan: string) {
  if (plan === 'studio') return C.violet;
  if (plan === 'pro') return C.sky;
  if (plan === 'creator') return C.gold;
  return C.dim;
}

// ── Workspace Switcher dropdown ──────────────────────────

function WsSwitcher({ setPage }: { page?: string; setPage: (p: string) => void }) {
  const { workspace, myWorkspaces, switchTo } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating2, setCreating2] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  async function createWs() {
    if (!newName.trim()) return;
    setCreating2(true);
    await workspaceApi('/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name: newName.trim(), plan: 'free' }),
    });
    setCreating(false);
    setNewName('');
    setCreating2(false);
    window.location.reload();
  }

  if (!workspace) return null;

  return (
    <div ref={ref} style={s({ position: 'relative', margin: '0 10px 12px' })}>
      <button
        onClick={() => setOpen(o => !o)}
        style={s({
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          background: C.bg3,
          border: `1px solid ${open ? C.goldDim : C.borderHi}`,
          borderRadius: 8,
          padding: '8px 10px',
          cursor: 'pointer',
          color: C.snow,
        })}
      >
        <WsAvatar ws={workspace} size={28} />
        <div style={s({ flex: 1, textAlign: 'left', minWidth: 0 })}>
          <div style={s({ fontSize: 12, fontWeight: 600, color: C.snow, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' })}>{workspace.name}</div>
          <div style={s({ fontSize: 10, fontFamily: 'IBM Plex Mono,monospace', color: planColor(workspace.plan), textTransform: 'uppercase', letterSpacing: '0.06em' })}>{workspace.plan}</div>
        </div>
        <span style={s({ color: C.dim, fontSize: 10 })}>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div style={s({
          position: 'absolute',
          top: 'calc(100% + 4px)',
          left: 0,
          right: 0,
          background: C.bg2,
          border: `1px solid ${C.borderHi}`,
          borderRadius: 8,
          zIndex: 100,
          overflow: 'hidden',
        })}>
          {myWorkspaces.map(w => (
            <button
              key={w.id}
              onClick={() => { switchTo(w.slug); setOpen(false); setPage('overview'); window.history.pushState({}, '', `/dashboard/${w.slug}/overview`); }}
              style={s({
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 12px',
                background: w.id === workspace.id ? C.goldSoft : 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: C.snow,
                borderBottom: `1px solid ${C.border}`,
              })}
            >
              <WsAvatar ws={w} size={22} />
              <div style={s({ textAlign: 'left', flex: 1, minWidth: 0 })}>
                <div style={s({ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' })}>{w.name}</div>
              </div>
              {w.id === workspace.id && <span style={{ color: C.gold, fontSize: 12 }}>✓</span>}
            </button>
          ))}

          {creating ? (
            <div style={s({ padding: '10px 12px', display: 'flex', gap: 6 })}>
              <input
                autoFocus
                value={newName}
                onChange={e => setNewName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && createWs()}
                placeholder="Workspace name"
                style={s({ flex: 1, background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 5, padding: '5px 8px', color: C.snow, fontSize: 12 })}
              />
              <button
                onClick={createWs}
                disabled={creating2}
                style={s({ background: C.gold, color: C.bg0, border: 'none', borderRadius: 5, padding: '5px 10px', fontSize: 11, cursor: 'pointer', fontWeight: 600 })}
              >
                {creating2 ? '...' : 'Create'}
              </button>
            </div>
          ) : (
            <button
              onClick={() => setCreating(true)}
              style={s({ width: '100%', padding: '10px 12px', background: 'transparent', border: 'none', cursor: 'pointer', color: C.dim, fontSize: 12, textAlign: 'left', display: 'flex', alignItems: 'center', gap: 6 })}
            >
              <span>＋</span> New workspace
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function WsAvatar({ ws, size }: { ws: Workspace; size: number }) {
  return (
    <div style={s({
      width: size,
      height: size,
      borderRadius: 6,
      background: ws.brand_colors?.primary ?? C.goldSoft,
      border: `1px solid ${ws.brand_colors?.primary ? 'transparent' : C.goldDim}`,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontFamily: 'Bebas Neue,sans-serif',
      fontSize: size * 0.5,
      color: ws.brand_colors?.text ?? C.gold,
      flexShrink: 0,
    })}>
      {ws.avatar_url ? <img src={ws.avatar_url} style={{ width: '100%', height: '100%', borderRadius: 5, objectFit: 'cover' }} /> : initials(ws.name)}
    </div>
  );
}

// ── Nav items config ─────────────────────────────────────

const NAV_ITEMS = [
  { id: 'overview',     icon: '◈', label: 'Overview',      action: 'view:analytics' },
  { id: 'live',         icon: '⬡', label: 'Live Control',  action: 'moderate:chat' },
  { id: 'content',      icon: '▤', label: 'Content & VODs', action: 'manage:content' },
  { id: 'analytics',    icon: '◎', label: 'Analytics',     action: 'view:analytics' },
  { id: 'monetization', icon: '⟡', label: 'Monetization',  action: 'manage:billing' },
  { id: 'team',         icon: '⊹', label: 'Team',          action: 'invite:members' },
  { id: 'settings',     icon: '◇', label: 'Settings',      action: 'manage:workspace' },
];

// ── Left Rail ────────────────────────────────────────────

function LeftRail({ page, setPage, live }: { page: string; setPage: (p: string) => void; live: boolean }) {
  const { can, workspace } = useWorkspace();
  const user = JSON.parse(localStorage.getItem('user') ?? '{}');

  return (
    <div className="sw-left-rail" style={s({
      width: 220,
      flexShrink: 0,
      background: `linear-gradient(180deg, ${C.bg1} 0%, ${C.bg0} 100%)`,
      borderRight: `1px solid ${C.border}`,
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      overflow: 'hidden',
    })}>
      {/* Logo */}
      <div style={s({ padding: '14px 14px 8px', borderBottom: `1px solid ${C.border}` })}>
        <div style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 18, letterSpacing: '0.08em', color: C.gold })}>
          SEEWHY <span style={{ color: C.dim, fontSize: 13, fontFamily: 'IBM Plex Mono,monospace', letterSpacing: 0 }}>LIVE</span>
        </div>
      </div>

      {/* Workspace Switcher */}
      <div style={{ padding: '10px 0 0' }}>
        <WsSwitcher page={page} setPage={setPage} />
      </div>

      {/* Nav links */}
      <nav style={s({ flex: 1, overflowY: 'auto', padding: '4px 0' })}>
        <NavLabel>Main</NavLabel>
        {NAV_ITEMS.slice(0, 4).map(item => (
          <NavItem key={item.id} item={item} active={page === item.id} allowed={can(item.action)} onClick={() => setPage(item.id)} live={live} />
        ))}
        <NavLabel>Manage</NavLabel>
        {NAV_ITEMS.slice(4).map(item => (
          <NavItem key={item.id} item={item} active={page === item.id} allowed={can(item.action)} onClick={() => setPage(item.id)} live={live} />
        ))}
      </nav>

      {/* User footer */}
      <div style={s({ padding: '10px 12px', borderTop: `1px solid ${C.border}` })}>
        <div style={s({ display: 'flex', alignItems: 'center', gap: 8 })}>
          <div style={s({
            width: 30, height: 30, borderRadius: '50%',
            background: C.goldSoft, border: `1px solid ${C.goldDim}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontFamily: 'Bebas Neue,sans-serif', fontSize: 14, color: C.gold, flexShrink: 0,
          })}>
            {initials(user.name ?? user.email ?? 'U')}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={s({ fontSize: 12, color: C.ghost, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' })}>{user.name ?? user.email}</div>
            {workspace && <RoleBadge role={workspace.role} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function NavLabel({ children }: { children: React.ReactNode }) {
  return <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.12em', textTransform: 'uppercase', color: C.muted, padding: '10px 14px 4px' })}>{children}</div>;
}

function NavItem({ item, active, allowed, onClick, live }: { item: typeof NAV_ITEMS[0]; active: boolean; allowed: boolean; onClick: () => void; live?: boolean }) {
  return (
    <button
      onClick={allowed ? onClick : undefined}
      className={`sw-nav${active ? ' sw-nav-active' : ''}`}
      style={s({
        width: '100%',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 9,
        padding: '8px 14px',
        background: 'transparent',
        border: 'none',
        cursor: allowed ? 'pointer' : 'default',
        color: active ? C.gold : allowed ? C.ghost : C.muted,
        fontSize: 13,
        opacity: allowed ? 1 : 0.4,
        borderLeft: active ? `3px solid ${C.gold}` : '3px solid transparent',
        boxShadow: active ? `inset 24px 0 20px -16px rgba(212,175,55,0.08)` : 'none',
        transition: 'background 0.12s, color 0.12s, box-shadow 0.12s',
        textAlign: 'left',
      })}
    >
      <span style={{ fontSize: 13, width: 16, textAlign: 'center', flexShrink: 0 }}>{item.icon}</span>
      {item.label}
      {item.id === 'live' && (
        <span style={s({ width: 6, height: 6, borderRadius: '50%', marginLeft: 'auto', flexShrink: 0, background: live ? C.crimson : C.muted, animation: live ? 'blink 1.4s ease-in-out infinite' : 'none' })} />
      )}
      {!allowed && item.id !== 'live' && <span style={s({ marginLeft: 'auto', fontSize: 9, fontFamily: 'IBM Plex Mono,monospace', color: C.muted })}>locked</span>}
    </button>
  );
}

function RoleBadge({ role }: { role: string }) {
  const colors: Record<string, { bg: string; text: string; border: string }> = {
    owner:     { bg: 'rgba(212,175,55,0.12)', text: C.gold,    border: C.goldDim },
    admin:     { bg: 'rgba(139,92,246,0.12)', text: C.violet,  border: 'rgba(139,92,246,0.3)' },
    editor:    { bg: 'rgba(56,196,245,0.1)',  text: C.sky,     border: 'rgba(56,196,245,0.25)' },
    moderator: { bg: 'rgba(14,207,124,0.1)',  text: C.emerald, border: 'rgba(14,207,124,0.25)' },
    viewer:    { bg: 'rgba(122,114,144,0.15)',text: C.dim,     border: C.borderHi },
  };
  const c = colors[role] ?? colors.viewer;
  return (
    <span style={s({
      display: 'inline-block',
      fontFamily: 'IBM Plex Mono,monospace',
      fontSize: 9,
      letterSpacing: '0.08em',
      textTransform: 'uppercase',
      padding: '1px 6px',
      borderRadius: 3,
      background: c.bg,
      color: c.text,
      border: `1px solid ${c.border}`,
    })}>{role}</span>
  );
}

// ── Top Header ───────────────────────────────────────────

function TopHeader({ page, setPage, liveStatus }: { page: string; setPage: (p: string) => void; liveStatus: { live: boolean } }) {
  const { workspace } = useWorkspace();
  const live = liveStatus.live;

  return (
    <div style={s({
      background: `rgba(15,13,20,0.92)`,
      backdropFilter: 'blur(12px)',
      WebkitBackdropFilter: 'blur(12px)',
      borderBottom: `1px solid ${C.border}`,
      padding: '0 16px',
      display: 'flex',
      alignItems: 'center',
      gap: 12,
      height: 48,
      flexShrink: 0,
      position: 'sticky',
      top: 0,
      zIndex: 10,
    })}>
      {/* Page breadcrumb */}
      <div className="sw-top-breadcrumb" style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 11, color: C.dim })}>
        {workspace?.slug} <span style={{ color: C.muted }}>/ {page}</span>
      </div>

      {/* Live / Offline badge */}
      <div style={s({
        display: 'flex', alignItems: 'center', gap: 5,
        fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, fontWeight: 600,
        color: live ? C.crimson : C.dim,
        background: live ? 'rgba(240,62,62,0.1)' : 'rgba(122,114,144,0.1)',
        border: `1px solid ${live ? 'rgba(240,62,62,0.3)' : C.border}`,
        padding: '3px 9px', borderRadius: 4,
      })}>
        {live && <LiveDot />}
        {live ? 'LIVE' : 'OFFLINE'}
      </div>

      <div className="sw-top-header-actions" style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
        <HeaderAction onClick={() => setPage('live')} label="Live Control" />
        <HeaderAction onClick={() => setPage('team')} label="Team" />
        <NotifBell />
      </div>
    </div>
  );
}

function LiveDot() {
  return (
    <div style={s({
      width: 7, height: 7, borderRadius: '50%', background: C.crimson,
      animation: 'blink 1.4s ease-in-out infinite',
    })} />
  );
}

function HeaderAction({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      style={s({
        fontFamily: 'IBM Plex Mono,monospace', fontSize: 11,
        padding: '4px 10px', borderRadius: 5,
        border: `1px solid ${C.border}`, background: C.bg2,
        color: C.ghost, cursor: 'pointer',
      })}
    >
      {label}
    </button>
  );
}

function NotifBell() {
  return (
    <button style={s({ background: 'none', border: 'none', color: C.dim, cursor: 'pointer', fontSize: 16, padding: '2px 4px' })}>
      🔔
    </button>
  );
}

// ── Pages ────────────────────────────────────────────────

type OverviewData = {
  analytics: { revenue: { gross_cents: number; creator_cents: number }; streams: { total: number }; content: { post_count: number; total_views: number } } | null;
  liveStatus: { live: boolean; stream_key: string | null } | null;
  audit: { action: string; user_name: string; created_at: string }[];
  posts: { pipeline_stage: string; view_count: number; title: string }[];
};

type UpcomingRoom = { id: string; title: string; scheduled_at: string; guest_count?: number };
type FanoutStats = { total: number; live: number; reach: number };

function formatStartingIn(scheduledAt: string): { label: string; pulsing: boolean } {
  const ms = new Date(scheduledAt).getTime() - Date.now();
  if (ms <= 0) return { label: 'Starting now', pulsing: true };
  const mins = Math.floor(ms / 60_000);
  const hours = Math.floor(mins / 60);
  if (mins < 60) return { label: `Starting in ${mins}m`, pulsing: true };
  if (hours < 24) return { label: `Starting in ${hours}h ${mins % 60}m`, pulsing: false };
  return { label: `In ${Math.floor(hours / 24)}d`, pulsing: false };
}

type ActivityEvent = {
  id: string;
  entry_type: 'tip' | 'gift';
  amount_cents: number;
  message?: string;
  tier: string;
  user_name?: string;
  created_at: string;
};

type DiscoverStream = {
  stream_key: string;
  started_at: string;
  live: boolean;
  username: string;
  guest_count: number;
};

function timeAgo(iso: string): string {
  const secs = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  return `${Math.floor(secs / 86400)}d ago`;
}

type StreamGoal = { id: string; title: string; target_cents: number; raised_cents: number; active: boolean };
type ChatCommand = { id: string; trigger: string; response: string };
type ViewerQuestion = { id: string; display_name: string; question: string; answered: boolean; pinned: boolean; created_at: string };
type StreamPoll = {
  id: string; question: string; options: string[]; closed: boolean; created_at: string;
  votes: { option_idx: number; cnt: string }[] | null;
};
type Raid = { id: string; from_stream_key?: string; to_stream_key?: string; viewer_count: number; message?: string; sent_at: string };

function OverviewPage() {
  const { workspace } = useWorkspace();
  const [data, setData] = useState<OverviewData>({ analytics: null, liveStatus: null, audit: [], posts: [] });
  const [upcomingRooms, setUpcomingRooms] = useState<UpcomingRoom[]>([]);
  const [fanout, setFanout] = useState<FanoutStats | null>(null);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [discover, setDiscover] = useState<DiscoverStream[]>([]);

  useEffect(() => {
    if (!workspace) return;
    const id = workspace.id;
    // Fetch discover feed separately (public endpoint, no workspace prefix)
    fetch('/api/discover').then(r => r.json()).then(d => {
      if (Array.isArray(d)) setDiscover(d);
    }).catch(() => null);

    Promise.allSettled([
      workspaceApi(`/workspaces/${id}/analytics/summary`),
      workspaceApi(`/workspaces/${id}/live-status`),
      workspaceApi(`/workspaces/${id}/audit`),
      workspaceApi(`/workspaces/${id}/videoposts`),
      workspaceApi(`/workspaces/${id}/rooms?upcoming=true&limit=3`),
      workspaceApi(`/workspaces/${id}/destinations`),
      workspaceApi(`/workspaces/${id}/activity?limit=12`),
    ]).then(([ana, live, aud, posts, rooms, dests, act]) => {
      setData({
        analytics: ana.status === 'fulfilled' && ana.value?.revenue ? ana.value : null,
        liveStatus: live.status === 'fulfilled' ? live.value : null,
        audit: aud.status === 'fulfilled' && Array.isArray(aud.value) ? aud.value.slice(0, 8) : [],
        posts: posts.status === 'fulfilled' && Array.isArray(posts.value) ? posts.value : [],
      });
      if (rooms.status === 'fulfilled' && Array.isArray(rooms.value)) {
        setUpcomingRooms(rooms.value);
      }
      if (dests.status === 'fulfilled' && Array.isArray(dests.value)) {
        const ds = dests.value as Destination[];
        const liveDests = ds.filter(d => d.enabled);
        setFanout({
          total: ds.length,
          live: liveDests.length,
          reach: liveDests.reduce((sum, d) => sum + (d.reach || 0), 0),
        });
      }
      if (act.status === 'fulfilled' && Array.isArray(act.value)) {
        setActivity(act.value);
      }
    });
  }, [workspace?.id]);

  const { analytics, liveStatus, audit, posts } = data;

  // Build "Today's Plan" action items
  const plan: { icon: string; text: string; done: boolean; color?: string }[] = [];
  if (liveStatus?.live) {
    plan.push({ icon: '🔴', text: 'You\'re live right now!', done: true, color: C.crimson });
  } else {
    plan.push({ icon: '📡', text: 'Go live — open Stream Key in Settings and connect OBS', done: false });
  }
  const reviewCount = posts.filter(p => p.pipeline_stage === 'draft').length;
  if (reviewCount > 0) {
    plan.push({ icon: '✏️', text: `${reviewCount} piece${reviewCount > 1 ? 's' : ''} in Draft — move to Review when ready`, done: false, color: C.amber });
  }
  const topPost = posts.length > 0 ? [...posts].sort((a, b) => b.view_count - a.view_count)[0] : null;
  if (topPost) {
    plan.push({ icon: '🏆', text: `Top content: "${topPost.title || 'Untitled'}" (${topPost.view_count.toLocaleString()} views)`, done: true, color: C.gold });
  }
  if (!analytics || analytics.revenue.gross_cents === 0) {
    plan.push({ icon: '💳', text: 'Set up Stripe Connect to receive paywall & tip revenue', done: false });
  } else {
    plan.push({ icon: '💰', text: `Earned $${(analytics.revenue.creator_cents / 100).toFixed(2)} this month`, done: true, color: C.emerald });
  }
  if (plan.length < 4) {
    plan.push({ icon: '✍️', text: 'Use the Script Writer to plan your next stream', done: false });
  }

  return (
    <div style={s({ padding: 24, overflowY: 'auto', height: '100%' })}>
      <PageTitle>Overview</PageTitle>

      {/* Stats row */}
      <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 12, marginBottom: 28 })}>
        <StatCard label="Plan" value={workspace?.plan?.toUpperCase() ?? '—'} color={planColor(workspace?.plan ?? '')} />
        <StatCard label="Total Streams" value={analytics ? String(analytics.streams.total) : '—'} />
        <StatCard label="Total Views" value={analytics ? analytics.content.total_views.toLocaleString() : '—'} color={C.sky} />
        <StatCard label="Creator Revenue" value={analytics ? `$${(analytics.revenue.creator_cents / 100).toFixed(2)}` : '$—'} color={C.emerald} />
        <StatCard label="Video Posts" value={analytics ? String(analytics.content.post_count) : '—'} />
        {liveStatus && <StatCard label="Stream Status" value={liveStatus.live ? '🔴 LIVE' : '⚫ Offline'} color={liveStatus.live ? C.crimson : C.dim} />}
      </div>

      {/* Fanout summary strip */}
      {fanout && fanout.total > 0 && (
        <div style={s({ display: 'flex', gap: 8, marginBottom: 24, flexWrap: 'wrap' })}>
          {[
            { label: 'Destinations', value: String(fanout.total), color: C.dim },
            { label: 'Live Now', value: String(fanout.live), color: fanout.live > 0 ? C.crimson : C.muted },
            { label: 'Combined Reach', value: fanout.reach > 0 ? fanout.reach.toLocaleString() : '—', color: fanout.reach > 0 ? C.sky : C.muted },
          ].map(stat => (
            <div key={stat.label} style={s({ flex: 1, minWidth: 100, background: C.bg2, border: `1px solid ${C.border}`, borderTop: `2px solid ${stat.color}`, borderRadius: 8, padding: '8px 12px' })}>
              <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.dim, marginBottom: 4 })}>{stat.label}</div>
              <div style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 22, color: stat.color, lineHeight: 1 })}>{stat.value}</div>
            </div>
          ))}
        </div>
      )}

      {/* Upcoming rooms strip */}
      {upcomingRooms.length > 0 && (
        <>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
            <span style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.dim }}>Upcoming Rooms</span>
            <button
              onClick={() => {
                const ics = buildIcs(upcomingRooms.map(r => ({
                  title: r.title || 'Live Room',
                  start: new Date(r.scheduled_at),
                  durationMin: 60,
                  description: `seewhylive.online/watch/${r.id}`,
                })));
                downloadIcs(ics, 'upcoming-rooms.ics');
              }}
              style={{ marginLeft: 'auto', fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, padding: '3px 10px', borderRadius: 4, border: `1px solid ${C.borderHi}`, background: 'transparent', color: C.dim, cursor: 'pointer' }}
            >📅 Export .ics</button>
          </div>
          <div style={s({ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 24 })}>
            {upcomingRooms.map(room => {
              const { label, pulsing } = formatStartingIn(room.scheduled_at);
              return (
                <div key={room.id} style={s({ display: 'flex', alignItems: 'center', gap: 10, background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, padding: '10px 14px' })}>
                  <span style={{ fontSize: 13 }}>📅</span>
                  <span style={s({ fontSize: 13, color: C.snow, flex: 1 })}>{room.title || 'Untitled Room'}</span>
                  {room.guest_count != null && room.guest_count > 0 && (
                    <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.sky })}>{room.guest_count} guests</span>
                  )}
                  <span style={{
                    fontFamily: 'IBM Plex Mono,monospace', fontSize: 9,
                    padding: '2px 7px', borderRadius: 10,
                    background: pulsing ? `${C.crimson}20` : `${C.sky}18`,
                    color: pulsing ? C.crimson : C.sky,
                    border: `1px solid ${pulsing ? C.crimson : C.sky}44`,
                    animation: pulsing ? 'blink 1.4s ease-in-out infinite' : 'none',
                  }}>{label}</span>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Today's Plan */}
      <SectionTitle>Today's Plan</SectionTitle>
      <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden', marginBottom: 28 })}>
        {plan.map((item, i) => (
          <div key={i} style={s({ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '11px 16px', borderBottom: i < plan.length - 1 ? `1px solid ${C.border}` : 'none' })}>
            <span style={{ fontSize: 14, marginTop: 1 }}>{item.icon}</span>
            <span style={s({ fontSize: 13, color: item.done ? (item.color ?? C.ghost) : C.snow, flex: 1, lineHeight: 1.4, textDecoration: item.done ? 'none' : 'none' })}>
              {item.text}
            </span>
            <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: item.done ? C.emerald : C.muted, whiteSpace: 'nowrap', marginTop: 3 })}>{item.done ? '✓ done' : '→ action'}</span>
          </div>
        ))}
      </div>

      {/* Pipeline snapshot */}
      {posts.length > 0 && (
        <>
          <SectionTitle>Content Pipeline</SectionTitle>
          <div style={s({ display: 'flex', gap: 8, marginBottom: 28 })}>
            {PIPELINE_STAGES.map(st => {
              const count = posts.filter(p => (p.pipeline_stage || 'draft') === st.id).length;
              return (
                <div key={st.id} style={s({ flex: 1, background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, padding: '10px 14px', textAlign: 'center' })}>
                  <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 20, fontWeight: 700, color: st.color })}>{count}</div>
                  <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted, marginTop: 4 })}>{st.label}</div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Stream Event Feed (tips / gifts) */}
      {activity.length > 0 && (
        <>
          <div style={s({ display: 'flex', alignItems: 'center', marginBottom: 8 })}>
            <SectionTitle>Event Feed</SectionTitle>
            <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.muted, marginLeft: 8 })}>tips · gifts · subs</span>
          </div>
          <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden', marginBottom: 28 })}>
            {activity.map((ev, i) => {
              const isTip = ev.entry_type === 'tip';
              const icon = isTip ? '💰' : '🎁';
              const color = isTip ? C.gold : C.violet;
              return (
                <div key={ev.id} style={s({ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', borderBottom: i < activity.length - 1 ? `1px solid ${C.border}` : 'none' })}>
                  <span style={{ fontSize: 14, lineHeight: 1 }}>{icon}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <span style={s({ fontSize: 12, color: C.snow, fontWeight: 500 })}>
                      {ev.user_name ?? 'Anonymous'}{' '}
                      <span style={{ color }}>
                        {isTip ? `tipped $${(ev.amount_cents / 100).toFixed(2)}` : `sent a gift ($${(ev.amount_cents / 100).toFixed(2)})`}
                      </span>
                    </span>
                    {ev.message && (
                      <div style={s({ fontSize: 11, color: C.dim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1 })}>"{ev.message}"</div>
                    )}
                  </div>
                  <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.muted, whiteSpace: 'nowrap', flexShrink: 0 })}>{timeAgo(ev.created_at)}</span>
                  <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color, background: `${color}18`, padding: '1px 5px', borderRadius: 10, flexShrink: 0 })}>{ev.tier}</span>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Recent activity */}
      <SectionTitle>Recent Activity</SectionTitle>
      {audit.length === 0 ? (
        <EmptyState icon="📋" text="No activity yet" />
      ) : (
        <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden', marginBottom: 28 })}>
          {audit.map((row, i) => (
            <div key={i} style={s({ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderBottom: i < audit.length - 1 ? `1px solid ${C.border}` : 'none' })}>
              <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 11, color: C.sky, flex: 1 })}>{row.action}</div>
              <div style={s({ fontSize: 11, color: C.dim })}>{row.user_name}</div>
              <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.muted })}>
                {new Date(row.created_at).toLocaleString()}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Discover — live streams on the platform */}
      {discover.length > 0 && (
        <>
          <SectionTitle>Discover</SectionTitle>
          <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10, marginBottom: 28 })}>
            {discover.map(stream => (
              <a
                key={stream.stream_key}
                href={`/watch/${stream.stream_key}`}
                target="_blank"
                rel="noopener noreferrer"
                style={s({
                  display: 'block', textDecoration: 'none',
                  background: stream.live ? `${C.crimson}08` : C.bg2,
                  border: `1px solid ${stream.live ? `${C.crimson}40` : C.border}`,
                  borderRadius: 8, padding: '12px 14px',
                  transition: 'border-color 0.15s',
                })}
              >
                <div style={s({ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 })}>
                  <span style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 15, color: C.snow, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>{stream.username}</span>
                  {stream.live
                    ? <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.crimson, background: `${C.crimson}18`, border: `1px solid ${C.crimson}44`, padding: '1px 6px', borderRadius: 10, flexShrink: 0 })}>🔴 LIVE</span>
                    : <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.muted, padding: '1px 6px', borderRadius: 10, flexShrink: 0 })}>{timeAgo(stream.started_at)}</span>
                  }
                </div>
                <div style={s({ display: 'flex', gap: 6, flexWrap: 'wrap' })}>
                  <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.dim, background: C.bg3, padding: '2px 7px', borderRadius: 10 })}>{stream.stream_key.slice(0, 10)}…</span>
                  {stream.guest_count > 0 && (
                    <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.violet, background: `${C.violet}18`, border: `1px solid ${C.violet}40`, padding: '2px 7px', borderRadius: 10 })}>
                      🎙 {stream.guest_count} guest ch{stream.guest_count !== 1 ? 's' : ''}
                    </span>
                  )}
                </div>
              </a>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const DEFAULT_CARDS = { preview: true, chat: true, activity: true, health: true, stage: true, destinations: false, goals: false, qa: false, polls: false };

type ArrivalToast = { id: number; name: string; event: string; color: string };

function LiveControlPage() {
  const { can, workspace } = useWorkspace();
  const [cards, setCards] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(`swlive_cards_${workspace?.id}`);
      return saved ? { ...DEFAULT_CARDS, ...JSON.parse(saved) } : DEFAULT_CARDS;
    } catch { return DEFAULT_CARDS; }
  });
  const [liveStatus, setLiveStatus] = useState<{ live: boolean; stream_key: string | null; started_at: string | null }>({ live: false, stream_key: null, started_at: null });
  const [copied, setCopied] = useState(false);
  const [toasts, setToasts] = useState<ArrivalToast[]>([]);
  const [spotlight, setSpotlight] = useState<{ name: string; reach?: number } | null>(null);

  useEffect(() => {
    if (!workspace) return;
    let cancelled = false;
    const poll = () => {
      workspaceApi(`/workspaces/${workspace.id}/live-status`)
        .then(d => { if (!cancelled && d?.stream_key !== undefined) setLiveStatus(d); })
        .catch(() => null);
    };
    poll();
    const id = setInterval(poll, 10_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [workspace?.id]);

  // Guest arrival toasts
  useEffect(() => {
    if (!liveStatus.stream_key) return;
    const socket = socketService.connect();
    socket.emit('room:join', `stream:${liveStatus.stream_key}`);
    let nextId = 0;
    const onRaise = (data: { name?: string }) => {
      const id = ++nextId;
      setToasts(t => [...t, { id, name: data?.name ?? 'Someone', event: 'raised hand ✋', color: C.gold }]);
      setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4000);
    };
    const onBring = (data: { name?: string; reach?: number }) => {
      const id = ++nextId;
      setToasts(t => [...t, { id, name: data?.name ?? 'Guest', event: 'joined the stage 🎙', color: C.emerald }]);
      setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4000);
      setSpotlight({ name: data?.name ?? 'Guest', reach: data?.reach });
      setTimeout(() => setSpotlight(null), 3500);
    };
    socketService.on('hand:raise', onRaise);
    socketService.on('stage:bring', onBring);
    return () => {
      socketService.off('hand:raise', onRaise);
      socketService.off('stage:bring', onBring);
    };
  }, [liveStatus.stream_key]);

  const [titleModal, setTitleModal] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [titleSaving, setTitleSaving] = useState(false);
  const [titleSaved, setTitleSaved] = useState(false);

  async function updateTitle() {
    if (!workspace || !titleInput.trim()) return;
    setTitleSaving(true);
    await workspaceApi(`/workspaces/${workspace.id}/stream-title`, {
      method: 'PATCH',
      body: JSON.stringify({ title: titleInput.trim() }),
    }).catch(() => null);
    setTitleSaving(false);
    setTitleSaved(true);
    setTimeout(() => { setTitleModal(false); setTitleSaved(false); setTitleInput(''); }, 1200);
  }

  function toggleCard(id: string) {
    const next = { ...cards, [id]: !cards[id] };
    setCards(next);
    try { localStorage.setItem(`swlive_cards_${workspace?.id}`, JSON.stringify(next)); } catch { /* ignore */ }
  }

  function shareRoom() {
    const key = liveStatus.stream_key;
    if (!key) return;
    const url = `https://seewhylive.online/watch/${key}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {
      const el = document.createElement('textarea');
      el.value = url;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  const CARD_ICONS: Record<string, string> = { preview: '▶', chat: '💬', activity: '⚡', health: '📡', stage: '🎙', destinations: '📡', goals: '🎯', qa: '❓', polls: '📊' };

  return (
    <div style={s({ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, height: '100%', overflow: 'hidden', position: 'relative' })}>
      {/* Arrival toasts */}
      {toasts.length > 0 && (
        <div style={{ position: 'absolute', top: 56, right: 16, zIndex: 50, display: 'flex', flexDirection: 'column', gap: 6, pointerEvents: 'none' }}>
          {toasts.map(t => (
            <div key={t.id} style={{ background: `${t.color}18`, border: `1px solid ${t.color}55`, borderRadius: 8, padding: '7px 12px', display: 'flex', gap: 7, alignItems: 'center', animation: 'swPageEnter 0.2s ease both', backdropFilter: 'blur(8px)' }}>
              <span style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: t.color, fontWeight: 700 }}>{t.name}</span>
              <span style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 9, color: C.ghost }}>{t.event}</span>
            </div>
          ))}
        </div>
      )}
      {/* Guest spotlight overlay */}
      {spotlight && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <div style={{ background: 'rgba(8,7,10,0.82)', backdropFilter: 'blur(14px)', border: `1.5px solid ${C.goldDim}`, borderRadius: 16, padding: '28px 40px', textAlign: 'center', animation: 'swPageEnter 0.25s ease both', boxShadow: `0 0 60px ${C.gold}22` }}>
            <div style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.14em', color: C.gold, marginBottom: 8 }}>🎙 NOW ON STAGE</div>
            <div style={{ fontFamily: 'Bebas Neue,sans-serif', fontSize: 36, letterSpacing: '0.06em', color: C.snow, lineHeight: 1 }}>{spotlight.name}</div>
            {spotlight.reach != null && (
              <div style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.sky, marginTop: 10 }}>{spotlight.reach.toLocaleString()} reach</div>
            )}
          </div>
        </div>
      )}
      {/* Top bar */}
      <div style={s({ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' })}>
        <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.dim, letterSpacing: '0.08em', textTransform: 'uppercase', marginRight: 2 })}>Actions</span>
        {can('manage:content') && <QAction label="📎 Clip" />}
        {can('moderate:chat') && <QAction label="💬 Follower-Only" />}
        {can('trigger:ad_break') && <QAction label="📢 Ad Break" />}
        {can('edit:stream_metadata') && (
          <button onClick={() => setTitleModal(true)} style={s({ fontFamily: 'DM Sans,sans-serif', fontSize: 12, padding: '5px 12px', borderRadius: 5, border: `1px solid ${C.border}`, background: C.bg2, color: C.ghost, cursor: 'pointer' })}>✏️ Update Title</button>
        )}
        {/* Share room link */}
        <button
          onClick={shareRoom}
          disabled={!liveStatus.stream_key}
          style={s({
            fontFamily: 'DM Sans,sans-serif', fontSize: 12,
            padding: '5px 12px', borderRadius: 5,
            border: `1px solid ${copied ? C.emerald : C.goldDim}`,
            background: copied ? `${C.emerald}18` : C.goldSoft,
            color: copied ? C.emerald : C.gold,
            cursor: liveStatus.stream_key ? 'pointer' : 'not-allowed',
          })}
        >{copied ? '✓ Copied!' : '🔗 Share Room'}</button>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 5 }}>
          {Object.entries(CARD_ICONS).map(([id, icon]) => (
            <button key={id} onClick={() => toggleCard(id)} style={s({
              fontFamily: 'IBM Plex Mono,monospace', fontSize: 10,
              padding: '3px 7px', borderRadius: 4,
              border: `1px solid ${cards[id] ? C.goldDim : C.border}`,
              background: cards[id] ? C.goldSoft : 'transparent',
              color: cards[id] ? C.gold : C.dim, cursor: 'pointer',
            })}>{icon}</button>
          ))}
        </div>
      </div>

      {/* Grid — dynamic based on active cards */}
      <div style={s({ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gridTemplateRows: '1fr 1fr', gap: 10, flex: 1, minHeight: 0 })}>
        {cards.preview && (
          <div style={{ ...moduleCard, gridColumn: '1 / 3', gridRow: '1 / 3' }}>
            <CardLabel>▶ Stream Preview {liveStatus.live && <span style={{ color: C.crimson, marginLeft: 6 }}>● LIVE</span>}</CardLabel>
            {liveStatus.live && liveStatus.stream_key ? (
              <div style={s({ flex: 1, borderRadius: 5, overflow: 'hidden', background: C.bg0 })}>
                <WhepPreview streamKey={liveStatus.stream_key} />
              </div>
            ) : (
              <div style={s({ flex: 1, background: C.bg0, borderRadius: 5, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: C.muted })}>
                <span style={{ fontSize: 28 }}>📡</span>
                <span style={{ fontSize: 11 }}>Offline — connect OBS/WHIP to <span style={{ color: C.sky, fontFamily: 'IBM Plex Mono,monospace' }}>rtmp://…/live/&lt;key&gt;</span></span>
              </div>
            )}
          </div>
        )}
        {cards.chat && <ChatCard canModerate={can('moderate:chat')} streamKey={liveStatus.stream_key} />}
        {cards.activity && <ActivityCard streamKey={liveStatus.stream_key} />}
        {cards.health && <HealthCard live={liveStatus.live} startedAt={liveStatus.started_at} streamKey={liveStatus.stream_key} />}
        {cards.stage && can('moderate:chat') && <StageCard streamKey={liveStatus.stream_key} workspaceId={workspace?.id ?? ''} />}
        {cards.destinations && can('manage:destinations') && <DestinationsCard workspaceId={workspace?.id ?? ''} streamKeys={[]} />}
        {cards.goals && workspace && <GoalsCard workspaceId={workspace.id} />}
        {cards.qa && workspace && can('moderate:chat') && <QACard workspaceId={workspace.id} />}
        {cards.polls && workspace && can('manage:content') && <PollsCard workspaceId={workspace.id} />}
      </div>

      {/* Update Title modal */}
      {titleModal && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 80, background: 'rgba(8,7,10,0.72)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={e => { if (e.target === e.currentTarget) setTitleModal(false); }}>
          <div style={{ background: C.bg2, border: `1px solid ${C.borderHi}`, borderRadius: 12, padding: '24px 28px', width: 360, boxShadow: '0 12px 40px rgba(0,0,0,0.6)' }}>
            <div style={{ fontFamily: 'Bebas Neue,sans-serif', fontSize: 20, letterSpacing: '0.07em', color: C.snow, marginBottom: 14 }}>Update Stream Title</div>
            <input
              autoFocus
              value={titleInput}
              onChange={e => setTitleInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') updateTitle(); if (e.key === 'Escape') setTitleModal(false); }}
              placeholder="New stream title…"
              maxLength={140}
              style={{ width: '100%', boxSizing: 'border-box', background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 6, padding: '8px 12px', color: C.snow, fontSize: 13, marginBottom: 14, outline: 'none' }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setTitleModal(false)} style={{ background: 'none', border: `1px solid ${C.border}`, borderRadius: 6, color: C.dim, padding: '6px 14px', fontSize: 12, cursor: 'pointer' }}>Cancel</button>
              <button onClick={updateTitle} disabled={titleSaving || !titleInput.trim()} style={{ background: titleSaved ? C.emerald : C.gold, border: 'none', borderRadius: 6, color: C.bg0, padding: '6px 16px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                {titleSaved ? '✓ Updated' : titleSaving ? 'Saving…' : 'Update'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Goals card ───────────────────────────────────────────

function GoalsCard({ workspaceId }: { workspaceId: string }) {
  const [goals, setGoals] = useState<StreamGoal[]>([]);

  useEffect(() => {
    workspaceApi(`/workspaces/${workspaceId}/goals`)
      .then(d => { if (Array.isArray(d)) setGoals(d.filter((g: StreamGoal) => g.active)); })
      .catch(() => null);
  }, [workspaceId]);

  return (
    <div style={{ ...moduleCard }}>
      <CardLabel>🎯 Goals</CardLabel>
      {goals.length === 0 ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.muted }}>No active goals — add one in Settings</span>
        </div>
      ) : (
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, padding: '4px 0' }}>
          {goals.map(goal => {
            const pct = Math.min(100, Math.round((goal.raised_cents / goal.target_cents) * 100));
            return (
              <div key={goal.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 11, color: C.snow }}>{goal.title}</span>
                  <span style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.gold }}>{pct}%</span>
                </div>
                <div style={{ background: C.bg3, borderRadius: 4, height: 6, overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: pct >= 100 ? C.emerald : C.gold, borderRadius: 4, transition: 'width 0.5s ease' }} />
                </div>
                <div style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.dim, marginTop: 3 }}>
                  ${(goal.raised_cents / 100).toFixed(2)} / ${(goal.target_cents / 100).toFixed(2)}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Q&A card ─────────────────────────────────────────────

function QACard({ workspaceId }: { workspaceId: string }) {
  const [questions, setQuestions] = useState<ViewerQuestion[]>([]);

  useEffect(() => {
    const load = () => workspaceApi(`/workspaces/${workspaceId}/qa`)
      .then(d => { if (Array.isArray(d)) setQuestions(d); })
      .catch(() => null);
    load();
    const id = setInterval(load, 8000);
    return () => clearInterval(id);
  }, [workspaceId]);

  async function toggle(q: ViewerQuestion, field: 'answered' | 'pinned') {
    const updated = await workspaceApi(`/workspaces/${workspaceId}/qa/${q.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ [field]: !q[field] }),
    }).catch(() => null);
    if (updated) setQuestions(prev => prev.map(x => x.id === updated.id ? updated : x));
  }

  const sorted = [...questions].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));

  return (
    <div style={{ ...moduleCard }}>
      <CardLabel>❓ Viewer Q&A <span style={{ marginLeft: 6, fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.dim }}>{questions.filter(q => !q.answered).length} new</span></CardLabel>
      {sorted.length === 0 ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.muted }}>No questions yet</span>
        </div>
      ) : (
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, padding: '2px 0' }}>
          {sorted.map(q => (
            <div key={q.id} style={{
              background: q.pinned ? `${C.gold}10` : C.bg3,
              border: `1px solid ${q.pinned ? C.goldDim : C.border}`,
              borderRadius: 6, padding: '7px 10px',
              opacity: q.answered ? 0.5 : 1,
            }}>
              <div style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: q.pinned ? C.gold : C.sky, marginBottom: 3 }}>{q.display_name} · {timeAgo(q.created_at)}</div>
              <div style={{ fontSize: 12, color: C.snow, lineHeight: 1.3 }}>{q.question}</div>
              <div style={{ display: 'flex', gap: 5, marginTop: 5 }}>
                <button onClick={() => toggle(q, 'pinned')} style={{ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, fontSize: 9, color: q.pinned ? C.gold : C.dim, cursor: 'pointer', padding: '1px 6px' }}>{q.pinned ? '📌 Unpin' : '📌 Pin'}</button>
                <button onClick={() => toggle(q, 'answered')} style={{ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, fontSize: 9, color: q.answered ? C.emerald : C.dim, cursor: 'pointer', padding: '1px 6px' }}>{q.answered ? '✓ Done' : '✓ Mark answered'}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Polls card ───────────────────────────────────────────

function PollsCard({ workspaceId }: { workspaceId: string }) {
  const [polls, setPolls] = useState<StreamPoll[]>([]);
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const load = () => workspaceApi(`/workspaces/${workspaceId}/polls`)
      .then(d => { if (Array.isArray(d)) setPolls(d); })
      .catch(() => null);
    load();
    const id = setInterval(load, 6000);
    return () => clearInterval(id);
  }, [workspaceId]);

  async function createPoll() {
    const validOpts = opts.map(o => o.trim()).filter(Boolean);
    if (!q.trim() || validOpts.length < 2) return;
    setSaving(true);
    const p = await workspaceApi(`/workspaces/${workspaceId}/polls`, {
      method: 'POST',
      body: JSON.stringify({ question: q.trim(), options: validOpts }),
    }).catch(() => null);
    if (p) { setPolls(prev => [p, ...prev]); setCreating(false); setQ(''); setOpts(['', '']); }
    setSaving(false);
  }

  async function closePoll(id: string) {
    const updated = await workspaceApi(`/workspaces/${workspaceId}/polls/${id}/close`, { method: 'PATCH' }).catch(() => null);
    if (updated) setPolls(prev => prev.map(p => p.id === id ? { ...p, closed: true } : p));
  }

  const activePoll = polls.find(p => !p.closed);

  return (
    <div style={{ ...moduleCard }}>
      <CardLabel>📊 Live Poll
        <button onClick={() => setCreating(c => !c)} style={{ marginLeft: 'auto', background: 'none', border: `1px solid ${C.goldDim}`, borderRadius: 4, color: C.gold, fontSize: 9, padding: '1px 7px', cursor: 'pointer' }}>
          {creating ? '✕ Cancel' : '+ New'}
        </button>
      </CardLabel>
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {creating && (
          <div style={{ background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 6, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Poll question…" style={{ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 4, padding: '5px 8px', color: C.snow, fontSize: 11, width: '100%', boxSizing: 'border-box' }} />
            {opts.map((o, i) => (
              <div key={i} style={{ display: 'flex', gap: 4 }}>
                <input value={o} onChange={e => setOpts(prev => prev.map((v, j) => j === i ? e.target.value : v))} placeholder={`Option ${i + 1}`} style={{ flex: 1, background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 4, padding: '4px 7px', color: C.snow, fontSize: 10 }} />
                {opts.length > 2 && <button onClick={() => setOpts(p => p.filter((_, j) => j !== i))} style={{ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, color: C.crimson, fontSize: 9, padding: '0 5px', cursor: 'pointer' }}>✕</button>}
              </div>
            ))}
            {opts.length < 4 && <button onClick={() => setOpts(p => [...p, ''])} style={{ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, color: C.dim, fontSize: 9, padding: '2px 8px', cursor: 'pointer', alignSelf: 'flex-start' }}>+ Option</button>}
            <button onClick={createPoll} disabled={saving} style={{ background: C.gold, border: 'none', borderRadius: 4, color: C.bg0, fontSize: 10, padding: '5px 12px', cursor: 'pointer', fontWeight: 600, alignSelf: 'flex-start' }}>
              {saving ? 'Launching…' : 'Launch Poll'}
            </button>
          </div>
        )}
        {polls.length === 0 && !creating && (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <span style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.muted }}>No polls yet</span>
          </div>
        )}
        {polls.map(poll => {
          const totalVotes = (poll.votes ?? []).reduce((s, v) => s + parseInt(String(v.cnt), 10), 0);
          return (
            <div key={poll.id} style={{ background: C.bg3, border: `1px solid ${poll.closed ? C.border : C.goldDim}`, borderRadius: 6, padding: '8px 10px' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, marginBottom: 6 }}>
                <span style={{ flex: 1, fontSize: 11, color: C.snow, lineHeight: 1.3 }}>{poll.question}</span>
                {!poll.closed && poll.id === activePoll?.id && (
                  <button onClick={() => closePoll(poll.id)} style={{ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, color: C.crimson, fontSize: 8, padding: '1px 6px', cursor: 'pointer', flexShrink: 0 }}>End</button>
                )}
                {poll.closed && <span style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.dim }}>ENDED</span>}
              </div>
              {poll.options.map((opt, idx) => {
                const v = (poll.votes ?? []).find(x => x.option_idx === idx);
                const cnt = v ? parseInt(String(v.cnt), 10) : 0;
                const pct = totalVotes > 0 ? Math.round((cnt / totalVotes) * 100) : 0;
                return (
                  <div key={idx} style={{ marginBottom: 4 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: C.ghost, marginBottom: 2 }}>
                      <span>{opt}</span>
                      <span style={{ fontFamily: 'IBM Plex Mono,monospace', color: C.gold }}>{pct}%</span>
                    </div>
                    <div style={{ background: C.bg2, borderRadius: 3, height: 4 }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: C.gold, borderRadius: 3, transition: 'width 0.4s ease' }} />
                    </div>
                  </div>
                );
              })}
              <div style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.muted, marginTop: 4 }}>{totalVotes} votes · {timeAgo(poll.created_at)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function QAction({ label }: { label: string }) {
  return (
    <button style={s({
      fontFamily: 'DM Sans,sans-serif', fontSize: 12,
      padding: '5px 12px', borderRadius: 5,
      border: `1px solid ${C.border}`, background: C.bg2,
      color: C.ghost, cursor: 'pointer',
    })}>
      {label}
    </button>
  );
}

const moduleCard: CSSProperties = {
  background: `linear-gradient(135deg, ${C.bg2} 0%, rgba(23,21,31,0.85) 100%)`,
  border: `1px solid ${C.border}`,
  borderRadius: 10,
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  overflow: 'hidden',
  minHeight: 0,
  boxShadow: '0 2px 12px rgba(0,0,0,0.25)',
};

function CardLabel({ children }: { children: React.ReactNode }) {
  return <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.dim })}>{children}</div>;
}

type ChatMsg = { id: number; user: string; text: string; ts: string; self?: boolean };

function ChatCard({ canModerate, streamKey }: { canModerate: boolean; streamKey: string | null }) {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;

  useEffect(() => {
    if (!streamKey) return;
    const socket = socketService.connect();
    socket.emit('room:join', `stream:${streamKey}`);
    const onMsg = (data: { username?: string; user?: string; text?: string; content?: string; ts?: number }) => {
      setMessages(prev => [...prev.slice(-199), {
        id: Date.now() + Math.random(),
        user: data.username || data.user || 'Viewer',
        text: data.text || data.content || '',
        ts: data.ts ? new Date(data.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      }]);
    };
    socketService.on('chat:message', onMsg);
    return () => { socketService.off('chat:message', onMsg); };
  }, [streamKey]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  const send = useCallback(() => {
    if (!input.trim() || !streamKey) return;
    const text = input.trim();
    setInput('');
    const ts = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setMessages(prev => [...prev.slice(-199), { id: Date.now(), user: 'You', text, ts, self: true }]);
    socketService.emit('chat:message', {
      roomId: `stream:${streamKey}`,
      username: 'Host',
      text,
      ts: Date.now(),
      source: 'sw',
      token,
    });
  }, [input, streamKey, token]);

  return (
    <div style={moduleCard}>
      <CardLabel>💬 Live Chat {messages.length > 0 && <span style={{ color: C.gold, marginLeft: 4 }}>{messages.length}</span>}</CardLabel>
      <div ref={scrollRef} style={s({ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3, padding: '0 2px' })}>
        {messages.length === 0
          ? <EmptyState icon="💬" text={streamKey ? 'Waiting for viewers…' : 'Go live to enable chat'} />
          : messages.map(m => (
            <div key={m.id} style={s({ display: 'flex', gap: 5, padding: '3px 0', borderBottom: `1px solid ${C.border}` })}>
              <span style={s({ fontSize: 10, color: C.dim, flexShrink: 0, marginTop: 1, fontFamily: 'IBM Plex Mono,monospace' })}>{m.ts}</span>
              <span style={s({ fontSize: 11, fontWeight: 600, color: m.self ? C.gold : C.sky, flexShrink: 0 })}>{m.user}</span>
              <span style={s({ fontSize: 11, color: C.snow, wordBreak: 'break-word', flex: 1 })}>{m.text}</span>
            </div>
          ))
        }
      </div>
      {canModerate && (
        <div style={s({ display: 'flex', gap: 5, marginTop: 4 })}>
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') send(); }}
            placeholder="Host message…"
            style={s({ flex: 1, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 4, padding: '5px 8px', color: C.snow, fontSize: 11 })}
          />
          <button onClick={send} style={s({ background: C.burgundy, border: 'none', borderRadius: 4, color: C.snow, padding: '5px 10px', fontSize: 11, cursor: 'pointer' })}>Send</button>
        </div>
      )}
    </div>
  );
}

type ActivityItem = { id: number; icon: string; text: string; ts: string };

function ActivityCard({ streamKey }: { streamKey: string | null }) {
  const [events, setEvents] = useState<ActivityItem[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  const push = useCallback((icon: string, text: string) => {
    setEvents(prev => [...prev.slice(-49), {
      id: Date.now() + Math.random(),
      icon,
      text,
      ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }]);
  }, []);

  useEffect(() => {
    if (!streamKey) return;
    const socket = socketService.connect();
    socket.emit('room:join', `stream:${streamKey}`);

    const onTip = (d: { username?: string; user?: string; amountCents?: number; amount?: number; message?: string }) => {
      const cents = d.amountCents ?? d.amount ?? 0;
      const who = d.username || d.user || 'Someone';
      push('💰', `${who} tipped $${(cents / 100).toFixed(2)}${d.message ? ` — "${d.message}"` : ''}`);
    };
    const onGift = (d: { username?: string; user?: string; giftName?: string; name?: string }) => {
      push('🎁', `${d.username || d.user || 'Someone'} sent ${d.giftName || d.name || 'a gift'}`);
    };
    const onAura = (d: { message?: string; text?: string }) => {
      push('🤖', `AURA: ${d.message || d.text || ''}`);
    };
    const onViewer = (d: { count?: number; total?: number }) => {
      push('👁️', `Viewer count: ${d.count ?? d.total ?? 0}`);
    };
    const onFollow = (d: { username?: string; user?: string }) => {
      push('❤️', `${d.username || d.user || 'Someone'} followed!`);
    };

    socketService.on('tip:received', onTip);
    socketService.on('gift:received', onGift);
    socketService.on('aura:message', onAura);
    socketService.on('viewer:count', onViewer);
    socketService.on('stream:follow', onFollow);

    return () => {
      socketService.off('tip:received', onTip);
      socketService.off('gift:received', onGift);
      socketService.off('aura:message', onAura);
      socketService.off('viewer:count', onViewer);
      socketService.off('stream:follow', onFollow);
    };
  }, [streamKey, push]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [events]);

  return (
    <div style={moduleCard}>
      <CardLabel>⚡ Activity {events.length > 0 && <span style={{ color: C.gold, marginLeft: 4 }}>{events.length}</span>}</CardLabel>
      <div ref={scrollRef} style={s({ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 })}>
        {events.length === 0
          ? <EmptyState icon="⚡" text={streamKey ? 'Waiting for events…' : 'Go live to see activity'} />
          : events.map(ev => (
            <div key={ev.id} style={s({ display: 'flex', gap: 6, padding: '3px 0', borderBottom: `1px solid ${C.border}` })}>
              <span style={{ fontSize: 13 }}>{ev.icon}</span>
              <div style={s({ flex: 1, minWidth: 0 })}>
                <div style={s({ fontSize: 11, color: C.snow, wordBreak: 'break-word' })}>{ev.text}</div>
                <div style={s({ fontSize: 9, color: C.dim, fontFamily: 'IBM Plex Mono,monospace' })}>{ev.ts}</div>
              </div>
            </div>
          ))
        }
      </div>
    </div>
  );
}

function HealthCard({ live, startedAt, streamKey }: { live: boolean; startedAt: string | null; streamKey: string | null }) {
  const [tick, setTick] = useState(0);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(id);
  }, [live]);

  function copyUrl(url: string) {
    navigator.clipboard.writeText(url).catch(() => {
      const el = Object.assign(document.createElement('textarea'), { value: url });
      document.body.appendChild(el); el.select(); document.execCommand('copy'); document.body.removeChild(el);
    });
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(u => u === url ? null : u), 1800);
  }

  const uptime = startedAt && live
    ? (() => {
        void tick;
        const elapsed = Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000);
        const h = Math.floor(elapsed / 3600), m = Math.floor((elapsed % 3600) / 60), s2 = elapsed % 60;
        return h > 0 ? `${h}h ${m}m ${s2}s` : m > 0 ? `${m}m ${s2}s` : `${s2}s`;
      })()
    : '—';

  const ingestUrl = streamKey ? 'rtmp://seewhylive.online/live' : null;
  const whipUrl = streamKey ? `${window.location.origin}/api/whip/${streamKey}` : null;
  const links = streamKey ? streamLinks(streamKey) : null;

  return (
    <div style={moduleCard}>
      <CardLabel>📡 Stream Health</CardLabel>
      <div style={s({ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, justifyContent: 'center' })}>
        <HealthRow label="Status" value={live ? '● LIVE' : '⚫ Offline'} color={live ? C.crimson : C.dim} />
        <HealthRow label="Uptime" value={uptime} color={live ? C.emerald : undefined} />
        {ingestUrl && (
          <div style={s({ background: C.bg3, borderRadius: 5, padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 4 })}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.muted, letterSpacing: '0.08em', flex: 1 })}>RTMP INGEST</span>
              <button onClick={() => copyUrl(ingestUrl)} style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 7, padding: '1px 5px', borderRadius: 3, border: `1px solid ${C.border}`, background: 'transparent', color: copiedUrl === ingestUrl ? C.emerald : C.muted, cursor: 'pointer' }}>{copiedUrl === ingestUrl ? '✓' : '📋'}</button>
            </div>
            <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.sky, wordBreak: 'break-all' })}>{ingestUrl}</div>
          </div>
        )}
        {whipUrl && (
          <div style={s({ background: C.bg3, borderRadius: 5, padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 4 })}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.muted, letterSpacing: '0.08em', flex: 1 })}>WHIP (OBS 30+)</span>
              <button onClick={() => copyUrl(whipUrl)} style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 7, padding: '1px 5px', borderRadius: 3, border: `1px solid ${C.border}`, background: 'transparent', color: copiedUrl === whipUrl ? C.emerald : C.muted, cursor: 'pointer' }}>{copiedUrl === whipUrl ? '✓' : '📋'}</button>
            </div>
            <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.amber, wordBreak: 'break-all' })}>{whipUrl}</div>
          </div>
        )}
        {links && [
          { label: 'WATCH LINK', value: links.watchUrl, color: C.emerald },
          { label: 'WHEP PLAYBACK', value: links.whepUrl, color: C.sky },
        ].map(l => (
          <div key={l.label} style={s({ background: C.bg3, borderRadius: 5, padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 4 })}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.muted, letterSpacing: '0.08em', flex: 1 })}>{l.label}</span>
              <button onClick={() => copyUrl(l.value)} style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 7, padding: '1px 5px', borderRadius: 3, border: `1px solid ${C.border}`, background: 'transparent', color: copiedUrl === l.value ? C.emerald : C.muted, cursor: 'pointer' }}>{copiedUrl === l.value ? '✓' : '📋'}</button>
            </div>
            <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: l.color, wordBreak: 'break-all' })}>{l.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Stage Card (raised hands + roster) ───────────────────────────────────────

type StageParticipant = {
  id: string; name: string; role: string; status: string;
  joined_at: string; promoted_at: string | null;
  hand_raised_at: string | null; latency_ms: number | null;
};

function StageCard({ streamKey, workspaceId }: { streamKey: string | null; workspaceId: string }) {
  const [onStage, setOnStage] = useState<StageParticipant[]>([]);
  const [waiting, setWaiting] = useState<StageParticipant[]>([]);
  const [raisedHands, setRaisedHands] = useState<StageParticipant[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [stageErr, setStageErr] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);

  const loadRoster = useCallback(() => {
    if (!workspaceId) return;
    workspaceApi(`/workspaces/${workspaceId}/stage`)
      .then(d => {
        if (d?.onStage) setOnStage(d.onStage);
        if (d?.waiting) setWaiting(d.waiting);
        if (d?.raisedHands) setRaisedHands(d.raisedHands);
      })
      .catch(() => null);
  }, [workspaceId]);

  useEffect(() => {
    loadRoster();
    const id = setInterval(loadRoster, 8_000);
    return () => clearInterval(id);
  }, [loadRoster]);

  // Real-time hand raise events
  useEffect(() => {
    if (!streamKey) return;
    const socket = socketService.connect();
    socket.emit('room:join', `stream:${streamKey}`);
    const onRaise = () => loadRoster();
    const onLower = () => loadRoster();
    socketService.on('hand:raise', onRaise);
    socketService.on('hand:lower', onLower);
    socketService.on('stage:roster', onRaise);
    return () => {
      socketService.off('hand:raise', onRaise);
      socketService.off('hand:lower', onLower);
      socketService.off('stage:roster', onRaise);
    };
  }, [streamKey, loadRoster]);

  async function bringOnStage(p: StageParticipant) {
    setBusy(p.id);
    try {
      const r = await fetch(`/api/stage/promote/${p.id}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({})) as { error?: string };
        setStageErr(d.error ?? 'Could not bring them on stage');
      } else {
        setStageErr(null);
      }
      loadRoster();
    } catch { /* ignore */ }
    setBusy(null);
  }

  async function dismiss(p: StageParticipant) {
    setBusy(p.id);
    try {
      await fetch(`/api/stage/dismiss/${p.id}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      loadRoster();
    } catch { /* ignore */ }
    setBusy(null);
  }

  function joinAge(ts: string) {
    const secs = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
    if (secs < 60) return `${secs}s`;
    if (secs < 3600) return `${Math.floor(secs / 60)}m`;
    return `${Math.floor(secs / 3600)}h`;
  }

  const allParticipants = [...onStage, ...waiting];

  return (
    <div style={moduleCard}>
      <CardLabel>🎙 Stage &amp; Hands</CardLabel>
      {/* Stage order preview strip */}
      {onStage.length > 0 && (
        <div style={s({ display: 'flex', gap: 4, overflowX: 'auto', paddingBottom: 6, marginBottom: 2, flexWrap: 'nowrap' })}>
          {[...onStage].sort((a, b) => (b.id === pinnedId ? 1 : 0) - (a.id === pinnedId ? 1 : 0)).map((p, i) => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 4, background: `${C.bg3}`, border: `1px solid ${pinnedId === p.id ? C.goldDim : C.border}`, borderRadius: 20, padding: '2px 8px 2px 5px', flexShrink: 0 }}>
              <span style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 7, color: C.muted, minWidth: 10 }}>{i + 1}</span>
              <span style={{ fontSize: 10, color: pinnedId === p.id ? C.gold : C.ghost }}>{p.name.split(' ')[0]}</span>
              {pinnedId === p.id && <span style={{ fontSize: 8 }}>📌</span>}
            </div>
          ))}
        </div>
      )}
      <div style={s({ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 })}>
        {stageErr && (
          <div role="alert" style={s({ fontSize: 10, color: C.crimson, background: `${C.crimson}12`, border: `1px solid ${C.crimson}44`, borderRadius: 5, padding: '4px 8px' })}>{stageErr}</div>
        )}
        {/* Raised hands queue */}
        {raisedHands.length > 0 && (
          <div style={s({ background: `${C.gold}10`, border: `1px solid ${C.goldDim}`, borderRadius: 6, padding: '6px 8px', marginBottom: 4 })}>
            <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.gold, letterSpacing: '0.08em', marginBottom: 4 })}>✋ RAISED HANDS ({raisedHands.length})</div>
            {raisedHands.map(p => (
              <div key={p.id} style={s({ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 0' })}>
                <span style={s({ fontSize: 11, color: C.snow, flex: 1 })}>{p.name}</span>
                <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.muted })}>{joinAge(p.hand_raised_at!)}</span>
                <button
                  onClick={() => bringOnStage(p)}
                  disabled={busy === p.id}
                  style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, padding: '2px 7px', borderRadius: 3, border: `1px solid ${C.emerald}66`, background: `${C.emerald}18`, color: C.emerald, cursor: 'pointer' })}
                >Bring on</button>
              </div>
            ))}
          </div>
        )}

        {/* On stage */}
        {onStage.length > 0 && (
          <div style={s({ marginBottom: 4 })}>
            <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.crimson, letterSpacing: '0.08em', marginBottom: 3 })}>● ON STAGE</div>
            {[...onStage].sort((a, b) => (b.id === pinnedId ? 1 : 0) - (a.id === pinnedId ? 1 : 0)).map(p => (
              <div
                key={p.id}
                draggable
                onDragStart={e => e.dataTransfer.setData('text/plain', p.id)}
                onDragOver={e => { e.preventDefault(); setDragOver(p.id); }}
                onDragLeave={() => setDragOver(null)}
                onDrop={e => {
                  e.preventDefault();
                  const draggedId = e.dataTransfer.getData('text/plain');
                  if (draggedId === p.id) { setDragOver(null); return; }
                  setOnStage(prev => {
                    const from = prev.findIndex(x => x.id === draggedId);
                    const to = prev.findIndex(x => x.id === p.id);
                    if (from < 0 || to < 0) return prev;
                    const next = [...prev];
                    const [item] = next.splice(from, 1);
                    next.splice(to, 0, item);
                    return next;
                  });
                  setDragOver(null);
                }}
                style={s({ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 0', borderRadius: 4, background: dragOver === p.id ? `${C.sky}18` : 'transparent', cursor: 'grab' })}
              >
                <span style={{ color: C.muted, fontSize: 10, cursor: 'grab', userSelect: 'none' }}>⠿</span>
                <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.crimson })}>●</span>
                <span style={s({ fontSize: 11, color: C.snow, flex: 1 })}>{p.name}</span>
                {p.latency_ms != null && <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: p.latency_ms < 100 ? C.emerald : p.latency_ms < 300 ? C.amber : C.crimson })}>{p.latency_ms}ms</span>}
                <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.muted })}>{joinAge(p.joined_at)}</span>
                <button
                  onClick={() => setPinnedId(id => id === p.id ? null : p.id)}
                  title={pinnedId === p.id ? 'Unpin' : 'Pin to top'}
                  style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, padding: '1px 5px', borderRadius: 3, border: `1px solid ${pinnedId === p.id ? C.gold : C.border}`, background: pinnedId === p.id ? `${C.gold}22` : 'transparent', color: pinnedId === p.id ? C.gold : C.muted, cursor: 'pointer' })}
                >📌</button>
                <button onClick={() => dismiss(p)} disabled={busy === p.id} style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, padding: '2px 6px', borderRadius: 3, border: `1px solid ${C.crimson}66`, background: `${C.crimson}18`, color: C.crimson, cursor: 'pointer' })}>✕</button>
              </div>
            ))}
          </div>
        )}

        {/* Waiting */}
        {waiting.length > 0 && (
          <div>
            <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.sky, letterSpacing: '0.08em', marginBottom: 3 })}>WAITING ({waiting.length})</div>
            {waiting.map(p => (
              <div key={p.id} style={s({ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 0' })}>
                <span style={s({ fontSize: 11, color: C.ghost, flex: 1 })}>{p.name}</span>
                <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.muted })}>{joinAge(p.joined_at)}</span>
                <button onClick={() => bringOnStage(p)} disabled={busy === p.id} style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, padding: '2px 7px', borderRadius: 3, border: `1px solid ${C.sky}66`, background: `${C.sky}18`, color: C.sky, cursor: 'pointer' })}>→ Stage</button>
                <button onClick={() => dismiss(p)} disabled={busy === p.id} style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, padding: '2px 6px', borderRadius: 3, border: `1px solid ${C.border}`, background: 'transparent', color: C.muted, cursor: 'pointer' })}>✕</button>
              </div>
            ))}
          </div>
        )}

        {allParticipants.length === 0 && raisedHands.length === 0 && (
          <EmptyState icon="🎙" text={streamKey ? 'No participants yet' : 'Go live to open stage'} />
        )}
      </div>
    </div>
  );
}

// ── Destinations Card (Guest RTMP co-streaming) ───────────────────────────────

type Destination = {
  id: string; label: string; platform: string; enabled: boolean;
  reach: number; created_at: string; stream_key: string; stream_label?: string;
};

const PLATFORM_ICONS: Record<string, string> = {
  twitch: '🟣', youtube: '🔴', facebook: '🔵', tiktok: '⬛', instagram: '🌸',
  twitter: '🐦', kick: '🟢', custom: '📡',
};

const SPARK_SAMPLES = 20;

function DestSparkline({ history }: { history: number[] }) {
  const W = 56, H = 16, PAD = 1;
  const pts = history.slice(-SPARK_SAMPLES);
  if (pts.length < 2) return <svg width={W} height={H} />;
  const xs = pts.map((_, i) => PAD + (i / (pts.length - 1)) * (W - PAD * 2));
  const ys = pts.map(v => v > 0.5 ? PAD + 1 : H - PAD - 1);
  const polyline = xs.map((x, i) => `${x},${ys[i]}`).join(' ');
  const hasFlap = pts.some(v => v < 0.5) && pts.some(v => v > 0.5);
  const color = hasFlap ? C.amber : (pts[pts.length - 1] > 0.5 ? C.emerald : C.crimson);
  return (
    <svg width={W} height={H} style={{ display: 'block', flexShrink: 0 }}>
      <polyline points={polyline} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" opacity={0.8} />
      <circle cx={xs[xs.length - 1]} cy={ys[ys.length - 1]} r={2} fill={color} />
    </svg>
  );
}

function DestinationsCard({ workspaceId }: { workspaceId: string; streamKeys: string[] }) {
  const [dests, setDests] = useState<Destination[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);
  const [form, setForm] = useState({ label: '', platform: 'twitch', streamKey: '', rtmpUrl: '', rtmpKey: '' });
  const [saving, setSaving] = useState(false);
  const [streamKeys, setStreamKeys] = useState<{ key_value: string; label: string }[]>([]);
  const [healthHistory, setHealthHistory] = useState<Record<string, number[]>>({});
  const [thumbErr, setThumbErr] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!workspaceId) return;
    workspaceApi(`/workspaces/${workspaceId}/destinations`).then(r => Array.isArray(r) ? setDests(r) : null).catch(() => null);
    workspaceApi(`/workspaces/${workspaceId}/streamkeys`).then(r => Array.isArray(r) ? setStreamKeys(r) : null).catch(() => null);
  }, [workspaceId]);

  // Health poll — record enabled state every 5s as a proxy for stream health
  useEffect(() => {
    if (!workspaceId) return;
    const id = setInterval(() => {
      workspaceApi(`/workspaces/${workspaceId}/destinations`)
        .then(r => {
          if (!Array.isArray(r)) return;
          setDests(r);
          setHealthHistory(prev => {
            const next = { ...prev };
            (r as Destination[]).forEach(d => {
              const cur = next[d.id] ?? [];
              next[d.id] = [...cur, d.enabled ? 1 : 0].slice(-SPARK_SAMPLES);
            });
            return next;
          });
        })
        .catch(() => null);
    }, 5_000);
    return () => clearInterval(id);
  }, [workspaceId]);

  async function toggle(d: Destination) {
    setToggling(d.id);
    try {
      const r = await workspaceApi(`/workspaces/${workspaceId}/destinations/${d.id}/toggle`, { method: 'PATCH' });
      setDests(prev => prev.map(x => x.id === d.id ? { ...x, enabled: r.enabled } : x));
    } catch { /* ignore */ }
    setToggling(null);
  }

  async function deleteDest(id: string) {
    try {
      await workspaceApi(`/workspaces/${workspaceId}/destinations/${id}`, { method: 'DELETE' });
      setDests(prev => prev.filter(x => x.id !== id));
    } catch { /* ignore */ }
  }

  async function addDest() {
    if (!form.label || !form.rtmpUrl || !form.rtmpKey || !form.streamKey) return;
    setSaving(true);
    try {
      const r = await workspaceApi(`/workspaces/${workspaceId}/destinations`, {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setDests(prev => [r, ...prev]);
      setShowAdd(false);
      setForm({ label: '', platform: 'twitch', streamKey: '', rtmpUrl: '', rtmpKey: '' });
    } catch { /* ignore */ }
    setSaving(false);
  }

  return (
    <div style={moduleCard}>
      <div style={s({ display: 'flex', alignItems: 'center', gap: 6 })}>
        <CardLabel>📡 Destinations</CardLabel>
        <button
          onClick={() => setShowAdd(v => !v)}
          style={s({ marginLeft: 'auto', fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, padding: '2px 8px', borderRadius: 3, border: `1px solid ${C.goldDim}`, background: C.goldSoft, color: C.gold, cursor: 'pointer' })}
        >{showAdd ? '✕ Cancel' : '+ Add'}</button>
      </div>

      {showAdd && (
        <div style={s({ background: C.bg3, borderRadius: 6, padding: 10, display: 'flex', flexDirection: 'column', gap: 6, borderBottom: `1px solid ${C.border}` })}>
          <div style={s({ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 })}>
            <input placeholder="Label (e.g. My Twitch)" value={form.label} onChange={e => setForm(f => ({ ...f, label: e.target.value }))}
              style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 4, padding: '5px 7px', color: C.snow, fontSize: 11 })} />
            <select value={form.platform} onChange={e => setForm(f => ({ ...f, platform: e.target.value }))}
              style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 4, padding: '5px 7px', color: C.snow, fontSize: 11 })}>
              {Object.keys(PLATFORM_ICONS).map(p => <option key={p} value={p}>{PLATFORM_ICONS[p]} {p}</option>)}
            </select>
          </div>
          <select value={form.streamKey} onChange={e => setForm(f => ({ ...f, streamKey: e.target.value }))}
            style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 4, padding: '5px 7px', color: C.snow, fontSize: 11 })}>
            <option value="">— Select source stream key —</option>
            {streamKeys.map(sk => <option key={sk.key_value} value={sk.key_value}>{sk.label} ({sk.key_value.slice(0, 8)}…)</option>)}
          </select>
          <input placeholder="RTMP URL (rtmp://live.twitch.tv/live)" value={form.rtmpUrl} onChange={e => setForm(f => ({ ...f, rtmpUrl: e.target.value }))}
            style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 4, padding: '5px 7px', color: C.snow, fontSize: 11 })} />
          <input placeholder="Stream key (from platform dashboard)" value={form.rtmpKey} onChange={e => setForm(f => ({ ...f, rtmpKey: e.target.value }))} type="password"
            style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 4, padding: '5px 7px', color: C.snow, fontSize: 11 })} />
          <button onClick={addDest} disabled={saving || !form.label || !form.rtmpUrl || !form.rtmpKey || !form.streamKey}
            style={s({ background: saving ? C.bg2 : C.gold, border: 'none', borderRadius: 4, color: C.bg0, fontWeight: 700, padding: '6px 0', fontSize: 11, cursor: 'pointer' })}>
            {saving ? 'Saving…' : '📡 Add Destination'}
          </button>
          <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.muted })}>Stream key stored encrypted server-side · never exposed in API</div>
        </div>
      )}

      <div style={s({ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 })}>
        {dests.length === 0 && !showAdd
          ? <EmptyState icon="📡" text="Add a destination to restream to Twitch, YouTube, etc." />
          : dests.map(d => (
            <div key={d.id} style={s({ display: 'flex', flexDirection: 'column', gap: 4, padding: '6px 4px', borderBottom: `1px solid ${C.border}` })}>
              {/* Main row */}
              <div style={s({ display: 'flex', alignItems: 'center', gap: 7 })}>
                {/* Live thumbnail */}
                {d.enabled && !thumbErr[d.id] && d.stream_key && (
                  <img
                    src={`/api/mediamtx/thumb/${d.stream_key}?t=${Math.floor(Date.now() / 5000)}`}
                    onError={() => setThumbErr(e => ({ ...e, [d.id]: true }))}
                    alt=""
                    style={{ width: 54, height: 30, objectFit: 'cover', borderRadius: 3, border: `1px solid ${C.border}`, flexShrink: 0, background: C.bg3 }}
                  />
                )}
                <span style={{ fontSize: 14, flexShrink: 0 }}>{PLATFORM_ICONS[d.platform] ?? '📡'}</span>
                <div style={s({ flex: 1, minWidth: 0 })}>
                  <div style={s({ fontSize: 11, fontWeight: 600, color: C.snow, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' })}>{d.label}</div>
                  <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.muted })}>{d.platform} · {d.stream_key?.slice(0, 8)}…</div>
                </div>
                {d.reach > 0 && <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.sky })}>{(d.reach / 1000).toFixed(0)}K</span>}
                <button
                  onClick={() => toggle(d)}
                  disabled={toggling === d.id}
                  style={s({
                    fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, padding: '2px 8px', borderRadius: 3,
                    border: `1px solid ${d.enabled ? C.emerald : C.border}`,
                    background: d.enabled ? `${C.emerald}18` : 'transparent',
                    color: d.enabled ? C.emerald : C.muted, cursor: 'pointer',
                  })}
                >{toggling === d.id ? '…' : d.enabled ? '● Live' : '○ Off'}</button>
                <button onClick={() => deleteDest(d.id)} style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, padding: '2px 5px', borderRadius: 3, border: `1px solid ${C.border}`, background: 'transparent', color: C.muted, cursor: 'pointer' })}>✕</button>
              </div>
              {/* Sparkline row */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 7, color: C.muted }}>health</span>
                <DestSparkline history={healthHistory[d.id] ?? [d.enabled ? 1 : 0]} />
              </div>
            </div>
          ))
        }
      </div>
    </div>
  );
}

function HealthRow({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={s({ display: 'flex', justifyContent: 'space-between', alignItems: 'center' })}>
      <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.dim })}>{label}</span>
      <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 11, color: color ?? C.ghost, fontWeight: 600 })}>{value}</span>
    </div>
  );
}

// ── Team Page ─────────────────────────────────────────────

type Member = {
  user_id: string; role: string; name: string; email: string; accepted_at: string | null;
};
type Invite = {
  id: string; email: string; role: string; expires_at: string; created_at: string; token?: string;
};

function TeamPage() {
  const { workspace, can } = useWorkspace();
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [showModal, setShowModal] = useState(false);

  useEffect(() => {
    if (!workspace) return;
    workspaceApi(`/workspaces/${workspace.id}/members`).then(r => Array.isArray(r) ? setMembers(r) : null).catch(() => null);
    if (can('invite:members')) {
      workspaceApi(`/workspaces/${workspace.id}/invites`).then(r => Array.isArray(r) ? setInvites(r) : null).catch(() => null);
    }
  }, [workspace?.id]);

  async function changeRole(uid: string, role: string) {
    if (!workspace) return;
    await workspaceApi(`/workspaces/${workspace.id}/members/${uid}`, { method: 'PATCH', body: JSON.stringify({ role }) });
    setMembers(prev => prev.map(m => m.user_id === uid ? { ...m, role } : m));
  }

  async function removeMember(uid: string) {
    if (!workspace || !confirm('Remove this member?')) return;
    await workspaceApi(`/workspaces/${workspace.id}/members/${uid}`, { method: 'DELETE' });
    setMembers(prev => prev.filter(m => m.user_id !== uid));
  }

  async function revokeInvite(id: string) {
    if (!workspace || !confirm('Revoke invite?')) return;
    await workspaceApi(`/workspaces/${workspace.id}/invites/${id}`, { method: 'DELETE' });
    setInvites(prev => prev.filter(i => i.id !== id));
  }

  return (
    <div style={s({ padding: 24, maxWidth: 900 })}>
      <div style={s({ display: 'flex', alignItems: 'center', marginBottom: 20 })}>
        <PageTitle>Team</PageTitle>
        {can('invite:members') && (
          <button
            onClick={() => setShowModal(true)}
            style={s({ marginLeft: 'auto', background: C.gold, color: C.bg0, border: 'none', borderRadius: 6, padding: '8px 16px', fontFamily: 'IBM Plex Mono,monospace', fontSize: 11, fontWeight: 600, cursor: 'pointer', letterSpacing: '0.06em', textTransform: 'uppercase' })}
          >
            + Invite Member
          </button>
        )}
      </div>

      {/* Members table */}
      <SectionTitle>Members ({members.length})</SectionTitle>
      <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden', marginBottom: 24 })}>
        {members.length === 0 ? <EmptyState icon="👥" text="No members yet" /> : members.map((m, i) => (
          <div key={m.user_id} style={s({ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderBottom: i < members.length - 1 ? `1px solid ${C.border}` : 'none' })}>
            <div style={s({ width: 32, height: 32, borderRadius: '50%', background: C.bg3, border: `1px solid ${C.borderHi}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: C.ghost, flexShrink: 0 })}>
              {initials(m.name ?? m.email ?? 'U')}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={s({ fontSize: 13, color: C.snow, fontWeight: 500 })}>{m.name ?? '—'}</div>
              <div style={s({ fontSize: 11, color: C.dim })}>{m.email}</div>
            </div>
            {can('manage:members') && m.role !== 'owner' ? (
              <select
                value={m.role}
                onChange={e => changeRole(m.user_id, e.target.value)}
                style={s({ background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 4, color: C.ghost, padding: '4px 8px', fontSize: 11 })}
              >
                {['admin','editor','moderator','viewer'].map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            ) : <RoleBadge role={m.role} />}
            {m.accepted_at ? null : <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.amber, background: 'rgba(245,158,11,0.1)', padding: '2px 6px', borderRadius: 3 })}>PENDING</span>}
            {can('manage:members') && m.role !== 'owner' && (
              <button onClick={() => removeMember(m.user_id)} style={s({ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, color: C.crimson, padding: '3px 8px', fontSize: 11, cursor: 'pointer' })}>Remove</button>
            )}
          </div>
        ))}
      </div>

      {/* Pending invites */}
      {can('invite:members') && invites.length > 0 && (
        <>
          <SectionTitle>Pending Invites ({invites.length})</SectionTitle>
          <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden' })}>
            {invites.map((inv, i) => {
              const expiring = new Date(inv.expires_at).getTime() - Date.now() < 86_400_000;
              return (
                <div key={inv.id} style={s({ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderBottom: i < invites.length - 1 ? `1px solid ${C.border}` : 'none' })}>
                  <div style={{ flex: 1 }}>
                    <div style={s({ fontSize: 13, color: C.ghost })}>{inv.email}</div>
                    <div style={s({ fontSize: 11, color: expiring ? C.amber : C.dim })}>
                      Expires {new Date(inv.expires_at).toLocaleDateString()}
                    </div>
                  </div>
                  <RoleBadge role={inv.role} />
                  <button onClick={() => revokeInvite(inv.id)} style={s({ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, color: C.dim, padding: '3px 8px', fontSize: 11, cursor: 'pointer' })}>Revoke</button>
                </div>
              );
            })}
          </div>
        </>
      )}

      {showModal && <InviteModal workspaceId={workspace!.id} onClose={() => setShowModal(false)} onInvited={inv => setInvites(prev => [inv, ...prev])} />}
    </div>
  );
}

function InviteModal({ workspaceId, onClose, onInvited }: { workspaceId: string; onClose: () => void; onInvited: (inv: Invite) => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('viewer');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Invite | null>(null);

  async function send() {
    setError('');
    if (!email.includes('@')) { setError('Enter a valid email address.'); return; }
    setSending(true);
    const r = await workspaceApi(`/workspaces/${workspaceId}/invites`, {
      method: 'POST', body: JSON.stringify({ email, role }),
    });
    setSending(false);
    if (r.error) { setError(r.error); return; }
    setDone(r);
    onInvited(r);
  }

  return (
    <div style={s({
      position: 'fixed', inset: 0, background: 'rgba(8,7,10,0.85)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200,
    })} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={s({ background: C.bg2, border: `1px solid ${C.borderHi}`, borderRadius: 10, padding: 24, width: 380, maxWidth: '90vw' })}>
        <div style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 20, letterSpacing: '0.06em', color: C.gold, marginBottom: 16 })}>Invite Member</div>
        {done ? (
          <>
            <div style={s({ color: C.emerald, fontSize: 13, marginBottom: 12 })}>✓ Invite sent to {done.email}</div>
            <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.dim, wordBreak: 'break-all', marginBottom: 16 })}>Token: {done.token}</div>
            <button onClick={onClose} style={s({ background: C.gold, color: C.bg0, border: 'none', borderRadius: 6, padding: '8px 16px', fontSize: 12, fontWeight: 600, cursor: 'pointer', width: '100%' })}>Done</button>
          </>
        ) : (
          <>
            <label style={s({ fontSize: 11, color: C.dim, display: 'block', marginBottom: 4 })}>Email address</label>
            <input value={email} onChange={e => setEmail(e.target.value)} type="email" placeholder="colleague@example.com"
              style={s({ width: '100%', background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 5, padding: '8px 10px', color: C.snow, fontSize: 13, marginBottom: 12 })} />
            <label style={s({ fontSize: 11, color: C.dim, display: 'block', marginBottom: 4 })}>Role</label>
            <select value={role} onChange={e => setRole(e.target.value)}
              style={s({ width: '100%', background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 5, padding: '8px 10px', color: C.snow, fontSize: 13, marginBottom: 16 })}>
              <option value="viewer">Viewer — read-only</option>
              <option value="moderator">Moderator — live chat &amp; alerts</option>
              <option value="editor">Editor — content &amp; stream metadata</option>
              <option value="admin">Admin — full manage except billing</option>
            </select>
            {error && <div style={s({ color: C.crimson, fontSize: 12, marginBottom: 10 })}>{error}</div>}
            <div style={s({ display: 'flex', gap: 8 })}>
              <button onClick={onClose} style={s({ flex: 1, background: 'transparent', border: `1px solid ${C.border}`, borderRadius: 6, padding: '8px', fontSize: 12, color: C.ghost, cursor: 'pointer' })}>Cancel</button>
              <button onClick={send} disabled={sending} style={s({ flex: 1, background: C.gold, color: C.bg0, border: 'none', borderRadius: 6, padding: '8px', fontSize: 12, fontWeight: 600, cursor: 'pointer' })}>
                {sending ? 'Sending…' : 'Send Invite'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── Credential age ring ───────────────────────────────────

function KeyAgeRing({ createdAt }: { createdAt: string }) {
  const ageDays = Math.floor((Date.now() - new Date(createdAt).getTime()) / 86_400_000);
  const ROTATE_DAYS = 30;
  const pct = Math.min(ageDays / ROTATE_DAYS, 1);
  const color = pct < 0.5 ? C.emerald : pct < 1 ? C.amber : C.crimson;
  const R = 9; const circ = 2 * Math.PI * R;
  return (
    <div
      title={pct >= 1
        ? `${ageDays}d old — consider re-minting for security`
        : `${ageDays}d old · recommended rotation in ${ROTATE_DAYS - ageDays}d`}
      style={s({ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, cursor: 'default' })}
    >
      <svg width={24} height={24} style={{ transform: 'rotate(-90deg)', display: 'block' }}>
        <circle cx={12} cy={12} r={R} fill="none" stroke={C.bg3} strokeWidth={2.5} />
        <circle cx={12} cy={12} r={R} fill="none" stroke={color} strokeWidth={2.5}
          strokeDasharray={circ} strokeDashoffset={circ * (1 - pct)} strokeLinecap="round" />
      </svg>
      <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color, letterSpacing: '0.06em' })}>{ageDays}d</span>
    </div>
  );
}

// ── Settings Page ─────────────────────────────────────────

type StreamKey = { id: number; key_value: string; publish_key: string; label: string; created_at: string; live: boolean };

function SettingsPage() {
  const { workspace, can, refresh } = useWorkspace();
  const [name, setName] = useState(workspace?.name ?? '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [keys, setKeys] = useState<StreamKey[]>([]);
  const [keysLoading, setKeysLoading] = useState(true);
  const [newLabel, setNewLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const RTMP_HOST = 'rtmp://seewhylive.online/live';

  useEffect(() => {
    if (!workspace || !can('manage:destinations')) { setKeysLoading(false); return; }
    workspaceApi(`/workspaces/${workspace.id}/streamkeys`)
      .then(r => { if (Array.isArray(r)) setKeys(r); })
      .catch(() => null)
      .finally(() => setKeysLoading(false));
  }, [workspace?.id]);

  async function saveWorkspace() {
    if (!workspace) return;
    setSaving(true);
    await workspaceApi(`/workspaces/${workspace.id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
    setSaving(false); setSaved(true);
    await refresh();
    setTimeout(() => setSaved(false), 2000);
  }

  async function createKey() {
    if (!workspace) return;
    setCreating(true);
    const r = await workspaceApi(`/workspaces/${workspace.id}/streamkeys`, {
      method: 'POST', body: JSON.stringify({ label: newLabel || 'Main' }),
    });
    if (r.id) { setKeys(prev => [...prev.filter(k => k.id !== r.id), r]); setNewLabel(''); }
    setCreating(false);
  }

  async function deleteKey(id: number) {
    if (!workspace || !confirm('Delete this stream key? Active streams using it will be cut.')) return;
    await workspaceApi(`/workspaces/${workspace.id}/streamkeys/${id}`, { method: 'DELETE' });
    setKeys(prev => prev.filter(k => k.id !== id));
  }

  function copyText(text: string) {
    navigator.clipboard.writeText(text).catch(() => null);
  }

  return (
    <div style={s({ padding: 24, maxWidth: 640 })}>
      <PageTitle>Settings</PageTitle>

      {/* Workspace identity */}
      <SectionTitle>Workspace</SectionTitle>
      <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 24 })}>
        <label style={s({ fontSize: 11, color: C.dim, display: 'block', marginBottom: 4 })}>Workspace name</label>
        <input value={name} onChange={e => setName(e.target.value)}
          style={s({ width: '100%', background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 6, padding: '9px 12px', color: C.snow, fontSize: 14, marginBottom: 12 })} />
        <div style={s({ display: 'flex', alignItems: 'center', gap: 10 })}>
          <button onClick={saveWorkspace} disabled={saving}
            style={s({ background: C.gold, color: C.bg0, border: 'none', borderRadius: 6, padding: '8px 20px', fontWeight: 600, cursor: 'pointer', fontSize: 13 })}>
            {saving ? 'Saving…' : 'Save'}
          </button>
          {saved && <span style={s({ color: C.emerald, fontSize: 12 })}>✓ Saved</span>}
        </div>
      </div>

      {/* Stream keys — only visible to roles with manage:destinations */}
      {can('manage:destinations') && (
        <>
          <SectionTitle>Stream Keys</SectionTitle>
          <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden', marginBottom: 24 })}>
            {keysLoading ? (
              <EmptyState icon="⏳" text="Loading…" />
            ) : keys.length === 0 ? (
              <EmptyState icon="📡" text="No stream keys yet — create one below" />
            ) : keys.map((k, i) => (
              <div key={k.id} style={s({ padding: '12px 14px', borderBottom: i < keys.length - 1 ? `1px solid ${C.border}` : 'none' })}>
                <div style={s({ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 })}>
                  <span style={s({ fontSize: 13, color: C.snow, fontWeight: 600 })}>{k.label}</span>
                  {k.live && (
                    <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.crimson, background: 'rgba(240,62,62,0.1)', border: '1px solid rgba(240,62,62,0.3)', padding: '1px 6px', borderRadius: 3 })}>LIVE</span>
                  )}
                  <span style={s({ marginLeft: 'auto', fontSize: 11, color: C.muted })}>{new Date(k.created_at).toLocaleDateString()}</span>
                  <KeyAgeRing createdAt={k.created_at} />
                </div>

                {/* RTMP URL */}
                <div style={s({ marginBottom: 6 })}>
                  <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.dim, marginBottom: 3, letterSpacing: '0.08em', textTransform: 'uppercase' })}>RTMP Server</div>
                  <div style={s({ display: 'flex', gap: 6, alignItems: 'center' })}>
                    <code style={s({ flex: 1, fontFamily: 'IBM Plex Mono,monospace', fontSize: 11, color: C.ghost, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 4, padding: '5px 8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>{RTMP_HOST}</code>
                    <button onClick={() => copyText(RTMP_HOST)} style={copyBtn}>Copy</button>
                  </div>
                </div>

                {/* Stream key (masked) */}
                <div>
                  <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.dim, marginBottom: 3, letterSpacing: '0.08em', textTransform: 'uppercase' })}>Stream Key</div>
                  <div style={s({ display: 'flex', gap: 6, alignItems: 'center' })}>
                    <code style={s({ flex: 1, fontFamily: 'IBM Plex Mono,monospace', fontSize: 11, color: revealed[k.id] ? C.gold : C.dim, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 4, padding: '5px 8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>
                      {revealed[k.id] ? k.publish_key : '••••••••••••••••••••••••••••••'}
                    </code>
                    <button onClick={() => setRevealed(r => ({ ...r, [k.id]: !r[k.id] }))} style={copyBtn}>
                      {revealed[k.id] ? 'Hide' : 'Show'}
                    </button>
                    {revealed[k.id] && <button onClick={() => copyText(k.publish_key)} style={copyBtn}>Copy</button>}
                    <button onClick={() => deleteKey(k.id)} style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, padding: '4px 8px', borderRadius: 4, border: `1px solid ${C.border}`, background: 'transparent', color: C.crimson, cursor: 'pointer' })}>Delete</button>
                  </div>
                </div>
              </div>
            ))}

            {/* Create new key */}
            <div style={s({ padding: '12px 14px', borderTop: keys.length > 0 ? `1px solid ${C.border}` : 'none', display: 'flex', gap: 8 })}>
              <input
                value={newLabel}
                onChange={e => setNewLabel(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && createKey()}
                placeholder="Label (e.g. Main, Backup)"
                style={s({ flex: 1, background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 5, padding: '7px 10px', color: C.snow, fontSize: 12 })}
              />
              <button onClick={createKey} disabled={creating}
                style={s({ background: C.gold, color: C.bg0, border: 'none', borderRadius: 5, padding: '7px 14px', fontSize: 11, fontWeight: 600, cursor: 'pointer' })}>
                {creating ? '…' : '+ Create Key'}
              </button>
            </div>
          </div>

          {/* OBS setup hint */}
          <div style={s({ background: 'rgba(56,196,245,0.06)', border: `1px solid rgba(56,196,245,0.2)`, borderRadius: 8, padding: '12px 14px', marginBottom: 24 })}>
            <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.sky, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 6 })}>OBS / Streaming Software Setup</div>
            <div style={s({ fontSize: 12, color: C.dim, lineHeight: 1.6 })}>
              In OBS: <strong style={{ color: C.ghost }}>Settings → Stream</strong> → Service: <strong style={{ color: C.ghost }}>Custom</strong><br />
              Server: <code style={{ fontFamily: 'IBM Plex Mono,monospace', color: C.sky }}>{RTMP_HOST}</code><br />
              Stream Key: paste your key above (keep it secret)
            </div>
          </div>

          {/* Restream worker */}
          <SectionTitle>Restream Worker</SectionTitle>
          <div style={s({ background: 'rgba(139,92,246,0.06)', border: `1px solid rgba(139,92,246,0.25)`, borderRadius: 8, padding: '14px 16px' })}>
            <div style={s({ fontSize: 12, color: C.dim, lineHeight: 1.6, marginBottom: 12 })}>
              The restream worker runs on your VPS alongside MediaMTX and pushes your live stream to all enabled destinations via FFmpeg.
            </div>
            <div style={s({ background: C.bg3, borderRadius: 5, padding: '8px 10px', marginBottom: 12 })}>
              <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.muted, marginBottom: 4, letterSpacing: '0.08em' })}>PM2 START COMMAND</div>
              <code style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.violet, display: 'block' })}>
                pm2 start &quot;npx ts-node server/workers/restream.ts&quot; --name restream-worker
              </code>
            </div>
            <a
              href="/api/restream-worker/download"
              download="restream-worker.ts"
              style={s({
                display: 'inline-flex', alignItems: 'center', gap: 7,
                fontFamily: 'IBM Plex Mono,monospace', fontSize: 11, fontWeight: 600,
                padding: '8px 16px', borderRadius: 6,
                background: 'rgba(139,92,246,0.14)', border: `1px solid rgba(139,92,246,0.4)`,
                color: C.violet, textDecoration: 'none', cursor: 'pointer',
              })}
            >⬇ Download restream-worker.ts</a>
          </div>
        </>
      )}

      {/* Stream Goals */}
      {can('manage:content') && workspace && (
        <>
          <div style={s({ height: 1, background: C.border, margin: '28px 0' })} />
          <SectionTitle>Stream Goals</SectionTitle>
          <div style={s({ fontSize: 11, color: C.muted, marginBottom: 14 })}>Fundraising goals displayed in your Live Control panel. Tips and gifts auto-update the raised amount.</div>
          <GoalsSettings workspaceId={workspace.id} />
        </>
      )}

      {/* Chat Commands */}
      {can('manage:content') && workspace && (
        <>
          <div style={s({ height: 1, background: C.border, margin: '28px 0' })} />
          <SectionTitle>Chat Commands</SectionTitle>
          <div style={s({ fontSize: 11, color: C.muted, marginBottom: 14 })}>Auto-responses to <span style={{ fontFamily: 'IBM Plex Mono,monospace', color: C.sky }}>!triggers</span> typed in your chat. Max 500 chars per response.</div>
          <ChatCommandsSettings workspaceId={workspace.id} />
        </>
      )}

      {/* Platform Integrations */}
      {can('manage:destinations') && workspace && (
        <>
          <div style={s({ height: 1, background: C.border, margin: '28px 0' })} />
          <div style={s({ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 })}>
            <SectionTitle>Platform Integrations</SectionTitle>
          </div>
          <div style={s({ fontSize: 11, color: C.muted, marginBottom: 16 })}>
            Connect streaming platforms to push your live feed, relay chat, and send go-live notifications.
            SeeWhy never accesses your credentials — integrations go through the Restream Worker.
          </div>
          <PlatformIntegrations workspaceId={workspace.id} />
        </>
      )}

      {/* Brand Kit */}
      {can('manage:workspace') && workspace && (
        <>
          <div style={s({ height: 1, background: C.border, margin: '28px 0' })} />
          <SectionTitle>Brand Kit</SectionTitle>
          <div style={s({ fontSize: 11, color: C.muted, marginBottom: 14 })}>Logo, colors, and identity shown on your watch page and embed player.</div>
          <BrandKitSettings workspaceId={workspace.id} />
        </>
      )}

      {/* Character Bible */}
      {can('manage:content') && workspace && (
        <>
          <div style={s({ height: 1, background: C.border, margin: '28px 0' })} />
          <SectionTitle>Character Bible</SectionTitle>
          <div style={s({ fontSize: 11, color: C.muted, marginBottom: 14 })}>Streaming personas and on-screen characters. Used by AURA AI for context-aware commentary.</div>
          <CharacterBibleSettings workspaceId={workspace.id} />
        </>
      )}
    </div>
  );
}

// ── Brand Kit settings ───────────────────────────────────

type BrandKit = { logo_url?: string; primary_color?: string; accent_color?: string; tagline?: string };

function BrandKitSettings({ workspaceId }: { workspaceId: string }) {
  const [kit, setKit] = useState<BrandKit>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    workspaceApi(`/workspaces/${workspaceId}/brandkit`)
      .then(d => { if (d && typeof d === 'object') setKit(d as BrandKit); })
      .catch(() => null);
  }, [workspaceId]);

  async function save() {
    setSaving(true);
    await workspaceApi(`/workspaces/${workspaceId}/brandkit`, {
      method: 'PATCH',
      body: JSON.stringify(kit),
    }).catch(() => null);
    setSaving(false); setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  const field = (label: string, key: keyof BrandKit, type = 'text', hint?: string) => (
    <div key={key} style={s({ marginBottom: 14 })}>
      <label style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted, display: 'block', marginBottom: 4 })}>{label}</label>
      <div style={s({ display: 'flex', gap: 8, alignItems: 'center' })}>
        {type === 'color' && (
          <input type="color" value={kit[key] ?? '#ffffff'} onChange={e => setKit(prev => ({ ...prev, [key]: e.target.value }))}
            style={s({ width: 36, height: 32, borderRadius: 4, border: `1px solid ${C.border}`, background: 'none', cursor: 'pointer', padding: 2 })} />
        )}
        <input
          type={type === 'color' ? 'text' : type}
          value={kit[key] ?? ''}
          onChange={e => setKit(prev => ({ ...prev, [key]: e.target.value }))}
          placeholder={hint}
          style={s({ flex: 1, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 5, padding: '6px 10px', color: C.snow, fontSize: 12 })}
        />
      </div>
    </div>
  );

  return (
    <div style={s({ maxWidth: 480 })}>
      {field('Logo URL', 'logo_url', 'url', 'https://example.com/logo.png')}
      {field('Tagline', 'tagline', 'text', 'Your show\'s catchphrase')}
      {field('Primary Color', 'primary_color', 'color', '#D4AF37')}
      {field('Accent Color', 'accent_color', 'color', '#7C3AED')}
      {kit.logo_url && (
        <div style={s({ marginBottom: 14 })}>
          <img src={kit.logo_url} alt="Logo preview" style={{ maxHeight: 60, maxWidth: 180, borderRadius: 6, border: `1px solid ${C.border}` }} onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
        </div>
      )}
      <div style={s({ display: 'flex', gap: 10, alignItems: 'center' })}>
        <button onClick={save} disabled={saving} style={s({ background: C.gold, color: C.bg0, border: 'none', borderRadius: 6, padding: '7px 18px', fontWeight: 600, fontSize: 12, cursor: 'pointer' })}>
          {saving ? 'Saving…' : 'Save Brand Kit'}
        </button>
        {saved && <span style={{ fontSize: 11, color: C.emerald }}>✓ Saved</span>}
      </div>
    </div>
  );
}

// ── Character Bible settings ─────────────────────────────

const ARCHETYPES = ['Host/Creator', 'Co-host', 'Hype Person', 'Expert Guest', 'Villain', 'Mascot', 'Narrator', 'Other'];

type CharacterEntry = { id: string; name: string; archetype: string; description: string; photo_url: string | null };

function CharacterBibleSettings({ workspaceId }: { workspaceId: string }) {
  const [chars, setChars] = useState<CharacterEntry[]>([]);
  const [form, setForm] = useState({ name: '', archetype: 'Host/Creator', description: '', photo_url: '' });
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    workspaceApi(`/workspaces/${workspaceId}/character`)
      .then(d => { if (Array.isArray(d)) setChars(d); })
      .catch(() => null);
  }, [workspaceId]);

  async function save() {
    if (!form.name.trim()) return;
    setSaving(true);
    if (editing) {
      const updated = await workspaceApi(`/workspaces/${workspaceId}/character/${editing}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...form, photo_url: form.photo_url || null }),
      }).catch(() => null);
      if (updated) setChars(prev => prev.map(c => c.id === editing ? updated : c));
      setEditing(null);
    } else {
      const c = await workspaceApi(`/workspaces/${workspaceId}/character`, {
        method: 'POST',
        body: JSON.stringify({ ...form, photo_url: form.photo_url || null }),
      }).catch(() => null);
      if (c) setChars(prev => [...prev, c]);
    }
    setForm({ name: '', archetype: 'Host/Creator', description: '', photo_url: '' });
    setSaving(false);
  }

  async function del(id: string) {
    await workspaceApi(`/workspaces/${workspaceId}/character/${id}`, { method: 'DELETE' }).catch(() => null);
    setChars(prev => prev.filter(c => c.id !== id));
    if (editing === id) { setEditing(null); setForm({ name: '', archetype: 'Host/Creator', description: '', photo_url: '' }); }
  }

  function startEdit(c: CharacterEntry) {
    setEditing(c.id);
    setForm({ name: c.name, archetype: c.archetype, description: c.description ?? '', photo_url: c.photo_url ?? '' });
  }

  return (
    <div>
      {/* Character cards */}
      {chars.length > 0 && (
        <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10, marginBottom: 16 })}>
          {chars.map(c => (
            <div key={c.id} style={s({ background: C.bg2, border: `1px solid ${editing === c.id ? C.goldDim : C.border}`, borderRadius: 8, padding: '12px 14px' })}>
              <div style={s({ display: 'flex', gap: 10, marginBottom: 6 })}>
                {c.photo_url ? (
                  <img src={c.photo_url} alt={c.name} style={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                ) : (
                  <div style={s({ width: 36, height: 36, borderRadius: '50%', background: C.bg3, border: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, flexShrink: 0 })}>🎭</div>
                )}
                <div style={{ minWidth: 0 }}>
                  <div style={s({ fontSize: 13, fontWeight: 600, color: C.snow, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>{c.name}</div>
                  <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.gold })}>{c.archetype}</div>
                </div>
              </div>
              {c.description && <div style={s({ fontSize: 11, color: C.dim, lineHeight: 1.4, marginBottom: 8 })}>{c.description}</div>}
              <div style={s({ display: 'flex', gap: 5 })}>
                <button onClick={() => startEdit(c)} style={s({ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, color: C.sky, fontSize: 9, padding: '2px 7px', cursor: 'pointer' })}>Edit</button>
                <button onClick={() => del(c.id)} style={s({ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, color: C.crimson, fontSize: 9, padding: '2px 7px', cursor: 'pointer' })}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit form */}
      <div style={s({ background: C.bg2, border: `1px solid ${editing ? C.goldDim : C.border}`, borderRadius: 8, padding: '14px 16px', maxWidth: 480 })}>
        <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase', color: editing ? C.gold : C.dim, marginBottom: 12 })}>{editing ? 'Edit Character' : '+ New Character'}</div>
        <div style={s({ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 })}>
          <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Character name" style={s({ background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 5, padding: '6px 10px', color: C.snow, fontSize: 12 })} />
          <select value={form.archetype} onChange={e => setForm(f => ({ ...f, archetype: e.target.value }))} style={s({ background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 5, padding: '6px 10px', color: C.ghost, fontSize: 12 })}>
            {ARCHETYPES.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <input value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="Personality / backstory (used by AURA AI)" style={s({ width: '100%', boxSizing: 'border-box', background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 5, padding: '6px 10px', color: C.snow, fontSize: 12, marginBottom: 8 })} />
        <input value={form.photo_url} onChange={e => setForm(f => ({ ...f, photo_url: e.target.value }))} placeholder="Photo URL (optional)" style={s({ width: '100%', boxSizing: 'border-box', background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 5, padding: '6px 10px', color: C.snow, fontSize: 12, marginBottom: 12 })} />
        <div style={s({ display: 'flex', gap: 8 })}>
          <button onClick={save} disabled={saving || !form.name.trim()} style={s({ background: C.gold, color: C.bg0, border: 'none', borderRadius: 5, padding: '6px 14px', fontWeight: 600, fontSize: 11, cursor: 'pointer' })}>{saving ? '…' : editing ? 'Save Changes' : '+ Add Character'}</button>
          {editing && <button onClick={() => { setEditing(null); setForm({ name: '', archetype: 'Host/Creator', description: '', photo_url: '' }); }} style={s({ background: 'none', border: `1px solid ${C.border}`, borderRadius: 5, color: C.dim, padding: '6px 12px', fontSize: 11, cursor: 'pointer' })}>Cancel</button>}
        </div>
      </div>
    </div>
  );
}

// ── Goals settings ───────────────────────────────────────

function GoalsSettings({ workspaceId }: { workspaceId: string }) {
  const [goals, setGoals] = useState<StreamGoal[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newTarget, setNewTarget] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    workspaceApi(`/workspaces/${workspaceId}/goals`)
      .then(d => { if (Array.isArray(d)) setGoals(d); })
      .catch(() => null);
  }, [workspaceId]);

  async function create() {
    const cents = Math.round(parseFloat(newTarget) * 100);
    if (!newTitle.trim() || isNaN(cents) || cents < 100) { setErr('Enter a title and target ≥ $1.00'); return; }
    setSaving(true); setErr('');
    const g = await workspaceApi(`/workspaces/${workspaceId}/goals`, {
      method: 'POST',
      body: JSON.stringify({ title: newTitle.trim(), target_cents: cents }),
    }).catch(() => null);
    if (g) { setGoals(prev => [g, ...prev]); setNewTitle(''); setNewTarget(''); }
    setSaving(false);
  }

  async function toggleActive(g: StreamGoal) {
    const updated = await workspaceApi(`/workspaces/${workspaceId}/goals/${g.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !g.active }),
    }).catch(() => null);
    if (updated) setGoals(prev => prev.map(x => x.id === g.id ? updated : x));
  }

  async function del(id: string) {
    await workspaceApi(`/workspaces/${workspaceId}/goals/${id}`, { method: 'DELETE' }).catch(() => null);
    setGoals(prev => prev.filter(g => g.id !== id));
  }

  return (
    <div>
      <div style={s({ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' })}>
        <input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="Goal title (e.g. New Mic Fund)" style={s({ flex: 2, minWidth: 160, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 5, padding: '6px 10px', color: C.snow, fontSize: 12 })} />
        <input value={newTarget} onChange={e => setNewTarget(e.target.value)} placeholder="Target $" type="number" min="1" step="0.01" style={s({ flex: 1, minWidth: 80, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 5, padding: '6px 10px', color: C.snow, fontSize: 12 })} />
        <button onClick={create} disabled={saving} style={s({ background: C.gold, color: C.bg0, border: 'none', borderRadius: 5, padding: '6px 14px', fontWeight: 600, fontSize: 11, cursor: 'pointer' })}>{saving ? '…' : '+ Add'}</button>
      </div>
      {err && <div style={s({ fontSize: 11, color: C.crimson, marginBottom: 8 })}>{err}</div>}
      {goals.length === 0 ? (
        <EmptyState icon="🎯" text="No goals yet" />
      ) : (
        <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden' })}>
          {goals.map((g, i) => {
            const pct = Math.min(100, Math.round((g.raised_cents / g.target_cents) * 100));
            return (
              <div key={g.id} style={s({ padding: '10px 14px', borderBottom: i < goals.length - 1 ? `1px solid ${C.border}` : 'none' })}>
                <div style={s({ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 })}>
                  <span style={s({ flex: 1, fontSize: 13, color: C.snow })}>{g.title}</span>
                  <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.gold })}>${(g.raised_cents / 100).toFixed(2)} / ${(g.target_cents / 100).toFixed(2)}</span>
                  <button onClick={() => toggleActive(g)} style={s({ background: 'none', border: `1px solid ${g.active ? C.emerald : C.border}`, borderRadius: 4, color: g.active ? C.emerald : C.muted, fontSize: 9, padding: '2px 7px', cursor: 'pointer' })}>{g.active ? 'Active' : 'Paused'}</button>
                  <button onClick={() => del(g.id)} style={s({ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, color: C.crimson, fontSize: 9, padding: '2px 7px', cursor: 'pointer' })}>Delete</button>
                </div>
                <div style={s({ background: C.bg3, borderRadius: 4, height: 5, overflow: 'hidden' })}>
                  <div style={s({ width: `${pct}%`, height: '100%', background: pct >= 100 ? C.emerald : C.gold, borderRadius: 4 })} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Chat commands settings ────────────────────────────────

function ChatCommandsSettings({ workspaceId }: { workspaceId: string }) {
  const [cmds, setCmds] = useState<ChatCommand[]>([]);
  const [trigger, setTrigger] = useState('');
  const [response, setResponse] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    workspaceApi(`/workspaces/${workspaceId}/chatcmds`)
      .then(d => { if (Array.isArray(d)) setCmds(d); })
      .catch(() => null);
  }, [workspaceId]);

  async function save() {
    if (!trigger.trim() || !response.trim()) return;
    setSaving(true);
    const c = await workspaceApi(`/workspaces/${workspaceId}/chatcmds`, {
      method: 'POST',
      body: JSON.stringify({ trigger: trigger.trim(), response: response.trim() }),
    }).catch(() => null);
    if (c) {
      setCmds(prev => {
        const existing = prev.find(x => x.trigger === c.trigger);
        return existing ? prev.map(x => x.trigger === c.trigger ? c : x) : [c, ...prev];
      });
      setTrigger(''); setResponse('');
    }
    setSaving(false);
  }

  async function del(id: string) {
    await workspaceApi(`/workspaces/${workspaceId}/chatcmds/${id}`, { method: 'DELETE' }).catch(() => null);
    setCmds(prev => prev.filter(c => c.id !== id));
  }

  return (
    <div>
      <div style={s({ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' })}>
        <div style={s({ display: 'flex', alignItems: 'center', gap: 4, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 5, padding: '0 6px', flexShrink: 0 })}>
          <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 11, color: C.sky })}>!</span>
          <input value={trigger} onChange={e => setTrigger(e.target.value.replace(/^!/, ''))} placeholder="command" style={s({ background: 'none', border: 'none', outline: 'none', color: C.snow, fontSize: 12, width: 100 })} />
        </div>
        <input value={response} onChange={e => setResponse(e.target.value)} placeholder="Bot reply (max 500 chars)" maxLength={500} style={s({ flex: 1, minWidth: 160, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 5, padding: '6px 10px', color: C.snow, fontSize: 12 })} />
        <button onClick={save} disabled={saving} style={s({ background: C.gold, color: C.bg0, border: 'none', borderRadius: 5, padding: '6px 14px', fontWeight: 600, fontSize: 11, cursor: 'pointer' })}>{saving ? '…' : '+ Add'}</button>
      </div>
      {cmds.length === 0 ? (
        <EmptyState icon="💬" text="No chat commands yet" />
      ) : (
        <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden' })}>
          {cmds.map((c, i) => (
            <div key={c.id} style={s({ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', borderBottom: i < cmds.length - 1 ? `1px solid ${C.border}` : 'none' })}>
              <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 11, color: C.sky, flexShrink: 0 })}>{c.trigger.startsWith('!') ? c.trigger : `!${c.trigger}`}</span>
              <span style={s({ flex: 1, fontSize: 12, color: C.ghost, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>{c.response}</span>
              <button onClick={() => del(c.id)} style={s({ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, color: C.crimson, fontSize: 9, padding: '2px 7px', cursor: 'pointer' })}>Delete</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const copyBtn: CSSProperties = {
  fontFamily: 'IBM Plex Mono,monospace', fontSize: 10,
  padding: '4px 8px', borderRadius: 4,
  border: `1px solid ${C.border}`, background: 'transparent',
  color: C.dim, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
};

// ── Platform Integrations (AI Studio Connectors-inspired) ──

const PLATFORM_CONNECTORS = [
  { id: 'youtube',   icon: '📺', label: 'YouTube',       cat: 'Video',        desc: 'Live stream to YouTube and relay live chat', tools: ['Push stream', 'Chat relay', 'Go-live webhook'] },
  { id: 'twitch',    icon: '💜', label: 'Twitch',        cat: 'Gaming',       desc: 'Push your live feed to Twitch simultaneously', tools: ['Push stream', 'Chat relay', 'Go-live webhook'] },
  { id: 'tiktok',    icon: '🎵', label: 'TikTok',        cat: 'Short-form',   desc: 'Go live on TikTok at the same time', tools: ['Push stream', 'Chat relay'] },
  { id: 'facebook',  icon: '📘', label: 'Facebook Live', cat: 'Social',       desc: 'Facebook Live broadcast + page notifications', tools: ['Push stream', 'Chat relay', 'Go-live webhook'] },
  { id: 'kick',      icon: '⚡', label: 'Kick',          cat: 'Gaming',       desc: 'Stream to your Kick.com audience', tools: ['Push stream', 'Chat relay'] },
  { id: 'linkedin',  icon: '💼', label: 'LinkedIn Live', cat: 'Professional', desc: 'LinkedIn Live for professional broadcasts', tools: ['Push stream', 'Go-live webhook'] },
  { id: 'x',         icon: '✖', label: 'X / Twitter',   cat: 'Social',       desc: 'X Live video and tweet-when-live notifications', tools: ['Push stream', 'Go-live webhook'] },
  { id: 'instagram', icon: '📸', label: 'Instagram',     cat: 'Social',       desc: 'Instagram Live broadcast', tools: ['Push stream', 'Chat relay'] },
  { id: 'discord',   icon: '🎮', label: 'Discord',       cat: 'Community',    desc: 'Post go-live announcements to a Discord channel', tools: ['Go-live webhook'] },
] as const;

type PlatformId = typeof PLATFORM_CONNECTORS[number]['id'];
type PermLevel = 'always' | 'ask' | 'paused';
type ConnectorState = { connected: boolean; perms: Record<string, PermLevel> };
type IntegrationsMap = Partial<Record<PlatformId, ConnectorState>>;

function PlatformIntegrations({ workspaceId }: { workspaceId: string }) {
  const [integrations, setIntegrations] = useState<IntegrationsMap>({});
  const [filter, setFilter] = useState<'all' | 'connected'>('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<PlatformId | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    workspaceApi(`/workspaces/${workspaceId}`)
      .then(ws => {
        if (ws?.brand_colors?.integrations) setIntegrations(ws.brand_colors.integrations);
      })
      .catch(() => null);
  }, [workspaceId]);

  async function persist(next: IntegrationsMap) {
    setIntegrations(next);
    setSaving(true);
    await workspaceApi(`/workspaces/${workspaceId}`, {
      method: 'PATCH',
      body: JSON.stringify({ brand_colors: { integrations: next } }),
    }).catch(() => null);
    setSaving(false);
  }

  function toggleConnect(id: PlatformId) {
    const cur = integrations[id];
    const next = {
      ...integrations,
      [id]: cur?.connected
        ? { ...cur, connected: false }
        : { connected: true, perms: { 'Push stream': 'ask', 'Chat relay': 'ask', 'Go-live webhook': 'always' } as Record<string, PermLevel> },
    };
    persist(next);
  }

  function setPerm(id: PlatformId, tool: string, level: PermLevel) {
    const cur = integrations[id] ?? { connected: true, perms: {} };
    persist({ ...integrations, [id]: { ...cur, perms: { ...cur.perms, [tool]: level } } });
  }

  const visible = PLATFORM_CONNECTORS
    .filter(p => filter === 'all' || integrations[p.id]?.connected)
    .filter(p => !search || p.label.toLowerCase().includes(search.toLowerCase()) || p.cat.toLowerCase().includes(search.toLowerCase()));

  const connectedCount = PLATFORM_CONNECTORS.filter(p => integrations[p.id]?.connected).length;

  return (
    <div>
      {/* Controls */}
      <div style={s({ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' })}>
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search platforms…"
          style={s({ flex: 1, minWidth: 160, background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 5, padding: '6px 10px', color: C.snow, fontSize: 12 })}
        />
        {(['all', 'connected'] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)} style={s({
            fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, padding: '4px 10px', borderRadius: 12, cursor: 'pointer',
            border: `1px solid ${filter === f ? C.goldDim : C.border}`,
            background: filter === f ? C.goldSoft : 'transparent',
            color: filter === f ? C.gold : C.dim,
          })}>
            {f === 'all' ? `All (${PLATFORM_CONNECTORS.length})` : `Connected (${connectedCount})`}
          </button>
        ))}
        {saving && <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.amber })}>Saving…</span>}
      </div>

      {/* Grid */}
      <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 })}>
        {visible.map(p => {
          const state = integrations[p.id];
          const isConnected = !!state?.connected;
          const isExpanded = expanded === p.id;

          return (
            <div key={p.id} style={s({
              background: isConnected ? `${C.emerald}08` : C.bg2,
              border: `1px solid ${isConnected ? `${C.emerald}40` : C.border}`,
              borderRadius: 8, overflow: 'hidden',
              transition: 'border-color 0.15s',
            })}>
              {/* Card header */}
              <div style={s({ padding: '12px 14px' })}>
                <div style={s({ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 8 })}>
                  <span style={{ fontSize: 22, lineHeight: 1 }}>{p.icon}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={s({ fontSize: 13, fontWeight: 600, color: C.snow, marginBottom: 2 })}>{p.label}</div>
                    <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.muted, background: `${C.muted}18`, padding: '1px 5px', borderRadius: 10 })}>{p.cat}</span>
                  </div>
                  {isConnected && (
                    <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.emerald, background: `${C.emerald}18`, padding: '2px 6px', borderRadius: 10, flexShrink: 0 })}>✓ Connected</span>
                  )}
                </div>
                <div style={s({ fontSize: 11, color: C.dim, lineHeight: 1.4, marginBottom: 10 })}>{p.desc}</div>
                <div style={s({ display: 'flex', gap: 6 })}>
                  <button
                    onClick={() => toggleConnect(p.id)}
                    style={s({
                      fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, padding: '4px 10px', borderRadius: 5, cursor: 'pointer',
                      border: `1px solid ${isConnected ? `${C.crimson}60` : `${C.emerald}60`}`,
                      background: isConnected ? `${C.crimson}10` : `${C.emerald}10`,
                      color: isConnected ? C.crimson : C.emerald,
                    })}
                  >{isConnected ? 'Disconnect' : 'Connect'}</button>
                  {isConnected && (
                    <button
                      onClick={() => setExpanded(isExpanded ? null : p.id)}
                      style={s({
                        fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, padding: '4px 10px', borderRadius: 5, cursor: 'pointer',
                        border: `1px solid ${isExpanded ? C.goldDim : C.border}`,
                        background: isExpanded ? C.goldSoft : 'transparent',
                        color: isExpanded ? C.gold : C.dim,
                      })}
                    >Permissions ›</button>
                  )}
                </div>
              </div>

              {/* Expanded permissions */}
              {isExpanded && isConnected && (
                <div style={s({ borderTop: `1px solid ${C.border}`, padding: '10px 14px', background: C.bg3 })}>
                  <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.dim, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 8 })}>Tool Permissions</div>
                  {p.tools.map(tool => {
                    const perm: PermLevel = state?.perms[tool] ?? 'ask';
                    return (
                      <div key={tool} style={s({ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 })}>
                        <span style={s({ flex: 1, fontSize: 11, color: C.ghost })}>{tool}</span>
                        <div style={s({ display: 'flex', border: `1px solid ${C.border}`, borderRadius: 4, overflow: 'hidden' })}>
                          {(['always', 'ask', 'paused'] as PermLevel[]).map(level => (
                            <button
                              key={level}
                              onClick={() => setPerm(p.id, tool, level)}
                              style={s({
                                fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, padding: '3px 6px', cursor: 'pointer', border: 'none',
                                background: perm === level
                                  ? (level === 'always' ? `${C.emerald}30` : level === 'paused' ? `${C.muted}30` : `${C.amber}30`)
                                  : 'transparent',
                                color: perm === level
                                  ? (level === 'always' ? C.emerald : level === 'paused' ? C.muted : C.amber)
                                  : C.dim,
                                borderRight: level !== 'paused' ? `1px solid ${C.border}` : 'none',
                              })}
                            >{level === 'always' ? 'Always' : level === 'ask' ? 'Ask' : 'Paused'}</button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {visible.length === 0 && (
        <EmptyState icon="🔌" text={filter === 'connected' ? 'No platforms connected yet' : 'No results'} />
      )}
    </div>
  );
}

// ── Content & VODs page ───────────────────────────────────

type VideoPost = {
  id: string; title: string; description: string | null;
  duration_secs: number | null; status: string; pipeline_stage: string;
  paywall: boolean; view_count: number; created_at: string; stream_key: string;
};

const PIPELINE_STAGES = [
  { id: 'draft',     label: 'Draft',     color: C.dim,     icon: '✏️' },
  { id: 'review',    label: 'Review',    color: C.sky,     icon: '👁️' },
  { id: 'approved',  label: 'Approved',  color: C.emerald, icon: '✅' },
  { id: 'published', label: 'Published', color: C.gold,    icon: '🚀' },
];

type ScriptOutline = {
  hook?: string; intro?: string;
  sections?: { title: string; points: string[]; duration?: string }[];
  cta?: string; hashtags?: string[];
  raw?: string;
};

// ── Schedule calendar ──────────────────────────────────────

type ScheduledRoom = {
  id: string;
  title: string;
  scheduled_at: string;
  duration_mins: number;
  platforms: string[];
  tier: string;
  guest_count: number;
};

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];

function ScheduleCalendar({ workspaceId }: { workspaceId: string }) {
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth()); // 0-based
  const [rooms, setRooms] = useState<ScheduledRoom[]>([]);
  const [hover, setHover] = useState<{ day: number; x: number; y: number } | null>(null);
  const [dragRoom, setDragRoom] = useState<ScheduledRoom | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;

  useEffect(() => {
    workspaceApi(`/workspaces/${workspaceId}/rooms?month=${monthKey}`)
      .then(r => { if (Array.isArray(r)) setRooms(r); })
      .catch(() => null);
  }, [workspaceId, monthKey]);

  // Build grid: weeks × 7 days
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const roomsByDay = rooms.reduce<Record<number, ScheduledRoom[]>>((acc, r) => {
    const d = new Date(r.scheduled_at);
    if (d.getFullYear() === year && d.getMonth() === month) {
      const day = d.getDate();
      acc[day] = [...(acc[day] ?? []), r];
    }
    return acc;
  }, {});

  async function reschedule(room: ScheduledRoom, toDay: number) {
    const orig = new Date(room.scheduled_at);
    const next = new Date(year, month, toDay, orig.getHours(), orig.getMinutes(), 0, 0);
    setSaving(true);
    try {
      await workspaceApi(`/workspaces/${workspaceId}/rooms/${room.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ start_time: next.toISOString() }),
      });
      setRooms(prev => prev.map(r =>
        r.id === room.id ? { ...r, scheduled_at: next.toISOString() } : r
      ));
    } catch { /* ignore */ }
    setSaving(false);
  }

  const prevMonth = () => { if (month === 0) { setYear(y => y - 1); setMonth(11); } else setMonth(m => m - 1); };
  const nextMonth = () => { if (month === 11) { setYear(y => y + 1); setMonth(0); } else setMonth(m => m + 1); };

  const hoverRooms = hover ? (roomsByDay[hover.day] ?? []) : [];

  return (
    <div style={s({ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 0, position: 'relative' })}>
      {/* Header */}
      <div style={s({ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 })}>
        <button onClick={prevMonth} style={s({ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, color: C.ghost, cursor: 'pointer', padding: '3px 8px', fontSize: 14 })}>‹</button>

        <select
          value={month}
          onChange={e => setMonth(Number(e.target.value))}
          style={s({ background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 5, color: C.snow, fontSize: 13, padding: '4px 8px', cursor: 'pointer' })}
        >
          {MONTH_NAMES.map((n, i) => <option key={i} value={i}>{n}</option>)}
        </select>

        <select
          value={year}
          onChange={e => setYear(Number(e.target.value))}
          style={s({ background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 5, color: C.snow, fontSize: 13, padding: '4px 8px', cursor: 'pointer' })}
        >
          {Array.from({ length: 5 }, (_, i) => today.getFullYear() - 1 + i).map(y => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>

        <button onClick={nextMonth} style={s({ background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, color: C.ghost, cursor: 'pointer', padding: '3px 8px', fontSize: 14 })}>›</button>

        {saving && <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.amber, marginLeft: 8 })}>Saving…</span>}

        <button
          onClick={() => {
            const ics = buildIcs(rooms.map(r => ({
              title: r.title,
              start: new Date(r.scheduled_at),
              durationMin: r.duration_mins,
              description: r.platforms?.join(', '),
            })));
            downloadIcs(ics, `${monthKey}-schedule.ics`);
          }}
          style={s({ marginLeft: 'auto', background: 'none', border: `1px solid ${C.border}`, borderRadius: 4, color: C.dim, cursor: 'pointer', padding: '3px 8px', fontSize: 10, fontFamily: 'IBM Plex Mono,monospace' })}
        >⬇ .ics</button>
      </div>

      {/* Day-of-week headers */}
      <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2, marginBottom: 2 })}>
        {DAYS_SHORT.map(d => (
          <div key={d} style={s({ textAlign: 'center', fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted, padding: '4px 0' })}>{d}</div>
        ))}
      </div>

      {/* Calendar grid */}
      <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 })}>
        {cells.map((day, idx) => {
          const isToday = day === today.getDate() && month === today.getMonth() && year === today.getFullYear();
          const dayRooms = day ? (roomsByDay[day] ?? []) : [];
          const isDragTarget = dragOver === day && day !== null;

          return (
            <div
              key={idx}
              onDragOver={day ? (e) => { e.preventDefault(); setDragOver(day); } : undefined}
              onDragLeave={day ? () => setDragOver(null) : undefined}
              onDrop={day && dragRoom ? (e) => {
                e.preventDefault();
                setDragOver(null);
                if (dragRoom) reschedule(dragRoom, day);
                setDragRoom(null);
              } : undefined}
              style={s({
                minHeight: 72,
                background: isDragTarget ? `${C.gold}18` : (day ? C.bg2 : 'transparent'),
                border: isDragTarget ? `1px solid ${C.gold}` : (day ? `1px solid ${C.border}` : 'none'),
                borderRadius: 5,
                padding: '4px 5px',
                cursor: 'default',
                transition: 'background 0.1s',
              })}
            >
              {day && (
                <>
                  <div style={s({
                    fontFamily: 'IBM Plex Mono,monospace', fontSize: 10,
                    color: isToday ? C.gold : C.muted,
                    fontWeight: isToday ? 700 : 400,
                    marginBottom: 3,
                    display: 'flex', alignItems: 'center', gap: 3,
                  })}>
                    {isToday && <span style={s({ width: 5, height: 5, borderRadius: '50%', background: C.gold, display: 'inline-block' })} />}
                    {day}
                  </div>
                  {dayRooms.map(room => (
                    <div
                      key={room.id}
                      draggable
                      onDragStart={() => setDragRoom(room)}
                      onDragEnd={() => { setDragRoom(null); setDragOver(null); }}
                      onMouseEnter={(e) => {
                        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                        setHover({ day, x: rect.right, y: rect.top });
                      }}
                      onMouseLeave={() => setHover(null)}
                      style={s({
                        background: `${C.violet}22`,
                        border: `1px solid ${C.violet}55`,
                        borderRadius: 3, padding: '1px 4px',
                        fontSize: 9, color: C.violet,
                        fontFamily: 'IBM Plex Mono,monospace',
                        cursor: 'grab',
                        marginBottom: 2,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        userSelect: 'none',
                      })}
                    >
                      {new Date(room.scheduled_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} {room.title}
                    </div>
                  ))}
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* Hover preview popup */}
      {hover && hoverRooms.length > 0 && (
        <div
          style={s({
            position: 'fixed',
            left: Math.min(hover.x + 8, window.innerWidth - 240),
            top: hover.y,
            zIndex: 200,
            background: C.bg3,
            border: `1px solid ${C.borderHi}`,
            borderRadius: 8,
            padding: 12,
            width: 220,
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
            pointerEvents: 'none',
          })}
        >
          {hoverRooms.map(r => (
            <div key={r.id} style={s({ marginBottom: 10 })}>
              <div style={s({ fontSize: 12, fontWeight: 600, color: C.snow, marginBottom: 2 })}>{r.title}</div>
              <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.dim, marginBottom: 2 })}>
                {new Date(r.scheduled_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {r.duration_mins}min
              </div>
              <div style={s({ display: 'flex', gap: 4, flexWrap: 'wrap' })}>
                {r.platforms?.map(p => (
                  <span key={p} style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.sky, background: `${C.sky}18`, padding: '1px 5px', borderRadius: 10 })}>{p}</span>
                ))}
                {r.guest_count > 0 && (
                  <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.emerald, background: `${C.emerald}18`, padding: '1px 5px', borderRadius: 10 })}>{r.guest_count} guests</span>
                )}
              </div>
              {r.tier !== 'public' && (
                <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.amber, background: `${C.amber}18`, padding: '1px 5px', borderRadius: 10 })}>{r.tier}</span>
              )}
            </div>
          ))}
        </div>
      )}

      {rooms.length === 0 && (
        <EmptyState icon="📅" text="No streams scheduled this month" />
      )}
    </div>
  );
}

function ContentPage() {
  const { workspace, can } = useWorkspace();
  const [tab, setTab] = useState<'pipeline' | 'script' | 'schedule'>('pipeline');
  const [posts, setPosts] = useState<VideoPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState<string | null>(null);
  const [newPostTitle, setNewPostTitle] = useState('');
  const [creatingPost, setCreatingPost] = useState(false);

  // Script writer state
  const [topic, setTopic] = useState('');
  const [format, setFormat] = useState('stream');
  const [tone, setTone] = useState('casual');
  const [scriptLoading, setScriptLoading] = useState(false);
  const [outline, setOutline] = useState<ScriptOutline | null>(null);
  const [scriptErr, setScriptErr] = useState('');

  useEffect(() => {
    if (!workspace) return;
    workspaceApi(`/workspaces/${workspace.id}/videoposts`)
      .then(r => { if (Array.isArray(r)) setPosts(r); })
      .catch(() => null)
      .finally(() => setLoading(false));
  }, [workspace?.id]);

  async function moveStage(postId: string, stage: string) {
    if (!workspace) return;
    setMoving(postId);
    try {
      await workspaceApi(`/workspaces/${workspace.id}/videoposts/${postId}`, {
        method: 'PATCH',
        body: JSON.stringify({ pipeline_stage: stage }),
      });
      setPosts(prev => prev.map(p => p.id === postId ? { ...p, pipeline_stage: stage } : p));
    } catch { /* ignore */ }
    setMoving(null);
  }

  async function createPost(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace || !newPostTitle.trim()) return;
    setCreatingPost(true);
    const p = await workspaceApi(`/workspaces/${workspace.id}/videoposts`, {
      method: 'POST',
      body: JSON.stringify({ title: newPostTitle.trim() }),
    }).catch(() => null);
    if (p) setPosts(prev => [p, ...prev]);
    setNewPostTitle(''); setCreatingPost(false);
  }

  async function generateScript() {
    if (!topic.trim() || !workspace) return;
    setScriptLoading(true);
    setScriptErr('');
    setOutline(null);
    try {
      const r = await workspaceApi(`/workspaces/${workspace.id}/script`, {
        method: 'POST',
        body: JSON.stringify({ topic: topic.trim(), format, tone }),
      });
      setOutline(r?.outline ?? null);
    } catch (e: unknown) {
      setScriptErr(e instanceof Error ? e.message : 'Failed to generate script');
    }
    setScriptLoading(false);
  }

  const tabBtn = (id: 'pipeline' | 'script' | 'schedule', label: string) => (
    <button
      key={id}
      onClick={() => setTab(id)}
      style={s({
        fontFamily: 'IBM Plex Mono,monospace', fontSize: 11,
        padding: '5px 14px', borderRadius: 5, cursor: 'pointer',
        border: `1px solid ${tab === id ? C.goldDim : C.border}`,
        background: tab === id ? C.goldSoft : 'transparent',
        color: tab === id ? C.gold : C.dim,
      })}
    >{label}</button>
  );

  return (
    <div style={s({ padding: 24, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' })}>
      <div style={s({ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20, flexWrap: 'wrap' })}>
        <PageTitle style={{ marginBottom: 0 }}>Content</PageTitle>
        <div style={s({ display: 'flex', gap: 6 })}>
          {tabBtn('pipeline', '▤ Pipeline')}
          {tabBtn('schedule', '📅 Schedule')}
          {can('manage:content') && tabBtn('script', '✍️ Script Writer')}
        </div>
        {can('manage:content') && tab === 'pipeline' && (
          <form onSubmit={createPost} style={s({ marginLeft: 'auto', display: 'flex', gap: 6 })}>
            <input
              value={newPostTitle}
              onChange={e => setNewPostTitle(e.target.value)}
              placeholder="New post title…"
              style={s({ background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 5, padding: '5px 10px', color: C.snow, fontSize: 11, width: 180 })}
            />
            <button type="submit" disabled={creatingPost || !newPostTitle.trim()} style={s({ background: C.gold, border: 'none', borderRadius: 5, color: C.bg0, padding: '5px 12px', fontSize: 11, fontWeight: 600, cursor: 'pointer' })}>
              {creatingPost ? '…' : '+ Post'}
            </button>
          </form>
        )}
      </div>

      {tab === 'pipeline' && (
        loading ? <EmptyState icon="⏳" text="Loading…" /> :
        <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, flex: 1, minHeight: 0, overflowY: 'auto' })}>
          {PIPELINE_STAGES.map(stage => {
            const stagePosts = posts.filter(p => (p.pipeline_stage || 'draft') === stage.id);
            return (
              <div key={stage.id} style={s({
                background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8,
                display: 'flex', flexDirection: 'column', minHeight: 200,
              })}>
                {/* Column header */}
                <div style={s({
                  padding: '8px 12px', borderBottom: `2px solid ${stage.color}44`,
                  display: 'flex', alignItems: 'center', gap: 6,
                })}>
                  <span style={{ fontSize: 12 }}>{stage.icon}</span>
                  <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: stage.color, fontWeight: 700 })}>{stage.label}</span>
                  <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.muted, marginLeft: 'auto' })}>{stagePosts.length}</span>
                </div>
                {/* Cards */}
                <div style={s({ flex: 1, overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 6 })}>
                  {stagePosts.length === 0 ? (
                    <div style={s({ textAlign: 'center', color: C.muted, fontSize: 10, padding: '12px 0', fontFamily: 'IBM Plex Mono,monospace' })}>Empty</div>
                  ) : stagePosts.map(p => (
                    <div key={p.id} style={s({
                      background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 6, padding: '8px 10px',
                      opacity: moving === p.id ? 0.5 : 1,
                    })}>
                      <div style={s({ fontSize: 12, fontWeight: 600, color: C.snow, marginBottom: 4, lineHeight: 1.3 })}>{p.title || 'Untitled'}</div>
                      <div style={s({ fontSize: 10, color: C.muted, marginBottom: 6 })}>{new Date(p.created_at).toLocaleDateString()} · {p.view_count} views</div>
                      {p.paywall && <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.gold, background: `${C.gold}18`, padding: '1px 5px', borderRadius: 3, marginRight: 4 })}>PAYWALL</span>}
                      {/* Move buttons */}
                      <div style={s({ display: 'flex', gap: 3, marginTop: 6, flexWrap: 'wrap' })}>
                        {PIPELINE_STAGES.filter(st => st.id !== stage.id).map(st => (
                          <button
                            key={st.id}
                            onClick={() => moveStage(p.id, st.id)}
                            disabled={moving === p.id}
                            style={s({
                              fontFamily: 'IBM Plex Mono,monospace', fontSize: 8,
                              padding: '2px 6px', borderRadius: 3, cursor: 'pointer',
                              border: `1px solid ${st.color}66`,
                              background: `${st.color}11`,
                              color: st.color,
                            })}
                          >→ {st.label}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'schedule' && workspace && (
        <ScheduleCalendar workspaceId={workspace.id} />
      )}

      {tab === 'script' && (
        <div style={s({ display: 'flex', gap: 20, flex: 1, minHeight: 0, overflow: 'hidden' })}>
          {/* Input panel */}
          <div style={s({ width: 280, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 12 })}>
            <SectionTitle>Generate Script Outline</SectionTitle>
            <div>
              <label style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted, display: 'block', marginBottom: 4 })}>Topic / Title</label>
              <input
                value={topic}
                onChange={e => setTopic(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') generateScript(); }}
                placeholder="e.g. How I built my streaming setup"
                style={s({ width: '100%', background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 6, padding: '8px 10px', color: C.snow, fontSize: 12, boxSizing: 'border-box' })}
              />
            </div>
            <div>
              <label style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted, display: 'block', marginBottom: 4 })}>Format</label>
              <select value={format} onChange={e => setFormat(e.target.value)}
                style={s({ width: '100%', background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 6, padding: '8px 10px', color: C.snow, fontSize: 12 })}>
                <option value="stream">Live stream segment</option>
                <option value="reel">Short-form reel (60–90s)</option>
                <option value="youtube">Long-form YouTube</option>
              </select>
            </div>
            <div>
              <label style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted, display: 'block', marginBottom: 4 })}>Tone</label>
              <select value={tone} onChange={e => setTone(e.target.value)}
                style={s({ width: '100%', background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 6, padding: '8px 10px', color: C.snow, fontSize: 12 })}>
                <option value="casual">Casual &amp; conversational</option>
                <option value="hype">High-energy &amp; hype</option>
                <option value="educational">Educational &amp; informative</option>
                <option value="professional">Professional &amp; polished</option>
              </select>
            </div>
            <button
              onClick={generateScript}
              disabled={scriptLoading || !topic.trim()}
              style={s({
                background: scriptLoading || !topic.trim() ? C.bg3 : C.gold,
                color: scriptLoading || !topic.trim() ? C.dim : C.bg0,
                border: 'none', borderRadius: 6, padding: '10px 0',
                fontSize: 13, fontWeight: 700, cursor: scriptLoading ? 'wait' : 'pointer',
                width: '100%',
              })}
            >{scriptLoading ? 'Generating…' : '✍️ Generate Outline'}</button>
            {scriptErr && <div style={s({ fontSize: 11, color: C.crimson })}>{scriptErr}</div>}
          </div>

          {/* Output panel */}
          <div style={s({ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 })}>
            {!outline ? (
              <EmptyState icon="✍️" text="Enter a topic and generate your stream outline" />
            ) : outline.raw ? (
              <pre style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 11, color: C.snow, whiteSpace: 'pre-wrap', background: C.bg2, borderRadius: 8, padding: 16 })}>{outline.raw}</pre>
            ) : (
              <>
                {outline.hook && (
                  <div style={s({ background: C.bg2, border: `1px solid ${C.goldDim}`, borderRadius: 8, padding: 14 })}>
                    <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.gold, marginBottom: 6 })}>🎣 Hook</div>
                    <div style={s({ fontSize: 13, color: C.snow, fontStyle: 'italic', lineHeight: 1.5 })}>"{outline.hook}"</div>
                  </div>
                )}
                {outline.intro && (
                  <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, padding: 14 })}>
                    <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.sky, marginBottom: 6 })}>📣 Intro</div>
                    <div style={s({ fontSize: 12, color: C.ghost, lineHeight: 1.5 })}>{outline.intro}</div>
                  </div>
                )}
                {outline.sections?.map((sec, i) => (
                  <div key={i} style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, padding: 14 })}>
                    <div style={s({ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 })}>
                      <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.dim })}>{String(i + 1).padStart(2, '0')}</span>
                      <span style={s({ fontSize: 13, fontWeight: 600, color: C.snow })}>{sec.title}</span>
                      {sec.duration && <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.amber, marginLeft: 'auto' })}>{sec.duration}</span>}
                    </div>
                    <ul style={s({ margin: 0, paddingLeft: 16 })}>
                      {sec.points.map((pt, j) => (
                        <li key={j} style={s({ fontSize: 12, color: C.ghost, marginBottom: 3, lineHeight: 1.4 })}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                ))}
                {outline.cta && (
                  <div style={s({ background: C.bg2, border: `1px solid ${C.emerald}44`, borderRadius: 8, padding: 14 })}>
                    <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.emerald, marginBottom: 6 })}>🏁 CTA</div>
                    <div style={s({ fontSize: 12, color: C.ghost, lineHeight: 1.5 })}>{outline.cta}</div>
                  </div>
                )}
                {outline.hashtags && outline.hashtags.length > 0 && (
                  <div style={s({ display: 'flex', gap: 6, flexWrap: 'wrap' })}>
                    {outline.hashtags.map((tag, i) => (
                      <span key={i} style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.sky, background: `${C.sky}18`, padding: '2px 8px', borderRadius: 12 })}>#{tag.replace(/^#/, '')}</span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Analytics page ────────────────────────────────────────

type AnalyticsSummary = {
  revenue: { gross_cents: number; platform_cents: number; creator_cents: number; entry_count: number };
  streams: { total: number; total_secs: number };
  content: { total_views: number; post_count: number };
};

type StreamSession = {
  id: string;
  stream_key: string;
  started_at: string;
  ended_at: string | null;
  duration_secs: number;
};

function AnalyticsPage() {
  const { workspace } = useWorkspace();
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [sessions, setSessions] = useState<StreamSession[]>([]);
  const [raids, setRaids] = useState<{ incoming: Raid[]; outgoing: Raid[] }>({ incoming: [], outgoing: [] });

  useEffect(() => {
    if (!workspace) return;
    Promise.allSettled([
      workspaceApi(`/workspaces/${workspace.id}/analytics/summary`),
      workspaceApi(`/workspaces/${workspace.id}/sessions?limit=10`),
      workspaceApi(`/workspaces/${workspace.id}/raids`),
    ]).then(([sum, sess, raidRes]) => {
      if (sum.status === 'fulfilled' && sum.value?.revenue) setData(sum.value);
      if (sess.status === 'fulfilled' && Array.isArray(sess.value)) setSessions(sess.value);
      if (raidRes.status === 'fulfilled' && raidRes.value?.incoming) setRaids(raidRes.value);
    });
  }, [workspace?.id]);

  function fmtMoney(cents: number) {
    return `$${(cents / 100).toFixed(2)}`;
  }

  function fmtDur(secs: number) {
    if (secs < 60) return `${secs}s`;
    if (secs < 3600) return `${Math.round(secs / 60)}m`;
    return `${(secs / 3600).toFixed(1)}h`;
  }

  return (
    <div style={s({ padding: 24 })}>
      <PageTitle>Analytics</PageTitle>
      {!data ? (
        <EmptyState icon="◎" text="No stream data yet" />
      ) : (
        <>
          <SectionTitle>Revenue (all-time)</SectionTitle>
          <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12, marginBottom: 28 })}>
            <StatCard label="Gross Revenue" value={fmtMoney(data.revenue.gross_cents)} color={C.gold} />
            <StatCard label="Creator Earnings" value={fmtMoney(data.revenue.creator_cents)} color={C.emerald} />
            <StatCard label="Platform Fee (10%)" value={fmtMoney(data.revenue.platform_cents)} color={C.dim} />
            <StatCard label="Tip / Gift Events" value={String(data.revenue.entry_count)} />
          </div>

          <SectionTitle>Streams</SectionTitle>
          <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12, marginBottom: 28 })}>
            <StatCard label="Total Streams" value={String(data.streams.total)} />
            <StatCard label="Total Airtime" value={fmtDur(data.streams.total_secs)} color={C.sky} />
          </div>

          <SectionTitle>Content</SectionTitle>
          <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12, marginBottom: 28 })}>
            <StatCard label="Video Posts" value={String(data.content.post_count)} />
            <StatCard label="Total Views" value={data.content.total_views.toLocaleString()} color={C.violet} />
          </div>
        </>
      )}

      {/* Stream sessions history */}
      {sessions.length > 0 && (
        <>
          <SectionTitle>Recent Sessions</SectionTitle>
          <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden', marginBottom: 28 })}>
            {sessions.map((sess, i) => {
              const isLive = !sess.ended_at;
              return (
                <div key={sess.id} style={s({ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderBottom: i < sessions.length - 1 ? `1px solid ${C.border}` : 'none' })}>
                  <span style={s({ fontSize: 11, lineHeight: 1 })}>{isLive ? '🔴' : '⚫'}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.ghost, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>{sess.stream_key}</div>
                    <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.muted, marginTop: 2 })}>
                      {new Date(sess.started_at).toLocaleDateString()} {new Date(sess.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                  <div style={s({ textAlign: 'right', flexShrink: 0 })}>
                    <div style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 18, color: isLive ? C.crimson : C.sky, lineHeight: 1 })}>{fmtDur(sess.duration_secs)}</div>
                    {isLive && <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.crimson })}>LIVE</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Raids */}
      {(raids.incoming.length > 0 || raids.outgoing.length > 0) && (
        <>
          <SectionTitle>Raids</SectionTitle>
          <div style={s({ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 28 })}>
            {[
              { label: 'Incoming', data: raids.incoming, keyField: 'from_stream_key' as const, color: C.violet },
              { label: 'Outgoing', data: raids.outgoing, keyField: 'to_stream_key' as const, color: C.sky },
            ].map(({ label, data: raidList, keyField, color }) => (
              <div key={label} style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden' })}>
                <div style={s({ padding: '8px 12px', borderBottom: `1px solid ${C.border}`, fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase', color })}>{label} ({raidList.length})</div>
                {raidList.length === 0 ? (
                  <div style={s({ padding: '10px 14px', fontSize: 11, color: C.muted, fontFamily: 'IBM Plex Mono,monospace' })}>None yet</div>
                ) : raidList.map((r, i) => (
                  <div key={r.id} style={s({ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', borderBottom: i < raidList.length - 1 ? `1px solid ${C.border}` : 'none' })}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.ghost, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>{r[keyField]?.slice(0, 16)}…</div>
                      {r.message && <div style={s({ fontSize: 10, color: C.dim, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>{r.message}</div>}
                    </div>
                    <span style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 20, color, lineHeight: 1, flexShrink: 0 })}>{r.viewer_count}</span>
                    <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 8, color: C.muted, flexShrink: 0 })}>{timeAgo(r.sent_at)}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ── Monetization page ─────────────────────────────────────

const PLATFORM_PLANS = [
  { id: 'free',    label: 'Free',    price: '$0/mo',   panels: 1, color: C.dim,    features: ['Solo stream only'] },
  { id: 'creator', label: 'Creator', price: '$19/mo',  panels: 3, color: C.gold,   features: ['3-panel', 'Paywall', 'Video posts'] },
  { id: 'pro',     label: 'Pro',     price: '$49/mo',  panels: 6, color: C.sky,    features: ['6-panel', 'AURA AI', 'Audio rooms'] },
  { id: 'studio',  label: 'Studio',  price: '$149/mo', panels: 9, color: C.violet, features: ['9-panel', 'White-label embed', 'Analytics'] },
];

const VIEWER_TIERS = [
  { name: 'Fan',         cents: 500,  color: C.dim },
  { name: 'Supporter',   cents: 1000, color: C.gold },
  { name: 'Ride or Die', cents: 2000, color: C.crimson },
];

const DIRECT_PAY_LINKS = [
  { platform: 'PayPal',  icon: '💳', placeholder: 'paypal.me/yourname' },
  { platform: 'CashApp', icon: '💚', placeholder: '$yourcashtag' },
  { platform: 'Venmo',   icon: '💜', placeholder: '@yourvenmo' },
  { platform: 'Zelle',   icon: '💙', placeholder: 'email or phone' },
  { platform: 'Chime',   icon: '🟢', placeholder: '$yourchimetag' },
];

function MonetizationPage() {
  const { workspace } = useWorkspace();
  const [plan, setPlan] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ revenue: { gross_cents: number; creator_cents: number } } | null>(null);
  const [directLinks, setDirectLinks] = useState<Record<string, string>>({});
  const [savingLinks, setSavingLinks] = useState(false);
  const [linksSaved, setLinksSaved] = useState(false);

  useEffect(() => {
    // Platform tier
    const token = localStorage.getItem('token');
    if (token) {
      fetch('/api/tiers/me', { headers: { Authorization: `Bearer ${token}` } })
        .then(r => r.json())
        .then(d => { if (d?.data?.plan) setPlan(d.data.plan); })
        .catch(() => null);
    }
    // Revenue summary
    if (workspace) {
      workspaceApi(`/workspaces/${workspace.id}/analytics/summary`)
        .then(r => r?.revenue ? setSummary(r) : null)
        .catch(() => null);
      // Load saved direct payment links from workspace settings
      workspaceApi(`/workspaces/${workspace.id}`)
        .then(ws => { if (ws?.brand_colors?.direct_links) setDirectLinks(ws.brand_colors.direct_links); })
        .catch(() => null);
    }
  }, [workspace?.id]);

  async function saveLinks() {
    if (!workspace) return;
    setSavingLinks(true);
    await workspaceApi(`/workspaces/${workspace.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ brand_colors: { direct_links: directLinks } }),
    });
    setSavingLinks(false); setLinksSaved(true);
    setTimeout(() => setLinksSaved(false), 2000);
  }

  const currentPlan = PLATFORM_PLANS.find(p => p.id === (plan ?? 'free')) ?? PLATFORM_PLANS[0];

  return (
    <div style={s({ padding: 24, maxWidth: 720 })}>
      <PageTitle>Monetization</PageTitle>

      {/* Revenue summary */}
      {summary && (
        <>
          <SectionTitle>Revenue Summary</SectionTitle>
          <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10, marginBottom: 24 })}>
            <StatCard label="Gross Revenue" value={`$${(summary.revenue.gross_cents / 100).toFixed(2)}`} color={C.gold} />
            <StatCard label="Your Earnings (90%)" value={`$${(summary.revenue.creator_cents / 100).toFixed(2)}`} color={C.emerald} />
            <StatCard label="Platform Fee (10%)" value={`$${(Math.floor(summary.revenue.gross_cents * 0.10) / 100).toFixed(2)}`} color={C.dim} />
          </div>
        </>
      )}

      {/* Platform plan */}
      <SectionTitle>Platform Plan</SectionTitle>
      <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10, marginBottom: 24 })}>
        {PLATFORM_PLANS.map(p => (
          <div key={p.id} style={s({
            background: p.id === currentPlan.id ? `${p.color}12` : C.bg2,
            border: `1px solid ${p.id === currentPlan.id ? p.color : C.border}`,
            borderRadius: 8, padding: '12px 14px',
            opacity: p.id === currentPlan.id ? 1 : 0.6,
          })}>
            <div style={s({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 })}>
              <span style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 16, letterSpacing: '0.06em', color: p.color })}>{p.label}</span>
              {p.id === currentPlan.id && <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: p.color, background: `${p.color}18`, padding: '1px 5px', borderRadius: 3 })}>ACTIVE</span>}
            </div>
            <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 11, color: C.ghost, marginBottom: 6 })}>{p.price}</div>
            <div style={s({ fontSize: 11, color: C.dim })}>Up to {p.panels} panels</div>
            {p.features.map(f => (
              <div key={f} style={s({ fontSize: 10, color: C.muted, marginTop: 2 })}>· {f}</div>
            ))}
          </div>
        ))}
      </div>
      <div style={s({ fontSize: 12, color: C.dim, marginBottom: 28 })}>
        To upgrade your plan, visit <a href="https://seewhylive.online/pricing" target="_blank" rel="noopener noreferrer" style={{ color: C.sky }}>seewhylive.online/pricing</a>
      </div>

      {/* Viewer subscription tiers */}
      <SectionTitle>Viewer Subscription Tiers</SectionTitle>
      <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden', marginBottom: 24 })}>
        {VIEWER_TIERS.map((t, i) => (
          <div key={t.name} style={s({ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderBottom: i < VIEWER_TIERS.length - 1 ? `1px solid ${C.border}` : 'none' })}>
            <div style={s({ flex: 1 })}>
              <div style={s({ fontSize: 13, color: C.snow, fontWeight: 500 })}>{t.name}</div>
              <div style={s({ fontSize: 11, color: C.dim })}>Viewer subscribes for ${(t.cents / 100).toFixed(2)}/month</div>
            </div>
            <div style={s({ textAlign: 'right' })}>
              <div style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 20, color: t.color })}>${(t.cents / 100).toFixed(2)}</div>
              <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.dim })}>
                You earn ${((t.cents - Math.floor(t.cents * 0.10)) / 100).toFixed(2)}
              </div>
            </div>
          </div>
        ))}
        <div style={s({ padding: '10px 14px', background: `${C.goldSoft}`, borderTop: `1px solid ${C.border}` })}>
          <div style={s({ fontSize: 11, color: C.dim })}>Platform fee: 10% — you keep 90% of every subscription. Configure custom tier perks in <a href="/seewhy/subscribers" style={{ color: C.gold }}>Subscribers</a>.</div>
        </div>
      </div>

      {/* Direct payment links */}
      <SectionTitle>Direct Payment Links <span style={{ fontSize: 10, color: C.emerald, fontFamily: 'IBM Plex Mono,monospace' }}>NO FEE</span></SectionTitle>
      <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden', marginBottom: 12 })}>
        {DIRECT_PAY_LINKS.map((lnk, i) => (
          <div key={lnk.platform} style={s({ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: i < DIRECT_PAY_LINKS.length - 1 ? `1px solid ${C.border}` : 'none' })}>
            <span style={{ fontSize: 16 }}>{lnk.icon}</span>
            <span style={s({ fontSize: 12, color: C.ghost, width: 70, flexShrink: 0 })}>{lnk.platform}</span>
            <input
              value={directLinks[lnk.platform] ?? ''}
              onChange={e => setDirectLinks(prev => ({ ...prev, [lnk.platform]: e.target.value }))}
              placeholder={lnk.placeholder}
              style={s({ flex: 1, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 4, padding: '5px 9px', color: C.snow, fontSize: 12 })}
            />
          </div>
        ))}
      </div>
      <div style={s({ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 })}>
        <button onClick={saveLinks} disabled={savingLinks}
          style={s({ background: C.gold, color: C.bg0, border: 'none', borderRadius: 6, padding: '7px 18px', fontWeight: 600, fontSize: 12, cursor: 'pointer' })}>
          {savingLinks ? 'Saving…' : 'Save Links'}
        </button>
        {linksSaved && <span style={{ fontSize: 11, color: C.emerald }}>✓ Saved</span>}
      </div>
      <div style={s({ fontSize: 11, color: C.muted })}>These appear as buttons on your watch page. Direct payments go to you with no platform fee.</div>
    </div>
  );
}


// ── Shared UI ─────────────────────────────────────────────

function PageTitle({ children, style }: { children: React.ReactNode; style?: CSSProperties }) {
  return (
    <div style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 28, letterSpacing: '0.07em', color: C.snow, marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10, ...style })}>
      <span style={{ flex: 1 }}>{children}</span>
      <div style={{ width: 40, height: 2, background: `linear-gradient(90deg, ${C.goldDim}, transparent)`, borderRadius: 1, flexShrink: 0 }} />
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.dim, marginBottom: 8 })}>{children}</div>;
}

function StatCard({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div
      className="sw-stat-card"
      style={s({
        background: `linear-gradient(135deg, ${C.bg2} 0%, ${C.bg1} 100%)`,
        border: `1px solid ${C.border}`,
        borderTop: `2px solid ${color ?? C.borderHi}`,
        borderRadius: 10,
        padding: '14px 16px',
        boxShadow: '0 2px 10px rgba(0,0,0,0.3)',
      })}
    >
      <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.dim, marginBottom: 8 })}>{label}</div>
      <div style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 30, letterSpacing: '0.03em', color: color ?? C.snow, lineHeight: 1 })}>{value}</div>
    </div>
  );
}

function EmptyState({ icon, text }: { icon: string; text: string }) {
  return (
    <div style={s({ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '32px 16px', gap: 8 })}>
      <span style={{ fontSize: 24 }}>{icon}</span>
      <span style={s({ fontSize: 12, color: C.dim })}>{text}</span>
    </div>
  );
}

// ── Create workspace onboarding ───────────────────────────

function NoWorkspace({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);

  async function create() {
    if (!name.trim()) return;
    setCreating(true);
    await workspaceApi('/workspaces', { method: 'POST', body: JSON.stringify({ name: name.trim() }) });
    setCreating(false);
    onCreated();
  }

  return (
    <div style={s({ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: C.bg0 })}>
      <div style={s({ background: C.bg2, border: `1px solid ${C.borderHi}`, borderRadius: 12, padding: 36, width: 380, maxWidth: '90vw', textAlign: 'center' })}>
        <div style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 28, letterSpacing: '0.08em', color: C.gold, marginBottom: 8 })}>Create Your Workspace</div>
        <p style={s({ fontSize: 13, color: C.dim, marginBottom: 20 })}>Name your creator space to get started.</p>
        <input value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && create()}
          placeholder="e.g. T-Smooth Productions"
          style={s({ width: '100%', background: C.bg3, border: `1px solid ${C.borderHi}`, borderRadius: 6, padding: '10px 12px', color: C.snow, fontSize: 14, marginBottom: 14 })} />
        <button onClick={create} disabled={creating || !name.trim()}
          style={s({ width: '100%', background: C.gold, color: C.bg0, border: 'none', borderRadius: 7, padding: '11px', fontWeight: 700, fontSize: 14, cursor: 'pointer' })}>
          {creating ? 'Creating…' : 'Create Workspace →'}
        </button>
      </div>
    </div>
  );
}

// ── Bottom nav (mobile) ───────────────────────────────────

const BOTTOM_NAV_ITEMS = NAV_ITEMS.slice(0, 4);

function BottomNav({
  page, setPage, live, onMore,
}: {
  page: string;
  setPage: (p: string) => void;
  live: boolean;
  onMore: () => void;
}) {
  const { can } = useWorkspace();
  const isMoreActive = NAV_ITEMS.slice(4).some(n => n.id === page);
  return (
    <div
      className="sw-bottom-nav"
      style={s({
        position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 80,
        background: 'rgba(11,9,17,0.97)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        borderTop: `1px solid ${C.borderHi}`,
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        alignItems: 'stretch',
      })}
    >
      {BOTTOM_NAV_ITEMS.map(item => {
        const active = page === item.id;
        const allowed = can(item.action);
        return (
          <button
            key={item.id}
            className="sw-bnav-item sw-ripple"
            onClick={allowed ? () => setPage(item.id) : undefined}
            style={s({
              flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
              justifyContent: 'center', gap: 3, padding: '10px 4px',
              background: 'none', border: 'none',
              cursor: allowed ? 'pointer' : 'default',
              color: active ? C.gold : (allowed ? C.ghost : C.muted),
              opacity: allowed ? 1 : 0.4,
              borderTop: active ? `2px solid ${C.gold}` : '2px solid transparent',
              marginTop: -1,
            })}
          >
            <span style={{ fontSize: 18, lineHeight: 1 }}>{item.icon}</span>
            <span style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 7, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              {item.id === 'live' && live ? '🔴' : item.label.split(' ')[0]}
            </span>
          </button>
        );
      })}
      <button
        className="sw-bnav-item sw-ripple"
        onClick={onMore}
        style={s({
          flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
          justifyContent: 'center', gap: 3, padding: '10px 4px',
          background: 'none', border: 'none', cursor: 'pointer',
          color: isMoreActive ? C.gold : C.ghost,
          borderTop: isMoreActive ? `2px solid ${C.gold}` : '2px solid transparent',
          marginTop: -1,
        })}
      >
        <span style={{ fontSize: 18, lineHeight: 1 }}>⊹</span>
        <span style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 7, letterSpacing: '0.08em', textTransform: 'uppercase' }}>More</span>
      </button>
    </div>
  );
}

// ── Mobile nav sheet (drawer) ─────────────────────────────

function MobileNavSheet({ page, setPage, onClose }: { page: string; setPage: (p: string) => void; onClose: () => void }) {
  const { can } = useWorkspace();
  const MORE_ITEMS = NAV_ITEMS.slice(4);
  const [translateY, setTranslateY] = useState(0);
  const dragStartY = useRef(0);
  const dragging = useRef(false);

  function onTouchStart(e: React.TouchEvent) {
    dragStartY.current = e.touches[0].clientY;
    dragging.current = true;
  }
  function onTouchMove(e: React.TouchEvent) {
    if (!dragging.current) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    if (dy > 0) setTranslateY(dy);
  }
  function onTouchEnd() {
    dragging.current = false;
    if (translateY > 100) { onClose(); } else { setTranslateY(0); }
  }

  return (
    <>
      <div
        className="sw-sheet-backdrop"
        onClick={onClose}
        style={s({ position: 'fixed', inset: 0, background: 'rgba(8,7,10,0.78)', backdropFilter: 'blur(5px)', WebkitBackdropFilter: 'blur(5px)', zIndex: 88 })}
      />
      <div
        className="sw-sheet-overlay sw-scroll"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        style={s({
          position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 89,
          background: `linear-gradient(180deg, ${C.bg3} 0%, ${C.bg2} 100%)`,
          borderTop: `1px solid ${C.borderHi}`,
          borderRadius: '20px 20px 0 0',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          maxHeight: '75vh',
          overflowY: 'auto',
          transform: `translateY(${translateY}px)`,
          transition: dragging.current ? 'none' : 'transform 0.25s cubic-bezier(0.32,0.72,0,1)',
        })}
      >
        <div style={s({ display: 'flex', justifyContent: 'center', padding: '12px 0 6px' })}>
          <div style={{ width: 40, height: 4, borderRadius: 2, background: C.borderHi }} />
        </div>
        <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.12em', color: C.muted, padding: '10px 20px 4px' })}>MANAGE</div>
        {MORE_ITEMS.map(item => {
          const active = page === item.id;
          const allowed = can(item.action);
          return (
            <button
              key={item.id}
              className="sw-ripple"
              onClick={() => { if (allowed) { setPage(item.id); onClose(); } }}
              style={s({
                width: '100%', display: 'flex', alignItems: 'center', gap: 14,
                padding: '14px 20px',
                background: active ? C.goldSoft : 'transparent',
                border: 'none', borderBottom: `1px solid ${C.border}`,
                cursor: allowed ? 'pointer' : 'default',
                color: active ? C.gold : (allowed ? C.snow : C.muted),
                fontSize: 14, opacity: allowed ? 1 : 0.4,
              })}
            >
              <span style={{ fontSize: 18, width: 24, textAlign: 'center', flexShrink: 0 }}>{item.icon}</span>
              <span style={{ flex: 1, textAlign: 'left' }}>{item.label}</span>
              {active && <span style={{ color: C.gold, fontSize: 14 }}>✓</span>}
              {!allowed && <span style={{ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.muted }}>locked</span>}
            </button>
          );
        })}
        <div style={{ height: 24 }} />
      </div>
    </>
  );
}

// ── Mini audio player (WHEP) ──────────────────────────────

function WhepPreview({ streamKey }: { streamKey: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let pc: RTCPeerConnection | null = null;
    let cancelled = false;
    setFailed(false);
    connectWhep(streamKey)
      .then(conn => {
        if (cancelled) { conn.pc.close(); return; }
        pc = conn.pc;
        if (videoRef.current) videoRef.current.srcObject = conn.stream;
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; pc?.close(); };
  }, [streamKey]);

  if (failed) {
    return <div style={s({ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted, fontSize: 11 })}>Preview unavailable</div>;
  }
  return <video ref={videoRef} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'contain' }} />;
}

function MiniAudioPlayer({ streamKey, live, isMobile }: { streamKey: string | null; live: boolean; isMobile: boolean }) {
  const [state, setState] = useState<'idle' | 'connecting' | 'playing' | 'error'>('idle');
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [vol, setVol] = useState(1);

  async function play() {
    if (!streamKey) return;
    setState('connecting');
    try {
      const { pc, stream } = await connectWhep(streamKey, { video: false });
      pcRef.current = pc;
      if (audioRef.current) {
        audioRef.current.srcObject = stream;
        audioRef.current.volume = vol;
        await audioRef.current.play();
      }
      setState('playing');
    } catch {
      setState('error');
      setTimeout(() => setState('idle'), 3000);
    }
  }

  function stop() {
    pcRef.current?.close();
    pcRef.current = null;
    if (audioRef.current) { audioRef.current.srcObject = null; audioRef.current.pause(); }
    setState('idle');
  }

  useEffect(() => () => { pcRef.current?.close(); }, []);
  useEffect(() => { if (audioRef.current) audioRef.current.volume = vol; }, [vol]);
  useEffect(() => { if (!live && state === 'playing') stop(); }, [live]);

  if (!live || !streamKey) return null;

  const posStyle: CSSProperties = isMobile
    ? { left: 0, right: 0, bottom: 'calc(60px + env(safe-area-inset-bottom, 0px))' }
    : { right: 20, bottom: 20, left: 'auto', width: 300, borderRadius: 12 };

  return (
    <div
      className="sw-mini-player sw-glass"
      style={s({
        position: 'fixed',
        ...posStyle,
        background: 'rgba(17,15,24,0.95)',
        border: `1px solid ${C.goldDim}`,
        zIndex: 83,
        display: 'flex', alignItems: 'center', gap: 10,
        padding: '8px 14px',
      })}
    >
      <audio ref={audioRef} />
      <LiveDot />
      <div style={s({ flex: 1, minWidth: 0 })}>
        <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.crimson, letterSpacing: '0.08em' })}>LIVE AUDIO</div>
        <div style={s({ fontSize: 11, color: C.ghost, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' })}>{streamKey.slice(0, 14)}…</div>
      </div>
      <input
        type="range" min={0} max={1} step={0.05} value={vol}
        onChange={e => setVol(Number(e.target.value))}
        style={{ width: 48, accentColor: C.gold, cursor: 'pointer' } as CSSProperties}
        title="Volume"
      />
      <button
        className="sw-ripple"
        onClick={state === 'playing' ? stop : play}
        disabled={state === 'connecting'}
        style={s({
          width: 36, height: 36, borderRadius: '50%', border: 'none', cursor: 'pointer',
          background: state === 'playing' ? `rgba(240,62,62,0.15)` : C.goldSoft,
          color: state === 'playing' ? C.crimson : (state === 'error' ? C.amber : C.gold),
          fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        })}
      >
        {state === 'connecting' ? '⌛' : state === 'playing' ? '⏸' : state === 'error' ? '⚠' : '▶'}
      </button>
    </div>
  );
}

// ── Root dashboard shell ──────────────────────────────────

function DashboardShell() {
  const { workspace, loading, refresh } = useWorkspace();
  const [page, setPage] = useState('overview');
  const [showMore, setShowMore] = useState(false);
  const [liveStatus, setLiveStatus] = useState<{ live: boolean; stream_key: string | null }>({ live: false, stream_key: null });
  const isMobile = useWindowWidth() < 768;
  const pageIds = NAV_ITEMS.map(n => n.id);
  const { onTouchStart, onTouchEnd } = useSwipeNav(pageIds, page, setPage);

  useGlobalKeydown('l', useCallback(() => setPage('live'), []));
  useGlobalKeydown('s', useCallback(() => setPage('content'), []));
  useGlobalKeydown('o', useCallback(() => setPage('overview'), []));

  useEffect(() => {
    if (!workspace) return;
    let cancelled = false;
    const poll = () => {
      workspaceApi(`/workspaces/${workspace.id}/live-status`)
        .then(d => { if (!cancelled && d) setLiveStatus({ live: d.live === true, stream_key: d.stream_key ?? null }); })
        .catch(() => null);
    };
    poll();
    const id = setInterval(poll, 10_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [workspace?.id]);

  if (loading) {
    return (
      <div style={s({ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: C.bg0 })}>
        <div style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 20, color: C.goldDim, letterSpacing: '0.08em', animation: 'blink 1.4s ease-in-out infinite' })}>Loading…</div>
      </div>
    );
  }

  if (!workspace) return <NoWorkspace onCreated={refresh} />;

  const pageMap: Record<string, React.ReactNode> = {
    overview:     <OverviewPage />,
    live:         <LiveControlPage />,
    content:      <ContentPage />,
    analytics:    <AnalyticsPage />,
    monetization: <MonetizationPage />,
    team:         <TeamPage />,
    settings:     <SettingsPage />,
  };

  return (
    <div style={s({ display: 'flex', flexDirection: 'column', height: '100vh', background: C.bg0, fontFamily: 'DM Sans,system-ui,sans-serif' })}>
      <div style={s({ display: 'flex', flex: 1, minHeight: 0 })}>
        <LeftRail page={page} setPage={setPage} live={liveStatus.live} />
        <div style={s({ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 })}>
          <TopHeader page={page} setPage={setPage} liveStatus={liveStatus} />
          <div
            key={page}
            className="sw-page-content sw-scroll sw-page-enter"
            style={s({ flex: 1, overflowY: 'auto' })}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            {pageMap[page] ?? <OverviewPage />}
          </div>
        </div>
      </div>

      {isMobile && (
        <BottomNav page={page} setPage={setPage} live={liveStatus.live} onMore={() => setShowMore(true)} />
      )}
      {isMobile && showMore && (
        <MobileNavSheet page={page} setPage={setPage} onClose={() => setShowMore(false)} />
      )}
      <MiniAudioPlayer streamKey={liveStatus.stream_key} live={liveStatus.live} isMobile={isMobile} />
    </div>
  );
}

// ── Export ────────────────────────────────────────────────

export default function WorkspaceDashboard({ slug }: { slug?: string }) {
  return (
    <WorkspaceProvider slug={slug}>
      <style>{DASHBOARD_CSS}</style>
      <DashboardShell />
    </WorkspaceProvider>
  );
}
