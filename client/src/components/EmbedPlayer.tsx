import { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { socketService } from '../services/socket';

interface ChatMsg { id: number; name: string; text: string; }

export default function EmbedPlayer() {
  const { streamKey } = useParams<{ streamKey: string }>();
  const [viewers, setViewers] = useState(0);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [copied, setCopied] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);

  // Socket.io: join stream room, receive real viewer count + chat
  useEffect(() => {
    if (!streamKey) return;
    socketService.connect();
    const room = `stream:${streamKey}`;
    socketService.emit('room:join', room);

    const onViewerCount = (d: { viewers?: number; count?: number }) => {
      const n = d.viewers ?? d.count ?? 0;
      setViewers(n);
      window.parent.postMessage({ type: 'VIEWER_COUNT', count: n }, '*');
    };
    const onChat = (d: { username?: string; name?: string; text?: string }) => {
      setMessages(m => [...m, { id: Date.now(), name: d.username ?? d.name ?? 'Viewer', text: d.text ?? '' }].slice(-200));
    };
    socketService.on('viewer:count', onViewerCount);
    socketService.on('streaming:viewers', (count: number) => setViewers(count));
    socketService.on('chat:message', onChat);
    socketService.on('chat:external', onChat);

    return () => {
      socketService.emit('room:leave', room);
      socketService.off('viewer:count', onViewerCount);
      socketService.off('streaming:viewers');
      socketService.off('chat:message', onChat);
      socketService.off('chat:external', onChat);
    };
  }, [streamKey]);

  // postMessage API for CHAT injection from parent
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (!ev.data || typeof ev.data !== 'object') return;
      if (ev.data.type === 'CHAT' && typeof ev.data.message === 'string') {
        setMessages(m => [...m, { id: Date.now(), text: ev.data.message, name: 'Viewer' }]);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  // Auto-scroll chat
  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [messages]);

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || !streamKey) return;
    socketService.emit('chat:message', { room: `stream:${streamKey}`, text, username: 'Viewer' });
    setMessages(m => [...m, { id: Date.now(), name: 'You', text }].slice(-200));
    setChatInput('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: '#000', color: '#fff', fontFamily: 'system-ui, sans-serif' }}>
      {/* Video area */}
      <div style={{ position: 'relative', aspectRatio: '16/9', background: '#111', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <div style={{ textAlign: 'center', color: '#555' }}>
          <div style={{ fontSize: 48 }}>📡</div>
          <div style={{ fontSize: 14, marginTop: 8 }}>LIVE · {streamKey}</div>
        </div>
        {/* LIVE badge */}
        <div style={{ position: 'absolute', top: 10, left: 10, background: '#dc2626', borderRadius: 5, padding: '3px 8px', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
          <div style={{ width: 6, height: 6, borderRadius: '50%', background: '#fff', animation: 'pulse 1.5s ease infinite' }} />
          LIVE
        </div>
        {/* Viewer count */}
        <div style={{ position: 'absolute', top: 10, right: 10, background: 'rgba(0,0,0,.6)', borderRadius: 5, padding: '3px 8px', fontSize: 11 }}>
          👁 {viewers.toLocaleString()}
        </div>
        {/* Open in SeeWhy */}
        <button
          onClick={() => window.open(window.location.href.replace('/embed/', '/seewhy/'), '_blank')}
          style={{ position: 'absolute', bottom: 10, right: 10, background: 'rgba(0,0,0,.6)', border: '1px solid rgba(255,255,255,.2)', color: '#fff', borderRadius: 5, padding: '4px 10px', fontSize: 11, cursor: 'pointer' }}
        >
          Open in SeeWhy ↗
        </button>
      </div>

      {/* Chat */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div ref={chatRef} style={{ flex: 1, overflowY: 'auto', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {messages.map(m => (
            <div key={m.id} style={{ fontSize: 13 }}>
              <span style={{ fontWeight: 700, color: '#a78bfa', marginRight: 6 }}>{m.name}</span>
              <span style={{ color: '#e5e7eb' }}>{m.text}</span>
            </div>
          ))}
        </div>
        <form onSubmit={sendChat} style={{ display: 'flex', gap: 8, padding: '8px 12px', borderTop: '1px solid #222' }}>
          <input
            value={chatInput}
            onChange={e => setChatInput(e.target.value)}
            placeholder="Say something…"
            style={{ flex: 1, background: '#1a1a1a', border: '1px solid #333', borderRadius: 6, padding: '7px 10px', color: '#fff', fontSize: 13, outline: 'none' }}
          />
          <button
            type="submit"
            onClick={() => { navigator.clipboard.writeText(window.location.href).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}
            style={{ display: 'none' }}
          />
          <button type="submit" style={{ background: '#4f46e5', border: 'none', borderRadius: 6, padding: '7px 14px', color: '#fff', fontSize: 13, cursor: 'pointer', fontWeight: 600 }}>
            Send
          </button>
        </form>
        <div style={{ padding: '4px 12px 8px', display: 'flex', justifyContent: 'flex-end' }}>
          <button
            onClick={() => { navigator.clipboard.writeText(window.location.href).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}
            style={{ background: 'none', border: '1px solid #333', color: copied ? '#10b981' : '#6b7280', borderRadius: 5, padding: '3px 8px', fontSize: 11, cursor: 'pointer' }}
          >
            {copied ? '✓ Copied' : '📋 Copy Embed URL'}
          </button>
        </div>
      </div>

      <style>{`@keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}`}</style>
    </div>
  );
}
