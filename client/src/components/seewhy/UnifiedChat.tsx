import { useState, useEffect, useRef } from 'react';
import { C } from './design';
import { socketService } from '../../services/socket';

type ChatSource = 'sw' | 'youtube' | 'twitch' | 'tiktok' | 'kick';

interface UnifiedMessage {
  id: number;
  source: ChatSource;
  username: string;
  text: string;
  ts: number;
  pinned?: boolean;
}

const SOURCE_META: Record<ChatSource, { label: string; color: string; emoji: string }> = {
  sw:      { label: 'SeeWhy', color: C.gold,    emoji: '⭐' },
  youtube: { label: 'YouTube', color: '#FF0000', emoji: '▶' },
  twitch:  { label: 'Twitch',  color: '#9146FF', emoji: '🎮' },
  tiktok:  { label: 'TikTok',  color: '#00F2EA', emoji: '🎵' },
  kick:    { label: 'Kick',    color: '#53FC18', emoji: '⚡' },
};

// Simulated demo messages from external platforms for preview
const DEMO_EXTERNAL: Omit<UnifiedMessage, 'id'>[] = [
  { source: 'youtube', username: 'YTFan99',    text: 'Watching from YouTube 🔥',    ts: Date.now() - 90000 },
  { source: 'twitch',  username: 'StreamerPro', text: 'Huge W for the panel today!', ts: Date.now() - 60000 },
  { source: 'tiktok',  username: 'tikfam_',     text: 'Found this on FYP 👀',         ts: Date.now() - 30000 },
  { source: 'kick',    username: 'KickWatcher', text: 'Kick gang pulling up 🚀',      ts: Date.now() - 10000 },
];

interface Props {
  streamKey: string;
  /** If true, also show SeeWhy internal messages (passed from parent) */
  swMessages?: { id: number; username: string; text: string; ts: number }[];
}

export default function UnifiedChat({ streamKey, swMessages = [] }: Props) {
  const idRef = useRef(1000);
  const [messages, setMessages] = useState<UnifiedMessage[]>(() =>
    DEMO_EXTERNAL.map(m => ({ ...m, id: idRef.current++ }))
  );
  const [filter, setFilter] = useState<ChatSource | 'all'>('all');
  const [pinnedId, setPinnedId] = useState<number | null>(null);
  const [input, setInput] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Merge SeeWhy internal messages
  useEffect(() => {
    setMessages(prev => {
      const existingIds = new Set(prev.map(m => m.id));
      const newSW = swMessages
        .filter(m => !existingIds.has(m.id))
        .map(m => ({ ...m, source: 'sw' as ChatSource }));
      return newSW.length ? [...prev, ...newSW] : prev;
    });
  }, [swMessages]);

  // Socket.io: SeeWhy native chat + external platform relay
  useEffect(() => {
    const socket = socketService.connect();
    socket.emit('room:join', `stream:${streamKey}`);

    const onMsg = (data: { id?: number; user?: string; username?: string; content?: string; text?: string; ts?: number; source?: string }) => {
      setMessages(prev => [...prev.slice(-199), {
        id: idRef.current++,
        source: (data.source as ChatSource) || 'sw',
        username: data.user || data.username || 'Viewer',
        text: data.content || data.text || '',
        ts: data.ts || Date.now(),
      }]);
    };
    const onExternal = (data: { source?: string; username?: string; text?: string; ts?: number }) => {
      if (data.source && data.source !== 'sw') {
        setMessages(prev => [...prev.slice(-199), {
          id: idRef.current++,
          source: data.source as ChatSource,
          username: data.username || 'Viewer',
          text: data.text || '',
          ts: data.ts || Date.now(),
        }]);
      }
    };

    socketService.on('chat:message', onMsg);
    socketService.on('chat:external', onExternal);

    // Legacy custom-event fallback for direct window dispatches
    const handler = (ev: Event) => {
      const { detail } = ev as CustomEvent<Omit<UnifiedMessage, 'id'>>;
      if (detail.source !== 'sw') {
        setMessages(prev => [...prev.slice(-199), { ...detail, id: idRef.current++ }]);
      }
    };
    window.addEventListener(`sw:external-chat:${streamKey}`, handler);

    return () => {
      socketService.off('chat:message', onMsg);
      socketService.off('chat:external', onExternal);
      window.removeEventListener(`sw:external-chat:${streamKey}`, handler);
    };
  }, [streamKey]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const send = () => {
    if (!input.trim()) return;
    const msg = { id: idRef.current++, source: 'sw' as ChatSource, username: 'HOST', text: input, ts: Date.now() };
    setMessages(prev => [...prev, msg]);
    socketService.emit('chat:message', { roomId: `stream:${streamKey}`, ...msg });
    setInput('');
  };

  const pinned = messages.find(m => m.id === pinnedId);
  const visible = messages.filter(m => filter === 'all' || m.source === filter);
  const sources = (['all', 'sw', 'youtube', 'twitch', 'tiktok', 'kick'] as const);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 300, background: C.bg1, borderRadius: 10, overflow: 'hidden', border: `1px solid ${C.border}` }}>
      {/* Filter tabs */}
      <div style={{ display: 'flex', gap: 4, padding: '8px 10px', borderBottom: `1px solid ${C.border}`, overflowX: 'auto', flexShrink: 0 }}>
        {sources.map(src => {
          const meta = src === 'all' ? null : SOURCE_META[src];
          const active = filter === src;
          return (
            <button key={src} onClick={() => setFilter(src)} style={{
              background: active ? (meta ? meta.color + '22' : C.goldSoft) : 'transparent',
              border: `1px solid ${active ? (meta?.color ?? C.gold) : C.border}`,
              color: active ? (meta?.color ?? C.gold) : C.ghost,
              borderRadius: 6, padding: '3px 10px', fontSize: 10, fontWeight: 700,
              cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
            }}>
              {src === 'all' ? '🌐 ALL' : `${meta!.emoji} ${meta!.label.toUpperCase()}`}
            </button>
          );
        })}
      </div>

      {/* Pinned message */}
      {pinned && (
        <div style={{ padding: '8px 12px', background: `${C.gold}18`, borderBottom: `1px solid ${C.gold}44`, display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <span style={{ fontSize: 11, color: C.gold, fontWeight: 700 }}>📌 PINNED</span>
          <span style={{ fontSize: 11, color: C.snow, flex: 1 }}><b>{pinned.username}:</b> {pinned.text}</span>
          <button onClick={() => setPinnedId(null)} style={{ background: 'transparent', border: 'none', color: C.ghost, cursor: 'pointer', fontSize: 14, padding: 0 }}>✕</button>
        </div>
      )}

      {/* Message list */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 4 }}>
        {visible.map(msg => {
          const meta = SOURCE_META[msg.source];
          return (
            <div key={msg.id} style={{ display: 'flex', alignItems: 'baseline', gap: 6, padding: '4px 6px', borderRadius: 6, transition: 'background .1s' }}
              onMouseEnter={e => (e.currentTarget.style.background = C.bg3)}
              onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
              <span style={{ fontSize: 9, color: meta.color, fontWeight: 700, flexShrink: 0, fontFamily: "'IBM Plex Mono'" }}>{meta.emoji}</span>
              <span style={{ fontSize: 11, fontWeight: 700, color: meta.color, flexShrink: 0 }}>{msg.username}</span>
              <span style={{ fontSize: 12, color: C.snow, flex: 1, wordBreak: 'break-word' }}>{msg.text}</span>
              <button onClick={() => setPinnedId(pinnedId === msg.id ? null : msg.id)}
                title="Pin to overlay" style={{ background: 'transparent', border: 'none', color: pinnedId === msg.id ? C.gold : C.muted, cursor: 'pointer', fontSize: 11, padding: '0 2px', flexShrink: 0 }}>📌</button>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div style={{ display: 'flex', gap: 6, padding: '8px 10px', borderTop: `1px solid ${C.border}`, flexShrink: 0 }}>
        <input value={input} onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && send()}
          placeholder="Message all platforms…"
          style={{ flex: 1, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 7, padding: '7px 10px', color: C.snow, fontSize: 12, outline: 'none' }} />
        <button onClick={send} style={{ background: C.gold, border: 'none', borderRadius: 7, padding: '7px 14px', color: C.bg0, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Send</button>
      </div>
    </div>
  );
}
