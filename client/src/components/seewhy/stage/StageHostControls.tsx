import { useState } from 'react';
import { C } from '../design';
import { StageRoster } from './useStageRoom';

async function post(path: string, body?: unknown): Promise<{ ok: boolean; error?: string }> {
  const token = localStorage.getItem('token');
  try {
    const r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.ok) return { ok: true };
    const d = await r.json().catch(() => ({})) as { error?: string };
    return { ok: false, error: d.error ?? 'Request failed' };
  } catch {
    return { ok: false, error: 'Network error' };
  }
}

const btn = (color: string) => ({
  background: `${color}18`, border: `1px solid ${color}55`, color, borderRadius: 6,
  padding: '4px 10px', fontSize: 11, fontWeight: 700, cursor: 'pointer',
} as const);

export function StageHostControls({ streamKey, roster }: { streamKey: string; roster: StageRoster }) {
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const inviteUrl = `${window.location.origin}/stage/${streamKey}`;
  const guestSlots = Math.max(roster.panelLimit - 1, 0);

  const run = async (path: string, body?: unknown) => {
    setError(null);
    const r = await post(path, body);
    if (!r.ok) setError(r.error ?? 'Request failed');
  };

  const copyInvite = () => {
    navigator.clipboard.writeText(inviteUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {});
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 10, padding: 12 }}>
        <div style={{ fontSize: 10, color: C.dim, fontFamily: "'IBM Plex Mono', monospace", letterSpacing: '.1em', marginBottom: 6 }}>INVITE GUESTS</div>
        <div style={{ display: 'flex', gap: 6 }}>
          <code style={{ flex: 1, minWidth: 0, fontSize: 11, color: C.sky, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 5, padding: '5px 8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{inviteUrl}</code>
          <button onClick={copyInvite} style={btn(copied ? C.emerald : C.ghost)}>{copied ? '✓' : 'Copy'}</button>
        </div>
        <div style={{ fontSize: 10, color: C.dim, marginTop: 6 }}>
          Guests sign in, test their camera and wait here until you bring them on stage. {roster.onStage.length}/{guestSlots} guest panels used
          {guestSlots === 0 && ' — your plan is solo-only'}.
        </div>
      </div>

      {error && <div role="alert" style={{ fontSize: 11, color: C.crimson, background: `${C.crimson}12`, border: `1px solid ${C.crimson}44`, borderRadius: 7, padding: '6px 10px' }}>{error}</div>}

      <div style={{ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 10, padding: 12 }}>
        <div style={{ fontSize: 10, color: C.dim, fontFamily: "'IBM Plex Mono', monospace", letterSpacing: '.1em', marginBottom: 8 }}>
          GREEN ROOM · {roster.waiting.length} WAITING
        </div>
        {roster.waiting.length === 0 && <div style={{ fontSize: 11, color: C.dim }}>No one waiting yet — share the invite link.</div>}
        {roster.waiting.map(m => (
          <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: `1px solid ${C.border}` }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: 12, color: C.snow, overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.hand_raised_at ? '✋ ' : ''}{m.name}</span>
            <button onClick={() => run(`/api/stage/promote/${m.id}`)} disabled={roster.onStage.length >= guestSlots} style={{ ...btn(C.emerald), opacity: roster.onStage.length >= guestSlots ? 0.4 : 1 }}>Bring on</button>
            <button onClick={() => run(`/api/stage/dismiss/${m.id}`)} style={btn(C.crimson)}>✕</button>
          </div>
        ))}
      </div>

      <div style={{ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 10, padding: 12 }}>
        <div style={{ fontSize: 10, color: C.dim, fontFamily: "'IBM Plex Mono', monospace", letterSpacing: '.1em', marginBottom: 8 }}>ON STAGE</div>
        {roster.onStage.length === 0 && <div style={{ fontSize: 11, color: C.dim }}>Just you.</div>}
        {roster.onStage.map(m => (
          <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 0', borderTop: `1px solid ${C.border}`, flexWrap: 'wrap' }}>
            <span style={{ flex: 1, minWidth: 80, fontSize: 12, color: C.snow }}>
              <span style={{ color: C.dim, fontFamily: "'IBM Plex Mono', monospace", fontSize: 10 }}>#{m.slot} </span>{m.name}
              {!m.publishing && <span style={{ color: C.amber, fontSize: 10 }}> · connecting</span>}
            </span>
            <button onClick={() => run('/api/stage/focus', { streamKey, participantId: roster.focusId === m.id ? null : m.id })} style={btn(roster.focusId === m.id ? C.gold : C.ghost)}>
              {roster.focusId === m.id ? 'Unspotlight' : 'Spotlight'}
            </button>
            <button onClick={() => run(`/api/stage/mute/${m.id}`)} style={btn(C.amber)}>Mute</button>
            <button onClick={() => run(`/api/stage/dismiss/${m.id}`)} style={btn(C.crimson)}>Remove</button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function setStageFocus(streamKey: string, participantId: string | null) {
  return post('/api/stage/focus', { streamKey, participantId });
}
