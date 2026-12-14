import { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { C, LANGUAGES } from './design';

interface ChatMsg { id: string; user: string; content: string; ts: string; }

export default function WatchPage() {
  const { streamKey } = useParams<{ streamKey: string }>();
  const [live, setLive] = useState(false);
  const [viewers, setViewers] = useState(0);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [msg, setMsg] = useState('');
  const [name, setName] = useState(() => { try { return localStorage.getItem('sw-watch-name') || ''; } catch { return ''; } });
  const [nameSet, setNameSet] = useState(false);
  const [captionLang, setCaptionLang] = useState(() => {
    const navLang = navigator.language?.split('-')[0] ?? 'en';
    return LANGUAGES.find(l => l.code === navLang) ? navLang : 'en';
  });
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [vignetteOn, setVignetteOn] = useState(() => {
    try { return localStorage.getItem('sw-vignette') === 'on'; } catch { return false; }
  });
  const toggleVignette = () => {
    setVignetteOn(v => {
      const next = !v;
      try { localStorage.setItem('sw-vignette', next ? 'on' : 'off'); } catch {}
      return next;
    });
  };
  const [qaQuestion, setQaQuestion] = useState('');
  const [qaSent, setQaSent] = useState(false);
  const [qaError, setQaError] = useState('');
  const [activePoll, setActivePoll] = useState<{ id:string; question:string; options:string[]; counts:number[] } | null>(null);
  const [myVote, setMyVote] = useState<number|null>(null);
  const [showShare, setShowShare] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [showGift, setShowGift] = useState(false);
  const [giftSent, setGiftSent] = useState<string | null>(null);
  const [giftSending, setGiftSending] = useState(false);

  useEffect(() => {
    if (!streamKey) return;
    const fetchPoll = async () => {
      try {
        const r = await fetch(`/api/polls/${encodeURIComponent(streamKey)}`);
        if (r.ok) { const d = await r.json() as { data: typeof activePoll }; setActivePoll(d.data); }
      } catch {}
    };
    fetchPoll();
    const iv = setInterval(fetchPoll, 10000);
    return () => clearInterval(iv);
  }, [streamKey]);

  const castVote = async (optIdx: number) => {
    if (!activePoll || myVote !== null || !streamKey) return;
    setMyVote(optIdx);
    const viewerId = (() => { try { return localStorage.getItem('sw-viewer-id') || `v-${Math.random().toString(36).slice(2)}`; } catch { return 'anon'; } })();
    try { localStorage.setItem('sw-viewer-id', viewerId); } catch {}
    try {
      await fetch(`/api/polls/${encodeURIComponent(streamKey)}/${activePoll.id}/vote`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ optionIdx: optIdx, viewerId }),
      });
      const r = await fetch(`/api/polls/${encodeURIComponent(streamKey)}`);
      if (r.ok) { const d = await r.json() as { data: typeof activePoll }; setActivePoll(d.data); }
    } catch {}
  };

  const submitQuestion = async () => {
    if (!qaQuestion.trim() || !nameSet || !streamKey) return;
    setQaError('');
    try {
      const r = await fetch(`/api/qa/${encodeURIComponent(streamKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: name, question: qaQuestion.trim() }),
      });
      if (r.status === 429) { setQaError('Please wait 30 s before asking again.'); return; }
      if (!r.ok) { setQaError('Could not send — try again.'); return; }
      setQaQuestion('');
      setQaSent(true);
      setTimeout(() => setQaSent(false), 2500);
    } catch {
      setQaError('Could not send — try again.');
    }
  };
  const sendGift = async (amountCents: number, giftName: string, icon: string) => {
    if (!streamKey || giftSending) return;
    setGiftSending(true);
    try {
      const r = await fetch('/api/gift-shop/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ streamKey, amountCents, giftName, displayName: nameSet ? name : 'Anonymous' }),
      });
      const json = await r.json() as { data?: { checkoutUrl?: string }; error?: string };
      if (!r.ok || !json.data?.checkoutUrl) { setGiftSent(json.error ?? 'Gifting unavailable'); return; }
      window.open(json.data.checkoutUrl, '_blank', 'noopener');
      setGiftSent(`${icon} Finish checkout in the new tab`);
      setTimeout(() => { setGiftSent(null); setShowGift(false); }, 4000);
    } catch {
      setGiftSent(null);
    } finally {
      setGiftSending(false);
    }
  };

  const chatRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!streamKey) return;
    const es = new EventSource(`/api/ingest/watch/${encodeURIComponent(streamKey)}`);
    es.onmessage = (e) => {
      try {
        const d = JSON.parse(e.data as string) as { live?: boolean; viewers?: number };
        if (d.live !== undefined) setLive(d.live);
        if (d.viewers !== undefined) setViewers(d.viewers);
      } catch { /* ignore */ }
    };
    return () => es.close();
  }, [streamKey]);

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [chat]);

  const send = () => {
    if (!msg.trim() || !nameSet) return;
    const entry: ChatMsg = { id: Date.now().toString(), user: name, content: msg.trim(), ts: new Date().toLocaleTimeString().slice(0, 5) };
    setChat(c => [...c.slice(-199), entry]);
    setMsg('');
  };

  const setDisplayName = () => {
    if (!name.trim()) return;
    try { localStorage.setItem('sw-watch-name', name.trim()); } catch { /* blocked */ }
    setNameSet(true);
  };

  return (
    <div style={{ minHeight: '100vh', background: C.bg0, color: C.snow, fontFamily: "'DM Sans',sans-serif", display: 'flex', flexDirection: 'column' }}>
      <style>{`@keyframes slideUp{from{transform:translateY(100%);opacity:0}to{transform:translateY(0);opacity:1}}`}</style>
      {/* Header */}
      <div style={{ background: C.bg1, borderBottom: `1px solid ${C.border}`, padding: '12px 20px', display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ fontSize: 16, fontWeight: 800, color: C.gold }}>SeeWhy LIVE</div>
        {live
          ? <span style={{ background: C.crimson, borderRadius: 6, padding: '2px 8px', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}><span style={{ width: 6, height: 6, borderRadius: '50%', background: '#fff', display: 'inline-block' }} />LIVE</span>
          : <span style={{ background: C.bg3, borderRadius: 6, padding: '2px 8px', fontSize: 11, color: C.ghost }}>OFFLINE</span>
        }
        <span style={{ fontSize: 12, color: C.ghost, marginLeft: 'auto' }}>👁 {viewers.toLocaleString()}</span>
        <button
          onClick={toggleVignette}
          title={vignetteOn ? 'Disable vignette' : 'Enable vignette for readability on bright backdrops'}
          style={{ background:vignetteOn?`rgba(56,196,245,0.14)`:'transparent', border:`1px solid ${vignetteOn?'#38C4F5':'#2E2940'}`, borderRadius:7, padding:'3px 10px', fontSize:10, color:vignetteOn?'#38C4F5':'#9591AA', cursor:'pointer', display:'flex', alignItems:'center', gap:4 }}
        >
          ◈ Vignette
        </button>
        <div style={{ position:'relative' }}>
          <button
            onClick={() => setShowLangPicker(p => !p)}
            style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:7, padding:'3px 10px', fontSize:10, color:C.ghost, cursor:'pointer', display:'flex', alignItems:'center', gap:4 }}
          >
            {LANGUAGES.find(l => l.code === captionLang)?.flag ?? '🌐'} CC
          </button>
          {showLangPicker && (
            <div style={{ position:'absolute', top:'calc(100% + 6px)', right:0, background:C.bg2, border:`1px solid ${C.border}`, borderRadius:10, padding:8, zIndex:100, display:'grid', gridTemplateColumns:'1fr 1fr', gap:4, width:200 }}>
              {LANGUAGES.map(l => (
                <button key={l.code} onClick={() => { setCaptionLang(l.code); setShowLangPicker(false); }} style={{ background:captionLang===l.code?`${C.sky}22`:'transparent', border:`1px solid ${captionLang===l.code?C.sky:C.border}`, borderRadius:6, padding:'4px 8px', fontSize:10, color:captionLang===l.code?C.sky:C.ghost, cursor:'pointer', display:'flex', alignItems:'center', gap:4 }}>
                  {l.flag} {l.code.toUpperCase()}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          onClick={() => setShowGift(g => !g)}
          style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:7, padding:'3px 10px', fontSize:10, color:C.ghost, cursor:'pointer', display:'flex', alignItems:'center', gap:4 }}
        >
          🎁 Gift
        </button>
        <button
          onClick={() => setShowShare(s => !s)}
          style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:7, padding:'3px 10px', fontSize:10, color:C.ghost, cursor:'pointer', display:'flex', alignItems:'center', gap:4 }}
        >
          ↗ Share
        </button>
      </div>

      {showShare && (() => {
        const shareUrl = `https://seewhylive.online/watch/${streamKey ?? ''}`;
        const shareText = `Watch live on SeeWhy LIVE 🎥 ${shareUrl}`;
        const platforms = [
          { label:'Instagram',  icon:'📸', href:null, color:'#E1306C' },
          { label:'TikTok',     icon:'◈',  href:`https://www.tiktok.com/`, color:'#69C9D0' },
          { label:'X / Twitter',icon:'✕',  href:`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`, color:'#1DA1F2' },
          { label:'Facebook',   icon:'ƒ',  href:`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`, color:'#1877F2' },
          { label:'WhatsApp',   icon:'◎',  href:`https://wa.me/?text=${encodeURIComponent(shareText)}`, color:'#25D366' },
          { label:'YouTube',    icon:'▶',  href:`https://youtube.com/`, color:'#FF0000' },
          { label:'Snapchat',   icon:'👻', href:null, color:'#FFFC00' },
        ];
        const copyLink = async () => {
          try { await navigator.clipboard.writeText(shareUrl); setShareCopied(true); setTimeout(() => setShareCopied(false), 2000); } catch {}
        };
        return (
          <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.6)', zIndex:200, display:'flex', alignItems:'flex-end', justifyContent:'center' }} onClick={() => setShowShare(false)}>
            <div onClick={e => e.stopPropagation()} style={{ background:'#1A1826', border:`1px solid #2E2940`, borderRadius:'18px 18px 0 0', padding:'20px 20px 32px', width:'100%', maxWidth:500, animation:'slideUp .25s ease' }}>
              <div style={{ width:36, height:4, background:'#2E2940', borderRadius:99, margin:'0 auto 18px' }} />
              <div style={{ fontSize:14, fontWeight:700, color:'#F5F4FA', marginBottom:16, textAlign:'center' }}>Share this stream</div>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:12, marginBottom:20 }}>
                {platforms.map(p => (
                  <a key={p.label} href={p.href ?? '#'} target={p.href ? '_blank' : undefined} rel="noopener noreferrer"
                     onClick={p.href ? undefined : (e) => e.preventDefault()}
                     style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:6, padding:'10px 4px', background:`${p.color}14`, border:`1px solid ${p.color}33`, borderRadius:12, textDecoration:'none', cursor:'pointer' }}>
                    <span style={{ fontSize:22 }}>{p.icon}</span>
                    <span style={{ fontSize:9, color:'#9591AA', fontWeight:600 }}>{p.label.split(' ')[0]}</span>
                  </a>
                ))}
              </div>
              <div style={{ display:'flex', gap:8, alignItems:'center', background:'#13111E', border:`1px solid #2E2940`, borderRadius:10, padding:'10px 14px' }}>
                <span style={{ flex:1, fontSize:11, color:'#38C4F5', fontFamily:"'IBM Plex Mono'", overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{shareUrl}</span>
                <button onClick={copyLink} style={{ background:shareCopied?'rgba(74,222,128,0.14)':'rgba(255,255,255,0.08)', border:`1px solid ${shareCopied?'#4ADE80':'#2E2940'}`, borderRadius:7, padding:'5px 12px', fontSize:11, color:shareCopied?'#4ADE80':'#9591AA', cursor:'pointer', fontWeight:700, flexShrink:0 }}>
                  {shareCopied ? '✓ Copied' : '📋 Copy'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {showGift && (() => {
        const GIFTS = [
          { icon:'🌹', name:'Rose',    amountCents:100,  color:'#EF4444' },
          { icon:'💐', name:'Bouquet', amountCents:500,  color:'#EC4899' },
          { icon:'👑', name:'Crown',   amountCents:1000, color:'#F5C842' },
          { icon:'💎', name:'Diamond', amountCents:2500, color:'#38C4F5' },
          { icon:'🚀', name:'Rocket',  amountCents:5000, color:'#8B5CF6' },
        ];
        return (
          <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.6)', zIndex:200, display:'flex', alignItems:'flex-end', justifyContent:'center' }} onClick={() => setShowGift(false)}>
            <div onClick={e => e.stopPropagation()} style={{ background:'#1A1826', border:`1px solid #2E2940`, borderRadius:'18px 18px 0 0', padding:'20px 20px 32px', width:'100%', maxWidth:500, animation:'slideUp .25s ease' }}>
              <div style={{ width:36, height:4, background:'#2E2940', borderRadius:99, margin:'0 auto 18px' }} />
              <div style={{ fontSize:14, fontWeight:700, color:'#F5F4FA', marginBottom:4, textAlign:'center' }}>Send a Gift</div>
              <div style={{ fontSize:11, color:'#9591AA', textAlign:'center', marginBottom:18 }}>Gifts go directly to the creator — zero platform fee</div>
              {giftSent ? (
                <div style={{ textAlign:'center', padding:'24px 0' }}>
                  <div style={{ fontSize:36, marginBottom:8 }}>{giftSent.split(' ')[0]}</div>
                  <div style={{ fontSize:14, fontWeight:700, color:'#4ADE80' }}>{giftSent}</div>
                </div>
              ) : (
                <div style={{ display:'grid', gridTemplateColumns:'repeat(5,1fr)', gap:10 }}>
                  {GIFTS.map(g => (
                    <button key={g.name} disabled={giftSending} onClick={() => sendGift(g.amountCents, g.name, g.icon)}
                      style={{ background:`${g.color}14`, border:`1px solid ${g.color}44`, borderRadius:12, padding:'14px 4px', cursor:'pointer', textAlign:'center', opacity:giftSending?0.5:1 }}>
                      <div style={{ fontSize:26, marginBottom:5 }}>{g.icon}</div>
                      <div style={{ fontSize:9, color:'#9591AA', fontWeight:600, marginBottom:3 }}>{g.name}</div>
                      <div style={{ fontSize:10, fontWeight:800, color:g.color, fontFamily:"'IBM Plex Mono'" }}>${(g.amountCents/100).toFixed(2)}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      <div style={{ flex: 1, display: 'flex', gap: 0, minHeight: 0 }}>
        {/* Player */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <div style={{ aspectRatio: '16/9', background: C.bg2, position: 'relative', overflow: 'hidden' }}>
            {live && streamKey ? (
              <iframe
                src={`/embed/${streamKey}`}
                style={{ width: '100%', height: '100%', border: 'none' }}
                allow="autoplay; fullscreen"
                title="Live stream"
              />
            ) : (
              <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 48 }}>📺</div>
                <div style={{ fontSize: 14, color: C.ghost }}>Stream is offline</div>
              </div>
            )}
            {vignetteOn && (
              <div
                style={{ position: 'absolute', inset: 0, backgroundImage: 'radial-gradient(ellipse at center, transparent 30%, rgba(0,0,0,0.65) 100%)', pointerEvents: 'none', zIndex: 10 }}
                aria-hidden="true"
              />
            )}
          </div>
          <div style={{ padding: '14px 18px' }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.snow }}>{streamKey}</div>
            <div style={{ fontSize: 11, color: C.ghost, marginTop: 4 }}>SeeWhy LIVE · seewhylive.online</div>
          </div>
          {/* Live Poll */}
          {activePoll && (
            <div style={{ margin: '0 18px 14px', background: '#1A1830', border: `1px solid #2E2940`, borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 10, fontWeight: 700, color: '#9591AA', letterSpacing: '.1em', fontFamily: "'IBM Plex Mono'", marginBottom: 10 }}>🗳 LIVE POLL</div>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#F4F2FF', marginBottom: 10, lineHeight: 1.4 }}>{activePoll.question}</div>
              {myVote === null ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {activePoll.options.map((opt, i) => (
                    <button key={i} onClick={() => castVote(i)} style={{ background: '#12111F', border: `1px solid #2E2940`, borderRadius: 7, padding: '8px 12px', color: '#F4F2FF', fontSize: 12, cursor: 'pointer', textAlign: 'left' }}>
                      {opt}
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {activePoll.options.map((opt, i) => {
                    const total = activePoll.counts.reduce((a, v) => a + v, 0);
                    const pct = total > 0 ? Math.round(activePoll.counts[i] / total * 100) : 0;
                    const isMyVote = i === myVote;
                    return (
                      <div key={i}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                          <span style={{ fontSize: 11, color: isMyVote ? '#F5C842' : '#9591AA' }}>{isMyVote ? '✓ ' : ''}{opt}</span>
                          <span style={{ fontSize: 10, color: '#F5C842', fontFamily: "'IBM Plex Mono'", fontWeight: 700 }}>{pct}%</span>
                        </div>
                        <div style={{ background: '#12111F', borderRadius: 4, height: 6 }}>
                          <div style={{ width: `${pct}%`, height: '100%', background: isMyVote ? '#F5C842' : '#38C4F5', borderRadius: 4, transition: 'width .4s ease' }} />
                        </div>
                      </div>
                    );
                  })}
                  <div style={{ fontSize: 9, color: '#9591AA', textAlign: 'center', marginTop: 4 }}>
                    {activePoll.counts.reduce((a, v) => a + v, 0)} votes
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Q&A section */}
          <div style={{ margin: '0 18px 18px', background: '#1A1830', border: `1px solid #2E2940`, borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#9591AA', letterSpacing: '.1em', fontFamily: "'IBM Plex Mono'", marginBottom: 10 }}>🙋 ASK THE HOST</div>
            {!nameSet ? (
              <div style={{ fontSize: 11, color: '#9591AA' }}>Set a display name in chat to ask a question.</div>
            ) : qaSent ? (
              <div style={{ fontSize: 12, color: '#10B981', fontWeight: 700 }}>✓ Question sent!</div>
            ) : (
              <div style={{ display: 'flex', gap: 7 }}>
                <input
                  value={qaQuestion}
                  onChange={e => { setQaQuestion(e.target.value); setQaError(''); }}
                  onKeyDown={e => e.key === 'Enter' && submitQuestion()}
                  placeholder="Type your question…"
                  maxLength={300}
                  style={{ flex: 1, background: '#12111F', border: `1px solid #2E2940`, borderRadius: 7, padding: '7px 10px', color: '#F4F2FF', fontSize: 12, outline: 'none' }}
                />
                <button
                  onClick={submitQuestion}
                  disabled={!qaQuestion.trim()}
                  style={{ background: '#F5C842', border: 'none', borderRadius: 7, padding: '7px 14px', color: '#12111F', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  Ask
                </button>
              </div>
            )}
            {qaError && <div style={{ fontSize: 10, color: '#EF4444', marginTop: 6 }}>{qaError}</div>}
          </div>
        </div>

        {/* Chat sidebar */}
        <div style={{ width: 300, background: C.bg1, borderLeft: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
          <div style={{ padding: '10px 14px', borderBottom: `1px solid ${C.border}`, fontSize: 11, fontWeight: 700, color: C.ghost, letterSpacing: '.1em' }}>LIVE CHAT</div>

          {!nameSet ? (
            <div style={{ padding: 14 }}>
              <div style={{ fontSize: 12, color: C.ghost, marginBottom: 8 }}>Set a display name to chat</div>
              <input
                value={name}
                onChange={e => setName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && setDisplayName()}
                placeholder="Your name…"
                style={{ background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 7, padding: '8px 12px', color: C.snow, fontSize: 12, width: '100%', outline: 'none', marginBottom: 8 }}
              />
              <button
                onClick={setDisplayName}
                disabled={!name.trim()}
                style={{ background: C.emerald, border: 'none', borderRadius: 7, padding: '8px 14px', color: C.bg0, fontSize: 12, fontWeight: 700, cursor: 'pointer', width: '100%' }}
              >
                Join Chat
              </button>
            </div>
          ) : (
            <>
              <div ref={chatRef} style={{ flex: 1, overflowY: 'auto', padding: '8px 14px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {chat.length === 0 && <div style={{ fontSize: 11, color: C.dim, textAlign: 'center', marginTop: 20 }}>No messages yet</div>}
                {chat.map(m => (
                  <div key={m.id}>
                    <span style={{ fontSize: 10, fontWeight: 700, color: C.amber }}>{m.user}</span>
                    <span style={{ fontSize: 10, color: C.dim }}> {m.ts} </span>
                    <span style={{ fontSize: 11, color: C.snow }}>{m.content}</span>
                  </div>
                ))}
              </div>
              <div style={{ padding: 10, borderTop: `1px solid ${C.border}`, display: 'flex', gap: 6 }}>
                <input
                  value={msg}
                  onChange={e => setMsg(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && send()}
                  placeholder="Message…"
                  style={{ flex: 1, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 7, padding: '7px 10px', color: C.snow, fontSize: 12, outline: 'none' }}
                />
                <button
                  onClick={send}
                  disabled={!msg.trim()}
                  style={{ background: C.gold, border: 'none', borderRadius: 7, padding: '7px 12px', color: C.bg0, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  →
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
