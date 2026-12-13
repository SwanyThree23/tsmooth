import React, { useState, useEffect, useRef, CSSProperties } from 'react';
import { C } from './design';
import { WorkspaceProvider, useWorkspace, Workspace, workspaceApi } from '../../context/WorkspaceContext';

// ── Helpers ─────────────────────────────────────────────

const s = (obj: CSSProperties): CSSProperties => obj;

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

function LeftRail({ page, setPage }: { page: string; setPage: (p: string) => void }) {
  const { can, workspace } = useWorkspace();
  const user = JSON.parse(localStorage.getItem('user') ?? '{}');

  return (
    <div style={s({
      width: 220,
      flexShrink: 0,
      background: C.bg1,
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
          <NavItem key={item.id} item={item} active={page === item.id} allowed={can(item.action)} onClick={() => setPage(item.id)} />
        ))}
        <NavLabel>Manage</NavLabel>
        {NAV_ITEMS.slice(4).map(item => (
          <NavItem key={item.id} item={item} active={page === item.id} allowed={can(item.action)} onClick={() => setPage(item.id)} />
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

function NavItem({ item, active, allowed, onClick }: { item: typeof NAV_ITEMS[0]; active: boolean; allowed: boolean; onClick: () => void }) {
  return (
    <button
      onClick={allowed ? onClick : undefined}
      style={s({
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 9,
        padding: '8px 14px',
        background: active ? C.goldSoft : 'transparent',
        border: 'none',
        cursor: allowed ? 'pointer' : 'default',
        color: active ? C.gold : allowed ? C.ghost : C.muted,
        fontSize: 13,
        opacity: allowed ? 1 : 0.4,
        borderLeft: active ? `2px solid ${C.gold}` : '2px solid transparent',
        transition: 'background 0.12s, color 0.12s',
        textAlign: 'left',
      })}
    >
      <span style={{ fontSize: 13, width: 16, textAlign: 'center', flexShrink: 0 }}>{item.icon}</span>
      {item.label}
      {!allowed && <span style={s({ marginLeft: 'auto', fontSize: 9, fontFamily: 'IBM Plex Mono,monospace', color: C.muted })}>locked</span>}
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

function TopHeader({ page, setPage }: { page: string; setPage: (p: string) => void }) {
  const { workspace } = useWorkspace();
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (!workspace) return;
    let cancelled = false;
    const poll = () => {
      workspaceApi(`/workspaces/${workspace.id}/live-status`)
        .then(d => { if (!cancelled) setLive(d?.live === true); })
        .catch(() => null);
    };
    poll();
    const id = setInterval(poll, 10_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [workspace?.id]);

  return (
    <div style={s({
      background: C.bg1,
      borderBottom: `1px solid ${C.border}`,
      padding: '0 16px',
      display: 'flex',
      alignItems: 'center',
      gap: 12,
      height: 48,
      flexShrink: 0,
    })}>
      {/* Page breadcrumb */}
      <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 11, color: C.dim })}>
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

      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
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

function OverviewPage() {
  const { workspace } = useWorkspace();
  const [audit, setAudit] = useState<{ action: string; user_name: string; created_at: string }[]>([]);

  useEffect(() => {
    if (!workspace) return;
    workspaceApi(`/workspaces/${workspace.id}/audit`)
      .then(rows => Array.isArray(rows) ? setAudit(rows.slice(0, 10)) : null)
      .catch(() => null);
  }, [workspace?.id]);

  return (
    <div style={s({ padding: 24 })}>
      <PageTitle>Overview</PageTitle>
      <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12, marginBottom: 24 })}>
        <StatCard label="Workspace Plan" value={workspace?.plan?.toUpperCase() ?? '—'} color={planColor(workspace?.plan ?? '')} />
        <StatCard label="Members" value="—" />
        <StatCard label="Streams this month" value="—" />
        <StatCard label="Total revenue" value="$—" color={C.emerald} />
      </div>

      <SectionTitle>Recent Activity</SectionTitle>
      {audit.length === 0 ? (
        <EmptyState icon="📋" text="No activity yet" />
      ) : (
        <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden' })}>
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
    </div>
  );
}

function LiveControlPage() {
  const { can, workspace } = useWorkspace();
  const [cards, setCards] = useState(() => {
    try {
      const saved = localStorage.getItem(`swlive_cards_${workspace?.id}`);
      return saved ? JSON.parse(saved) : { preview: true, chat: true, activity: true, health: true };
    } catch { return { preview: true, chat: true, activity: true, health: true }; }
  });

  function toggleCard(id: string) {
    const next = { ...cards, [id]: !cards[id] };
    setCards(next);
    try { localStorage.setItem(`swlive_cards_${workspace?.id}`, JSON.stringify(next)); } catch { /* ignore */ }
  }

  return (
    <div style={s({ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, height: '100%', overflow: 'hidden' })}>
      {/* Quick actions */}
      <div style={s({ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' })}>
        <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, color: C.dim, letterSpacing: '0.08em', textTransform: 'uppercase', marginRight: 4 })}>Quick Actions</span>
        {can('manage:content') && <QAction label="📎 Clip" />}
        {can('moderate:chat') && <QAction label="💬 Follower-Only" />}
        {can('trigger:ad_break') && <QAction label="📢 Ad Break" />}
        {can('edit:stream_metadata') && <QAction label="✏️ Update Title" />}

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {Object.entries({ preview: '▶', chat: '💬', activity: '⚡', health: '📡' }).map(([id, icon]) => (
            <button
              key={id}
              onClick={() => toggleCard(id)}
              style={s({
                fontFamily: 'IBM Plex Mono,monospace', fontSize: 10,
                padding: '3px 8px', borderRadius: 4,
                border: `1px solid ${cards[id] ? C.goldDim : C.border}`,
                background: cards[id] ? C.goldSoft : 'transparent',
                color: cards[id] ? C.gold : C.dim,
                cursor: 'pointer',
              })}
            >
              {icon}
            </button>
          ))}
        </div>
      </div>

      {/* Grid */}
      <div style={s({ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gridTemplateRows: '1fr 1fr', gap: 10, flex: 1, minHeight: 0 })}>
        {cards.preview && (
          <div style={{ ...moduleCard, gridColumn: '1 / 3', gridRow: '1 / 3' }}>
            <CardLabel>▶ Stream Preview</CardLabel>
            <div style={s({ flex: 1, background: C.bg0, borderRadius: 5, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted, fontSize: 32 })}>▶</div>
          </div>
        )}
        {cards.chat && <ChatCard canModerate={can('moderate:chat')} />}
        {cards.activity && <ActivityCard />}
        {cards.health && <HealthCard />}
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
  background: C.bg2,
  border: `1px solid ${C.border}`,
  borderRadius: 8,
  padding: 10,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  overflow: 'hidden',
  minHeight: 0,
};

function CardLabel({ children }: { children: React.ReactNode }) {
  return <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.dim })}>{children}</div>;
}

function ChatCard({ canModerate }: { canModerate: boolean }) {
  return (
    <div style={moduleCard}>
      <CardLabel>💬 Live Chat</CardLabel>
      <div style={s({ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 })}>
        <EmptyState icon="💬" text="Waiting for chat..." />
      </div>
      {canModerate && (
        <div style={s({ display: 'flex', gap: 5 })}>
          <input placeholder="Mod command…" style={s({ flex: 1, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 4, padding: '4px 8px', color: C.snow, fontSize: 11 })} />
          <button style={s({ background: C.burgundy, border: 'none', borderRadius: 4, color: C.snow, padding: '4px 8px', fontSize: 11, cursor: 'pointer' })}>Send</button>
        </div>
      )}
    </div>
  );
}

function ActivityCard() {
  return (
    <div style={moduleCard}>
      <CardLabel>⚡ Activity</CardLabel>
      <EmptyState icon="⚡" text="No events yet" />
    </div>
  );
}

function HealthCard() {
  return (
    <div style={moduleCard}>
      <CardLabel>📡 Stream Health</CardLabel>
      <div style={s({ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, justifyContent: 'center' })}>
        <HealthRow label="Status" value="Offline" color={C.dim} />
        <HealthRow label="Bitrate" value="—" />
        <HealthRow label="Resolution" value="—" />
        <HealthRow label="FPS" value="—" />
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

// ── Settings Page ─────────────────────────────────────────

function SettingsPage() {
  const { workspace, refresh } = useWorkspace();
  const [name, setName] = useState(workspace?.name ?? '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function save() {
    if (!workspace) return;
    setSaving(true);
    await workspaceApi(`/workspaces/${workspace.id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
    setSaving(false);
    setSaved(true);
    await refresh();
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div style={s({ padding: 24, maxWidth: 600 })}>
      <PageTitle>Workspace Settings</PageTitle>
      <label style={s({ fontSize: 11, color: C.dim, display: 'block', marginBottom: 4 })}>Workspace name</label>
      <input value={name} onChange={e => setName(e.target.value)}
        style={s({ width: '100%', background: C.bg2, border: `1px solid ${C.borderHi}`, borderRadius: 6, padding: '9px 12px', color: C.snow, fontSize: 14, marginBottom: 14 })} />
      <div style={s({ display: 'flex', alignItems: 'center', gap: 10 })}>
        <button onClick={save} disabled={saving}
          style={s({ background: C.gold, color: C.bg0, border: 'none', borderRadius: 6, padding: '8px 20px', fontWeight: 600, cursor: 'pointer', fontSize: 13 })}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
        {saved && <span style={s({ color: C.emerald, fontSize: 12 })}>✓ Saved</span>}
      </div>
    </div>
  );
}

// ── Content & VODs page ───────────────────────────────────

type VideoPost = {
  id: string; title: string; description: string | null;
  duration_secs: number | null; status: string; paywall: boolean;
  view_count: number; created_at: string; stream_key: string;
};

function ContentPage() {
  const { workspace } = useWorkspace();
  const [posts, setPosts] = useState<VideoPost[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!workspace) return;
    workspaceApi(`/workspaces/${workspace.id}/videoposts`)
      .then(r => { if (Array.isArray(r)) setPosts(r); })
      .catch(() => null)
      .finally(() => setLoading(false));
  }, [workspace?.id]);

  function fmtDur(secs: number | null) {
    if (!secs) return '—';
    const m = Math.floor(secs / 60), s2 = secs % 60;
    return `${m}:${String(s2).padStart(2, '0')}`;
  }

  const statusColor: Record<string, string> = {
    ready: C.emerald, processing: C.amber, uploading: C.sky, error: C.crimson,
  };

  return (
    <div style={s({ padding: 24 })}>
      <PageTitle>Content &amp; VODs</PageTitle>
      {loading ? (
        <EmptyState icon="⏳" text="Loading…" />
      ) : posts.length === 0 ? (
        <EmptyState icon="▤" text="No video posts yet. Upload from the SeeWhy Live module." />
      ) : (
        <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden' })}>
          <div style={s({ display: 'grid', gridTemplateColumns: '1fr auto auto auto', gap: 0, padding: '8px 14px', borderBottom: `1px solid ${C.border}` })}>
            <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.muted })}>Title</span>
            <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.muted, textAlign: 'right', paddingRight: 24 })}>Views</span>
            <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.muted, textAlign: 'right', paddingRight: 24 })}>Duration</span>
            <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.muted, textAlign: 'right' })}>Status</span>
          </div>
          {posts.map((p, i) => (
            <div key={p.id} style={s({
              display: 'grid', gridTemplateColumns: '1fr auto auto auto',
              alignItems: 'center', padding: '12px 14px', gap: 0,
              borderBottom: i < posts.length - 1 ? `1px solid ${C.border}` : 'none',
            })}>
              <div>
                <div style={s({ fontSize: 13, color: C.snow, fontWeight: 500 })}>{p.title || 'Untitled'}</div>
                {p.paywall && <span style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, color: C.gold, background: 'rgba(212,175,55,0.1)', padding: '1px 5px', borderRadius: 3, marginTop: 2, display: 'inline-block' })}>PAYWALL</span>}
                <div style={s({ fontSize: 11, color: C.muted, marginTop: 2 })}>{new Date(p.created_at).toLocaleDateString()}</div>
              </div>
              <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 12, color: C.ghost, textAlign: 'right', paddingRight: 24 })}>{p.view_count.toLocaleString()}</div>
              <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 12, color: C.dim, textAlign: 'right', paddingRight: 24 })}>{fmtDur(p.duration_secs)}</div>
              <div style={s({ textAlign: 'right' })}>
                <span style={s({
                  fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.08em',
                  textTransform: 'uppercase', padding: '2px 7px', borderRadius: 3,
                  color: statusColor[p.status] ?? C.dim,
                  background: `${statusColor[p.status] ?? C.dim}18`,
                  border: `1px solid ${statusColor[p.status] ?? C.dim}44`,
                })}>{p.status}</span>
              </div>
            </div>
          ))}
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

function AnalyticsPage() {
  const { workspace } = useWorkspace();
  const [data, setData] = useState<AnalyticsSummary | null>(null);

  useEffect(() => {
    if (!workspace) return;
    workspaceApi(`/workspaces/${workspace.id}/analytics/summary`)
      .then(r => r?.revenue ? setData(r) : null)
      .catch(() => null);
  }, [workspace?.id]);

  function fmtMoney(cents: number) {
    return `$${(cents / 100).toFixed(2)}`;
  }

  function fmtDur(secs: number) {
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
          <div style={s({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12 })}>
            <StatCard label="Video Posts" value={String(data.content.post_count)} />
            <StatCard label="Total Views" value={data.content.total_views.toLocaleString()} color={C.violet} />
          </div>
        </>
      )}
    </div>
  );
}

// ── Generic placeholder pages ─────────────────────────────

function PlaceholderPage({ title, icon }: { title: string; icon: string }) {
  return (
    <div style={s({ padding: 24 })}>
      <PageTitle>{title}</PageTitle>
      <EmptyState icon={icon} text={`${title} module coming soon`} />
    </div>
  );
}

// ── Shared UI ─────────────────────────────────────────────

function PageTitle({ children }: { children: React.ReactNode }) {
  return <div style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 26, letterSpacing: '0.06em', color: C.snow, marginBottom: 20 })}>{children}</div>;
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.dim, marginBottom: 8 })}>{children}</div>;
}

function StatCard({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={s({ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 8, padding: '14px 16px' })}>
      <div style={s({ fontFamily: 'IBM Plex Mono,monospace', fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.dim, marginBottom: 6 })}>{label}</div>
      <div style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 28, letterSpacing: '0.03em', color: color ?? C.snow })}>{value}</div>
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

// ── Root dashboard shell ──────────────────────────────────

function DashboardShell() {
  const { workspace, loading, refresh } = useWorkspace();
  const [page, setPage] = useState('overview');

  if (loading) {
    return (
      <div style={s({ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: C.bg0 })}>
        <div style={s({ fontFamily: 'Bebas Neue,sans-serif', fontSize: 20, color: C.goldDim, letterSpacing: '0.08em' })}>Loading…</div>
      </div>
    );
  }

  if (!workspace) return <NoWorkspace onCreated={refresh} />;

  const pageMap: Record<string, React.ReactNode> = {
    overview:     <OverviewPage />,
    live:         <LiveControlPage />,
    content:      <ContentPage />,
    analytics:    <AnalyticsPage />,
    monetization: <PlaceholderPage title="Monetization" icon="⟡" />,
    team:         <TeamPage />,
    settings:     <SettingsPage />,
  };

  return (
    <div style={s({ display: 'flex', flexDirection: 'column', height: '100vh', background: C.bg0, fontFamily: 'DM Sans,system-ui,sans-serif' })}>
      <div style={s({ display: 'flex', flex: 1, minHeight: 0 })}>
        <LeftRail page={page} setPage={setPage} />
        <div style={s({ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 })}>
          <TopHeader page={page} setPage={setPage} />
          <div style={s({ flex: 1, overflowY: 'auto' })}>
            {pageMap[page] ?? <OverviewPage />}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Export ────────────────────────────────────────────────

export default function WorkspaceDashboard({ slug }: { slug?: string }) {
  return (
    <WorkspaceProvider slug={slug}>
      <DashboardShell />
    </WorkspaceProvider>
  );
}
