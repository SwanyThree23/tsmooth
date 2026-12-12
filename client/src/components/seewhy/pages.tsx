import { useState, useEffect, useCallback, useRef } from 'react';
import { socketService } from '../../services/socket';
import { BarChart, Bar, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { C, REV_DATA, PAGES, TICKER, LANGUAGES } from './design';
import { Btn, Card, Badge, LiveDot, Lbl, MV, Inp, Divider } from './primitives';
import { useViewers } from './state';
import Chat from './Chat';
import { useApp } from './context';
import AgeGate from '../AgeGate';

// ═══════════════════════════════════════════════════════════════════════════════
// TOP NAV
// ═══════════════════════════════════════════════════════════════════════════════
export function TopNav({ page, setPage, isLive, setIsLive }: {
  page:string; setPage:(p:string)=>void; isLive:boolean; setIsLive:(f:(b:boolean)=>boolean)=>void;
}) {
  const viewers = useViewers();
  const tickerText = TICKER + ' | ' + TICKER;
  return (
    <header style={{ position:'fixed', top:0, left:0, right:0, zIndex:200, background:`${C.bg0}EE`, backdropFilter:'blur(12px)', borderBottom:`1px solid ${C.border}` }}>
      <div style={{ display:'flex', alignItems:'center', gap:0, padding:'0 20px', height:52 }}>
        <div style={{ display:'flex', alignItems:'center', gap:10, marginRight:24, flexShrink:0 }}>
          <div style={{ width:34, height:34, borderRadius:9, background:`linear-gradient(135deg,${C.burgundy},${C.gold})`, display:'flex', alignItems:'center', justifyContent:'center', fontFamily:"'Bebas Neue'", fontSize:14, color:'#fff' }}>SW</div>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:20, letterSpacing:'.1em', color:C.gold }}>SEEWHY LIVE</div>
        </div>
        <div style={{ display:'flex', gap:2, flex:1, overflowX:'auto' }}>
          {PAGES.map(p => (
            <button key={p.id} className="sw-nav" onClick={() => setPage(p.id)} aria-label={p.label} aria-current={page===p.id?'page':undefined} style={{
              background:page===p.id?C.goldSoft:'transparent', border:`1px solid ${page===p.id?C.goldDim:'transparent'}`,
              color:page===p.id?C.gold:C.ghost, borderRadius:7, padding:'0 14px', fontSize:12,
              fontFamily:"'IBM Plex Mono'", fontWeight:700, letterSpacing:'.07em', cursor:'pointer',
              transition:'all .17s', display:'inline-flex', alignItems:'center', gap:5, whiteSpace:'nowrap'
            }}><span aria-hidden="true">{p.icon}</span>{p.label}</button>
          ))}
        </div>
        <div style={{ display:'flex', gap:10, alignItems:'center', marginLeft:20, flexShrink:0 }}>
          <span style={{ fontSize:11, color:C.ghost }}>👁 <b style={{ color:C.snow }}>{viewers.toLocaleString()}</b></span>
          <Btn variant={isLive?'burgundy':'gold'} size="sm" onClick={() => setIsLive(l => !l)}>
            {isLive?'⏹ END':<><LiveDot size={6} />GO LIVE</>}
          </Btn>
        </div>
      </div>
      <div style={{ height:22, background:C.burgundy, overflow:'hidden', display:'flex', alignItems:'center' }}>
        <div style={{ display:'inline-flex', gap:80, whiteSpace:'nowrap', animation:'ticker 55s linear infinite', fontSize:10, fontFamily:"'IBM Plex Mono'", color:'rgba(255,255,255,.85)' }}>
          {tickerText.split('|').map((t,i) => <span key={i}>{t.trim()}</span>)}
        </div>
      </div>
    </header>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// WATCH PARTY
// ═══════════════════════════════════════════════════════════════════════════════
type YTVideoItem = { id: string; title: string; channel: string; live: boolean };

const YT_VIDEOS: YTVideoItem[] = [
  { id:'dQw4w9WgXcQ', title:'Washington Classic 2026 — LIVE', channel:'DOMINO Entertainment', live:true },
  { id:'9bZkp7q19f0', title:'Cali Bones × VibeN\'Bones Championship', channel:'DOMINO Entertainment', live:false },
  { id:'jNQXAC9IVRw', title:'AIverse Podcast — AI Tools 2026', channel:'AIverse', live:false },
];

function extractYTId(input: string): string | null {
  const clean = input.trim();
  const patterns = [
    /(?:youtube\.com\/watch\?.*v=|youtu\.be\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/,
    /^([A-Za-z0-9_-]{11})$/,
  ];
  for (const p of patterns) {
    const m = clean.match(p);
    if (m) return m[1];
  }
  return null;
}

interface TwistOption { label: string; votes: number; }
interface TwistPoll { question: string; options: TwistOption[]; open: boolean; winner: string | null; }

type YTPlayer = {
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  loadVideoById(videoId: string): void;
  destroy(): void;
};

export function WatchPartyPage() {
  const [activeVideo, setActiveVideo] = useState(YT_VIDEOS[0]);
  const [synced, setSynced] = useState(true);
  const [reactions, setReactions] = useState<{id:number;emoji:string;x:number}[]>([]);
  const [twistPoll, setTwistPoll] = useState<TwistPoll | null>(null);
  const [showTwistSetup, setShowTwistSetup] = useState(false);
  const [twistQ, setTwistQ] = useState('');
  const [twistOpts, setTwistOpts] = useState('The hero forgives the villain,The hero exposes the villain,Plot twist: they were family');
  const [twistBurst, setTwistBurst] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [customQueue, setCustomQueue] = useState<YTVideoItem[]>(() => {
    try { const raw = localStorage.getItem('sw-party-queue'); return raw ? (JSON.parse(raw) as YTVideoItem[]) : []; } catch { return []; }
  });
  const [addUrl, setAddUrl] = useState('');
  const ytPlayerRef = useRef<YTPlayer | null>(null);
  const scrubIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const viewers = useViewers();
  const partyRoom = `watchparty:${activeVideo.id}`;
  const fmtVideoTime = (s: number) => `${String(Math.floor(s/60)).padStart(2,'0')}:${String(Math.floor(s%60)).padStart(2,'0')}`;
  const videoQueue = [...YT_VIDEOS, ...customQueue];

  useEffect(() => { try { localStorage.setItem('sw-party-queue', JSON.stringify(customQueue)); } catch {} }, [customQueue]);

  const addCustomVideo = () => {
    const id = extractYTId(addUrl);
    if (!id) return;
    if (videoQueue.some(v => v.id === id)) { setAddUrl(''); return; }
    setCustomQueue(q => [...q, { id, title: `YouTube ${id}`, channel: 'Custom', live: false }]);
    setAddUrl('');
  };

  const removeCustomVideo = (id: string) => {
    setCustomQueue(q => q.filter(v => v.id !== id));
    if (activeVideo.id === id) setActiveVideo(YT_VIDEOS[0]);
  };

  useEffect(() => {
    setScrubTime(0);
    setDuration(0);
    if (scrubIntervalRef.current) clearInterval(scrubIntervalRef.current);
    if (ytPlayerRef.current) { ytPlayerRef.current.destroy(); ytPlayerRef.current = null; }

    const W = window as unknown as Record<string, unknown>;
    const initPlayer = () => {
      const YT = W['YT'] as { Player: new(id: string, opts: unknown) => YTPlayer };
      const player = new YT.Player('yt-player-watchparty', {
        videoId: activeVideo.id,
        playerVars: { rel: 0, modestbranding: 1, enablejsapi: 1, autoplay: 0 },
        events: {
          onReady: () => {
            ytPlayerRef.current = player;
            scrubIntervalRef.current = setInterval(() => {
              if (ytPlayerRef.current) {
                setScrubTime(ytPlayerRef.current.getCurrentTime());
                setDuration(ytPlayerRef.current.getDuration());
              }
            }, 500);
          },
        },
      });
    };

    if (W['YT'] && (W['YT'] as Record<string, unknown | undefined>)['Player']) {
      initPlayer();
    } else {
      if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(tag);
      }
      W['onYouTubeIframeAPIReady'] = initPlayer;
    }

    return () => {
      if (scrubIntervalRef.current) { clearInterval(scrubIntervalRef.current); scrubIntervalRef.current = null; }
      if (ytPlayerRef.current) { ytPlayerRef.current.destroy(); ytPlayerRef.current = null; }
    };
  }, [activeVideo.id]);

  useEffect(() => {
    const socket = socketService.connect();
    socket.emit('room:join', partyRoom);
    const onReaction = (data: { emoji: string }) => {
      const r = { id: Date.now() + Math.random(), emoji: data.emoji, x: 20 + Math.random() * 60 };
      setReactions(rs => [...rs, r]);
      setTimeout(() => setReactions(rs => rs.filter(x => x.id !== r.id)), 1800);
    };
    const onSync = (data: { videoId: string }) => {
      const v = YT_VIDEOS.find(x => x.id === data.videoId);
      if (v && synced) setActiveVideo(v);
    };
    const onTwistVote = (data: { optionIndex: number }) => {
      setTwistPoll(p => p && p.open ? { ...p, options: p.options.map((o, i) => i === data.optionIndex ? { ...o, votes: o.votes + 1 } : o) } : p);
    };
    const onTwistLaunch = (data: { poll: TwistPoll }) => {
      setTwistPoll({ ...data.poll, open: true, winner: null });
    };
    const onSeek = (data: { time: number }) => {
      if (synced && ytPlayerRef.current) ytPlayerRef.current.seekTo(data.time, true);
    };
    socketService.on('party:reaction', onReaction);
    socketService.on('party:sync', onSync);
    socketService.on('twist:vote', onTwistVote);
    socketService.on('twist:launch', onTwistLaunch);
    socketService.on('party:seek', onSeek);
    return () => {
      socketService.off('party:reaction', onReaction);
      socketService.off('party:sync', onSync);
      socketService.off('twist:vote', onTwistVote);
      socketService.off('twist:launch', onTwistLaunch);
      socketService.off('party:seek', onSeek);
    };
  }, [partyRoom, synced]);

  const fireReaction = (emoji: string) => {
    const r = { id:Date.now(), emoji, x:20+Math.random()*60 };
    setReactions(rs => [...rs,r]);
    setTimeout(() => setReactions(rs => rs.filter(x => x.id !== r.id)), 1800);
    socketService.emit('party:reaction', { roomId: partyRoom, emoji });
  };

  const launchTwistPoll = () => {
    const opts = twistOpts.split(',').map(s => s.trim()).filter(Boolean).slice(0, 4);
    if (!twistQ.trim() || opts.length < 2) return;
    const poll: TwistPoll = { question: twistQ.trim(), options: opts.map(label => ({ label, votes: 0 })), open: true, winner: null };
    setTwistPoll(poll);
    setShowTwistSetup(false);
    socketService.emit('twist:launch', { roomId: partyRoom, poll });
  };

  const voteTwist = (idx: number) => {
    setTwistPoll(p => p && p.open ? { ...p, options: p.options.map((o, i) => i === idx ? { ...o, votes: o.votes + 1 } : o) } : p);
    socketService.emit('twist:vote', { roomId: partyRoom, optionIndex: idx });
  };

  const closeTwistPoll = () => {
    setTwistPoll(p => {
      if (!p) return p;
      const winner = p.options.reduce((best, o) => o.votes > best.votes ? o : best, p.options[0]);
      return { ...p, open: false, winner: winner.label };
    });
    setTwistBurst(true);
    setTimeout(() => setTwistBurst(false), 2600);
  };

  const handleScrub = (time: number) => {
    setScrubTime(time);
    if (ytPlayerRef.current) ytPlayerRef.current.seekTo(time, true);
    if (synced) socketService.emit('party:seek', { roomId: partyRoom, time });
  };

  return (
    <div style={{ display:'grid', gridTemplateColumns:'1fr 340px', gap:16, animation:'fadeUp .35s ease' }}>
      <div>
        <Card style={{ padding:0, overflow:'hidden', marginBottom:14 }}>
          <div style={{ position:'relative', aspectRatio:'16/9' }}>
            <div id="yt-player-watchparty" style={{ width:'100%', height:'100%', position:'absolute', top:0, left:0, background:C.bg3 }} />
            {reactions.map(r => <div key={r.id} style={{ position:'absolute', bottom:'15%', left:`${r.x}%`, fontSize:28, animation:'coin 1.8s ease-out forwards', pointerEvents:'none', zIndex:10 }}>{r.emoji}</div>)}
            {activeVideo.live && <div style={{ position:'absolute', top:12, left:12, background:C.crimson, borderRadius:6, padding:'3px 10px', fontSize:11, fontWeight:700, display:'flex', alignItems:'center', gap:4 }}><LiveDot size={6}/>LIVE</div>}
          </div>
          <div style={{ padding:'12px 16px', background:C.bg1, display:'flex', alignItems:'center', gap:12 }}>
            <div style={{ flex:1 }}>
              <div style={{ fontSize:14, fontWeight:600, marginBottom:2 }}>{activeVideo.title}</div>
              <div style={{ fontSize:11, color:C.ghost }}>{activeVideo.channel} · 👁 {viewers.toLocaleString()}</div>
            </div>
            <button onClick={() => setSynced(s => !s)} style={{ background:synced?`${C.emerald}22`:'transparent', border:`1px solid ${synced?C.emerald:C.border}`, color:synced?C.emerald:C.ghost, borderRadius:7, padding:'5px 12px', fontSize:10, cursor:'pointer', fontWeight:700 }}>🔗 {synced?'SYNCED':'SYNC'}</button>
            {["🔥","👑","😂","❤️","🎲","⚡"].map(e => <button key={e} onClick={() => fireReaction(e)} style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:6, padding:'4px 7px', cursor:'pointer', fontSize:15 }}>{e}</button>)}
          </div>
          <div style={{ padding:'8px 16px 10px', background:C.bg2, borderTop:`1px solid ${C.border}`, display:'flex', alignItems:'center', gap:10 }}>
            <span style={{ fontSize:10, color:C.ghost, fontFamily:"'IBM Plex Mono'", minWidth:36 }}>{fmtVideoTime(scrubTime)}</span>
            <input type="range" min={0} max={Math.max(duration, 1)} step={0.5} value={scrubTime}
              onChange={e => handleScrub(Number(e.target.value))}
              style={{ flex:1, accentColor:C.gold, cursor:'pointer', height:4 }} />
            <span style={{ fontSize:10, color:C.ghost, fontFamily:"'IBM Plex Mono'", minWidth:36, textAlign:'right' }}>{fmtVideoTime(duration)}</span>
            {synced && <span title="All synced viewers scrub together" style={{ fontSize:9, color:C.emerald, fontFamily:"'IBM Plex Mono'", whiteSpace:'nowrap' }}>↔ SYNC</span>}
          </div>
        </Card>
        {/* Drama twist voting */}
        {twistBurst && (
          <div style={{ position:'fixed', inset:0, pointerEvents:'none', zIndex:9999, overflow:'hidden' }}>
            {Array.from({length:40},(_, i)=>(
              <div key={i} style={{ position:'absolute', top:'50%', left:`${10+Math.random()*80}%`, width:8, height:4, background:['#D4AF37','#0ECF7C','#5C6BC0','#F03E3E'][i%4], borderRadius:2, animation:`sw-confetti ${1.1+Math.random()*0.9}s ${Math.random()*0.4}s ease-in forwards`, transform:`rotate(${Math.random()*360}deg)` }}/>
            ))}
            <style>{`@keyframes sw-confetti{0%{transform:translateY(-10px) rotate(0deg);opacity:1}100%{transform:translateY(80vh) rotate(540deg);opacity:0}}`}</style>
          </div>
        )}
        <Card style={{ padding:14, marginBottom:14 }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:twistPoll ? 12 : 0 }}>
            <Lbl>🎭 SCENE TWIST VOTE</Lbl>
            {!twistPoll && <Btn size="sm" variant="violet" onClick={() => setShowTwistSetup(s => !s)}>{showTwistSetup ? 'Cancel' : '+ New Twist Vote'}</Btn>}
            {twistPoll && twistPoll.open && <Btn size="sm" variant="crimson" onClick={closeTwistPoll}>Close &amp; Reveal Winner</Btn>}
            {twistPoll && !twistPoll.open && <Btn size="sm" variant="ghost" onClick={() => { setTwistPoll(null); setShowTwistSetup(false); }}>Reset</Btn>}
          </div>
          {showTwistSetup && !twistPoll && (
            <div style={{ display:'flex', flexDirection:'column', gap:8, marginBottom:12 }}>
              <input value={twistQ} onChange={e => setTwistQ(e.target.value)} placeholder="What happens next? e.g. 'The killer is revealed as…'" style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:7, padding:'8px 12px', color:C.snow, fontSize:12, outline:'none' }}/>
              <input value={twistOpts} onChange={e => setTwistOpts(e.target.value)} placeholder="Option A, Option B, Option C, Option D" style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:7, padding:'8px 12px', color:C.snow, fontSize:11, outline:'none' }}/>
              <div style={{ fontSize:10, color:C.dim }}>Separate options with commas (up to 4)</div>
              <Btn variant="violet" disabled={!twistQ.trim() || twistOpts.split(',').filter(Boolean).length < 2} onClick={launchTwistPoll}>🎭 Launch Twist Vote</Btn>
            </div>
          )}
          {twistPoll && (
            <div>
              <div style={{ fontSize:13, fontWeight:700, color:C.snow, marginBottom:10 }}>{twistPoll.question}</div>
              {twistPoll.winner && (
                <div style={{ background:`${C.gold}18`, border:`1px solid ${C.gold}44`, borderRadius:9, padding:'10px 14px', marginBottom:10, display:'flex', alignItems:'center', gap:8 }}>
                  <span style={{ fontSize:18 }}>🏆</span>
                  <div>
                    <div style={{ fontSize:11, color:C.gold, fontWeight:700 }}>AUDIENCE CHOSE:</div>
                    <div style={{ fontSize:14, color:C.snow, fontWeight:700 }}>{twistPoll.winner}</div>
                  </div>
                </div>
              )}
              {(() => {
                const total = twistPoll.options.reduce((s, o) => s + o.votes, 0) || 1;
                return twistPoll.options.map((opt, i) => {
                  const pct = Math.round(opt.votes / total * 100);
                  const isWinner = !twistPoll.open && twistPoll.winner === opt.label;
                  return (
                    <div key={i} style={{ marginBottom:8 }}>
                      <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, marginBottom:3 }}>
                        <span style={{ color: isWinner ? C.gold : C.snow, fontWeight: isWinner ? 700 : 400 }}>{opt.label}</span>
                        <span style={{ color:C.ghost }}>{pct}%</span>
                      </div>
                      <div style={{ position:'relative', height:28, background:C.bg3, borderRadius:7, overflow:'hidden', cursor:twistPoll.open?'pointer':'default', border:`1px solid ${isWinner ? C.gold+'66' : 'transparent'}` }}
                        onClick={() => twistPoll.open && voteTwist(i)}>
                        <div style={{ position:'absolute', left:0, top:0, bottom:0, width:`${pct}%`, background: isWinner ? `${C.gold}44` : `${C.violet}44`, transition:'width .4s' }}/>
                        <span style={{ position:'relative', fontSize:10, paddingLeft:8, lineHeight:'28px', color:C.snow }}>{opt.votes} votes{twistPoll.open && ' — tap to vote'}</span>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          )}
          {!twistPoll && !showTwistSetup && (
            <div style={{ fontSize:11, color:C.dim, paddingTop:4 }}>Let your audience vote on what happens next — host sets the options, viewers tap to vote in real time.</div>
          )}
        </Card>

        <Card style={{ padding:14 }}>
          <Lbl>QUEUE</Lbl>
          {videoQueue.map(v => (
            <div key={v.id} style={{ display:'flex', alignItems:'center', gap:12, padding:'9px 11px', borderRadius:9, border:`1px solid ${activeVideo.id===v.id?C.gold:C.border}`, background:activeVideo.id===v.id?C.goldSoft:'transparent', marginBottom:6, transition:'all .18s' }}>
              <div onClick={() => setActiveVideo(v)} style={{ width:60, aspectRatio:'16/9', background:C.bg3, borderRadius:6, display:'flex', alignItems:'center', justifyContent:'center', fontSize:18, flexShrink:0, cursor:'pointer' }}>{v.live?'🔴':'▶'}</div>
              <div onClick={() => setActiveVideo(v)} style={{ flex:1, minWidth:0, cursor:'pointer' }}>
                <div style={{ fontSize:12, fontWeight:600, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{v.title}</div>
                <div style={{ fontSize:10, color:C.ghost }}>{v.channel}</div>
              </div>
              {v.live && <Badge color={C.crimson}><LiveDot size={5}/>LIVE</Badge>}
              {activeVideo.id===v.id && <Badge color={C.gold}>NOW</Badge>}
              {v.channel === 'Custom' && (
                <button onClick={() => removeCustomVideo(v.id)} style={{ background:'none', border:'none', color:C.ghost, cursor:'pointer', fontSize:14, padding:'0 4px', flexShrink:0 }}>✕</button>
              )}
            </div>
          ))}
          <div style={{ display:'flex', gap:6, marginTop:8 }}>
            <Inp value={addUrl} onChange={e => setAddUrl(e.target.value)} onKeyDown={e => e.key==='Enter' && addCustomVideo()} placeholder="YouTube URL or video ID" style={{ flex:1, fontSize:11 }} />
            <Btn size="sm" onClick={addCustomVideo}>+ ADD</Btn>
          </div>
        </Card>
      </div>
      <div style={{ position:'sticky', top:90 }}><Chat height={620} /></div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// 20-PERSON PANEL
// ═══════════════════════════════════════════════════════════════════════════════
const GUEST_COLORS_P = [C.gold,C.emerald,C.sky,C.violet,C.rose,C.amber,C.cyan,C.lime,C.crimson,C.ghost];
type Guest = { id:number; name:string; role:string; muted:boolean; cam:boolean; speaking:boolean; bitrate:number; latency:number; audioLevel:number; status:'on_stage'|'backstage'; volume:number; };

const INIT_GUESTS: Guest[] = [
  { id:1, name:'SwanyThree',   role:'HOST',  muted:false, cam:true,  speaking:true,  bitrate:850, latency:42,  audioLevel:0, status:'on_stage', volume:100 },
  { id:2, name:'CaliBones_23', role:'GUEST', muted:false, cam:true,  speaking:true,  bitrate:620, latency:68,  audioLevel:0, status:'on_stage', volume:100 },
  { id:3, name:'DominoKing',   role:'GUEST', muted:true,  cam:true,  speaking:false, bitrate:410, latency:112, audioLevel:0, status:'on_stage', volume:80  },
  { id:4, name:'WestCoast_K',  role:'GUEST', muted:false, cam:true,  speaking:false, bitrate:540, latency:89,  audioLevel:0, status:'on_stage', volume:100 },
  { id:5, name:'VibeCheck_T',  role:'GUEST', muted:false, cam:false, speaking:false, bitrate:0,   latency:0,   audioLevel:0, status:'on_stage', volume:100 },
  { id:6, name:'SixSuit_J',    role:'GUEST', muted:true,  cam:true,  speaking:false, bitrate:380, latency:145, audioLevel:0, status:'backstage', volume:70  },
];

type GreenGuest = { id:number|string; name:string; waiting:boolean; joinedAt:number; latency:number; hasRaised:boolean; };
type StageRequest = { id:string; name:string; topic:string; requestedAt:number; };

type LayoutMode = 'grid'|'spotlight'|'cinema'|'pip';
type SceneMode = 'solo'|'interview'|'panel'|'cinema';

function SignalBars({ bitrate }: { bitrate: number }) {
  const bars = bitrate > 700 ? 4 : bitrate > 450 ? 3 : bitrate > 200 ? 2 : bitrate > 0 ? 1 : 0;
  const color = bars >= 3 ? C.emerald : bars >= 2 ? C.amber : C.crimson;
  return (
    <div style={{ display:'flex', alignItems:'flex-end', gap:1.5, height:12 }}>
      {[1,2,3,4].map(b => (
        <div key={b} style={{ width:3, height:3+(b*2), borderRadius:1, background:b<=bars?color:`${C.ghost}44` }} />
      ))}
    </div>
  );
}

function fmt(s: number) { const m=Math.floor(s/60); return `${String(m).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`; }

function MiniAudioMeter({ level }: { level: number }) {
  const bars = 8;
  return (
    <div style={{ display:'flex', gap:1.5, alignItems:'flex-end', height:14 }}>
      {Array.from({ length: bars }, (_, i) => {
        const threshold = (i + 1) / bars;
        const active = level > threshold;
        const color = i < 4 ? C.emerald : i < 7 ? C.amber : C.crimson;
        return <div key={i} style={{ width:4, height:3+i*1.3, background:active?color:`${C.ghost}33`, borderRadius:1, transition:'background .08s' }} />;
      })}
    </div>
  );
}

const SHARE_PLATFORMS = [
  { name:'Instagram', icon:'📸', color:'#E1306C', url:(u:string) => `https://www.instagram.com/share?url=${encodeURIComponent(u)}` },
  { name:'TikTok',    icon:'🎵', color:'#69C9D0', url:(u:string) => `https://www.tiktok.com/share?url=${encodeURIComponent(u)}` },
  { name:'Facebook',  icon:'👥', color:'#1877F2', url:(u:string) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u)}` },
  { name:'Snapchat',  icon:'👻', color:'#FFFC00', url:(u:string) => `https://www.snapchat.com/scan?attachmentUrl=${encodeURIComponent(u)}` },
  { name:'X/Twitter', icon:'✖',  color:'#1DA1F2', url:(u:string) => `https://twitter.com/intent/tweet?url=${encodeURIComponent(u)}&text=${encodeURIComponent('Watching SeeWhy LIVE! Join me')}` },
  { name:'WhatsApp',  icon:'💬', color:'#25D366', url:(u:string) => `https://wa.me/?text=${encodeURIComponent('Watch with me: '+u)}` },
  { name:'YouTube',   icon:'▶',  color:'#FF0000', url:(_:string) => 'https://youtube.com' },
  { name:'Copy Link', icon:'🔗', color:'#D4AF37', url:(_:string) => 'copy' },
];

// Shared backdrop presets — referenced by PanelPage picker, DashboardPage pre-flight, MediaLibraryPage
const BACKDROPS = [
  { id:'bg1', name:'Dark Studio',     accent:C.border,  icon:'🌑' },
  { id:'bg2', name:'Neon City',       accent:'#8B5CF6', icon:'🌆' },
  { id:'bg3', name:'Gold Rush',       accent:C.gold,    icon:'✨' },
  { id:'bg4', name:'Ocean Deep',      accent:C.sky,     icon:'🌊' },
  { id:'bg5', name:'Forest Night',    accent:C.emerald, icon:'🌲' },
  { id:'bg6', name:'Crimson Stage',   accent:C.crimson, icon:'🎭' },
  { id:'bg7', name:'Midnight Violet', accent:C.violet,  icon:'🌌' },
];

export function PanelPage({ isLive }: { isLive:boolean }) {
  const [hostVerified, setHostVerified] = useState(false);
  const [hostDenied, setHostDenied] = useState(false);
  const [guests, setGuests] = useState<Guest[]>(INIT_GUESTS);
  const [layout, setLayout] = useState<LayoutMode>('grid');
  const [scene, setScene] = useState<SceneMode>('panel');
  const [spotlight, setSpotlight] = useState(1);
  const [expandedId, setExpandedId] = useState<number|null>(null);
  const [audioMode, setAudioMode] = useState(false);
  const [isPrivate, setIsPrivate] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [onAirSecs, setOnAirSecs] = useState(0);
  const [greenRoom, setGreenRoom] = useState<GreenGuest[]>([
    { id:99, name:'NewGuest_X', waiting:true, joinedAt:Date.now()-45000, latency:62, hasRaised:true },
    { id:100, name:'BoneYard_D', waiting:true, joinedAt:Date.now()-120000, latency:134, hasRaised:false },
  ]);
  const [bitrateSim, setBitrateSim] = useState(5200);
  const [rtmpLive, setRtmpLive] = useState(false);
  const [tick, setTick] = useState(0);
  const [stageRequests, setStageRequests] = useState<StageRequest[]>([
    { id:'sr1', name:'VibeCheck_K', topic:'Want to discuss the opening match', requestedAt: Date.now()-90000 },
    { id:'sr2', name:'DominoFan99', topic:'Quick question about game rules', requestedAt: Date.now()-45000 },
  ]);
  const [copyLabel, setCopyLabel] = useState('📋 Copy Link');
  const [panelLimit, setPanelLimit] = useState(9); // default generous; real value loaded from /api/tiers/me
  const [portraitMode, setPortraitMode] = useState(false);
  const [marsMode, setMarsMode] = useState(false);
  const cycleAspect = () => {
    if (!portraitMode && !marsMode) { setPortraitMode(true); setMarsMode(false); }
    else if (portraitMode && !marsMode) { setPortraitMode(false); setMarsMode(true); }
    else { setPortraitMode(false); setMarsMode(false); }
  };
  const [activeBackdrop, setActiveBackdrop] = useState<string | null>(() => {
    try { return localStorage.getItem('sw-active-backdrop'); } catch { return null; }
  });
  const [backdropSynced, setBackdropSynced] = useState(false);
  const [qaItems, setQaItems] = useState<{ id:string; user:string; question:string; answered:boolean; pinned:boolean }[]>([]);
  const [pollQ, setPollQ] = useState('');
  const [pollOpts, setPollOpts] = useState(['', '', '', '']);
  const [pollActive, setPollActive] = useState(false);
  const [pollVotes, setPollVotes] = useState([0, 0, 0, 0]);
  const [raidTarget, setRaidTarget] = useState('');
  const [raidViewerPct, setRaidViewerPct] = useState(100);
  const [raidSending, setRaidSending] = useState(false);
  const [raidSent, setRaidSent] = useState(false);
  const [incomingRaids, setIncomingRaids] = useState<{ from:string; viewerCount:number; message:string|null; ts:string }[]>([]);

  useEffect(() => {
    if (!pollActive) return;
    const activeOptCount = pollOpts.filter(o => o.trim()).length;
    const iv = setInterval(() => {
      setPollVotes(vs => vs.map((v, i) => i < activeOptCount ? v + Math.floor(Math.random() * 3) : v));
    }, 1800);
    return () => clearInterval(iv);
  }, [pollActive, pollOpts]);

  const selectBackdrop = (id: string) => {
    setActiveBackdrop(id);
    setBackdropSynced(false);
    try { localStorage.setItem('sw-active-backdrop', id); } catch {}
    setTimeout(() => setBackdropSynced(true), 1500);
  };
  const viewers = useViewers();
  const shareUrl = (() => { try { const k = localStorage.getItem('sw-stream-key'); return k ? `https://seewhylive.online/watch/${k}` : 'https://seewhylive.online'; } catch { return 'https://seewhylive.online'; } })();

  // Poll RTMP ingest status from stream key stored by Studio
  useEffect(() => {
    const token = localStorage.getItem('token');
    const key = localStorage.getItem('sw-stream-key');
    if (!token || !key) return;
    const check = async () => {
      try {
        const res = await fetch(`/api/ingest/status?key=${encodeURIComponent(key)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) { const { data } = await res.json(); setRtmpLive(data.live ?? false); }
      } catch { /* ignore */ }
    };
    check();
    const iv = setInterval(check, 3000);
    return () => clearInterval(iv);
  }, []);

  // Fetch tier limits
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch('/api/tiers/me', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null)
      .then(json => { if (json?.data?.panelLimit) setPanelLimit(json.data.panelLimit as number); })
      .catch(() => { /* use default */ });
  }, []);

  // Load roster from API on mount and when going live
  const loadRoster = useCallback(async () => {
    const token = localStorage.getItem('token');
    const key = localStorage.getItem('sw-stream-key');
    if (!token || !key) return;
    try {
      const res = await fetch(`/api/stage/roster?streamKey=${encodeURIComponent(key)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const { data } = await res.json();
      if (data.onStage?.length) {
        setGuests(data.onStage.map((p: { id: string; name: string; role: string }) => ({
          id: p.id.slice(0, 8).split('').reduce((a: number, c: string) => a + c.charCodeAt(0), 0),
          name: p.name, role: p.role, muted: false, cam: true, speaking: false, bitrate: 480, latency: 70, audioLevel: 0,
        })));
      }
      if (data.waiting?.length) {
        setGreenRoom(data.waiting.map((p: { id: string; name: string }) => ({ id: p.id, name: p.name, waiting: true })));
      }
    } catch { /* fall back to local state */ }
  }, []);

  useEffect(() => { loadRoster(); }, [loadRoster]);
  useEffect(() => { if (isLive) loadRoster(); }, [isLive, loadRoster]);

  // Tick every 2s to refresh green room join-time display
  useEffect(() => { const iv = setInterval(() => setTick(t => t + 1), 2000); return () => clearInterval(iv); }, []);

  // Load Q&A, active poll, and listen for real-time stage/raid/qa/poll events
  useEffect(() => {
    const key = localStorage.getItem('sw-stream-key');
    const token = localStorage.getItem('token');
    if (!key) return;

    if (token) {
      fetch(`/api/qa/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${token}` } })
        .then(r => r.json())
        .then((d: { data: Array<{ id:string; display_name:string; question:string; answered:boolean; pinned:boolean }> }) => {
          if (d.data?.length) {
            setQaItems(d.data.map(q => ({ id: String(q.id), user: q.display_name, question: q.question, answered: q.answered, pinned: q.pinned })));
          }
        })
        .catch(() => {});

      fetch(`/api/polls/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${token}` } })
        .then(r => r.json())
        .then((d: { data: { question: string; options: string[]; counts: number[] } | null }) => {
          if (d.data) {
            setPollQ(d.data.question);
            setPollOpts(opts => opts.map((o, i) => d.data!.options[i] ?? o));
            setPollVotes(d.data.counts);
            setPollActive(true);
          }
        })
        .catch(() => {});
    }

    const socket = socketService.connect();
    socket.emit('room:join', `stream:${key}`);
    const onRequest = (e: { name: string; topic: string; requestId: string }) => {
      setStageRequests(r => [...r, { id: e.requestId || Date.now().toString(), name: e.name, topic: e.topic || 'Wants to join stage', requestedAt: Date.now() }]);
    };
    const onRaidIn = (e: { from: string; viewerCount: number; message: string | null; ts: string }) => {
      setIncomingRaids(rs => [e, ...rs].slice(0, 5));
    };
    const onQaNew = (e: { id:string; user:string; question:string }) => {
      setQaItems(qs => [{ id: String(e.id), user: e.user, question: e.question, answered: false, pinned: false }, ...qs].slice(0, 50));
    };
    const onPollVote = (e: { optionIdx: number }) => {
      setPollVotes(vs => vs.map((v, i) => i === e.optionIdx ? v + 1 : v));
    };
    socketService.on('stage:request', onRequest);
    socketService.on('raid:incoming', onRaidIn);
    socketService.on('qa:new', onQaNew);
    socketService.on('poll:vote', onPollVote);
    return () => {
      socketService.off('stage:request', onRequest);
      socketService.off('raid:incoming', onRaidIn);
      socketService.off('qa:new', onQaNew);
      socketService.off('poll:vote', onPollVote);
    };
  }, []);

  const sendRaid = async () => {
    if (!raidTarget.trim() || raidSending) return;
    setRaidSending(true);
    const token = localStorage.getItem('token');
    const raidViewerCount = Math.round(viewers * raidViewerPct / 100);
    try {
      await fetch('/api/raids/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ toStreamKey: raidTarget.trim(), viewerCount: raidViewerCount }),
      });
      setRaidSent(true);
      setTimeout(() => { setRaidSent(false); setRaidTarget(''); }, 3000);
    } catch {}
    setRaidSending(false);
  };

  // Poll RTMP ingest status from stream key stored by Studio
  useEffect(() => {
    const token = localStorage.getItem('token');
    const key = localStorage.getItem('sw-stream-key');
    if (!token || !key) return;
    const check = async () => {
      try {
        const res = await fetch(`/api/ingest/status?key=${encodeURIComponent(key)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) { const { data } = await res.json(); setRtmpLive(data.live ?? false); }
      } catch { /* ignore */ }
    };
    check();
    const iv = setInterval(check, 3000);
    return () => clearInterval(iv);
  }, []);


  // Tick every 2s to refresh green room join-time display
  useEffect(() => { const iv = setInterval(() => setTick(t => t + 1), 2000); return () => clearInterval(iv); }, []);

  useEffect(() => {
    const iv = setInterval(() => {
      setGuests(gs => gs.map(g => ({
        ...g,
        speaking: g.cam && !g.muted && Math.random() > 0.75,
        bitrate: g.cam ? Math.floor(350 + Math.random() * 550) : 0,
        latency: g.cam ? Math.floor(30 + Math.random() * 140) : 0,
        audioLevel: g.cam && !g.muted ? Math.random() * 0.7 + 0.05 : 0,
      })));
      setBitrateSim(b => Math.max(3800, Math.min(6500, b + Math.floor(Math.random() * 400 - 200))));
    }, 2500);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    if (!isLive) return;
    const iv = setInterval(() => setOnAirSecs(s => s + 1), 1000);
    return () => clearInterval(iv);
  }, [isLive]);

  const toggle = (id: number, field: 'muted'|'cam') => setGuests(gs => gs.map(g => g.id===id?{...g,[field]:!g[field]}:g));
  const kick = (id: number) => {
    setGuests(gs => gs.filter(g => g.id!==id));
    const token = localStorage.getItem('token');
    if (token) fetch(`/api/stage/dismiss/${id}`, { method:'POST', headers:{ Authorization:`Bearer ${token}` } }).catch(()=>{});
  };
  const toggleBackstage = (id: number) => setGuests(gs => gs.map(g => g.id===id?{...g,status:g.status==='backstage'?'on_stage' as const:'backstage' as const}:g));
  const setVolume = (id: number, vol: number) => setGuests(gs => gs.map(g => g.id===id?{...g,volume:vol}:g));
  const addGuest = () => { if (!guestName.trim()||guests.length>=panelLimit) return; setGuests(gs => [...gs,{id:Date.now(),name:guestName,role:'GUEST',muted:false,cam:true,speaking:false,bitrate:450,latency:80,audioLevel:0,status:'on_stage' as const,volume:100}]); setGuestName(''); };
  const promoteFromGreen = (id: number | string) => {
    const gr = greenRoom.find(g => String(g.id) === String(id));
    if (!gr) return;
    setGuests(gs => [...gs,{id: typeof id==='number'?id:Date.now(),name:gr.name,role:'GUEST',muted:false,cam:true,speaking:false,bitrate:480,latency:70,audioLevel:0,status:'on_stage' as const,volume:100}]);
    setGreenRoom(r=>r.filter(g=>String(g.id)!==String(id)));
    const token = localStorage.getItem('token');
    if (token) fetch(`/api/stage/promote/${id}`, { method:'POST', headers:{ Authorization:`Bearer ${token}` } }).catch(()=>{});
  };

  const stageGuests = scene==='solo'?guests.slice(0,1):scene==='interview'?guests.slice(0,2):guests;
  // Sort so expanded tile always renders first (Bigo-style full-width spotlight)
  const sortedGuests = expandedId !== null
    ? [...stageGuests].sort((a, b) => a.id === expandedId ? -1 : b.id === expandedId ? 1 : 0)
    : stageGuests;
  const cols = layout==='cinema'?'1fr':layout==='pip'?'1fr':expandedId!==null?'repeat(3,1fr)':'repeat(auto-fill,minmax(220px,1fr))';

  if (!hostVerified) {
    return hostDenied ? (
      <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', minHeight:400, gap:16 }}>
        <div style={{ fontSize:48 }}>🔞</div>
        <div style={{ fontSize:16, fontWeight:700, color:C.snow }}>Hosting requires 21+</div>
        <div style={{ fontSize:13, color:C.ghost, textAlign:'center', maxWidth:360, lineHeight:1.6 }}>You must be 21 or older to host or co-host a room on SeeWhy Live. You can still view streams as a viewer.</div>
      </div>
    ) : (
      <AgeGate minAge={21} context="You must be 21 or older to host or co-host a room on SeeWhy Live." onConfirm={() => setHostVerified(true)} onDeny={() => setHostDenied(true)} />
    );
  }

  return (
    <div style={{ display:'grid', gridTemplateColumns:'1fr 300px', gap:16, animation:'fadeUp .35s ease' }}>
      <div>
        {/* Stats bar */}
        <div style={{ display:'flex', gap:16, marginBottom:14, padding:'10px 14px', background:C.bg2, borderRadius:10, border:`1px solid ${C.border}` }}>
          {[['STAGE BITRATE', `${(bitrateSim/1000).toFixed(1)} Mbps`, C.sky],['AVG PACKET LOSS','0.6%',C.emerald],['ACTIVE SOURCES',String(guests.filter(g=>g.cam).length),C.gold],['ON-AIR TIME', isLive?fmt(onAirSecs):'--:--', isLive?C.crimson:C.dim]].map(([lbl,val,col])=>(
            <div key={lbl} style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:11, color:C.dim, fontFamily:"'IBM Plex Mono'", letterSpacing:'.1em', textTransform:'uppercase', marginBottom:2 }}>{lbl}</div>
              <div style={{ fontFamily:"'Orbitron'", fontSize:14, fontWeight:700, color:col as string }}>{val}</div>
            </div>
          ))}
          {isLive && <div style={{ display:'flex', alignItems:'center', gap:6, padding:'4px 10px', background:`${C.crimson}22`, border:`1px solid ${C.crimson}44`, borderRadius:7 }}><LiveDot size={8}/><span style={{ fontSize:11, fontWeight:700, color:C.crimson }}>ON AIR</span></div>}
          <div style={{ display:'flex', alignItems:'center', gap:5, padding:'4px 10px', background:rtmpLive?`${C.emerald}18`:`${C.ghost}12`, border:`1px solid ${rtmpLive?C.emerald:C.border}`, borderRadius:7 }}>
            {rtmpLive ? <><LiveDot color={C.emerald} size={6}/><span style={{ fontSize:11, color:C.emerald, fontWeight:700 }}>RTMP LIVE</span></> : <span style={{ fontSize:11, color:C.dim }}>○ RTMP IDLE</span>}
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:5, padding:'4px 10px', background:`${C.violet}18`, border:`1px solid ${C.violet}33`, borderRadius:7 }}>
            <LiveDot color={C.violet} size={6}/><span style={{ fontSize:11, color:C.violet, fontWeight:700 }}>CO-STREAM</span><span style={{ fontSize:12, color:C.snow }}>👥 {viewers.toLocaleString()}</span>
          </div>
          {activeBackdrop && backdropSynced && (
            <div style={{ display:'flex', alignItems:'center', gap:5, padding:'4px 10px', background:`${C.emerald}14`, border:`1px solid ${C.emerald}33`, borderRadius:7 }}>
              <span style={{ fontSize:9 }}>🎨</span>
              <span style={{ fontSize:10, color:C.emerald, fontWeight:700 }}>Backdrop synced to viewers</span>
            </div>
          )}
          <button onClick={() => setAudioMode(a => !a)} aria-label={audioMode ? 'Disable audio-only mode' : 'Enable audio-only mode'} style={{ background:audioMode?`${C.amber}22`:'transparent', border:`1px solid ${audioMode?C.amber:C.border}`, color:audioMode?C.amber:C.ghost, borderRadius:7, padding:'0 10px', fontSize:12, cursor:'pointer', minHeight:44 }} title="Audio-only room">🎙 {audioMode?'AUDIO':'CAM'}</button>
          <button onClick={() => setIsPrivate(p => !p)} aria-label={isPrivate ? 'Make public' : 'Make private'} style={{ background:isPrivate?`${C.crimson}22`:'transparent', border:`1px solid ${isPrivate?C.crimson:C.border}`, color:isPrivate?C.crimson:C.ghost, borderRadius:7, padding:'0 10px', fontSize:12, cursor:'pointer', minHeight:44 }} title="Private room">{isPrivate?'🔒':'🔓'}</button>
          <Btn variant="ghost" size="sm" onClick={() => { navigator.clipboard.writeText(window.location.href); setCopyLabel('✓ Copied'); setTimeout(()=>setCopyLabel('📋 Copy Link'), 1500); }}>{copyLabel}</Btn>
          <Btn variant="gold" size="sm" onClick={() => setShowShare(true)}>📤 SHARE</Btn>
        </div>

        {/* Layout + Scene tabs */}
        <div style={{ display:'flex', gap:6, marginBottom:14, flexWrap:'wrap' }}>
          <div style={{ display:'flex', gap:4, padding:'4px', background:C.bg2, borderRadius:8, border:`1px solid ${C.border}` }}>
            {(['grid','spotlight','cinema','pip'] as const).map(l => (
              <button key={l} onClick={() => setLayout(l)} aria-label={`Layout: ${l}`} aria-pressed={layout===l} style={{ background:layout===l?C.goldSoft:'transparent', border:`1px solid ${layout===l?C.goldDim:'transparent'}`, color:layout===l?C.gold:C.ghost, borderRadius:5, padding:'0 10px', fontSize:11, fontFamily:"'IBM Plex Mono'", fontWeight:700, cursor:'pointer', textTransform:'uppercase', letterSpacing:'.06em', minHeight:44 }}>{l}</button>
            ))}
          </div>
          <div style={{ display:'flex', gap:4, padding:'4px', background:C.bg2, borderRadius:8, border:`1px solid ${C.border}` }}>
            {(['solo','interview','panel','cinema'] as const).map(s => (
              <button key={s} onClick={() => setScene(s)} aria-label={`Scene: ${s}`} aria-pressed={scene===s} style={{ background:scene===s?`${C.violet}22`:'transparent', border:`1px solid ${scene===s?C.violet:'transparent'}`, color:scene===s?C.violet:C.ghost, borderRadius:5, padding:'0 10px', fontSize:11, fontFamily:"'IBM Plex Mono'", fontWeight:700, cursor:'pointer', textTransform:'uppercase', letterSpacing:'.06em', minHeight:44 }}>{s}</button>
            ))}
          </div>
          <button onClick={cycleAspect} title="Cycle aspect ratio: 16:9 → 9:16 → MARS dual" style={{ background:marsMode?`${C.crimson}22`:portraitMode?`${C.amber}22`:C.bg2, border:`1px solid ${marsMode?C.crimson:portraitMode?C.amber:C.border}`, color:marsMode?C.crimson:portraitMode?C.amber:C.ghost, borderRadius:8, padding:'0 12px', fontSize:12, fontFamily:"'IBM Plex Mono'", fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:6, minHeight:44 }}>
            {marsMode ? '🔴 MARS' : portraitMode ? '📱 9:16' : '🖥 16:9'}
          </button>
        </div>

        {/* Stage grid */}
        <div style={{ position:'relative', display:'grid', gridTemplateColumns:cols, gap:layout==='cinema'?0:8 }}>
          {sortedGuests.map((g, idx) => {
            const col = GUEST_COLORS_P[g.id % GUEST_COLORS_P.length];
            const isBig = layout==='pip' && idx===0;
            const isExpanded = expandedId === g.id && layout !== 'cinema' && layout !== 'pip';
            const isHost = g.role === 'HOST';
            const toggleExpand = () => { setSpotlight(g.id); setExpandedId(e => e === g.id ? null : g.id); };
            return (
              <div key={g.id} className="sw-guest-tile" onClick={toggleExpand} style={{ position:'relative', background:audioMode?`${col}08`:g.cam?`${col}12`:C.bg2, border:`2px solid ${isHost?C.gold:g.speaking?C.emerald:isExpanded?C.gold:spotlight===g.id?C.goldDim:C.border}`, borderRadius:layout==='cinema'?0:10, overflow:'hidden', aspectRatio:isExpanded?'21/9':portraitMode?'9/16':'16/9', animation:g.speaking?'speak 1.5s ease infinite':isExpanded?'goldWall .3s ease':undefined, cursor:'pointer', zIndex:isBig||isExpanded?2:1, gridColumn:isBig?'1/-1':isExpanded?'1/-1':undefined, opacity:g.status==='backstage'?0.4:1, boxShadow:isHost?`0 0 18px ${C.goldGlow}`:undefined, transition:'all .25s' }}>
                <div style={{ width:'100%', height:'100%', display:'flex', alignItems:'center', justifyContent:'center', flexDirection:'column', gap:6 }}>
                  {audioMode ? (
                    // Audio-only mode: show waveform bars instead of camera
                    <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:8 }}>
                      <div style={{ display:'flex', gap:3, alignItems:'flex-end', height:40 }}>
                        {Array.from({ length: 12 }, (_, i) => {
                          const active = g.audioLevel > (i + 1) / 12;
                          const h = 4 + i * 3;
                          return <div key={i} style={{ width:4, height:active?h:4, background:active?col:`${col}33`, borderRadius:2, transition:'height .1s' }} />;
                        })}
                      </div>
                      <div style={{ width:isExpanded?60:40, height:isExpanded?60:40, borderRadius:'50%', background:`${col}22`, border:`2px solid ${col}`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:isExpanded?24:16, fontWeight:700, color:col }}>{g.name[0]}</div>
                    </div>
                  ) : g.cam ? (
                    <div style={{ width:isBig||isExpanded?80:44, height:isBig||isExpanded?80:44, borderRadius:'50%', background:col, display:'flex', alignItems:'center', justifyContent:'center', fontSize:isBig||isExpanded?28:18, fontWeight:700, color:C.bg0 }}>{g.name[0]}</div>
                  ) : (
                    <div style={{ textAlign:'center' }}><div style={{ fontSize:20, opacity:0.3 }}>📷</div></div>
                  )}
                </div>
                <div style={{ position:'absolute', bottom:0, left:0, right:0, background:'linear-gradient(transparent,rgba(0,0,0,.85))', padding:'14px 10px 8px' }}>
                  <div style={{ display:'flex', alignItems:'center', gap:5 }}>
                    <span style={{ fontSize:11, fontWeight:700, color:col, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', flex:1 }}>{g.name}</span>
                    <Badge color={g.role==='HOST'?C.gold:C.ghost} style={{ fontSize:9, padding:'1px 5px' }}>{g.role}</Badge>
                    <SignalBars bitrate={g.bitrate} />
                  </div>
                  {g.cam && <div style={{ fontFamily:"'IBM Plex Mono'", fontSize:11, color:C.dim }}>{g.bitrate}kb/s · {g.latency}ms</div>}
                  {g.cam && !g.muted && <div style={{ marginTop:3 }}><MiniAudioMeter level={g.audioLevel} /></div>}
                </div>
                {g.status==='backstage' && <div style={{ position:'absolute', top:6, left:6, background:'rgba(0,0,0,.7)', borderRadius:5, padding:'2px 7px', fontSize:9, fontWeight:700, color:'#a78bfa', letterSpacing:'.08em' }}>BACKSTAGE</div>}
                {isHost && (
                  <div style={{ position:'absolute', inset:0, pointerEvents:'none', zIndex:2 }}>
                    <div style={{ position:'absolute', top:5, left:5, width:14, height:14, borderTop:`2px solid ${C.gold}`, borderLeft:`2px solid ${C.gold}`, borderRadius:'2px 0 0 0' }} />
                    <div style={{ position:'absolute', top:5, right:5, width:14, height:14, borderTop:`2px solid ${C.gold}`, borderRight:`2px solid ${C.gold}`, borderRadius:'0 2px 0 0' }} />
                    <div style={{ position:'absolute', bottom:5, left:5, width:14, height:14, borderBottom:`2px solid ${C.gold}`, borderLeft:`2px solid ${C.gold}`, borderRadius:'0 0 0 2px' }} />
                    <div style={{ position:'absolute', bottom:5, right:5, width:14, height:14, borderBottom:`2px solid ${C.gold}`, borderRight:`2px solid ${C.gold}`, borderRadius:'0 0 2px 0' }} />
                  </div>
                )}
                <div className="sw-guest-actions" style={{ position:'absolute', inset:0, background:'rgba(0,0,0,.72)', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:6, opacity:0, transition:'opacity .18s' }}>
                  <div style={{ display:'flex', gap:5 }}>
                    <button onClick={e => { e.stopPropagation(); toggle(g.id,'muted'); }} aria-label={g.muted?`Unmute ${g.name}`:`Mute ${g.name}`} style={{ background:g.muted?`${C.crimson}33`:C.bg3, border:`1px solid ${g.muted?C.crimson:C.border}`, color:g.muted?C.crimson:C.ghost, borderRadius:6, padding:'0 10px', cursor:'pointer', fontSize:13, minHeight:44, minWidth:44 }}>{g.muted?'🔇':'🎙'}</button>
                    <button onClick={e => { e.stopPropagation(); toggleBackstage(g.id); }} aria-label={`${g.status==='backstage'?'Bring on stage':'Send backstage'} ${g.name}`} style={{ background:`${C.violet}22`, border:`1px solid ${C.violet}44`, color:C.violet, borderRadius:6, padding:'0 8px', cursor:'pointer', fontSize:13, minHeight:44, minWidth:44 }}>🎭</button>
                    <button onClick={e => { e.stopPropagation(); kick(g.id); }} aria-label={`Remove ${g.name}`} style={{ background:`${C.crimson}22`, border:`1px solid ${C.crimson}44`, color:C.crimson, borderRadius:6, padding:'0 10px', cursor:'pointer', fontSize:13, minHeight:44, minWidth:44 }}>✕</button>
                  </div>
                  <div onClick={e => e.stopPropagation()} style={{ display:'flex', alignItems:'center', gap:6, width:'80%' }}>
                    <span style={{ fontSize:10, color:C.dim, whiteSpace:'nowrap' }}>Vol</span>
                    <input type="range" min="0" max="100" value={g.volume} onChange={e => setVolume(g.id, Number(e.target.value))} style={{ flex:1, accentColor:C.gold }} />
                    <span style={{ fontSize:10, color:C.ghost, minWidth:24, textAlign:'right' }}>{g.volume}</span>
                  </div>
                </div>
              </div>
            );
          })}
          {/* PiP floating tiles */}
          {layout==='pip' && stageGuests.slice(1).map((g, i) => {
            const col = GUEST_COLORS_P[g.id % GUEST_COLORS_P.length];
            return (
              <div key={`pip-${g.id}`} style={{ position:'absolute', bottom:12, right:12+(i*90), width:80, height:50, background:`${col}22`, border:`2px solid ${g.speaking?C.emerald:col}66`, borderRadius:7, display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer', zIndex:10 }} onClick={() => setSpotlight(g.id)}>
                <div style={{ fontSize:16, fontWeight:700, color:col }}>{g.name[0]}</div>
              </div>
            );
          })}
          {Array(Math.max(0,4-stageGuests.length)).fill(null).map((_,i) => <div key={`e${i}`} style={{ aspectRatio:portraitMode?'9/16':'16/9', background:C.bg2, border:`1px dashed ${C.border}`, borderRadius:10, display:'flex', alignItems:'center', justifyContent:'center', color:C.muted, fontSize:24 }}>+</div>)}
        </div>

        {/* Backdrop picker strip */}
        <div style={{ marginTop:10, padding:'10px 12px', background:C.bg2, borderRadius:10, border:`1px solid ${C.border}` }}>
          <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8 }}>
            <span style={{ fontSize:9, fontFamily:"'IBM Plex Mono'", fontWeight:700, color:C.dim, letterSpacing:'.1em', textTransform:'uppercase' }}>BACKDROP</span>
            {activeBackdrop && (
              <span style={{ fontSize:9, color:C.amber, fontFamily:"'IBM Plex Mono'" }}>
                {BACKDROPS.find(b => b.id === activeBackdrop)?.name}
              </span>
            )}
            {activeBackdrop && !backdropSynced && (
              <span style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'" }}>· syncing…</span>
            )}
            {activeBackdrop && backdropSynced && (
              <span style={{ display:'flex', alignItems:'center', gap:4, background:`${C.emerald}14`, border:`1px solid ${C.emerald}33`, borderRadius:6, padding:'1px 7px', fontSize:9, color:C.emerald, fontWeight:700 }}>✓ synced to viewers</span>
            )}
          </div>
          <div style={{ display:'flex', gap:7, overflowX:'auto', paddingBottom:4 }}>
            {BACKDROPS.map(b => (
              <button key={b.id} onClick={() => selectBackdrop(b.id)} style={{ flexShrink:0, width:88, padding:0, background:'none', border:`2px solid ${activeBackdrop===b.id?C.gold:C.border}`, borderRadius:8, cursor:'pointer', overflow:'hidden', transition:'border-color .15s', boxShadow:activeBackdrop===b.id?`0 0 10px ${C.goldGlow}`:'none' }}>
                <CanvasThumb accent={b.accent} width={88} height={50} />
                <div style={{ padding:'3px 6px 4px', background:activeBackdrop===b.id?`${C.gold}18`:C.bg3, fontSize:9, color:activeBackdrop===b.id?C.gold:C.ghost, fontFamily:"'IBM Plex Mono'", textAlign:'center', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{b.icon} {b.name}</div>
              </button>
            ))}
          </div>
        </div>

        {/* MARS dual-output portrait preview */}
        {marsMode && (
          <div style={{ marginTop:12 }}>
            <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8 }}>
              <div style={{ background:`${C.crimson}18`, border:`1px solid ${C.crimson}44`, borderRadius:8, padding:'4px 12px', fontSize:10, color:C.crimson, fontFamily:"'IBM Plex Mono'", fontWeight:700, display:'flex', alignItems:'center', gap:6 }}>
                <LiveDot size={5} />MARS — PORTRAIT OUTPUT · 9:16
              </div>
              <div style={{ fontSize:10, color:C.dim }}>Broadcasting landscape + portrait simultaneously</div>
            </div>
            <div style={{ display:'grid', gridTemplateColumns:`repeat(${Math.min(stageGuests.length,4)},1fr)`, gap:6 }}>
              {stageGuests.slice(0,4).map(g => {
                const col = GUEST_COLORS_P[g.id % GUEST_COLORS_P.length];
                return (
                  <div key={`mars${g.id}`} style={{ aspectRatio:'9/16', background:g.cam?`${col}12`:C.bg2, border:`2px solid ${g.role==='HOST'?C.gold:col}44`, borderRadius:10, overflow:'hidden', display:'flex', alignItems:'center', justifyContent:'center', flexDirection:'column', gap:4, opacity:0.85 }}>
                    <div style={{ width:28, height:28, borderRadius:'50%', background:col, display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:800, color:'#000' }}>{g.name[0]}</div>
                    <div style={{ fontSize:9, color:C.ghost, fontFamily:"'IBM Plex Mono'", fontWeight:700 }}>{g.name.slice(0,8)}</div>
                    <div style={{ fontSize:8, color:C.dim }}>9:16</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Green room */}
        {greenRoom.length > 0 && (
          <Card style={{ marginTop:14, padding:12 }}>
            <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8 }}>
              <Lbl>GREEN ROOM</Lbl>
              <Badge color={C.emerald}>{greenRoom.length} waiting</Badge>
            </div>
            {greenRoom.map(g => {
              const latColor = g.latency < 80 ? C.emerald : g.latency < 160 ? C.amber : C.crimson;
              const joinSecs = Math.floor((Date.now() - g.joinedAt) / 1000);
              void tick; // force re-render via tick dependency
              return (
                <div key={String(g.id)} style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 0', borderBottom:`1px solid ${C.border}` }}>
                  <div style={{ position:'relative', width:28, height:28, borderRadius:'50%', background:C.emerald, display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:700, color:C.bg0, flexShrink:0 }}>
                    {g.name[0]}
                    {g.hasRaised && <div style={{ position:'absolute', top:-3, right:-3, width:10, height:10, borderRadius:'50%', background:C.amber, animation:'speak 1.5s ease infinite' }} />}
                  </div>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:12, color:C.snow, fontWeight:600 }}>{g.hasRaised ? '✋ ' : ''}{g.name}</div>
                    <div style={{ fontSize:10, color:C.dim }}>{joinSecs < 60 ? `${joinSecs}s ago` : `${Math.floor(joinSecs/60)}m ago`} · <span style={{ color:latColor }}>{g.latency}ms</span></div>
                  </div>
                  <Btn size="sm" variant={g.hasRaised?'gold':'emerald'} onClick={() => promoteFromGreen(String(g.id))}>{g.hasRaised?'✋ Bring on Stage':'Bring on Stage'}</Btn>
                </div>
              );
            })}
          </Card>
        )}

        {/* Stage Request Queue */}
        <Card style={{ marginTop:14, padding:12 }}>
          <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8 }}>
            <Lbl>STAGE REQUEST QUEUE</Lbl>
            {stageRequests.length > 0 && <Badge color={C.amber}>{stageRequests.length} pending</Badge>}
          </div>
          {stageRequests.length === 0 ? (
            <div style={{ fontSize:11, color:C.dim, padding:'4px 0' }}>No stage requests yet — viewers can request time via the audience link.</div>
          ) : (
            stageRequests.map((sr, idx) => {
              void tick;
              const waitSecs = Math.floor((Date.now() - sr.requestedAt) / 1000);
              const waitLabel = waitSecs < 60 ? `${waitSecs}s` : `${Math.floor(waitSecs/60)}m ${waitSecs%60}s`;
              return (
                <div key={sr.id} style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 0', borderBottom:`1px solid ${C.border}` }}>
                  <div style={{ width:22, height:22, borderRadius:7, background:C.amber+'33', display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:800, color:C.amber, flexShrink:0 }}>#{idx+1}</div>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:12, color:C.snow, fontWeight:600 }}>{sr.name}</div>
                    <div style={{ fontSize:10, color:C.ghost, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>"{sr.topic}"</div>
                    <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'" }}>Waiting {waitLabel}</div>
                  </div>
                  <div style={{ display:'flex', flexDirection:'column', gap:4 }}>
                    <Btn size="sm" variant="emerald" onClick={() => {
                      setGreenRoom(r => [...r, { id: sr.id, name: sr.name, waiting:true, joinedAt:Date.now(), latency:80, hasRaised:true }]);
                      setStageRequests(r => r.filter(x => x.id !== sr.id));
                    }}>Approve</Btn>
                    <Btn size="sm" variant="ghost" style={{ color:C.crimson }} onClick={() => setStageRequests(r => r.filter(x => x.id !== sr.id))}>Decline</Btn>
                  </div>
                </div>
              );
            })
          )}
          {/* Socket: viewers emit stage:request → host sees it here */}
        </Card>

        <Card style={{ marginTop:14, padding:13 }}>
          <Lbl>GUEST INVITE</Lbl>
          <div style={{ display:'flex', gap:8, alignItems:'center' }}>
            <div style={{ flex:1, background:C.bg3, borderRadius:8, padding:'8px 12px', fontFamily:"'IBM Plex Mono'", fontSize:11, color:C.gold }}>https://seewhy.live/join/sw-live-001{isPrivate?' 🔒':''}</div>
            <Btn size="sm" variant="ghost" onClick={() => setShowShare(true)}>📤</Btn>
          </div>
        </Card>

        <Card style={{ padding:13 }}>
          <Lbl>🗳 VIEWER POLL</Lbl>
          {pollActive ? (
            <div style={{ marginTop:8 }}>
              <div style={{ fontSize:11, color:C.snow, marginBottom:10, fontWeight:600 }}>{pollQ}</div>
              {pollOpts.filter(o => o.trim()).map((opt, i) => {
                const total = pollVotes.reduce((a,v) => a+v, 0);
                const pct = total > 0 ? Math.round(pollVotes[i] / total * 100) : 0;
                return (
                  <div key={i} style={{ marginBottom:8 }}>
                    <div style={{ display:'flex', justifyContent:'space-between', marginBottom:3 }}>
                      <span style={{ fontSize:10, color:C.ghost }}>{opt}</span>
                      <span style={{ fontSize:10, color:C.amber, fontFamily:"'IBM Plex Mono'", fontWeight:700 }}>{pollVotes[i]} · {pct}%</span>
                    </div>
                    <div style={{ background:C.bg3, borderRadius:4, height:8 }}>
                      <div style={{ width:`${pct}%`, height:'100%', background:C.amber, borderRadius:4, transition:'width .4s ease' }} />
                    </div>
                  </div>
                );
              })}
              <div style={{ fontSize:9, color:C.dim, textAlign:'center', marginBottom:8 }}>{pollVotes.reduce((a,v)=>a+v,0)} total votes</div>
              <Btn variant="ghost" full size="sm" onClick={() => {
                const token = localStorage.getItem('token');
                const streamKey = localStorage.getItem('sw-stream-key');
                if (token && streamKey) {
                  fetch(`/api/polls/${encodeURIComponent(streamKey)}/close`, { method:'PATCH', headers:{ Authorization:`Bearer ${token}` } }).catch(()=>{});
                }
                setPollActive(false); setPollVotes([0,0,0,0]); setPollQ(''); setPollOpts(['','','','']);
              }}>✕ Close Poll</Btn>
            </div>
          ) : (
            <div style={{ marginTop:8 }}>
              <Inp value={pollQ} onChange={e => setPollQ(e.target.value)} placeholder="Poll question…" style={{ marginBottom:8 }} />
              {pollOpts.map((opt, i) => (
                <Inp key={i} value={opt} onChange={e => setPollOpts(os => os.map((o,j) => j===i?e.target.value:o))} placeholder={`Option ${i+1}${i >= 2?' (optional)':''}`} style={{ marginBottom:6 }} />
              ))}
              <Btn variant="amber" full size="sm" disabled={!pollQ.trim() || pollOpts.filter(o=>o.trim()).length < 2} onClick={() => {
                const token = localStorage.getItem('token');
                const streamKey = localStorage.getItem('sw-stream-key');
                if (token && streamKey) {
                  fetch(`/api/polls/${encodeURIComponent(streamKey)}`, {
                    method:'POST',
                    headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
                    body: JSON.stringify({ question: pollQ.trim(), options: pollOpts.filter(o => o.trim()) }),
                  }).catch(()=>{});
                }
                setPollActive(true);
              }} style={{ marginTop:4 }}>🗳 Launch Poll</Btn>
            </div>
          )}
        </Card>

        <Card style={{ padding:13 }}>
          <Lbl>⚔️ RAID</Lbl>
          {incomingRaids.length > 0 && (
            <div style={{ marginBottom:10 }}>
              {incomingRaids.map((r, i) => (
                <div key={i} style={{ background:`${C.crimson}0A`, border:`1px solid ${C.crimson}33`, borderRadius:9, padding:'8px 10px', marginBottom:6, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                  <div>
                    <div style={{ fontSize:11, color:C.crimson, fontWeight:700 }}>⚔️ {r.from} raided!</div>
                    <div style={{ fontSize:10, color:C.ghost }}>{r.viewerCount} viewers · {r.message ?? ''}</div>
                  </div>
                  <span style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'" }}>{new Date(r.ts).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span>
                </div>
              ))}
            </div>
          )}
          {raidSent ? (
            <div style={{ textAlign:'center', padding:'12px 0', fontSize:13, color:C.emerald, fontWeight:700 }}>⚔️ Raid sent! Godspeed.</div>
          ) : (
            <div style={{ marginTop:8 }}>
              <div style={{ fontSize:10, color:C.dim, fontFamily:"'IBM Plex Mono'", marginBottom:6 }}>TARGET STREAM KEY</div>
              <Inp value={raidTarget} onChange={e => setRaidTarget(e.target.value)} placeholder="their-stream-key" style={{ marginBottom:10 }} />
              <div style={{ fontSize:10, color:C.dim, fontFamily:"'IBM Plex Mono'", marginBottom:6 }}>VIEWERS TO SEND · {raidViewerPct}% ({Math.round(viewers * raidViewerPct / 100)} viewers)</div>
              <div style={{ display:'flex', gap:5, marginBottom:10 }}>
                {[25, 50, 75, 100].map(p => (
                  <button key={p} onClick={() => setRaidViewerPct(p)} style={{ flex:1, background:raidViewerPct===p?`${C.crimson}22`:C.bg3, border:`1px solid ${raidViewerPct===p?C.crimson:C.border}`, borderRadius:7, padding:'6px 0', fontSize:11, fontWeight:700, color:raidViewerPct===p?C.crimson:C.ghost, cursor:'pointer' }}>{p}%</button>
                ))}
              </div>
              <Btn variant="burgundy" full size="sm" disabled={!raidTarget.trim() || raidSending || !isLive} onClick={sendRaid}>
                {raidSending ? '⏳ Sending…' : '⚔️ Send Raid'}
              </Btn>
              {!isLive && <div style={{ fontSize:9, color:C.amber, textAlign:'center', marginTop:4 }}>Go live first to raid</div>}
            </div>
          )}
        </Card>
      </div>
      <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
        <Card>
          <Lbl>STAGE MANAGER</Lbl>
          <div style={{ display:'flex', gap:6, marginBottom:10 }}>
            <Inp value={guestName} onChange={e => setGuestName(e.target.value)} placeholder="Guest name" style={{ fontSize:11 }} />
            <Btn size="sm" onClick={addGuest} disabled={guests.length>=panelLimit}>+ ADD</Btn>
          </div>
          <Divider style={{ marginBottom:10 }} />
          {guests.map(g => (
            <div key={g.id} style={{ display:'flex', alignItems:'center', gap:7, padding:'6px 0', borderBottom:`1px solid ${C.border}` }}>
              <div style={{ width:28, height:28, borderRadius:'50%', background:GUEST_COLORS_P[g.id%GUEST_COLORS_P.length], display:'flex', alignItems:'center', justifyContent:'center', fontSize:10, fontWeight:700, color:C.bg0, flexShrink:0 }}>{g.name[0]}</div>
              <div style={{ flex:1, minWidth:0 }}><div style={{ fontSize:12, fontWeight:600, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{g.name}</div><div style={{ fontSize:11, color:C.dim }}>{g.role} · {g.latency}ms</div></div>
              <SignalBars bitrate={g.bitrate} />
              <button onClick={() => toggle(g.id,'muted')} aria-label={g.muted?`Unmute ${g.name}`:`Mute ${g.name}`} style={{ background:'none', border:'none', cursor:'pointer', fontSize:14, opacity:g.muted?1:0.4, minHeight:44, minWidth:44 }}>🔇</button>
              <button onClick={() => kick(g.id)} aria-label={`Remove ${g.name}`} style={{ background:'none', border:'none', cursor:'pointer', fontSize:14, color:C.crimson, opacity:0.6, minHeight:44, minWidth:44 }}>✕</button>
            </div>
          ))}
          <div style={{ marginTop:8, fontSize:12, color:C.dim, textAlign:'center' }}>{guests.length}/{panelLimit} · {panelLimit-guests.length} slots open</div>
        </Card>

        <Card style={{ padding:13 }}>
          <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:10 }}>
            <Lbl>🙋 Q&amp;A QUEUE</Lbl>
            <span style={{ marginLeft:'auto', background:`${C.sky}22`, border:`1px solid ${C.sky}44`, borderRadius:5, padding:'1px 7px', fontSize:9, color:C.sky, fontWeight:700 }}>{qaItems.filter(q => !q.answered).length}</span>
          </div>
          {qaItems.length === 0 && <div style={{ fontSize:11, color:C.dim, textAlign:'center', padding:'10px 0' }}>No questions yet</div>}
          {[...qaItems].sort((a,b) => (b.pinned?1:0)-(a.pinned?1:0)).map(q => (
            <div key={q.id} style={{ display:'flex', gap:8, padding:'8px 0', borderBottom:`1px solid ${C.border}`, opacity:q.answered?0.4:1, transition:'opacity .2s' }}>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ display:'flex', alignItems:'center', gap:5, marginBottom:2 }}>
                  {q.pinned && <span style={{ fontSize:8, background:`${C.amber}22`, color:C.amber, borderRadius:4, padding:'0 5px', fontWeight:700 }}>📌 PINNED</span>}
                  {q.answered && <span style={{ fontSize:8, background:`${C.emerald}22`, color:C.emerald, borderRadius:4, padding:'0 5px', fontWeight:700 }}>✓ ANSWERED</span>}
                  <span style={{ fontSize:10, color:C.amber, fontWeight:700 }}>{q.user}</span>
                </div>
                <div style={{ fontSize:11, color:C.snow, lineHeight:1.4 }}>{q.question}</div>
              </div>
              <div style={{ display:'flex', flexDirection:'column', gap:3, flexShrink:0 }}>
                <button className="sw-inline" onClick={() => {
                  const key = localStorage.getItem('sw-stream-key'); const tok = localStorage.getItem('token');
                  if (key && tok) fetch(`/api/qa/${encodeURIComponent(key)}/${q.id}/pin`, { method:'PATCH', headers:{ Authorization:`Bearer ${tok}` } }).catch(()=>{});
                  setQaItems(items => items.map(x => x.id===q.id ? {...x, pinned:!x.pinned} : x));
                }} style={{ background:q.pinned?`${C.amber}22`:C.bg3, border:`1px solid ${q.pinned?C.amber:C.border}`, borderRadius:5, padding:'2px 6px', fontSize:10, color:q.pinned?C.amber:C.ghost, cursor:'pointer' }}>📌</button>
                <button className="sw-inline" onClick={() => {
                  const key = localStorage.getItem('sw-stream-key'); const tok = localStorage.getItem('token');
                  if (key && tok) fetch(`/api/qa/${encodeURIComponent(key)}/${q.id}/answered`, { method:'PATCH', headers:{ Authorization:`Bearer ${tok}` } }).catch(()=>{});
                  setQaItems(items => items.map(x => x.id===q.id ? {...x, answered:true} : x));
                }} disabled={q.answered} style={{ background:`${C.emerald}22`, border:`1px solid ${C.emerald}44`, borderRadius:5, padding:'2px 6px', fontSize:10, color:C.emerald, cursor:'pointer', opacity:q.answered?0.3:1 }}>✓</button>
                <button className="sw-inline" onClick={() => {
                  const key = localStorage.getItem('sw-stream-key'); const tok = localStorage.getItem('token');
                  if (key && tok) fetch(`/api/qa/${encodeURIComponent(key)}/${q.id}`, { method:'DELETE', headers:{ Authorization:`Bearer ${tok}` } }).catch(()=>{});
                  setQaItems(items => items.filter(x => x.id!==q.id));
                }} style={{ background:`${C.crimson}22`, border:`1px solid ${C.crimson}44`, borderRadius:5, padding:'2px 6px', fontSize:10, color:C.crimson, cursor:'pointer' }}>✕</button>
              </div>
            </div>
          ))}
        </Card>

        <Chat height={320} compact />
      </div>

      {/* Share Modal */}
      {showShare && (
        <div style={{ position:'fixed', inset:0, zIndex:300, background:'rgba(0,0,0,.85)', backdropFilter:'blur(8px)', display:'flex', alignItems:'center', justifyContent:'center' }} onClick={() => setShowShare(false)}>
          <div onClick={e => e.stopPropagation()} style={{ background:C.bg1, border:`1px solid ${C.borderHi}`, borderRadius:16, padding:24, width:420, maxWidth:'90vw' }}>
            <div style={{ fontFamily:"'Bebas Neue'", fontSize:22, color:C.gold, letterSpacing:'.08em', marginBottom:4 }}>📤 SHARE THIS STREAM</div>
            <div style={{ fontSize:11, color:C.ghost, marginBottom:16 }}>Bring your audience from any platform to SeeWhy LIVE</div>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:8, marginBottom:16 }}>
              {SHARE_PLATFORMS.map(p => (
                <button key={p.name} onClick={() => { const u = p.url(shareUrl); if (u === 'copy') { navigator.clipboard.writeText(shareUrl); setShareCopied(true); setTimeout(() => setShareCopied(false), 2000); } else window.open(u, '_blank'); }} style={{ background:`${p.color}18`, border:`1px solid ${p.color}44`, borderRadius:10, padding:'10px 6px', cursor:'pointer', textAlign:'center', transition:'all .18s' }}>
                  <div style={{ fontSize:20, marginBottom:4 }}>{p.name === 'Copy Link' && shareCopied ? '✓' : p.icon}</div>
                  <div style={{ fontSize:9, color:C.ghost, fontWeight:600, lineHeight:1.2 }}>{p.name === 'Copy Link' && shareCopied ? 'COPIED!' : p.name}</div>
                </button>
              ))}
            </div>
            <div style={{ background:C.bg3, borderRadius:8, padding:'8px 12px', fontFamily:"'IBM Plex Mono'", fontSize:10, color:C.gold, marginBottom:12, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{shareUrl}</div>
            <Btn variant="ghost" full onClick={() => setShowShare(false)}>CLOSE</Btn>
          </div>
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// PK BATTLE
// ═══════════════════════════════════════════════════════════════════════════════
const PK_INIT = [
  { id:'pk1', challenger:'SwanyThree', challenged:'CaliBones_23', game:'Domino 6×6', prize:250, status:'LIVE',    pct:[64,36], duration:'14:22' },
  { id:'pk2', challenger:'DominoKing', challenged:'WestCoast_K',  game:'Domino 9×9', prize:100, status:'PENDING', pct:[50,50], duration:'—' },
  { id:'pk3', challenger:'VibeCheck',  challenged:'SixSuit_J',    game:'Domino 6×6', prize:50,  status:'ENDED',   pct:[44,56], duration:'28:15' },
];

export function PKBattlePage() {
  const [battles, setBattles] = useState(() => {
    try {
      const raw = localStorage.getItem('sw-pk-battles');
      return raw ? (JSON.parse(raw) as typeof PK_INIT) : PK_INIT;
    } catch { return PK_INIT; }
  });
  const [activePK, setActivePK] = useState('pk1');

  useEffect(() => {
    try { localStorage.setItem('sw-pk-battles', JSON.stringify(battles)); } catch {}
  }, [battles]);
  const [pctA, setPctA] = useState(64);
  const [tipTarget, setTipTarget] = useState<string|null>(null);
  const [tipAmt, setTipAmt] = useState(5);
  const [coins, setCoins] = useState<{id:number;target:string}[]>([]);
  const app = useApp();
  const cur = battles.find(b => b.id === activePK);
  const SC: Record<string,string> = { LIVE:C.crimson, PENDING:C.amber, ENDED:C.dim };

  useEffect(() => { const iv = setInterval(() => setPctA(p => Math.min(99,Math.max(1,p+Math.floor(Math.random()*7-3)))), 2600); return () => clearInterval(iv); }, []);

  const sendTip = (target: string, amount: number) => {
    app?.addTip?.(amount, target);
    const id = Date.now();
    setCoins(cs => [...cs,{id,target}]);
    setTimeout(() => setCoins(cs => cs.filter(c => c.id!==id)), 1600);
    setTipTarget(null);
  };

  return (
    <div style={{ animation:'fadeUp .35s ease' }}>
      <div style={{ display:'flex', alignItems:'center', gap:14, marginBottom:18 }}>
        <div>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:26, letterSpacing:'.08em', color:C.gold }}>⚔️ PK BATTLE ARENA</div>
          <div style={{ fontSize:10, color:C.ghost, fontFamily:"'IBM Plex Mono'" }}>Live 1v1 · Viewer Tipping · Real-time Win%</div>
        </div>
        <Btn size="sm" style={{ marginLeft:'auto' }} onClick={() => setBattles(b => [...b,{id:'pk'+Date.now(),challenger:'New',challenged:'Opponent',game:'Domino 6×6',prize:0,status:'PENDING',pct:[50,50],duration:'—'}])}>+ NEW PK</Btn>
      </div>
      <div style={{ display:'grid', gridTemplateColumns:'260px 1fr 300px', gap:16 }}>
        {/* Battle list */}
        <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
          {battles.map(b => (
            <div key={b.id} onClick={() => setActivePK(b.id)} style={{ background:activePK===b.id?`${C.gold}08`:C.bg2, border:`1px solid ${activePK===b.id?C.gold:C.border}`, borderRadius:12, padding:14, cursor:'pointer', transition:'all .2s' }}>
              <div style={{ display:'flex', gap:6, marginBottom:8 }}><Badge color={SC[b.status]}>{b.status==='LIVE'&&<LiveDot size={5}/>}{b.status}</Badge><span style={{ fontFamily:"'IBM Plex Mono'", fontSize:9, color:C.dim, marginLeft:'auto' }}>{b.game}</span></div>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
                <div style={{ textAlign:'center' }}><div style={{ fontSize:11, fontWeight:700, color:C.gold }}>{b.challenger}</div></div>
                <div style={{ fontFamily:"'Bebas Neue'", fontSize:20, color:C.crimson, animation:b.status==='LIVE'?'glow 2s ease infinite':undefined }}>VS</div>
                <div style={{ textAlign:'center' }}><div style={{ fontSize:11, fontWeight:700, color:C.sky }}>{b.challenged}</div></div>
              </div>
              {b.status==='LIVE' && <div style={{ height:4, background:C.bg3, borderRadius:2, overflow:'hidden', marginBottom:6 }}><div style={{ height:'100%', width:`${pctA}%`, background:`linear-gradient(90deg,${C.gold},${C.crimson})`, transition:'width .8s ease' }}/></div>}
              <Badge color={C.amber}>💰 ${b.prize}</Badge>
            </div>
          ))}
        </div>
        {/* Arena */}
        {cur && (
          <div>
            <Card glow color={cur.status==='LIVE'?C.crimson:undefined} style={{ padding:0, overflow:'hidden', marginBottom:14 }}>
              <div style={{ display:'grid', gridTemplateColumns:'1fr auto 1fr', background:C.bg1, padding:20, gap:12 }}>
                {[{name:cur.challenger,color:C.gold,pct:pctA},{name:cur.challenged,color:C.sky,pct:100-pctA}].map((p,i) => (
                  <div key={i} style={{ textAlign:'center', position:'relative' }}>
                    {coins.filter(c => c.target===p.name).map(c => <div key={c.id} style={{ position:'absolute', top:'30%', left:'50%', fontSize:22, animation:'coin 1.6s ease-out forwards', pointerEvents:'none', zIndex:20 }}>💰</div>)}
                    <div style={{ width:72, height:72, borderRadius:'50%', background:`${p.color}22`, border:`4px solid ${p.color}`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:30, margin:'0 auto 8px', animation:cur.status==='LIVE'?'pulse 2.5s infinite':undefined }}>🎲</div>
                    <div style={{ fontFamily:"'Bebas Neue'", fontSize:20, color:p.color, marginBottom:4 }}>{p.name}</div>
                    <div style={{ background:`${p.color}18`, borderRadius:8, padding:'8px 0', fontFamily:"'Orbitron'", fontSize:20, color:p.color, fontWeight:700 }}>{p.pct}%</div>
                    <Btn variant={i===0?'gold':'sky'} style={{ marginTop:10, width:'100%' }} onClick={() => setTipTarget(p.name)}>💰 TIP</Btn>
                  </div>
                ))}
                <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', minWidth:60 }}>
                  <div style={{ fontFamily:"'Bebas Neue'", fontSize:38, color:C.crimson, animation:cur.status==='LIVE'?'glow 2s ease infinite':undefined }}>VS</div>
                  <div style={{ fontFamily:"'IBM Plex Mono'", fontSize:13, color:C.amber, fontWeight:700 }}>${cur.prize}</div>
                  <div style={{ fontSize:9, color:C.dim }}>PRIZE</div>
                </div>
              </div>
              {cur.status==='LIVE' && <div style={{ height:8, background:C.bg3 }}><div style={{ height:'100%', width:`${pctA}%`, background:`linear-gradient(90deg,${C.gold},${C.crimson},${C.sky})`, transition:'width .8s ease' }}/></div>}
              <div style={{ padding:'11px 16px', background:C.bg2, display:'flex', gap:10, alignItems:'center' }}>
                <Badge color={SC[cur.status]}>{cur.status}</Badge>
                {cur.status==='PENDING' && <Btn size="sm" variant="emerald" onClick={() => setBattles(b => b.map(x => x.id===cur.id?{...x,status:'LIVE'}:x))}>▶ START</Btn>}
                {cur.status==='LIVE' && <Btn size="sm" variant="ghost" onClick={() => setBattles(b => b.map(x => x.id===cur.id?{...x,status:'ENDED'}:x))}>⏹ END</Btn>}
              </div>
            </Card>
            {tipTarget && (
              <Card glow color={C.amber} style={{ padding:14, marginBottom:14 }}>
                <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
                  <span style={{ fontSize:12, color:C.ghost }}>Tip <b style={{ color:C.amber }}>{tipTarget}</b></span>
                  {[1,5,10,25,50].map(a => <button key={a} onClick={() => setTipAmt(a)} style={{ background:tipAmt===a?C.amber:'transparent', border:`1px solid ${tipAmt===a?C.amber:C.border}`, color:tipAmt===a?C.bg0:C.ghost, borderRadius:6, padding:'4px 10px', fontSize:11, cursor:'pointer', fontWeight:700 }}>${a}</button>)}
                  <Btn variant="amber" size="sm" onClick={() => sendTip(tipTarget, tipAmt*100)}>SEND 💰</Btn>
                  <button onClick={() => setTipTarget(null)} style={{ background:'none', border:'none', color:C.ghost, cursor:'pointer', fontSize:16, marginLeft:'auto' }}>✕</button>
                </div>
              </Card>
            )}
          </div>
        )}
        <Chat height={540} pkSide="both" />
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// EMBED + PAYWALL
// ═══════════════════════════════════════════════════════════════════════════════
const TIERS = [
  { id:'bronze', name:'BRONZE', price:100,  color:'#CD7F32', icon:'🥉', perks:['Full stream access','Chat in 12 languages','Replay 24h'] },
  { id:'silver', name:'SILVER', price:500,  color:C.ghost,   icon:'🥈', perks:['Everything Bronze','HD quality','Priority chat'] },
  { id:'gold',   name:'GOLD',   price:1500, color:C.gold,    icon:'🥇', perks:['Everything Silver','4K quality','Guest panel seat'] },
];

export function EmbedPlayerPage() {
  const [paywallActive, setPaywallActive] = useState(true);
  const [countdown, setCountdown] = useState(120);
  const [unlocked, setUnlocked] = useState(false);
  const [showPaywall, setShowPaywall] = useState(false);
  const [copied, setCopied] = useState(false);
  const app = useApp();
  const streamId = localStorage.getItem('activeStreamId') || '';

  // Check paywall access on mount — if already purchased, skip countdown
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token || !streamId) return;
    fetch(`/api/paywall/check?streamId=${encodeURIComponent(streamId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => r.json())
      .then(d => { if (d.success && d.data.hasAccess) { setUnlocked(true); setPaywallActive(false); } })
      .catch(() => {});
  }, [streamId]);

  useEffect(() => {
    if (!paywallActive || unlocked) return;
    const iv = setInterval(() => setCountdown(c => { if (c<=1) { clearInterval(iv); setShowPaywall(true); return 0; } return c-1; }), 1000);
    return () => clearInterval(iv);
  }, [paywallActive, unlocked]);

  const pct = !unlocked ? (countdown/120)*100 : 100;
  const fmt = (s: number) => `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
  const embedCode = `<iframe src="https://seewhy.live/embed/sw-live-001" width="100%" height="450" frameborder="0" allowfullscreen></iframe>`;

  return (
    <div style={{ display:'grid', gridTemplateColumns:'1fr 320px', gap:16, animation:'fadeUp .35s ease' }}>
      <div>
        <Card style={{ padding:0, overflow:'hidden', marginBottom:14, border:`1px solid ${paywallActive&&!unlocked?C.gold:C.border}`, boxShadow:paywallActive&&!unlocked?`0 0 32px ${C.goldGlow}`:'none' }}>
          <div style={{ position:'relative', aspectRatio:'16/9' }}>
            <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1"
              style={{ width:'100%', height:'100%', border:'none', position:'absolute', top:0, left:0, filter:showPaywall&&!unlocked?'blur(8px)':undefined, transition:'filter .5s' }}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen title="Stream" />
            {showPaywall && !unlocked && (
              <div style={{ position:'absolute', inset:0, background:'rgba(8,7,10,.88)', backdropFilter:'blur(4px)', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', padding:32, animation:'fadeIn .4s ease' }}>
                <div style={{ fontSize:48, marginBottom:12, animation:'float 2.5s ease infinite' }}>🔒</div>
                <div style={{ fontFamily:"'Bebas Neue'", fontSize:30, color:C.gold, letterSpacing:'.1em', marginBottom:6 }}>FREE PREVIEW ENDED</div>
                <div style={{ fontSize:13, color:C.ghost, marginBottom:20 }}>Unlock full access to continue watching</div>
                <div style={{ display:'flex', gap:12, flexWrap:'wrap', justifyContent:'center' }}>
                  {TIERS.map(t => (
                    <button key={t.id} className="sw-tier-card" onClick={() => { setUnlocked(true); setShowPaywall(false); app?.addRevenue?.(t.price); }} style={{ background:`${t.color}12`, border:`2px solid ${t.color}55`, borderRadius:12, padding:'16px 20px', cursor:'pointer', textAlign:'center', transition:'all .2s', minWidth:120 }}>
                      <div style={{ fontSize:24, marginBottom:6 }}>{t.icon}</div>
                      <div style={{ fontFamily:"'Bebas Neue'", fontSize:17, color:t.color, marginBottom:2 }}>{t.name}</div>
                      <div style={{ fontSize:14, fontWeight:700, color:t.color, marginBottom:8 }}>${(t.price/100).toFixed(2)}/mo</div>
                      {t.perks.map(p => <div key={p} style={{ fontSize:10, color:C.ghost, marginBottom:2 }}>✓ {p}</div>)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {paywallActive && !unlocked && !showPaywall && (
              <>
                <div style={{ position:'absolute', bottom:0, left:0, right:0, height:4, background:'rgba(0,0,0,.5)' }}>
                  <div style={{ height:'100%', width:`${pct}%`, background:`linear-gradient(90deg,${C.gold},${C.amber})`, transition:'width 1s linear', boxShadow:`0 0 8px ${C.gold}` }}/>
                </div>
                <div style={{ position:'absolute', bottom:14, right:14, background:`${C.gold}EE`, borderRadius:8, padding:'5px 12px' }}>
                  <span style={{ fontSize:11, color:C.bg0, fontFamily:"'IBM Plex Mono'", fontWeight:700 }}>PREVIEW </span>
                  <span style={{ fontFamily:"'Orbitron'", fontSize:14, color:C.bg0, fontWeight:700 }}>{fmt(countdown)}</span>
                </div>
              </>
            )}
            {unlocked && <div style={{ position:'absolute', top:12, left:12 }}><Badge color={C.emerald}>✓ FULL ACCESS</Badge></div>}
          </div>
          <div style={{ padding:'12px 16px', background:C.bg1, display:'flex', alignItems:'center', gap:10 }}>
            <div style={{ flex:1 }}>
              <div style={{ fontSize:14, fontWeight:600 }}>Washington Classic 2026 — LIVE</div>
              <div style={{ fontSize:11, color:C.ghost }}>DOMINO Entertainment</div>
            </div>
            <Btn size="sm" variant="ghost" onClick={() => { setPaywallActive(p => !p); setCountdown(120); setShowPaywall(false); setUnlocked(false); }}>{paywallActive?'🔓 DISABLE PAYWALL':'🔒 ENABLE PAYWALL'}</Btn>
            {!unlocked && paywallActive && <Btn size="sm" onClick={() => { setUnlocked(true); setShowPaywall(false); }}>DEMO UNLOCK</Btn>}
          </div>
        </Card>
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:12 }}>
          {TIERS.map(t => (
            <Card key={t.id} style={{ background:`${t.color}10`, border:`1px solid ${t.color}44` }}>
              <div style={{ fontSize:24, marginBottom:8 }}>{t.icon}</div>
              <div style={{ fontFamily:"'Bebas Neue'", fontSize:18, color:t.color }}>{t.name}</div>
              <div style={{ fontSize:18, fontWeight:700, color:t.color, marginBottom:8 }}>${(t.price/100).toFixed(2)}/mo</div>
              {t.perks.map(p => <div key={p} style={{ fontSize:11, color:C.ghost, marginBottom:4 }}>✓ {p}</div>)}
            </Card>
          ))}
        </div>
      </div>
      <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
        <Card>
          <Lbl color={C.sky}>EMBED CODE</Lbl>
          <pre style={{ background:C.bg3, borderRadius:8, padding:'12px 14px', fontSize:10, fontFamily:"'IBM Plex Mono'", color:C.emerald, overflow:'auto', lineHeight:1.6, marginBottom:10, whiteSpace:'pre-wrap', border:`1px solid ${C.border}` }}>{embedCode}</pre>
          <Btn variant="sky" full onClick={() => { navigator.clipboard?.writeText(embedCode); setCopied(true); setTimeout(() => setCopied(false),2000); }}>{copied?'✓ COPIED!':'📋 COPY EMBED'}</Btn>
          <div style={{ marginTop:10 }}>
            {[['Paywall',paywallActive?'ENABLED':'DISABLED',paywallActive?C.gold:C.dim],['Preview','120 seconds',C.gold],['90/10 split','ACTIVE',C.emerald]].map(([k,v,c]) => <MV key={String(k)} label={String(k)} value={String(v)} color={String(c)} />)}
          </div>
        </Card>
        <Chat height={340} compact />
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MONETIZE — 90/10 FLYWHEEL
// ═══════════════════════════════════════════════════════════════════════════════
const FLYWHEEL = [
  { icon:'👁', title:'1. VIEWER ARRIVES',       desc:'Organic + embed + share', color:C.sky },
  { icon:'⏱', title:'2. FREE 120s PREVIEW',     desc:'Golden Paywall timer runs', color:C.gold },
  { icon:'💳', title:'3. PAYWALL CONVERTS',      desc:'Bronze $1 · Silver $5 · Gold $15/mo', color:C.amber },
  { icon:'💰', title:'4. 90/10 SPLIT FIRES',     desc:'Math.floor(total×0.10) — 4-layer enforcement', color:C.emerald },
  { icon:'🎲', title:'5. PK TIPS + HYPE',        desc:'Viewer bets fire tips → viral clips', color:C.violet },
  { icon:'📤', title:'6. SHARE + LOOP',          desc:'Clips auto-export → new viewers', color:C.crimson },
];

interface PayLinks { paypal:string; cashapp:string; venmo:string; zelle:string; chime:string; }

export function MonetizePage({ tipTotal }: { totalRevenue:number; tipTotal:number }) {
  const [active, setActive] = useState(0);
  const tG = REV_DATA.reduce((a,r) => a+r.gross, 0);
  const tC = REV_DATA.reduce((a,r) => a+r.creator, 0);
  useEffect(() => { const iv = setInterval(() => setActive(f => (f+1)%FLYWHEEL.length), 2200); return () => clearInterval(iv); }, []);
  const [goalTitle, setGoalTitle] = useState('New streaming rig');
  const [goalAmountDollars, setGoalAmountDollars] = useState(500);
  const [goalRaisedCents, setGoalRaisedCents] = useState(0);
  const [goalActive, setGoalActive] = useState(false);
  const [goalId, setGoalId] = useState<string | null>(null);
  const goalActiveRef = useRef(goalActive);
  const goalIdRef = useRef<string | null>(null);
  useEffect(() => { goalActiveRef.current = goalActive; }, [goalActive]);
  useEffect(() => { goalIdRef.current = goalId; }, [goalId]);

  const [stripeStatus, setStripeStatus] = useState<{ connected:boolean; chargesEnabled:boolean; payoutsEnabled:boolean } | null>(null);
  const [stripeLoading, setStripeLoading] = useState(false);

  const [payLinks, setPayLinks] = useState<PayLinks>(() => {
    try { const s = localStorage.getItem('sw-pay-links'); return s ? JSON.parse(s) as PayLinks : { paypal:'', cashapp:'', venmo:'', zelle:'', chime:'' }; }
    catch { return { paypal:'', cashapp:'', venmo:'', zelle:'', chime:'' }; }
  });
  const [editPayLinks, setEditPayLinks] = useState(false);
  const [payLinkSaved, setPayLinkSaved] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch('/api/tips/connect/status', { headers: { Authorization:`Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.success) setStripeStatus(d.data as typeof stripeStatus); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch('/api/goal', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        if (d.data) {
          const g = d.data as { id: string; title: string; target_cents: number; raised_cents: number };
          setGoalId(g.id);
          setGoalTitle(g.title);
          setGoalAmountDollars(Math.floor(g.target_cents / 100));
          setGoalRaisedCents(g.raised_cents);
          setGoalActive(true);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const socket = socketService.connect();
    const handler = (data: { amount: number }) => {
      if (!goalActiveRef.current) return;
      const addCents = Math.round(data.amount * 100);
      setGoalRaisedCents(c => c + addCents);
      const id = goalIdRef.current;
      const token = localStorage.getItem('token');
      if (id && token) {
        fetch(`/api/goal/${id}/progress`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ addCents }),
        }).catch(() => {});
      }
    };
    socket.on('tip:received', handler);
    return () => { socket.off('tip:received', handler); };
  }, []);

  const connectStripe = async () => {
    const token = localStorage.getItem('token');
    if (!token || stripeLoading) return;
    setStripeLoading(true);
    try {
      const r = await fetch('/api/tips/connect/onboard', { method:'POST', headers:{ Authorization:`Bearer ${token}` } });
      if (r.ok) { const d = await r.json() as { data?: { url?: string } }; if (d.data?.url) window.open(d.data.url, '_blank'); }
    } catch {}
    setStripeLoading(false);
  };

  const savePayLinks = () => {
    try { localStorage.setItem('sw-pay-links', JSON.stringify(payLinks)); } catch {}
    const token = localStorage.getItem('token');
    if (token) {
      fetch('/api/profile', { method:'PUT', headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify({ paymentLinks: payLinks }) }).catch(() => {});
    }
    setPayLinkSaved(true); setTimeout(() => setPayLinkSaved(false), 2000);
    setEditPayLinks(false);
  };

  const PAY_CFG = [
    { key:'paypal' as const,  name:'PayPal',  icon:'🅿', color:'#003087', prefix:'paypal.me/'     },
    { key:'cashapp' as const, name:'CashApp', icon:'$',  color:'#00C244', prefix:'cash.app/$'      },
    { key:'venmo' as const,   name:'Venmo',   icon:'V',  color:'#3D95CE', prefix:'venmo.com/'      },
    { key:'zelle' as const,   name:'Zelle',   icon:'Z',  color:'#6B1BE3', prefix:'zelle to: '      },
    { key:'chime' as const,   name:'Chime',   icon:'🏦', color:'#1EC677', prefix:'chime.com/enroll/'},
  ];

  return (
    <div style={{ animation:'fadeUp .35s ease' }}>
      <div style={{ fontFamily:"'Bebas Neue'", fontSize:24, letterSpacing:'.08em', color:C.gold, marginBottom:4 }}>💎 90/10 MONETIZATION FLYWHEEL</div>
      <div style={{ fontSize:10, color:C.ghost, fontFamily:"'IBM Plex Mono'", marginBottom:16 }}>Stripe Connect · 4-layer immutable enforcement · Math.floor always</div>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:10, marginBottom:16 }}>
        {[['7-DAY GROSS',`$${tG.toLocaleString()}`,C.gold],['CREATOR 90%',`$${tC.toLocaleString()}`,C.emerald],['PEAK VIEWERS','890',C.sky],['TIPS TONIGHT',`$${(tipTotal/100).toFixed(2)}`,C.amber]].map(([l,v,c]) => (
          <Card key={String(l)} style={{ padding:14, textAlign:'center' }}>
            <div style={{ fontFamily:"'Bebas Neue'", fontSize:26, color:String(c) }}>{v}</div>
            <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, letterSpacing:'.08em' }}>{l}</div>
          </Card>
        ))}
      </div>
      {/* Stripe Connect */}
      <Card glow color={stripeStatus?.connected ? C.emerald : C.amber} style={{ marginBottom:0 }}>
        <div style={{ display:'flex', alignItems:'center', gap:12, flexWrap:'wrap' }}>
          <div style={{ flex:1, minWidth:200 }}>
            <Lbl color={stripeStatus?.connected ? C.emerald : C.amber}>STRIPE CONNECT</Lbl>
            {stripeStatus === null
              ? <div style={{ fontSize:11, color:C.dim }}>Loading status…</div>
              : stripeStatus.connected
                ? (
                  <div style={{ display:'flex', gap:10, flexWrap:'wrap', marginTop:6 }}>
                    <Badge color={C.emerald}>✓ Connected</Badge>
                    <Badge color={stripeStatus.chargesEnabled ? C.emerald : C.amber}>{stripeStatus.chargesEnabled ? '💳 Charges enabled' : '⏳ Charges pending'}</Badge>
                    <Badge color={stripeStatus.payoutsEnabled ? C.emerald : C.amber}>{stripeStatus.payoutsEnabled ? '💸 Payouts active' : '⏳ Payouts pending'}</Badge>
                  </div>
                )
                : <div style={{ fontSize:11, color:C.ghost, marginTop:4 }}>Connect your Stripe account to receive tips and subscription revenue via the 90/10 split.</div>
            }
          </div>
          {!stripeStatus?.connected && (
            <Btn variant="amber" onClick={connectStripe} disabled={stripeLoading}>
              {stripeLoading ? '⏳ Connecting…' : '🔗 Connect Stripe'}
            </Btn>
          )}
          {stripeStatus?.connected && !stripeStatus.payoutsEnabled && (
            <Btn variant="ghost" size="sm" onClick={connectStripe}>Complete Verification →</Btn>
          )}
        </div>
      </Card>

      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16, marginBottom:16 }}>
        <Card style={{ padding:16 }}>
          <Lbl>FLYWHEEL — 6-STAGE LOOP</Lbl>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8 }}>
            {FLYWHEEL.map((stage,i) => (
              <div key={i} style={{ background:active===i?`${stage.color}18`:C.bg3, border:`2px solid ${active===i?stage.color:C.border}`, borderRadius:10, padding:'12px 10px', transition:'all .4s', transform:active===i?'scale(1.03)':'scale(1)', boxShadow:active===i?`0 0 20px ${stage.color}44`:'none' }}>
                <div style={{ fontSize:22, marginBottom:5 }}>{stage.icon}</div>
                <div style={{ fontSize:10, fontWeight:700, color:active===i?stage.color:C.snow, marginBottom:3 }}>{stage.title}</div>
                <div style={{ fontSize:10, color:C.ghost }}>{stage.desc}</div>
              </div>
            ))}
          </div>
        </Card>
        <Card style={{ padding:16 }}>
          <Lbl>REVENUE SPLIT — 7 DAYS</Lbl>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={REV_DATA}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.border} vertical={false} />
              <XAxis dataKey="d" stroke={C.dim} tick={{ fontSize:10, fill:C.dim }} />
              <YAxis stroke={C.dim} tick={{ fontSize:10, fill:C.dim }} tickFormatter={v => `$${v}`} />
              <Tooltip contentStyle={{ background:C.bg2, border:`1px solid ${C.border}`, borderRadius:8, fontSize:10 }} />
              <Legend wrapperStyle={{ fontSize:10, color:C.ghost }} />
              <Bar dataKey="creator" fill={C.emerald} radius={[4,4,0,0]} name="Creator (90%)" />
              <Bar dataKey="platform" fill={C.burgundy} radius={[4,4,0,0]} name="Platform (10%)" />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16 }}>
        <Card glow color={C.gold}>
          <Lbl color={C.gold}>SPLIT CONFIG — IMMUTABLE</Lbl>
          {[['Creator share','90%',C.emerald],['Platform fee','10%',C.burgundy]].map(([k,v,c]) => (
            <div key={String(k)} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'10px 12px', background:`${c}12`, borderRadius:8, border:`1px solid ${c}33`, marginBottom:8 }}>
              <span style={{ fontSize:12, color:C.ghost }}>{k}</span>
              <span style={{ fontFamily:"'Orbitron'", fontSize:20, color:String(c), fontWeight:700 }}>{v}</span>
            </div>
          ))}
          <div style={{ fontSize:10, color:C.dim, lineHeight:1.6, fontFamily:"'IBM Plex Mono'" }}>
            Layer 1: PostgreSQL CHECK constraint<br/>
            Layer 2: DB IMMUTABLE trigger<br/>
            Layer 3: assertSplit() server hook<br/>
            Layer 4: Stripe application_fee_amount<br/>
            <span style={{ color:C.crimson }}>Math.round() and Math.ceil() FORBIDDEN</span>
          </div>
        </Card>
        <Card>
          <Lbl>VIEWER SUBSCRIPTION TIERS</Lbl>
          {[['🎵 Fan','$5/mo',500,C.sky],['❤️ Supporter','$10/mo',1000,C.amber],['💯 Ride or Die','$20/mo',2000,C.gold]].map(([name,price,cents,color]) => (
            <div key={String(name)} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 12px', background:`${color}10`, border:`1px solid ${color}33`, borderRadius:9, marginBottom:7 }}>
              <div>
                <div style={{ fontSize:12, fontWeight:700, color:String(color) }}>{name}</div>
                <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'" }}>Creator: ${((Number(cents)-Math.floor(Number(cents)*0.1))/100).toFixed(2)} · Platform: ${(Math.floor(Number(cents)*0.1)/100).toFixed(2)}</div>
              </div>
              <span style={{ fontFamily:"'Bebas Neue'", fontSize:18, color:String(color) }}>{price}</span>
            </div>
          ))}
        </Card>
      </div>
      {/* Direct payment methods — zero fee (configurable) */}
      <Card glow color={C.emerald} style={{ marginTop:16, padding:16 }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:4 }}>
          <Lbl color={C.emerald}>DIRECT PAYMENTS — ZERO PLATFORM FEE</Lbl>
          <button onClick={() => setEditPayLinks(e => !e)} style={{ background:'transparent', border:`1px solid ${C.border}`, borderRadius:7, padding:'4px 10px', fontSize:10, color:C.ghost, cursor:'pointer' }}>{editPayLinks ? '✕ Close' : '✏ Edit Links'}</button>
        </div>
        <div style={{ fontSize:11, color:C.ghost, marginBottom:14 }}>Viewers send money directly to you — no middleman, no fee from SeeWhy.</div>
        {editPayLinks ? (
          <div>
            {PAY_CFG.map(p => (
              <div key={p.key} style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8 }}>
                <div style={{ width:28, fontSize:16, fontWeight:900, color:p.color, fontFamily:'monospace', textAlign:'center', flexShrink:0 }}>{p.icon}</div>
                <div style={{ fontSize:9, color:C.dim, width:50, flexShrink:0, fontFamily:"'IBM Plex Mono'" }}>{p.name}</div>
                <div style={{ display:'flex', alignItems:'center', flex:1, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:7, overflow:'hidden' }}>
                  <span style={{ padding:'0 8px', fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", whiteSpace:'nowrap' }}>{p.prefix}</span>
                  <input value={payLinks[p.key]} onChange={e => setPayLinks(pl => ({ ...pl, [p.key]: e.target.value }))} placeholder="your handle" style={{ flex:1, background:'transparent', border:'none', padding:'7px 8px 7px 0', fontSize:11, color:C.snow, outline:'none', fontFamily:"'IBM Plex Mono'" }} />
                </div>
              </div>
            ))}
            <div style={{ display:'flex', gap:8, marginTop:12 }}>
              <Btn variant="emerald" size="sm" onClick={savePayLinks}>{payLinkSaved ? '✓ Saved' : '✓ Save Links'}</Btn>
              <Btn variant="ghost" size="sm" onClick={() => setEditPayLinks(false)}>Cancel</Btn>
            </div>
          </div>
        ) : (
          <div style={{ display:'grid', gridTemplateColumns:'repeat(5,1fr)', gap:8 }}>
            {PAY_CFG.map(m => {
              const handle = payLinks[m.key];
              const url = handle
                ? (m.key==='cashapp' ? `https://cash.app/$${handle}` : m.key==='paypal' ? `https://paypal.me/${handle}` : m.key==='venmo' ? `https://venmo.com/${handle}` : '#')
                : null;
              return (
                <button key={m.name} onClick={() => { if (url && url !== '#') window.open(url, '_blank'); else setEditPayLinks(true); }}
                  style={{ background:`${m.color}18`, border:`1px solid ${handle?m.color+'44':C.border}`, borderRadius:10, padding:'12px 8px', cursor:'pointer', textAlign:'center', opacity:handle?1:0.5 }}>
                  <div style={{ fontSize:20, fontWeight:900, color:m.color, marginBottom:4, fontFamily:'monospace' }}>{m.icon}</div>
                  <div style={{ fontSize:9, color:C.ghost, fontWeight:600 }}>{m.name}</div>
                  <div style={{ fontSize:8, color:handle?C.dim:C.amber }}>{handle ? '0% fee' : 'set up →'}</div>
                </button>
              );
            })}
          </div>
        )}
        <div style={{ marginTop:12, fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", textAlign:'center' }}>External payment apps — SeeWhy LIVE earns nothing from these transactions.</div>
      </Card>
      {/* Creator platform tiers */}
      <Card style={{ marginTop:16, padding:16 }}>
        <Lbl>CREATOR PLATFORM TIERS</Lbl>
        <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:8 }}>
          {[
            { name:'FREE',    price:'$0',    panels:'1 panel',  color:C.ghost,   icon:'◎',  perks:['Solo streams','Basic chat'] },
            { name:'CREATOR', price:'$19/mo',panels:'3 panels', color:C.sky,     icon:'✦',  perks:['3-panel','Paywall','Video posts'] },
            { name:'PRO',     price:'$49/mo',panels:'6 panels', color:C.violet,  icon:'◈',  perks:['6-panel','AURA AI','Audio rooms'] },
            { name:'STUDIO',  price:'$149/mo',panels:'9 panels',color:C.gold,    icon:'◉',  perks:['9-panel','White-label','Analytics'] },
          ].map(t => (
            <div key={t.name} style={{ background:`${t.color}10`, border:`1px solid ${t.color}33`, borderRadius:12, padding:'14px 10px', textAlign:'center' }}>
              <div style={{ fontSize:22, color:t.color, marginBottom:4 }}>{t.icon}</div>
              <div style={{ fontFamily:"'Bebas Neue'", fontSize:18, color:t.color }}>{t.name}</div>
              <div style={{ fontSize:14, fontWeight:700, color:t.color, marginBottom:8 }}>{t.price}</div>
              <div style={{ fontSize:9, color:C.amber, marginBottom:8, fontWeight:700 }}>{t.panels}</div>
              {t.perks.map(p => <div key={p} style={{ fontSize:9, color:C.ghost, marginBottom:3 }}>✓ {p}</div>)}
            </div>
          ))}
        </div>
      </Card>

      <Card glow color={C.amber} style={{ marginTop:16, padding:16 }}>
        <Lbl color={C.amber}>🎯 LIVE FUNDRAISING GOAL</Lbl>
        {goalActive ? (
          <div>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12 }}>
              <div style={{ fontSize:14, fontWeight:700, color:C.snow }}>{goalTitle}</div>
              <div style={{ display:'flex', gap:8, alignItems:'center' }}>
                <span style={{ fontFamily:"'Bebas Neue'", fontSize:22, color:C.gold }}>${(goalRaisedCents/100).toFixed(0)}</span>
                <span style={{ fontSize:11, color:C.dim }}>/ ${goalAmountDollars}</span>
                <button onClick={() => {
                  setGoalActive(false);
                  const id = goalIdRef.current;
                  const token = localStorage.getItem('token');
                  if (id && token) fetch(`/api/goal/${id}`, { method:'DELETE', headers:{ Authorization:`Bearer ${token}` } }).catch(() => {});
                  setGoalId(null);
                }} style={{ background:'none', border:'none', color:C.dim, cursor:'pointer', fontSize:14, padding:'0 4px' }}>✕</button>
              </div>
            </div>
            <div style={{ background:C.bg3, borderRadius:99, height:20, overflow:'hidden', border:`1px solid ${C.border}`, marginBottom:8 }}>
              <div style={{ height:'100%', background:`linear-gradient(90deg,${C.amber},${C.gold})`, width:`${Math.min(100, Math.floor(goalRaisedCents / (goalAmountDollars * 100) * 100))}%`, borderRadius:99, transition:'width .6s ease', display:'flex', alignItems:'center', justifyContent:'flex-end', paddingRight:10 }}>
                {goalRaisedCents > goalAmountDollars * 10 && <span style={{ fontSize:9, fontWeight:700, color:C.bg0 }}>{Math.min(100, Math.floor(goalRaisedCents / (goalAmountDollars * 100) * 100))}%</span>}
              </div>
            </div>
            <div style={{ display:'flex', justifyContent:'space-between', fontSize:9, color:C.dim }}>
              <span>{Math.round(goalRaisedCents / 500) + 3} supporters contributed</span>
              <span>{Math.min(100, Math.floor(goalRaisedCents / (goalAmountDollars * 100) * 100))}% of ${goalAmountDollars} goal</span>
            </div>
            <div style={{ marginTop:12, display:'flex', gap:8 }}>
              <Btn variant="ghost" size="sm" onClick={() => setGoalRaisedCents(c => c + 500)}>+ $5 test tip</Btn>
              <Btn variant="ghost" size="sm" onClick={() => {
                setGoalActive(false); setGoalRaisedCents(0);
                const id = goalIdRef.current;
                const token = localStorage.getItem('token');
                if (id && token) fetch(`/api/goal/${id}`, { method:'DELETE', headers:{ Authorization:`Bearer ${token}` } }).catch(() => {});
                setGoalId(null);
              }}>Reset goal</Btn>
            </div>
          </div>
        ) : (
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            <div style={{ fontSize:11, color:C.ghost }}>Set a live goal — the progress bar updates in real-time as tips come in</div>
            <input value={goalTitle} onChange={e => setGoalTitle(e.target.value)} placeholder="Goal title e.g. New streaming rig" style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 12px', fontSize:12, color:C.snow, outline:'none' }} />
            <div style={{ display:'flex', gap:8, alignItems:'center' }}>
              <span style={{ fontSize:14, color:C.ghost, fontWeight:700 }}>$</span>
              <input type="number" min={1} value={goalAmountDollars} onChange={e => setGoalAmountDollars(Math.max(1, Number(e.target.value)))} style={{ width:110, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 12px', fontSize:12, color:C.snow, outline:'none' }} />
              <span style={{ fontSize:11, color:C.dim }}>target</span>
            </div>
            <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
              {[100,250,500,1000,2500].map(a => (
                <button key={a} onClick={() => setGoalAmountDollars(a)} style={{ background:goalAmountDollars===a?`${C.amber}22`:C.bg3, border:`1px solid ${goalAmountDollars===a?C.amber:C.border}`, borderRadius:6, padding:'4px 10px', fontSize:10, color:goalAmountDollars===a?C.amber:C.ghost, cursor:'pointer', fontWeight:700 }}>${a}</button>
              ))}
            </div>
            <Btn variant="amber" size="sm" style={{ alignSelf:'flex-start' }} onClick={async () => {
              if (!goalTitle.trim()) return;
              const token = localStorage.getItem('token');
              if (token) {
                try {
                  const r = await fetch('/api/goal', {
                    method:'POST',
                    headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
                    body: JSON.stringify({ title: goalTitle.trim(), targetCents: goalAmountDollars * 100 }),
                  });
                  const d = await r.json() as { data?: { id: string } };
                  if (d.data?.id) setGoalId(d.data.id);
                } catch {}
              }
              setGoalRaisedCents(0);
              setGoalActive(true);
            }}>🎯 Activate Goal</Btn>
          </div>
        )}
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// DESTINATIONS
// ═══════════════════════════════════════════════════════════════════════════════
const DEST_INIT = [
  { id:'d1', name:'YouTube DOMINO Ent.', icon:'▶', color:C.crimson, rtmp:'rtmp://a.rtmp.youtube.com/live2', key:'rtmp-yt-domino-xxxx', enabled:false, bitrate:0, health:0, viewers:0 },
  { id:'d2', name:'Twitch',              icon:'🎮',color:C.violet,  rtmp:'rtmp://live.twitch.tv/app',       key:'live_twitch_abc123', enabled:false, bitrate:0, health:0, viewers:0 },
  { id:'d3', name:'Facebook Live',       icon:'f', color:C.sky,     rtmp:'rtmps://live-api-s.facebook.com', key:'fb_live_xxxabc',    enabled:false, bitrate:0, health:0, viewers:0 },
  { id:'d4', name:'SeeWhy LIVE CDN',     icon:'📡',color:C.gold,    rtmp:'rtmp://76.13.31.91:1935/live',    key:'sw_master_9x8y7z',  enabled:false, bitrate:0, health:0, viewers:0 },
];

export function DestinationsPage() {
  const [dests, setDests] = useState(DEST_INIT);
  const [ingestActive, setIngestActive] = useState(false);
  const [ingestBitrate, setIngestBitrate] = useState(0);
  const [newName, setNewName] = useState('');
  const [newRtmpUrl, setNewRtmpUrl] = useState('');
  const [newKey, setNewKey] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editRtmp, setEditRtmp] = useState('');
  const streamKey = localStorage.getItem('sw-stream-key') || '';

  const startEdit = (d: typeof DEST_INIT[0]) => {
    setEditingId(d.id);
    setEditName(d.name);
    setEditRtmp(d.rtmp === 'rtmp://***/**' ? '' : d.rtmp);
  };

  const saveEdit = (id: string) => {
    const token = localStorage.getItem('token');
    if (token) {
      fetch(`/api/destinations/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify({ label: editName }),
      }).catch(() => {});
    }
    setDests(ds => ds.map(d => d.id === id ? { ...d, name: editName, rtmp: editRtmp || d.rtmp } : d));
    setEditingId(null);
  };

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token || !streamKey) return;
    fetch(`/api/destinations?streamKey=${encodeURIComponent(streamKey)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => r.json())
      .then(d => {
        if (d.success && d.data.length > 0) {
          setDests(d.data.map((r: { id: string; label: string; platform: string; enabled: boolean; reach: number }) => ({
            id: String(r.id), name: r.label, icon: '▶', color: C.sky,
            rtmp: 'rtmp://***/**', key: '****', enabled: r.enabled,
            bitrate: 0, health: 0, viewers: r.reach ?? 0,
          })));
        }
      })
      .catch(() => {});
  }, [streamKey]);

  useEffect(() => {
    if (!ingestActive) return;
    const iv = setInterval(() => {
      setIngestBitrate(Math.floor(2200+Math.random()*600));
      setDests(ds => ds.map(d => d.enabled?{...d,bitrate:Math.floor(2200+Math.random()*400),health:Math.floor(93+Math.random()*7),viewers:Math.max(0,d.viewers+Math.floor(Math.random()*6-2))}:d));
    }, 1800);
    return () => clearInterval(iv);
  }, [ingestActive]);

  const toggleDest = (id: string) => {
    if (!ingestActive) return;
    const token = localStorage.getItem('token');
    if (token) {
      fetch(`/api/destinations/${id}/toggle`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    setDests(ds => ds.map(d => d.id===id?{...d,enabled:!d.enabled,bitrate:!d.enabled?2400:0,health:!d.enabled?97:0,viewers:!d.enabled?Math.floor(Math.random()*200+20):0}:d));
  };

  const addDest = () => {
    if (!newName || !newKey) return;
    const token = localStorage.getItem('token');
    if (token && streamKey) {
      fetch('/api/destinations', {
        method: 'POST',
        headers: { 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify({ streamKey, label: newName, platform: 'custom', rtmpUrl: newRtmpUrl || 'rtmp://custom', rtmpKey: newKey }),
      })
        .then(r => r.json())
        .then(d => {
          if (d.success) {
            setDests(ds => [...ds, { id: String(d.data.id), name: newName, icon:'▶', color:C.sky, rtmp: newRtmpUrl || 'rtmp://custom', key: newKey, enabled:false, bitrate:0, health:0, viewers:0 }]);
          }
        })
        .catch(() => {});
    } else {
      setDests(ds => [...ds, { id:'d'+Date.now(), name:newName, icon:'▶', color:C.sky, rtmp:newRtmpUrl||'rtmp://custom', key:newKey, enabled:false, bitrate:0, health:0, viewers:0 }]);
    }
    setNewName(''); setNewRtmpUrl(''); setNewKey('');
  };

  return (
    <div style={{ display:'grid', gridTemplateColumns:'1fr 280px', gap:16, animation:'fadeUp .35s ease' }}>
      <div>
        <div style={{ display:'flex', alignItems:'center', gap:14, marginBottom:14 }}>
          <div>
            <div style={{ fontFamily:"'Bebas Neue'", fontSize:24, letterSpacing:'.08em', color:C.crimson }}>🔀 DESTINATION STREAMING</div>
            <div style={{ fontSize:10, color:C.ghost, fontFamily:"'IBM Plex Mono'" }}>MediaMTX · FFmpeg Fanout · 76.13.31.91:1935</div>
          </div>
          <div style={{ marginLeft:'auto', display:'flex', gap:8, alignItems:'center' }}>
            {ingestActive && <Badge color={C.crimson}><LiveDot size={6}/>INGEST · {ingestBitrate}kbps</Badge>}
            {!ingestActive
              ? <Btn variant="gold" onClick={() => setIngestActive(true)}>▶ START INGEST</Btn>
              : <Btn variant="burgundy" onClick={() => { setIngestActive(false); setIngestBitrate(0); setDests(ds => ds.map(d => ({...d,enabled:false,bitrate:0,health:0,viewers:0}))); }}>⏹ STOP ALL</Btn>}
          </div>
        </div>
        {!ingestActive && <div style={{ background:`${C.amber}12`, border:`1px solid ${C.amber}44`, borderRadius:10, padding:'12px 16px', marginBottom:14, fontSize:11, color:C.amber }}>⚠️ Start RTMP Ingest first, then enable destinations.</div>}
        <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:8, marginBottom:14 }}>
          {[['ACTIVE',`${dests.filter(d=>d.enabled).length}/${dests.length}`,C.emerald],['VIEWERS',dests.filter(d=>d.enabled).reduce((a,d)=>a+d.viewers,0)||'—',C.gold],['INGEST',ingestActive?ingestBitrate+'kbps':'IDLE',ingestActive?C.emerald:C.dim]].map(([l,v,c]) => (
            <div key={String(l)} style={{ background:C.bg2, border:`1px solid ${c}22`, borderRadius:8, padding:'10px 12px', textAlign:'center' }}>
              <div style={{ fontFamily:"'Bebas Neue'", fontSize:22, color:String(c) }}>{v}</div>
              <div style={{ fontSize:8, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, letterSpacing:'.08em' }}>{l}</div>
            </div>
          ))}
        </div>
        {dests.map(d => (
          <div key={d.id} className="sw-dest-row" style={{ background:C.bg2, border:`1px solid ${d.enabled?d.color+'44':editingId===d.id?C.amber+'66':C.border}`, borderLeft:`3px solid ${d.enabled?d.color:editingId===d.id?C.amber:C.border}`, borderRadius:10, padding:14, marginBottom:8, transition:'all .2s' }}>
            <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:d.enabled?10:0 }}>
              <div style={{ width:30, height:30, borderRadius:7, background:`${d.color}22`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, color:d.color }}>{d.icon}</div>
              <div style={{ flex:1 }}>
                <div style={{ fontWeight:700, fontSize:13, display:'flex', alignItems:'center', gap:6 }}>
                  {d.name} {d.enabled && <div style={{ width:7, height:7, borderRadius:'50%', background:C.emerald, animation:'blink 1.2s infinite' }}/>}
                </div>
                <div style={{ fontFamily:"'IBM Plex Mono'", fontSize:9, color:C.dim }}>{d.rtmp}</div>
              </div>
              <Badge color={d.enabled?C.emerald:C.dim}>{d.enabled?'LIVE':'OFF'}</Badge>
              <button className="sw-inline" onClick={() => editingId===d.id ? setEditingId(null) : startEdit(d)} style={{ background:'transparent', border:`1px solid ${C.border}`, color:editingId===d.id?C.amber:C.ghost, borderRadius:7, padding:'5px 10px', fontSize:12, cursor:'pointer' }} title="Edit destination">
                {editingId===d.id?'✕':'✏️'}
              </button>
              <button onClick={() => toggleDest(d.id)} disabled={!ingestActive&&!d.enabled} style={{ background:d.enabled?C.crimson:'transparent', border:`1px solid ${d.enabled?C.crimson:C.border}`, color:d.enabled?'#fff':C.ghost, borderRadius:7, padding:'5px 14px', fontSize:10, fontWeight:700, cursor:!ingestActive&&!d.enabled?'not-allowed':'pointer', opacity:!ingestActive&&!d.enabled?0.4:1 }}>
                {d.enabled?'STOP':'START'}
              </button>
            </div>
            {editingId === d.id && (
              <div style={{ marginTop:10, padding:'12px', background:C.bg3, borderRadius:8, border:`1px solid ${C.amber}33` }}>
                {ingestActive && <div style={{ fontSize:10, color:C.amber, marginBottom:8, display:'flex', alignItems:'center', gap:6 }}>⚡ Stream active — changes apply immediately on next restart of this destination.</div>}
                <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                  <div>
                    <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:4 }}>DISPLAY NAME</div>
                    <Inp value={editName} onChange={e => setEditName(e.target.value)} placeholder="Channel name" />
                  </div>
                  <div>
                    <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:4 }}>RTMP URL</div>
                    <Inp value={editRtmp} onChange={e => setEditRtmp(e.target.value)} placeholder="rtmp://…" />
                  </div>
                  <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'" }}>Stream key — to change, delete and re-add this destination.</div>
                  <div style={{ display:'flex', gap:8 }}>
                    <Btn variant="gold" onClick={() => saveEdit(d.id)}>✓ SAVE</Btn>
                    <Btn onClick={() => setEditingId(null)}>CANCEL</Btn>
                  </div>
                </div>
              </div>
            )}
            {d.enabled && (
              <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:8, marginTop:editingId===d.id?8:0 }}>
                {[['BITRATE',d.bitrate+'kbps',C.sky],['HEALTH',d.health+'%',d.health>90?C.emerald:C.amber],['VIEWERS',d.viewers,C.gold]].map(([l,v,c]) => (
                  <div key={String(l)} style={{ background:C.bg3, borderRadius:6, padding:'5px 8px', textAlign:'center' }}>
                    <div style={{ fontFamily:"'Bebas Neue'", fontSize:15, color:String(c) }}>{v}</div>
                    <div style={{ fontSize:7, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700 }}>{l}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
        <Card>
          <Lbl color={C.gold}>ADD DESTINATION</Lbl>
          <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
            <Inp value={newName} onChange={e => setNewName(e.target.value)} placeholder="Channel name" />
            <Inp value={newRtmpUrl} onChange={e => setNewRtmpUrl(e.target.value)} placeholder="RTMP URL (rtmp://…)" />
            <Inp value={newKey} onChange={e => setNewKey(e.target.value)} placeholder="Stream key" />
            <Btn full onClick={addDest}>+ ADD</Btn>
          </div>
        </Card>
        <Card>
          <Lbl>MEDIAMTX CONFIG</Lbl>
          {[['RTMP Ingest','rtmp://76.13.31.91:1935/live',C.crimson],['SRT','srt://76.13.31.91:7935',C.sky],['HLS','http://76.13.31.91:8888/live',C.emerald]].map(([k,v,c]) => <MV key={String(k)} label={String(k)} value={String(v)} color={String(c)} />)}
        </Card>
        {dests.some(d => d.enabled) && (
          <Card>
            <Lbl color={C.emerald}>FFMPEG FANOUT</Lbl>
            <pre style={{ background:C.bg3, borderRadius:8, padding:'10px 12px', fontSize:9, fontFamily:"'IBM Plex Mono'", color:C.emerald, overflowX:'auto', whiteSpace:'pre-wrap', lineHeight:1.6 }}>
              {`ffmpeg -re -i rtmp://76.13.31.91:1935/live/stream \\\n  -c copy \\\n${dests.filter(d=>d.enabled).map(d=>`  -f flv ${d.rtmp}/${d.key.slice(0,8)}•••• \\`).join('\n')}\n  -map 0`}
            </pre>
          </Card>
        )}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// ANALYTICS
// ═══════════════════════════════════════════════════════════════════════════════
const RETENTION_DATA = Array(60).fill(null).map((_,i) => ({
  min: i,
  pct: Math.round(100 * Math.exp(-i / 42) * (1 + 0.07 * (Math.sin(i) - 0.5))),
}));
const SOURCE_DATA = [
  { label:'Tips',         pct:38, color:C.amber,   dollars:4820 },
  { label:'Subscriptions',pct:28, color:C.violet,  dollars:3540 },
  { label:'Pay-per-view', pct:22, color:C.gold,    dollars:2780 },
  { label:'Gifts',        pct:12, color:C.emerald, dollars:1520 },
];
const GEO_DATA = [
  { flag:'🇺🇸', country:'United States', pct:62 },
  { flag:'🇬🇧', country:'United Kingdom', pct:11 },
  { flag:'🇨🇦', country:'Canada',         pct:9  },
  { flag:'🇦🇺', country:'Australia',      pct:8  },
  { flag:'🇯🇲', country:'Jamaica',        pct:5  },
  { flag:'🌍',  country:'Other',           pct:5  },
];

export function AnalyticsPage({ tipTotal }: { tipTotal:number }) {
  const [hist] = useState(() => Array(24).fill(null).map((_,i) => ({ h:i, v:Math.floor(50+Math.random()*300+(i>18?200:0)) })));
  const [grossCents, setGrossCents] = useState(0);
  const [creatorCents, setCreatorCents] = useState(0);
  const [liveTipTotal, setLiveTipTotal] = useState(tipTotal);
  const [subRevenueCents, setSubRevenueCents] = useState(0);
  const [subscriberCount, setSubscriberCount] = useState<number|null>(null);

  useEffect(() => {
    const token = localStorage.getItem('token');
    const streamId = localStorage.getItem('activeStreamId');
    if (!token || !streamId || streamId === 'demo') return;
    fetch(`/api/analytics/${streamId}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        if (d.success) {
          setGrossCents(d.data.revenue.grossCents);
          setCreatorCents(d.data.revenue.creatorCents);
          setLiveTipTotal(d.data.revenue.tipTotal);
          if (d.data.revenue.subRevenueCents !== undefined) setSubRevenueCents(d.data.revenue.subRevenueCents);
          if (d.data.subscriberCount !== undefined) setSubscriberCount(d.data.subscriberCount as number);
        }
      })
      .catch(() => {});
  }, []);

  const tG = REV_DATA.reduce((a,r) => a+r.gross, 0);
  const tC = REV_DATA.reduce((a,r) => a+r.creator, 0);
  const displayGross   = grossCents   > 0 ? `$${(grossCents/100).toFixed(2)}`   : `$${tG.toLocaleString()}`;
  const displayCreator = creatorCents > 0 ? `$${(creatorCents/100).toFixed(2)}` : `$${tC.toLocaleString()}`;
  const displayTips    = `$${(liveTipTotal/100).toFixed(2)}`;
  const displaySubs    = subscriberCount !== null ? String(subscriberCount) : '—';
  const displaySubRev  = subRevenueCents > 0 ? `$${(subRevenueCents/100).toFixed(2)}` : '$1,240';

  return (
    <div style={{ animation:'fadeUp .35s ease' }}>
      <div style={{ fontFamily:"'Bebas Neue'", fontSize:24, letterSpacing:'.08em', color:C.gold, marginBottom:4 }}>📊 ANALYTICS DASHBOARD</div>
      <div style={{ fontSize:10, color:C.ghost, fontFamily:"'IBM Plex Mono'", marginBottom:16 }}>Real-time · 90/10 enforced</div>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:10, marginBottom:16 }}>
        {[['GROSS',displayGross,C.gold],['CREATOR',displayCreator,C.emerald],['SUBS',displaySubs,C.sky],['TIPS',displayTips,C.amber]].map(([l,v,c]) => (
          <Card key={String(l)} style={{ padding:14 }}>
            <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, color:String(c) }}>{v}</div>
            <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700 }}>{l}</div>
          </Card>
        ))}
      </div>
      <div style={{ display:'grid', gridTemplateColumns:'2fr 1fr', gap:16, marginBottom:16 }}>
        <Card style={{ padding:16 }}>
          <Lbl>REVENUE SPLIT — 7 DAYS</Lbl>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={REV_DATA}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.border} vertical={false} />
              <XAxis dataKey="d" stroke={C.dim} tick={{ fontSize:10, fill:C.dim }} />
              <YAxis stroke={C.dim} tick={{ fontSize:10, fill:C.dim }} tickFormatter={v => `$${v}`} />
              <Tooltip contentStyle={{ background:C.bg2, border:`1px solid ${C.border}`, borderRadius:8, fontSize:10 }} />
              <Legend wrapperStyle={{ fontSize:10, color:C.ghost }} />
              <Bar dataKey="creator" fill={C.emerald} radius={[4,4,0,0]} name="Creator (90%)" />
              <Bar dataKey="platform" fill={C.burgundy} radius={[4,4,0,0]} name="Platform (10%)" />
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <Card style={{ padding:16 }}>
          <Lbl>VIEWERS — 24H</Lbl>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={hist}>
              <defs><linearGradient id="vG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.gold} stopOpacity={0.4}/><stop offset="100%" stopColor={C.gold} stopOpacity={0}/></linearGradient></defs>
              <CartesianGrid strokeDasharray="3 3" stroke={C.border} vertical={false} />
              <XAxis dataKey="h" stroke={C.dim} tick={{ fontSize:9, fill:C.dim }} tickFormatter={v => v+':00'} />
              <YAxis stroke={C.dim} tick={{ fontSize:9, fill:C.dim }} />
              <Tooltip contentStyle={{ background:C.bg2, border:`1px solid ${C.border}`, borderRadius:8, fontSize:10 }} />
              <Area type="monotone" dataKey="v" stroke={C.gold} fill="url(#vG)" strokeWidth={2} dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </Card>
      </div>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:16, marginBottom:16 }}>
        <Card><Lbl>MONETIZATION</Lbl>{[['Tips',`$${(tipTotal/100).toFixed(2)}`,C.amber],['Subscriptions',displaySubRev,C.violet],['Pay-per-view','$595',C.gold]].map(([k,v,c]) => <MV key={String(k)} label={String(k)} value={String(v)} color={String(c)} />)}</Card>
        <Card><Lbl>CHAT ENGAGEMENT</Lbl>{[['Msgs/hr','1,240',C.sky],['Languages','6',C.violet],['Translations','840',C.emerald],['Tip-click rate','4.2%',C.amber]].map(([k,v,c]) => <MV key={String(k)} label={String(k)} value={String(v)} color={String(c)} />)}</Card>
        <Card><Lbl>STREAM QUALITY</Lbl>{[['Bitrate','2,500 kbps',C.emerald],['FPS','60',C.emerald],['CPU','38%',C.sky],['Buffer','98%',C.emerald]].map(([k,v,c]) => <MV key={String(k)} label={String(k)} value={String(v)} color={String(c)} />)}</Card>
      </div>

      <div style={{ display:'grid', gridTemplateColumns:'2fr 1fr 1fr', gap:16 }}>
        <Card style={{ padding:16 }}>
          <Lbl>VIEWER RETENTION CURVE</Lbl>
          <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", marginBottom:8 }}>% of peak viewers still watching · stream minutes</div>
          <ResponsiveContainer width="100%" height={160}>
            <AreaChart data={RETENTION_DATA}>
              <defs><linearGradient id="retG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.violet} stopOpacity={0.4}/><stop offset="100%" stopColor={C.violet} stopOpacity={0}/></linearGradient></defs>
              <CartesianGrid strokeDasharray="3 3" stroke={C.border} vertical={false} />
              <XAxis dataKey="min" stroke={C.dim} tick={{ fontSize:9, fill:C.dim }} tickFormatter={v => v+'m'} />
              <YAxis stroke={C.dim} tick={{ fontSize:9, fill:C.dim }} domain={[0,100]} tickFormatter={v => v+'%'} />
              <Tooltip contentStyle={{ background:C.bg2, border:`1px solid ${C.border}`, borderRadius:8, fontSize:10 }} />
              <Area type="monotone" dataKey="pct" stroke={C.violet} fill="url(#retG)" strokeWidth={2} dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </Card>

        <Card style={{ padding:16 }}>
          <Lbl>REVENUE BY SOURCE</Lbl>
          <div style={{ display:'flex', flexDirection:'column', gap:10, marginTop:8 }}>
            {SOURCE_DATA.map(s => (
              <div key={s.label}>
                <div style={{ display:'flex', justifyContent:'space-between', marginBottom:3 }}>
                  <span style={{ fontSize:10, color:C.ghost }}>{s.label}</span>
                  <span style={{ fontSize:10, color:s.color, fontWeight:700, fontFamily:"'IBM Plex Mono'" }}>${s.dollars.toLocaleString()}</span>
                </div>
                <div style={{ background:C.bg3, borderRadius:4, height:7, overflow:'hidden' }}>
                  <div style={{ width:`${s.pct}%`, height:'100%', background:s.color, borderRadius:4, transition:'width .6s ease' }} />
                </div>
                <div style={{ fontSize:9, color:C.dim, marginTop:2, fontFamily:"'IBM Plex Mono'" }}>{s.pct}%</div>
              </div>
            ))}
          </div>
        </Card>

        <Card style={{ padding:16 }}>
          <Lbl>TOP COUNTRIES</Lbl>
          <div style={{ display:'flex', flexDirection:'column', gap:8, marginTop:6 }}>
            {GEO_DATA.map(g => (
              <div key={g.country} style={{ display:'flex', alignItems:'center', gap:8 }}>
                <span style={{ fontSize:14, flexShrink:0 }}>{g.flag}</span>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ display:'flex', justifyContent:'space-between', marginBottom:2 }}>
                    <span style={{ fontSize:10, color:C.ghost, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{g.country}</span>
                    <span style={{ fontSize:10, color:C.amber, fontFamily:"'IBM Plex Mono'", fontWeight:700, flexShrink:0, marginLeft:4 }}>{g.pct}%</span>
                  </div>
                  <div style={{ background:C.bg3, borderRadius:3, height:4, overflow:'hidden' }}>
                    <div style={{ width:`${g.pct}%`, height:'100%', background:C.amber, borderRadius:3 }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

// ─── Golden Wall ─────────────────────────────────────────────────────────────
interface GoldenEntry { id:number; user:string; amount:number; message:string; ts:string; type:'tip'|'gift'; tier:'Fan'|'Supporter'|'Ride or Die'; }
const TIER_COLOR = { 'Fan':C.sky, 'Supporter':C.amber, 'Ride or Die':C.accent } as const;
const DEMO_ENTRIES: GoldenEntry[] = [
  { id:1, user:'@crunchtime99', amount:2000, message:'Let\'s gooo! 🔥🔥', ts:'2:14 PM', type:'tip', tier:'Supporter' },
  { id:2, user:'@jaybird_live', amount:500,  message:'Keep doing your thing!', ts:'2:15 PM', type:'tip', tier:'Fan' },
  { id:3, user:'@queenb_x',    amount:5000, message:'Ride or Die for life 👑', ts:'2:16 PM', type:'gift', tier:'Ride or Die' },
  { id:4, user:'@lowkey_fan',  amount:1000, message:'First time donating — love the stream', ts:'2:17 PM', type:'tip', tier:'Fan' },
  { id:5, user:'@drip_official', amount:3500, message:'💎💎 worth every penny', ts:'2:18 PM', type:'gift', tier:'Supporter' },
];

export function GoldenWallPage() {
  const streamId = localStorage.getItem('activeStreamId') || 'demo';
  const [entries, setEntries] = useState<GoldenEntry[]>(streamId === 'demo' ? DEMO_ENTRIES : []);
  const [streamGoalCents, setStreamGoalCents] = useState(100000);
  const [goalEditing, setGoalEditing] = useState(false);
  const [goalInputValue, setGoalInputValue] = useState('1000');

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token && streamId !== 'demo') {
      fetch(`/api/golden-wall/${streamId}`, { headers: { Authorization: `Bearer ${token}` } })
        .then(r => r.json())
        .then(d => {
          if (d.success && Array.isArray(d.data)) {
            setEntries(d.data.map((e: { id:number; user:string; amount_cents:number; message:string; entry_type:string; tier:string; created_at:string }) => ({
              id: e.id, user: e.user, amount: e.amount_cents,
              message: e.message, type: e.entry_type as 'tip'|'gift',
              tier: e.tier as 'Fan'|'Supporter'|'Ride or Die',
              ts: new Date(e.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}),
            })));
          }
        })
        .catch(() => {});
    }

    const socket = socketService.connect();
    socket.emit('room:join', `stream:${streamId}`);
    const onEntry = (e: { id:number; user:string; amountCents:number; message:string; entryType:string; tier:string; ts:string }) => {
      setEntries(prev => [{
        id: e.id, user: e.user, amount: e.amountCents,
        message: e.message, type: e.entryType as 'tip'|'gift',
        tier: e.tier as 'Fan'|'Supporter'|'Ride or Die',
        ts: new Date(e.ts).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}),
      }, ...prev].slice(0, 50));
    };
    socketService.on('golden_wall:entry', onEntry);
    return () => { socketService.off('golden_wall:entry', onEntry); };
  }, [streamId]);

  const totalCents = entries.reduce((s,e) => s+e.amount, 0);

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20 }}>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
        <div>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:2, color:C.gold }}>GOLDEN WALL</div>
          <div style={{ fontSize:12, color:C.dim, marginTop:2 }}>Live supporter shoutouts — real-time public display</div>
        </div>
        <div style={{ background:C.goldSoft, border:`1px solid ${C.gold}44`, borderRadius:12, padding:'10px 20px', textAlign:'center' }}>
          <div style={{ fontFamily:"'Orbitron'", fontSize:22, color:C.gold, fontWeight:700 }}>${(totalCents/100).toFixed(2)}</div>
          <div style={{ fontSize:10, color:C.goldDim, marginTop:2 }}>{entries.length} ENTRIES</div>
        </div>
      </div>

      {/* Stream Goal */}
      <div style={{ background:C.bg2, border:`1px solid ${C.gold}44`, borderRadius:14, padding:16 }}>
        <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:12 }}>
          <span style={{ fontSize:20 }}>🚀</span>
          <div style={{ flex:1 }}>
            <div style={{ fontSize:12, fontWeight:700, color:C.snow }}>Stream Goal</div>
            <div style={{ fontSize:10, color:C.dim }}>Set a fundraising target — supporters see live progress</div>
          </div>
          {!goalEditing ? (
            <button onClick={() => { setGoalEditing(true); setGoalInputValue(String(streamGoalCents / 100)); }} style={{ background:'transparent', border:`1px solid ${C.border}`, color:C.ghost, borderRadius:7, padding:'4px 10px', fontSize:11, cursor:'pointer' }}>Edit Goal</button>
          ) : (
            <div style={{ display:'flex', gap:6, alignItems:'center' }}>
              <span style={{ fontSize:12, color:C.ghost }}>$</span>
              <input type="number" value={goalInputValue} onChange={e => setGoalInputValue(e.target.value)} style={{ background:C.bg3, border:`1px solid ${C.gold}`, borderRadius:6, padding:'4px 8px', color:C.snow, fontSize:12, width:80, outline:'none' }} />
              <button onClick={() => { const v = parseFloat(goalInputValue); if (v > 0) setStreamGoalCents(Math.floor(v * 100)); setGoalEditing(false); }} style={{ background:`${C.gold}22`, border:`1px solid ${C.gold}`, color:C.gold, borderRadius:6, padding:'4px 10px', fontSize:11, cursor:'pointer', fontWeight:700 }}>Set</button>
            </div>
          )}
        </div>
        <div style={{ display:'flex', justifyContent:'space-between', fontSize:11, color:C.ghost, marginBottom:6 }}>
          <span style={{ color:C.gold, fontFamily:"'Orbitron'", fontWeight:700 }}>${(totalCents/100).toFixed(0)}</span>
          <span>${(streamGoalCents/100).toFixed(0)}</span>
        </div>
        <div style={{ position:'relative', height:14, background:C.bg3, borderRadius:7, overflow:'hidden' }}>
          <div style={{ position:'absolute', left:0, top:0, bottom:0, width:`${Math.min(100, (totalCents / streamGoalCents) * 100).toFixed(1)}%`, background:`linear-gradient(90deg,${C.gold},${C.amber})`, borderRadius:7, transition:'width .6s ease', boxShadow:`0 0 8px ${C.goldGlow}` }} />
        </div>
        <div style={{ fontSize:10, color:C.dim, marginTop:6, textAlign:'right' }}>{Math.min(100, Math.floor(totalCents / streamGoalCents * 100))}% of goal reached</div>
      </div>

      <div style={{ display:'flex', gap:12 }}>
        {(['Fan','Supporter','Ride or Die'] as const).map(t => {
          const cnt = entries.filter(e=>e.tier===t);
          const tot = cnt.reduce((s,e)=>s+e.amount,0);
          return (
            <div key={t} style={{ flex:1, background:C.bg2, border:`1px solid ${TIER_COLOR[t]}33`, borderRadius:12, padding:14, textAlign:'center' }}>
              <div style={{ fontSize:11, color:TIER_COLOR[t], fontWeight:600, marginBottom:6 }}>{t.toUpperCase()}</div>
              <div style={{ fontFamily:"'Orbitron'", fontSize:16, color:C.snow, fontWeight:700 }}>${(tot/100).toFixed(2)}</div>
              <div style={{ fontSize:10, color:C.dim, marginTop:2 }}>{cnt.length} supporters</div>
            </div>
          );
        })}
      </div>

      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(260px,1fr))', gap:12 }}>
        {entries.map((e,i) => (
          <div key={e.id} style={{
            background: e.tier==='Ride or Die' ? `linear-gradient(135deg,${C.accent}22,${C.bg2})` : C.bg2,
            border:`1px solid ${TIER_COLOR[e.tier]}44`,
            borderRadius:14, padding:16,
            animation: i===0 ? 'goldWall .4s ease' : undefined,
          }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
              <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                <div style={{ width:36, height:36, borderRadius:'50%', background:`${TIER_COLOR[e.tier]}22`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:16 }}>
                  {e.type==='tip'?'💰':'🎁'}
                </div>
                <div>
                  <div style={{ fontSize:13, fontWeight:600, color:C.snow }}>{e.user}</div>
                  <div style={{ fontSize:10, color:TIER_COLOR[e.tier], fontWeight:600 }}>{e.tier}</div>
                </div>
              </div>
              <div style={{ textAlign:'right' }}>
                <div style={{ fontFamily:"'Orbitron'", fontSize:15, color:C.gold, fontWeight:700 }}>${(e.amount/100).toFixed(2)}</div>
                <div style={{ fontSize:9, color:C.dim }}>{e.ts}</div>
              </div>
            </div>
            {e.message && <div style={{ fontSize:12, color:C.ghost, fontStyle:'italic', borderTop:`1px solid ${C.border}`, paddingTop:8 }}>"{e.message}"</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── AURA AI Co-Host ─────────────────────────────────────────────────────────
const AURA_MODES = [
  { key:'SASSY', label:'SASSY', icon:'💅', color:C.accent, desc:'Witty, sharp, unapologetically bold commentary' },
  { key:'HYPE',  label:'HYPE',  icon:'🔥', color:C.amber,  desc:'High-energy hype machine — keeps the crowd pumped' },
  { key:'CALM',  label:'CALM',  icon:'🌊', color:C.sky,    desc:'Smooth, insightful, keeps things chill and focused' },
  { key:'KIND',  label:'KIND',  icon:'💜', color:C.violet, desc:'Warm, supportive, makes every viewer feel welcome' },
] as const;
type AuraMode = typeof AURA_MODES[number]['key'];

const AURA_SAMPLES: Record<AuraMode, string[]> = {
  SASSY: ["Okay honey, that was actually fire 🔥","Your viewers are EATING. This. UP.","Not me picking favorites, but... actually yes."],
  HYPE:  ["LET'S GOOO! The energy is INSANE right now! 🔥","We are PEAKING! Someone CLIP THAT!","Chat is going OFF! This is what we came for!"],
  CALM:  ["Beautiful moment right there. The community loves this.","That's the kind of authentic content that builds real loyalty.","Keep this energy — it's resonating deeply."],
  KIND:  ["Your dedication to this community shows every stream 💜","Every single one of your viewers matters — and they know it.","You make this space feel genuinely safe and welcoming."],
};

interface AuraMsg { id:number; mode:AuraMode; text:string; ts:string; trigger:string; }

const VOICEOVER_TONES = [
  { key:'neutral',   label:'Neutral',   icon:'🎙', color:C.ghost,   desc:'Clear, balanced delivery' },
  { key:'whisper',   label:'Whisper',   icon:'🤫', color:C.sky,    desc:'Intimate, hushed, draws viewers in' },
  { key:'dramatic',  label:'Dramatic',  icon:'🎭', color:C.violet, desc:'Big emotion, peak moments' },
  { key:'angry',     label:'Charged',   icon:'⚡', color:C.crimson, desc:'High intensity, confrontational' },
  { key:'hype',      label:'Hype',      icon:'🔥', color:C.amber,  desc:'High-energy, crowd-pumping' },
  { key:'storytell', label:'Narrator',  icon:'📖', color:C.gold,   desc:'Warm storytelling voice' },
] as const;
type VoiceoverTone = typeof VOICEOVER_TONES[number]['key'];

export function AuraPage() {
  const [mode, setMode] = useState<AuraMode>('HYPE');
  const [enabled, setEnabled] = useState(false);
  const [callCount, setCallCount] = useState(0);
  const [triggering, setTriggering] = useState(false);
  const [log, setLog] = useState<AuraMsg[]>([]);
  const [logline, setLogline] = useState('');
  const [generatingPrompts, setGeneratingPrompts] = useState(false);
  const [generatedTalkingPoints, setGeneratedTalkingPoints] = useState<string[]>([]);
  const [voiceTone, setVoiceTone] = useState<VoiceoverTone>('neutral');
  const [moments, setMoments] = useState<{ id:number; ts:string; label:string; }[]>([]);
  const streamId = localStorage.getItem('activeStreamId') || 'demo';

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token || streamId === 'demo') {
      setLog([
        { id:1, mode:'HYPE', text:"Welcome everyone to the stream! Let's make some NOISE! 🔥", ts:'2:00 PM', trigger:'stream_start' },
        { id:2, mode:'HYPE', text:"Someone just tipped — the generosity in this chat is UNREAL!", ts:'2:04 PM', trigger:'tip_received' },
        { id:3, mode:'HYPE', text:"New viewer in the building! Let's show them what this community is about!", ts:'2:09 PM', trigger:'new_viewer' },
      ]);
      setCallCount(7);
      return;
    }
    fetch(`/api/aura/log/${streamId}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        if (d.success) {
          setLog(d.data.map((e: { id:number; mode:string; response:string; trigger_type:string; created_at:string }) => ({
            id: e.id, mode: e.mode as AuraMode, text: e.response, trigger: e.trigger_type,
            ts: new Date(e.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}),
          })));
          setCallCount(d.data.length % 20);
        }
      })
      .catch(() => {});

    const socket = socketService.connect();
    socket.emit('room:join', `stream:${streamId}`);
    const onAura = (e: { mode:string; text:string; trigger:string }) => {
      setLog(prev => [{ id:Date.now(), mode:e.mode as AuraMode, text:e.text, trigger:e.trigger, ts:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}) }, ...prev]);
      setCallCount(c => Math.min(c+1,20));
    };
    socketService.on('aura:message', onAura);
    return () => { socketService.off('aura:message', onAura); };
  }, [streamId]);

  const triggerAura = async () => {
    if (callCount >= 20 || triggering) return;
    const token = localStorage.getItem('token');
    if (!token || streamId === 'demo') {
      const samples = AURA_SAMPLES[mode];
      const text = samples[Math.floor(Math.random()*samples.length)];
      setLog(prev => [{ id:Date.now(), mode, text, ts:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}), trigger:'manual' }, ...prev]);
      setCallCount(c => c+1);
      return;
    }
    setTriggering(true);
    try {
      const r = await fetch('/api/aura/trigger', {
        method:'POST',
        headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify({ streamId, mode, trigger:'manual' }),
      });
      const d = await r.json();
      if (d.success) setCallCount(d.data.callCount);
    } catch {}
    setTriggering(false);
  };

  const generateFromLogline = async () => {
    if (!logline.trim() || generatingPrompts) return;
    const token = localStorage.getItem('token');
    setGeneratingPrompts(true);
    setGeneratedTalkingPoints([]);
    try {
      if (!token || streamId === 'demo') {
        // Demo mode: simple local generation
        await new Promise(r => setTimeout(r, 1200));
        setGeneratedTalkingPoints([
          `Open with: "${logline.trim().slice(0, 60)}…" — set the scene for your viewers`,
          `Ask your audience: "What do YOU think about ${logline.split(' ').slice(0, 4).join(' ')}?"`,
          `Callback moment: bring the stream back to "${logline.split(' ').slice(0, 3).join(' ')}" after every segment`,
          `Build tension: tease a reveal about ${logline.split(' ').slice(-3).join(' ')} for the final 10 minutes`,
          `Close with a poll: "Did today's stream deliver on ${logline.split(' ').slice(0, 2).join(' ')}?"`,
        ]);
      } else {
        const r = await fetch('/api/aura/logline-prompts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ streamId, logline: logline.trim(), mode }),
        });
        const d = await r.json();
        if (d.success && Array.isArray(d.data)) setGeneratedTalkingPoints(d.data as string[]);
      }
    } catch { /* silent */ }
    setGeneratingPrompts(false);
  };

  const selectedMode = AURA_MODES.find(m => m.key===mode)!;

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20 }}>
      <div style={{ display:'flex', alignItems:'center', gap:16 }}>
        <div style={{ width:52, height:52, borderRadius:16, background:`linear-gradient(135deg,${C.violet},${C.accent})`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:26, animation:'auraPulse 2s ease infinite' }}>
          🤖
        </div>
        <div style={{ flex:1 }}>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:2 }}>
            <span style={{ color:C.violet }}>AURA</span> <span style={{ color:C.snow }}>AI CO-HOST</span>
          </div>
          <div style={{ fontSize:12, color:C.dim }}>Powered by Claude — Pro &amp; Studio tiers only</div>
        </div>
        <div style={{ background:C.bg2, border:`1px solid ${C.border}`, borderRadius:12, padding:'10px 16px', textAlign:'center' }}>
          <div style={{ fontFamily:"'Orbitron'", fontSize:18, color: callCount>=20?C.crimson:C.emerald, fontWeight:700 }}>{callCount}/20</div>
          <div style={{ fontSize:10, color:C.dim }}>calls this hour</div>
        </div>
      </div>

      <div style={{ background:C.bg2, border:`1px solid ${C.violet}44`, borderRadius:14, padding:16 }}>
        <div style={{ fontSize:11, color:C.violet, fontWeight:600, marginBottom:12, letterSpacing:1 }}>PERSONALITY MODE</div>
        <div style={{ display:'grid', gridTemplateColumns:'repeat(2,1fr)', gap:10 }}>
          {AURA_MODES.map(m => (
            <button key={m.key} onClick={() => setMode(m.key)} style={{
              background: mode===m.key ? `${m.color}18` : C.bg3,
              border:`1px solid ${mode===m.key ? m.color : C.border}`,
              borderRadius:12, padding:'12px 14px', cursor:'pointer', textAlign:'left',
              transition:'all .15s', outline:'none',
            }}>
              <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:4 }}>
                <span style={{ fontSize:18 }}>{m.icon}</span>
                <span style={{ fontFamily:"'Bebas Neue'", fontSize:16, letterSpacing:1, color:mode===m.key?m.color:C.snow }}>{m.label}</span>
              </div>
              <div style={{ fontSize:10, color:C.dim, lineHeight:1.4 }}>{m.desc}</div>
            </button>
          ))}
        </div>
      </div>

      <div style={{ background:C.bg2, border:`1px solid ${C.border}`, borderRadius:14, padding:16 }}>
        <div style={{ fontSize:11, color:C.ghost, fontWeight:600, marginBottom:12, letterSpacing:1 }}>AUTO-TRIGGERS</div>
        <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
          {[['stream_start','Stream goes live','On'],['tip_received','Tip received','On'],['gift_received','Gift received','On'],['new_viewer','New viewer joins','Off'],['stream_end','Stream ends','On']].map(([k,label,def]) => (
            <div key={k} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'8px 0', borderBottom:`1px solid ${C.border}` }}>
              <div style={{ fontSize:13, color:C.snow }}>{label}</div>
              <div style={{ fontSize:11, color: def==='On'?C.emerald:C.dim, fontWeight:600 }}>{def}</div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ display:'flex', gap:12 }}>
        <button onClick={() => setEnabled(e => !e)} style={{
          flex:1, background: enabled?`${C.violet}22`:C.bg3,
          border:`1px solid ${enabled?C.violet:C.border}`, borderRadius:12,
          color: enabled?C.violet:C.ghost, fontWeight:600, fontSize:13,
          cursor:'pointer', padding:'12px 0',
        }}>
          {enabled?'AURA ENABLED ●':'ENABLE AURA'}
        </button>
        <button onClick={triggerAura} disabled={callCount>=20} style={{
          flex:1, background:callCount>=20?C.bg3:`${selectedMode.color}22`,
          border:`1px solid ${callCount>=20?C.border:selectedMode.color}`, borderRadius:12,
          color:callCount>=20?C.dim:selectedMode.color, fontWeight:600, fontSize:13,
          cursor:callCount>=20?'not-allowed':'pointer', padding:'12px 0',
        }}>
          {callCount>=20?'CAP REACHED':triggering?'THINKING…':'TRIGGER NOW'}
        </button>
      </div>

      {/* AI Moments */}
      <div style={{ background:C.bg2, border:`1px solid ${C.violet}44`, borderRadius:14, padding:16 }}>
        <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:12 }}>
          <div style={{ flex:1 }}>
            <div style={{ fontSize:11, color:C.violet, fontWeight:600, letterSpacing:1 }}>✂ AI MOMENTS</div>
            <div style={{ fontSize:10, color:C.dim, marginTop:2 }}>Bookmark highlight moments during your stream — export as clips later</div>
          </div>
          <button onClick={() => {
            const now = new Date();
            const ts = now.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});
            const labels = ['🔥 Hype peak','💡 Key insight','😂 Funny moment','👑 Power play','⚡ Plot twist','🎯 Clutch'];
            const label = labels[Math.floor(Math.random() * labels.length)];
            setMoments(m => [{ id:Date.now(), ts, label }, ...m].slice(0, 20));
          }} style={{ background:`${C.violet}22`, border:`1px solid ${C.violet}`, color:C.violet, borderRadius:9, padding:'8px 14px', fontSize:12, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:6, whiteSpace:'nowrap' }}>
            ✂ MARK MOMENT
          </button>
        </div>
        {moments.length === 0 ? (
          <div style={{ fontSize:11, color:C.dim, textAlign:'center', padding:'12px 0' }}>No moments marked yet — tap "✂ MARK MOMENT" during a live stream</div>
        ) : (
          <div style={{ display:'flex', flexDirection:'column', gap:6, maxHeight:200, overflowY:'auto' }}>
            {moments.map((m, i) => (
              <div key={m.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'7px 10px', background:C.bg3, borderRadius:9, animation:i===0?'fadeUp .25s ease':undefined }}>
                <div style={{ width:28, height:28, borderRadius:7, background:`${C.violet}22`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:13, flexShrink:0 }}>{i+1}</div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:12, color:C.snow, fontWeight:600 }}>{m.label}</div>
                  <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'" }}>{m.ts}</div>
                </div>
                <button onClick={() => setMoments(ms => ms.filter(x => x.id !== m.id))} style={{ background:'transparent', border:'none', color:C.dim, cursor:'pointer', fontSize:14, padding:'0 4px' }}>✕</button>
              </div>
            ))}
          </div>
        )}
        {moments.length > 0 && (
          <div style={{ display:'flex', gap:8, marginTop:10 }}>
            <Btn size="sm" variant="violet" full>Export {moments.length} Moment{moments.length>1?'s':''} as Clips</Btn>
            <Btn size="sm" variant="ghost" onClick={() => setMoments([])}>Clear All</Btn>
          </div>
        )}
      </div>

      {/* Stream Logline → auto-generate talking points */}
      <div style={{ background:C.bg2, border:`1px solid ${C.violet}44`, borderRadius:14, padding:16 }}>
        <div style={{ fontSize:11, color:C.violet, fontWeight:600, marginBottom:4, letterSpacing:1 }}>STORY BIBLE — AUTO-PROMPT GENERATOR</div>
        <div style={{ fontSize:11, color:C.dim, marginBottom:12 }}>Paste your stream logline and AURA generates 5 talking points in {selectedMode.label} mode.</div>
        <textarea
          value={logline}
          onChange={e => setLogline(e.target.value)}
          placeholder="e.g. Tonight we're breaking down the 2026 Domino Classic, calling out controversial plays, and crowning the real MVP live…"
          rows={3}
          style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 13px', color:C.snow, fontSize:12, width:'100%', outline:'none', resize:'vertical', fontFamily:"'DM Sans',sans-serif", marginBottom:10 }}
        />
        <Btn variant={generatingPrompts?'ghost':'violet'} disabled={!logline.trim()||generatingPrompts} onClick={generateFromLogline} full>
          {generatingPrompts ? '✦ GENERATING…' : `✦ GENERATE ${selectedMode.label} TALKING POINTS`}
        </Btn>
        {generatedTalkingPoints.length > 0 && (
          <div style={{ marginTop:12, display:'flex', flexDirection:'column', gap:8 }}>
            {generatedTalkingPoints.map((pt, i) => (
              <div key={i} style={{ display:'flex', gap:10, background:C.bg3, borderRadius:10, padding:'10px 12px' }}>
                <div style={{ width:22, height:22, borderRadius:7, background:`${selectedMode.color}22`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:800, color:selectedMode.color, flexShrink:0 }}>{i+1}</div>
                <div style={{ fontSize:12, color:C.snow, lineHeight:1.5 }}>{pt}</div>
              </div>
            ))}
            <Btn size="sm" variant="ghost" onClick={() => setGeneratedTalkingPoints([])}>Clear</Btn>
          </div>
        )}

        {/* Multi-track voiceover tone selector */}
        <div style={{ marginTop:16, borderTop:`1px solid ${C.border}`, paddingTop:14 }}>
          <div style={{ fontSize:11, color:C.ghost, fontWeight:600, marginBottom:8, letterSpacing:1 }}>VOICEOVER TONE — talking points will read in this style</div>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:7 }}>
            {VOICEOVER_TONES.map(t => (
              <button key={t.key} onClick={() => setVoiceTone(t.key)} style={{
                background: voiceTone===t.key ? `${t.color}22` : C.bg3,
                border: `1px solid ${voiceTone===t.key ? t.color : C.border}`,
                borderRadius:9, padding:'8px 10px', cursor:'pointer', textAlign:'left', outline:'none',
              }}>
                <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:2 }}>
                  <span style={{ fontSize:14 }}>{t.icon}</span>
                  <span style={{ fontSize:11, fontWeight:700, color: voiceTone===t.key ? t.color : C.snow }}>{t.label}</span>
                  {voiceTone===t.key && <span style={{ fontSize:9, color:t.color, marginLeft:'auto' }}>✓</span>}
                </div>
                <div style={{ fontSize:9, color:C.dim, lineHeight:1.3 }}>{t.desc}</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div style={{ background:C.bg2, border:`1px solid ${C.border}`, borderRadius:14, padding:16 }}>
        <div style={{ fontSize:11, color:C.ghost, fontWeight:600, marginBottom:12, letterSpacing:1 }}>RECENT ACTIVITY</div>
        <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
          {log.map(entry => {
            const modeInfo = AURA_MODES.find(m=>m.key===entry.mode)!;
            return (
              <div key={entry.id} style={{ display:'flex', gap:10, animation:'fadeUp .3s ease' }}>
                <div style={{ width:32, height:32, borderRadius:10, background:`${modeInfo.color}22`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, flexShrink:0 }}>{modeInfo.icon}</div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:13, color:C.snow, lineHeight:1.4 }}>"{entry.text}"</div>
                  <div style={{ display:'flex', gap:8, marginTop:4 }}>
                    <span style={{ fontSize:9, color:modeInfo.color, fontWeight:600 }}>{entry.mode}</span>
                    <span style={{ fontSize:9, color:C.dim }}>·</span>
                    <span style={{ fontSize:9, color:C.dim }}>{entry.trigger.replace('_',' ')}</span>
                    <span style={{ fontSize:9, color:C.dim }}>·</span>
                    <span style={{ fontSize:9, color:C.dim }}>{entry.ts}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// VIDEO POSTS PAGE  (Creator/Pro/Studio tier — 10-min uploads)
// ═══════════════════════════════════════════════════════════════════════════════

interface VideoPost {
  id: string;
  title: string;
  description: string | null;
  duration_secs: number | null;
  size_bytes: number | null;
  status: 'uploading' | 'processing' | 'ready' | 'error';
  paywall: boolean;
  view_count: number;
  created_at: string;
}

function fmtBytes(b: number) {
  if (b > 1_000_000_000) return `${(b / 1_000_000_000).toFixed(1)} GB`;
  if (b > 1_000_000) return `${(b / 1_000_000).toFixed(1)} MB`;
  return `${Math.round(b / 1000)} KB`;
}

function fmtDur(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function StatusBadge({ status }: { status: VideoPost['status'] }) {
  const map: Record<VideoPost['status'], [string, string]> = {
    uploading:  ['↑ UPLOADING',  C.amber],
    processing: ['⚙ PROCESSING', C.sky],
    ready:      ['✓ READY',      C.emerald],
    error:      ['✗ ERROR',      C.crimson],
  };
  const [label, color] = map[status];
  return <Badge color={color} style={{ fontSize: 9 }}>{label}</Badge>;
}

export function VideoPostsPage() {
  const [posts, setPosts] = useState<VideoPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [paywall, setPaywall] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => { if (previewUrl) URL.revokeObjectURL(previewUrl); };
  }, [previewUrl]);

  const streamKey = (() => { try { return localStorage.getItem('sw-stream-key') || ''; } catch { return ''; } })();

  const load = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token || !streamKey) { setLoading(false); return; }
    try {
      const res = await fetch(`/api/video-posts?streamKey=${encodeURIComponent(streamKey)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) { const { data } = await res.json(); setPosts(data as VideoPost[]); }
    } catch { /* silent */ } finally { setLoading(false); }
  }, [streamKey]);

  useEffect(() => { load(); }, [load]);

  const handleUpload = async (file: File) => {
    if (!title.trim()) { setError('Enter a title first'); return; }
    if (file.size > 2_000_000_000) { setError('File must be under 2 GB'); return; }
    const token = localStorage.getItem('token');
    if (!token || !streamKey) { setError('Not logged in'); return; }
    setError(null);
    setUploading(true);
    setUploadPct(0);
    try {
      const createRes = await fetch('/api/video-posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ streamKey, title: title.trim(), description: description.trim() || undefined, contentType: file.type || 'video/mp4', paywall }),
      });
      if (!createRes.ok) throw new Error((await createRes.json().catch(() => ({}))).error || 'Create failed');
      const { data: { id, uploadUrl } } = await createRes.json();

      // XHR for upload progress
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.upload.onprogress = (e) => { if (e.lengthComputable) setUploadPct(Math.floor(e.loaded / e.total * 100)); };
        xhr.onload = () => xhr.status < 300 ? resolve() : reject(new Error(`S3 upload failed: ${xhr.status}`));
        xhr.onerror = () => reject(new Error('Upload failed'));
        xhr.open('PUT', uploadUrl);
        xhr.setRequestHeader('Content-Type', file.type || 'video/mp4');
        xhr.send(file);
      });

      await fetch(`/api/video-posts/${id}/ready`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ sizeBytes: file.size }),
      });

      setTitle(''); setDescription(''); setPaywall(false);
      setPreviewUrl(null);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      setUploadPct(0);
    }
  };

  const saveEdit = async () => {
    if (!editId || !editTitle.trim()) return;
    const token = localStorage.getItem('token');
    if (!token) return;
    await fetch(`/api/video-posts/${editId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: editTitle.trim() }),
    });
    setEditId(null);
    await load();
  };

  const deletePost = async (id: string) => {
    const token = localStorage.getItem('token');
    if (!token) return;
    await fetch(`/api/video-posts/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    setPosts(p => p.filter(x => x.id !== id));
  };

  return (
    <div style={{ padding: 20, maxWidth: 700, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <div style={{ fontSize: 18, fontWeight: 800, color: C.snow, fontFamily: "'DM Sans'" }}>VIDEO POSTS</div>
        <Badge color={C.sky}>Creator+</Badge>
        <span style={{ fontSize: 11, color: C.dim }}>Up to 10 min · stored 30 days</span>
      </div>

      {/* Upload form */}
      <Card style={{ marginBottom: 20 }}>
        <Lbl>Upload a Video</Lbl>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Inp
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Video title…"
            disabled={uploading}
          />
          <Inp
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="Description (optional)"
            disabled={uploading}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              onClick={() => setPaywall(p => !p)}
              aria-pressed={paywall}
              style={{ background: paywall ? `${C.gold}22` : C.bg3, border: `1px solid ${paywall ? C.gold : C.border}`, borderRadius: 7, padding: '5px 12px', fontSize: 11, color: paywall ? C.gold : C.ghost, cursor: 'pointer' }}
            >
              {paywall ? '🔒 Paywall ON' : '🔓 Paywall OFF'}
            </button>
            <span style={{ fontSize: 10, color: C.dim }}>Paywall requires viewer subscription to watch</span>
          </div>

          {error && <div style={{ background: `${C.crimson}18`, border: `1px solid ${C.crimson}44`, borderRadius: 7, padding: '7px 12px', fontSize: 11, color: '#fca5a5' }}>{error}</div>}

          {/* 9:16 phone frame preview */}
          {previewUrl && (
            <div style={{ display: 'flex', justifyContent: 'center', margin: '8px 0' }}>
              <div style={{ position: 'relative', width: 220, height: 390, borderRadius: 32, border: `2px solid ${C.border}`, background: '#000', overflow: 'hidden', boxShadow: `0 0 0 6px ${C.bg3}` }}>
                {/* speaker notch */}
                <div style={{ position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)', width: 48, height: 6, borderRadius: 3, background: C.border, zIndex: 2 }} />
                <video
                  src={previewUrl}
                  controls
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
                {uploading && (
                  <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.65)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                    <div style={{ fontSize: 12, color: C.snow, fontWeight: 700 }}>Uploading…</div>
                    <div style={{ width: 140, height: 6, background: C.bg3, borderRadius: 3, overflow: 'hidden' }}>
                      <div style={{ width: `${uploadPct}%`, height: '100%', background: C.emerald, transition: 'width .3s', borderRadius: 3 }} />
                    </div>
                    <div style={{ fontSize: 11, color: C.ghost }}>{uploadPct}%</div>
                  </div>
                )}
              </div>
            </div>
          )}

          {!uploading && (
            <div>
              <input
                ref={fileRef}
                type="file"
                accept="video/*"
                style={{ display: 'none' }}
                onChange={e => {
                  const f = e.target.files?.[0];
                  if (f) {
                    if (previewUrl) URL.revokeObjectURL(previewUrl);
                    setPreviewUrl(URL.createObjectURL(f));
                    handleUpload(f);
                  }
                  e.target.value = '';
                }}
              />
              <Btn
                variant="emerald"
                disabled={!title.trim() || !streamKey}
                onClick={() => fileRef.current?.click()}
              >
                Choose Video File
              </Btn>
              {!streamKey && <span style={{ fontSize: 11, color: C.amber, marginLeft: 10 }}>Open Studio first to set stream key</span>}
            </div>
          )}
        </div>
      </Card>

      {/* Post list */}
      {loading ? (
        <div style={{ fontSize: 11, color: C.dim, padding: 8 }}>Loading…</div>
      ) : posts.length === 0 ? (
        <div style={{ fontSize: 11, color: C.dim, padding: 8 }}>No video posts yet — upload your first clip above.</div>
      ) : (
        posts.map(p => (
          <Card key={p.id} style={{ marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ width: 80, height: 48, background: C.bg3, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, flexShrink: 0 }}>🎬</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                {editId === p.id ? (
                  <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                    <Inp value={editTitle} onChange={e => setEditTitle(e.target.value)} style={{ flex: 1 }} />
                    <Btn size="sm" variant="emerald" onClick={saveEdit}>Save</Btn>
                    <Btn size="sm" variant="ghost" onClick={() => setEditId(null)}>Cancel</Btn>
                  </div>
                ) : (
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.snow, marginBottom: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</div>
                )}
                {p.description && <div style={{ fontSize: 11, color: C.ghost, marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.description}</div>}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <StatusBadge status={p.status} />
                  {p.paywall && <Badge color={C.gold} style={{ fontSize: 9 }}>🔒 PAYWALL</Badge>}
                  {p.duration_secs != null && <span style={{ fontSize: 10, color: C.dim }}>{fmtDur(p.duration_secs)}</span>}
                  {p.size_bytes != null && <span style={{ fontSize: 10, color: C.dim }}>{fmtBytes(p.size_bytes)}</span>}
                  <span style={{ fontSize: 10, color: C.dim }}>👁 {p.view_count}</span>
                  <span style={{ fontSize: 10, color: C.dim }}>{new Date(p.created_at).toLocaleDateString()}</span>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                <Btn size="sm" variant="ghost" onClick={() => { setEditId(p.id); setEditTitle(p.title); }}>✏</Btn>
                <Btn size="sm" variant="ghost" style={{ color: C.crimson }} onClick={() => deletePost(p.id)}>✕</Btn>
              </div>
            </div>
          </Card>
        ))
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// CHARACTER BIBLE
// ═══════════════════════════════════════════════════════════════════════════════
type Character = {
  id: string;
  name: string;
  archetype: string;
  description: string;
  s3_key: string | null;
  photo_url: string | null;
  created_at: string;
};

const ARCHETYPES = ['Host/Creator','Villain','Hero','Comic Relief','Sidekick','Mentor','Wild Card','Mystery','Rival'];
const ARCHETYPE_COLORS: Record<string,string> = {
  'Host/Creator':C.gold, 'Villain':C.crimson, 'Hero':C.emerald, 'Comic Relief':C.amber,
  'Sidekick':C.sky, 'Mentor':C.violet, 'Wild Card':C.rose, 'Mystery':C.ghost, 'Rival':C.burgundy,
};
const DEMO_CHARS: Character[] = [
  { id:'c1', name:'SwanyThree', archetype:'Host/Creator', description:'Founder & CEO of DOMINO Entertainment — charismatic, competitive, always has a plan.', s3_key:null, photo_url:null, created_at:'' },
  { id:'c2', name:'CaliBones_23', archetype:'Rival', description:'West Coast challenger. Bone roller extraordinaire. Never backs down from a PK battle.', s3_key:null, photo_url:null, created_at:'' },
  { id:'c3', name:'DominoKing', archetype:'Mentor', description:'Elder statesman of the dice game. Quiet, calculated, always three moves ahead.', s3_key:null, photo_url:null, created_at:'' },
];

export function CharacterBiblePage() {
  const [characters, setCharacters] = useState<Character[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newArchetype, setNewArchetype] = useState('Host/Creator');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetRef = useRef<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) { setCharacters(DEMO_CHARS); setLoading(false); return; }
    fetch('/api/character-bible', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => { if (d.success) setCharacters(d.data as Character[]); else setCharacters(DEMO_CHARS); })
      .catch(() => setCharacters(DEMO_CHARS))
      .finally(() => setLoading(false));
  }, []);

  const createCharacter = async () => {
    if (!newName.trim() || creating) return;
    const token = localStorage.getItem('token');
    if (!token) {
      setCharacters(cs => [...cs, { id:String(Date.now()), name:newName.trim(), archetype:newArchetype, description:newDesc.trim(), s3_key:null, photo_url:null, created_at:new Date().toISOString() }]);
      setNewName(''); setNewDesc(''); setShowAdd(false);
      return;
    }
    setCreating(true);
    try {
      const r = await fetch('/api/character-bible', {
        method:'POST',
        headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify({ name:newName.trim(), archetype:newArchetype, description:newDesc.trim() }),
      });
      const d = await r.json();
      if (d.success) { setCharacters(cs => [...cs, d.data as Character]); setNewName(''); setNewDesc(''); setShowAdd(false); }
    } catch {}
    setCreating(false);
  };

  const deleteCharacter = async (id: string) => {
    setCharacters(cs => cs.filter(c => c.id !== id));
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch(`/api/character-bible/${id}`, { method:'DELETE', headers:{ Authorization:`Bearer ${token}` } }).catch(() => {});
  };

  const triggerPhotoUpload = (id: string) => {
    uploadTargetRef.current = id;
    fileInputRef.current?.click();
  };

  const onFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const id = uploadTargetRef.current;
    if (!file || !id) return;
    e.target.value = '';
    const token = localStorage.getItem('token');
    if (!token) return;
    setUploadingId(id);
    setUploadPct(0);
    try {
      const r = await fetch(`/api/character-bible/${id}/photo-url`, {
        method:'POST',
        headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify({ contentType: file.type }),
      });
      const d = await r.json() as { success: boolean; data: { uploadUrl: string; s3Key: string; photoUrl: string } };
      if (!d.success) return;
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.upload.onprogress = ev => { if (ev.lengthComputable) setUploadPct(Math.round(ev.loaded/ev.total*100)); };
        xhr.onload = () => xhr.status < 300 ? resolve() : reject(new Error('upload failed'));
        xhr.onerror = () => reject(new Error('network'));
        xhr.open('PUT', d.data.uploadUrl);
        xhr.setRequestHeader('Content-Type', file.type);
        xhr.send(file);
      });
      const pr = await fetch(`/api/character-bible/${id}`, {
        method:'PATCH',
        headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify({ photoReady: true, s3Key: d.data.s3Key }),
      });
      const pd = await pr.json() as { success: boolean; data: Character };
      if (pd.success) setCharacters(cs => cs.map(c => c.id === id ? { ...c, s3_key: d.data.s3Key, photo_url: d.data.photoUrl } : c));
    } catch {}
    setUploadingId(null);
  };

  const archetypeColor = (a: string) => ARCHETYPE_COLORS[a] || C.ghost;

  if (loading) return <div style={{ color:C.ghost, textAlign:'center', marginTop:60 }}>Loading character bible…</div>;

  return (
    <div style={{ animation:'fadeUp .35s ease', maxWidth:900, margin:'0 auto' }}>
      <input ref={fileInputRef} type="file" accept="image/*" style={{ display:'none' }} onChange={onFileSelected} />
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:20 }}>
        <div>
          <div style={{ fontSize:22, fontFamily:"'Bebas Neue'", letterSpacing:'.1em', color:C.gold }}>CHARACTER BIBLE</div>
          <div style={{ fontSize:12, color:C.ghost, marginTop:2 }}>Define your recurring cast — AURA references these in real-time commentary</div>
        </div>
        <Btn variant="gold" onClick={() => setShowAdd(s => !s)}>{showAdd ? '✕ Cancel' : '+ New Character'}</Btn>
      </div>

      {showAdd && (
        <Card style={{ padding:16, marginBottom:20, border:`1px solid ${C.gold}44` }}>
          <div style={{ fontSize:11, fontWeight:700, color:C.dim, letterSpacing:'.1em', textTransform:'uppercase', fontFamily:"'IBM Plex Mono'", marginBottom:10 }}>NEW CHARACTER</div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:10 }}>
            <Inp value={newName} onChange={e => setNewName(e.target.value)} placeholder="Character name" />
            <select value={newArchetype} onChange={e => setNewArchetype(e.target.value)}
              style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:7, padding:'8px 12px', color:C.snow, fontSize:12, outline:'none', cursor:'pointer' }}>
              {ARCHETYPES.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
          <Inp value={newDesc} onChange={e => setNewDesc(e.target.value)} rows={3} placeholder="Character description — personality, backstory, recurring role…" style={{ marginBottom:10 }} />
          <Btn variant="gold" disabled={!newName.trim() || creating} onClick={createCharacter}>{creating ? 'Creating…' : '+ Add to Bible'}</Btn>
        </Card>
      )}

      {characters.length === 0 ? (
        <div style={{ color:C.dim, textAlign:'center', padding:48, border:`1px dashed ${C.border}`, borderRadius:12 }}>
          No characters yet — add your first cast member above.
        </div>
      ) : (
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(260px, 1fr))', gap:14 }}>
          {characters.map(c => (
            <Card key={c.id} style={{ padding:0, overflow:'hidden' }}>
              <div style={{ position:'relative', height:140, background:C.bg3, display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer' }}
                onClick={() => triggerPhotoUpload(c.id)}>
                {c.photo_url ? (
                  <img src={c.photo_url} alt={c.name} style={{ width:'100%', height:'100%', objectFit:'cover' }} />
                ) : (
                  <div style={{ textAlign:'center' }}>
                    <div style={{ fontSize:40, marginBottom:4 }}>🎭</div>
                    <div style={{ fontSize:10, color:C.dim }}>Tap to add reference photo</div>
                  </div>
                )}
                {uploadingId === c.id && (
                  <div style={{ position:'absolute', inset:0, background:'rgba(0,0,0,.7)', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:8 }}>
                    <div style={{ fontSize:12, color:C.snow }}>{uploadPct}%</div>
                    <div style={{ width:'70%', height:4, background:C.bg2, borderRadius:2 }}>
                      <div style={{ width:`${uploadPct}%`, height:'100%', background:C.gold, borderRadius:2, transition:'width .2s' }}/>
                    </div>
                  </div>
                )}
                <div style={{ position:'absolute', top:8, right:8 }}>
                  <span style={{ background:archetypeColor(c.archetype)+'33', border:`1px solid ${archetypeColor(c.archetype)}66`, color:archetypeColor(c.archetype), borderRadius:6, padding:'2px 8px', fontSize:10, fontWeight:700, fontFamily:"'IBM Plex Mono'" }}>{c.archetype.toUpperCase()}</span>
                </div>
              </div>
              <div style={{ padding:'12px 14px' }}>
                <div style={{ fontSize:15, fontWeight:700, color:C.snow, marginBottom:4 }}>{c.name}</div>
                {c.description && <div style={{ fontSize:11, color:C.ghost, lineHeight:1.5, marginBottom:10 }}>{c.description}</div>}
                <div style={{ display:'flex', gap:6 }}>
                  <Btn size="sm" variant="ghost" style={{ flex:1, fontSize:10 }} onClick={() => triggerPhotoUpload(c.id)}>📷 Photo</Btn>
                  <Btn size="sm" variant="ghost" style={{ color:C.crimson }} onClick={() => deleteCharacter(c.id)}>✕</Btn>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      <div style={{ marginTop:16, padding:'10px 14px', background:C.goldSoft, border:`1px solid ${C.goldDim}`, borderRadius:9 }}>
        <div style={{ fontSize:11, color:C.gold, fontWeight:700, marginBottom:3 }}>💡 AURA INTEGRATION</div>
        <div style={{ fontSize:11, color:C.ghost }}>AURA AI references your character bible during streams. Add photos to help anchor cast recognition across episodes.</div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// SCHEDULE PAGE
// ═══════════════════════════════════════════════════════════════════════════════
interface ScheduledStream {
  id: string;
  title: string;
  description: string;
  start: Date;
  durationMins: number;
  platforms: string[];
  tier: 'public' | 'members' | 'private';
  registered: number;
}

const STREAM_PLATFORMS = [
  { key:'seewhy',    label:'SeeWhy Live',   icon:'🟡', color:C.gold,     locked:true },
  { key:'twitch',    label:'Twitch',         icon:'💜', color:'#9146FF',  locked:false },
  { key:'youtube',   label:'YouTube Live',   icon:'▶',  color:'#FF0000',  locked:false },
  { key:'tiktok',    label:'TikTok Live',    icon:'🎵', color:'#69C9D0',  locked:false },
  { key:'facebook',  label:'Facebook Live',  icon:'👥', color:'#1877F2',  locked:false },
  { key:'twitter',   label:'X Live',         icon:'✖',  color:'#1DA1F2',  locked:false },
  { key:'instagram', label:'Instagram Live', icon:'📸', color:'#E1306C',  locked:false },
] as const;

const DEMO_SCHEDULED: ScheduledStream[] = [
  {
    id:'sch1', title:'Washington Classic 2026 — Live Domino Championship',
    description:'Full championship broadcast with AURA commentary, Golden Wall tips, and live predictions.',
    start:new Date(Date.now() + 3*24*3600*1000 + 2*3600*1000),
    durationMins:180, platforms:['seewhy','twitch','youtube','tiktok'], tier:'public', registered:234,
  },
  {
    id:'sch2', title:'Members-Only Q&A — Game Strategy Deep Dive',
    description:'Fan/Supporter/Ride or Die tier exclusive session. Advanced tactics and viewer challenges.',
    start:new Date(Date.now() + 7*24*3600*1000),
    durationMins:90, platforms:['seewhy','twitch'], tier:'members', registered:47,
  },
  {
    id:'sch3', title:'Behind The Scenes — Crew Practice Session',
    description:'Private stream for the inner circle.',
    start:new Date(Date.now() + 14*24*3600*1000),
    durationMins:60, platforms:['seewhy'], tier:'private', registered:12,
  },
];

function Countdown({ target }: { target: Date }) {
  const [diff, setDiff] = useState(() => target.getTime() - Date.now());
  useEffect(() => {
    const iv = setInterval(() => setDiff(target.getTime() - Date.now()), 1000);
    return () => clearInterval(iv);
  }, [target]);
  if (diff <= 0) return <span style={{ color:C.crimson, fontWeight:700 }}>STARTING NOW</span>;
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  if (d > 0) return <span>{d}d {h}h {m}m</span>;
  return <span style={{ color:C.amber }}>{String(h).padStart(2,'0')}:{String(m).padStart(2,'0')}:{String(s).padStart(2,'0')}</span>;
}

const TIER_BADGES: Record<string,[string,string]> = {
  public:  ['🌐 PUBLIC',  C.emerald],
  members: ['👥 MEMBERS', C.violet],
  private: ['🔒 PRIVATE', C.amber],
};

export function SchedulePage() {
  const token = localStorage.getItem('token');
  const [streams, setStreams] = useState<ScheduledStream[]>(DEMO_SCHEDULED);
  const [creating, setCreating] = useState(false);
  const [shareStreamId, setShareStreamId] = useState<string|null>(null);
  const [shareCopied2, setShareCopied2] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dateTime, setDateTime] = useState('');
  const [durationMins, setDurationMins] = useState(60);
  const [selPlatforms, setSelPlatforms] = useState<string[]>(['seewhy']);
  const [tier, setTier] = useState<'public'|'members'|'private'>('public');

  useEffect(() => {
    if (!token) return;
    fetch('/api/schedule', { headers: { Authorization:`Bearer ${token}` } })
      .then(r => r.json())
      .then(d => { if (d.success && Array.isArray(d.data)) setStreams(d.data.map((s: { id:string; title:string; description:string; start_time:string; duration_mins:number; platforms:string[]; tier:string; registered_count:number }) => ({ id:s.id, title:s.title, description:s.description, start:new Date(s.start_time), durationMins:s.duration_mins, platforms:s.platforms, tier:s.tier as 'public'|'members'|'private', registered:s.registered_count }))); })
      .catch(() => {});
  }, [token]);

  const togglePlatform = (key: string) => {
    if (key === 'seewhy') return;
    setSelPlatforms(ps => ps.includes(key) ? ps.filter(p=>p!==key) : [...ps,key]);
  };

  const submit = () => {
    if (!title.trim() || !dateTime) return;
    const s: ScheduledStream = {
      id: 'sch' + Date.now(), title: title.trim(), description: description.trim(),
      start: new Date(dateTime), durationMins, platforms: selPlatforms, tier, registered: 0,
    };
    setStreams(prev => [...prev, s].sort((a,b) => a.start.getTime() - b.start.getTime()));
    if (token) {
      fetch('/api/schedule', {
        method:'POST',
        headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify({ title:s.title, description:s.description, startTime:s.start.toISOString(), durationMins:s.durationMins, platforms:s.platforms, tier:s.tier }),
      }).catch(() => {});
    }
    setTitle(''); setDescription(''); setDateTime(''); setDurationMins(60); setSelPlatforms(['seewhy']); setTier('public');
    setCreating(false);
  };

  const upcoming = streams.filter(s => s.start.getTime() > Date.now());
  const past = streams.filter(s => s.start.getTime() <= Date.now());
  const shareUrl = (id: string) => `https://seewhylive.online/watch/${id}`;

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
        <div>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>📅 SCHEDULE</div>
          <div style={{ fontSize:12, color:C.dim }}>Plan your streams · Distribute across platforms · Build your audience</div>
        </div>
        <Btn variant="gold" onClick={() => setCreating(c => !c)}>{creating ? '✕ Cancel' : '+ NEW STREAM'}</Btn>
      </div>

      {/* Stats strip */}
      <div style={{ display:'flex', gap:10 }}>
        {[['UPCOMING', String(upcoming.length), C.gold],['REGISTERED', String(streams.reduce((a,s)=>a+s.registered,0)), C.emerald],['PLATFORMS', String(new Set(streams.flatMap(s=>s.platforms)).size), C.violet]].map(([l,v,c]) => (
          <div key={l} style={{ flex:1, background:C.bg2, border:`1px solid ${C.border}`, borderRadius:10, padding:'12px 14px' }}>
            <div style={{ fontFamily:"'Orbitron'", fontSize:20, fontWeight:700, color:c as string }}>{v}</div>
            <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", letterSpacing:'.1em', marginTop:2 }}>{l}</div>
          </div>
        ))}
      </div>

      {/* Create form */}
      {creating && (
        <div style={{ background:C.bg2, border:`1px solid ${C.gold}44`, borderRadius:14, padding:20, animation:'fadeUp .2s ease' }}>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:16, fontWeight:700, color:C.gold, letterSpacing:1, marginBottom:16 }}>SCHEDULE NEW STREAM</div>
          <input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Stream title…" style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 13px', color:C.snow, fontSize:13, width:'100%', outline:'none', marginBottom:10 }} />
          <textarea value={description} onChange={e=>setDescription(e.target.value)} placeholder="Description (optional)…" rows={2} style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 13px', color:C.snow, fontSize:12, width:'100%', outline:'none', resize:'none', marginBottom:10, fontFamily:"'DM Sans',sans-serif" }} />
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:14 }}>
            <div>
              <div style={{ fontSize:10, color:C.dim, marginBottom:5, fontFamily:"'IBM Plex Mono'" }}>DATE &amp; TIME</div>
              <input type="datetime-local" value={dateTime} onChange={e=>setDateTime(e.target.value)} style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'8px 12px', color:C.snow, fontSize:12, width:'100%', outline:'none', colorScheme:'dark' }} />
            </div>
            <div>
              <div style={{ fontSize:10, color:C.dim, marginBottom:5, fontFamily:"'IBM Plex Mono'" }}>DURATION</div>
              <div style={{ display:'flex', gap:5 }}>
                {[30,60,90,120,180].map(d => (
                  <button key={d} onClick={()=>setDurationMins(d)} style={{ flex:1, background:durationMins===d?`${C.violet}22`:C.bg3, border:`1px solid ${durationMins===d?C.violet:C.border}`, borderRadius:6, padding:'8px 2px', fontSize:11, color:durationMins===d?C.violet:C.ghost, cursor:'pointer' }}>{d < 60?`${d}m`:d===60?'1h':d===90?'1.5h':d===120?'2h':'3h'}</button>
                ))}
              </div>
            </div>
          </div>
          <div style={{ marginBottom:14 }}>
            <div style={{ fontSize:10, color:C.dim, marginBottom:8, fontFamily:"'IBM Plex Mono'" }}>DISTRIBUTION PLATFORMS</div>
            <div style={{ display:'flex', gap:7, flexWrap:'wrap' }}>
              {STREAM_PLATFORMS.map(p => {
                const on = selPlatforms.includes(p.key);
                return (
                  <button key={p.key} onClick={()=>togglePlatform(p.key)} disabled={p.locked} style={{ background:on?`${p.color}22`:C.bg3, border:`1px solid ${on?p.color:C.border}`, borderRadius:8, padding:'6px 11px', fontSize:11, color:on?p.color:C.ghost, cursor:p.locked?'default':'pointer', display:'flex', alignItems:'center', gap:5, opacity:p.locked?1:1, transition:'all .15s' }}>
                    <span>{p.icon}</span><span>{p.label}</span>{p.locked && <span style={{ fontSize:9, color:C.goldDim }}>✓</span>}
                  </button>
                );
              })}
            </div>
          </div>
          <div style={{ marginBottom:16 }}>
            <div style={{ fontSize:10, color:C.dim, marginBottom:8, fontFamily:"'IBM Plex Mono'" }}>ACCESS</div>
            <div style={{ display:'flex', gap:7 }}>
              {(['public','members','private'] as const).map(t => {
                const [lbl, col] = TIER_BADGES[t];
                return <button key={t} onClick={()=>setTier(t)} style={{ background:tier===t?`${col}22`:C.bg3, border:`1px solid ${tier===t?col:C.border}`, borderRadius:8, padding:'7px 14px', fontSize:11, color:tier===t?col:C.ghost, cursor:'pointer', fontWeight:tier===t?700:400 }}>{lbl}</button>;
              })}
            </div>
          </div>
          <Btn variant="gold" full disabled={!title.trim()||!dateTime} onClick={submit}>📅 SCHEDULE STREAM</Btn>
        </div>
      )}

      {/* Upcoming streams */}
      {upcoming.length > 0 && (
        <div>
          <div style={{ fontSize:11, color:C.dim, fontFamily:"'IBM Plex Mono'", letterSpacing:'.1em', marginBottom:12 }}>UPCOMING — {upcoming.length}</div>
          <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
            {upcoming.map(s => {
              const [tierLabel, tierColor] = TIER_BADGES[s.tier];
              return (
                <div key={s.id} style={{ background:C.bg2, border:`1px solid ${C.border}`, borderRadius:14, padding:16, display:'flex', gap:14, alignItems:'flex-start' }}>
                  <div style={{ width:80, height:52, background:`linear-gradient(135deg,${C.goldSoft},${C.bg3})`, borderRadius:9, display:'flex', alignItems:'center', justifyContent:'center', fontSize:24, flexShrink:0, border:`1px solid ${C.border}` }}>📺</div>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:4, flexWrap:'wrap' }}>
                      <div style={{ fontSize:14, fontWeight:700, color:C.snow, flex:1, minWidth:0, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{s.title}</div>
                      <span style={{ background:`${tierColor}22`, border:`1px solid ${tierColor}44`, color:tierColor, borderRadius:5, padding:'2px 8px', fontSize:9, fontWeight:700, flexShrink:0 }}>{tierLabel}</span>
                    </div>
                    {s.description && <div style={{ fontSize:11, color:C.ghost, marginBottom:8, lineHeight:1.5, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{s.description}</div>}
                    <div style={{ display:'flex', gap:6, alignItems:'center', flexWrap:'wrap', marginBottom:8 }}>
                      <div style={{ display:'flex', gap:4 }}>
                        {s.platforms.map(pk => { const p = STREAM_PLATFORMS.find(x=>x.key===pk); return p ? <span key={pk} title={p.label} style={{ width:22, height:22, borderRadius:5, background:`${p.color}22`, border:`1px solid ${p.color}44`, display:'inline-flex', alignItems:'center', justifyContent:'center', fontSize:11 }}>{p.icon}</span> : null; })}
                      </div>
                      <span style={{ fontSize:10, color:C.dim }}>·</span>
                      <span style={{ fontSize:11, color:C.ghost }}>{s.durationMins < 60 ? `${s.durationMins}m` : `${s.durationMins/60}h`}</span>
                      <span style={{ fontSize:10, color:C.dim }}>·</span>
                      <span style={{ fontSize:11, color:C.ghost }}>{s.registered} interested</span>
                    </div>
                    <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                      <div style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:7, padding:'4px 10px', fontFamily:"'IBM Plex Mono'", fontSize:11, color:C.amber }}>⏱ <Countdown target={s.start} /></div>
                      <div style={{ fontSize:10, color:C.dim }}>{s.start.toLocaleDateString([],{weekday:'short',month:'short',day:'numeric'})} · {s.start.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</div>
                    </div>
                  </div>
                  <div style={{ display:'flex', flexDirection:'column', gap:6, flexShrink:0 }}>
                    <Btn size="sm" variant="ghost" onClick={() => setShareStreamId(shareStreamId===s.id?null:s.id)}>📤 Share</Btn>
                    <Btn size="sm" variant="ghost" onClick={() => {
                      setStreams(ss => ss.filter(x => x.id !== s.id));
                      if (token) fetch(`/api/schedule/${s.id}`, { method:'DELETE', headers:{ Authorization:`Bearer ${token}` } }).catch(()=>{});
                    }}>🗑</Btn>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Inline share sheet */}
      {shareStreamId && (
        <div style={{ background:C.bg2, border:`1px solid ${C.gold}44`, borderRadius:14, padding:16, animation:'fadeUp .2s ease' }}>
          <div style={{ fontSize:11, color:C.gold, fontWeight:700, marginBottom:12 }}>📤 SHARE STREAM</div>
          <div style={{ background:C.bg3, borderRadius:7, padding:'7px 12px', fontFamily:"'IBM Plex Mono'", fontSize:10, color:C.gold, marginBottom:12, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{shareUrl(shareStreamId)}</div>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:8, marginBottom:10 }}>
            {SHARE_PLATFORMS.map(p => (
              <button key={p.name} onClick={() => { const u = p.url(shareUrl(shareStreamId!)); if (u==='copy') { navigator.clipboard.writeText(shareUrl(shareStreamId!)); setShareCopied2(true); setTimeout(()=>setShareCopied2(false),2000); } else window.open(u,'_blank'); }} style={{ background:`${p.color}18`, border:`1px solid ${p.color}44`, borderRadius:9, padding:'9px 4px', cursor:'pointer', textAlign:'center' }}>
                <div style={{ fontSize:18, marginBottom:3 }}>{p.name==='Copy Link'&&shareCopied2?'✓':p.icon}</div>
                <div style={{ fontSize:9, color:C.ghost, fontWeight:600 }}>{p.name==='Copy Link'&&shareCopied2?'COPIED!':p.name}</div>
              </button>
            ))}
          </div>
          <Btn size="sm" variant="ghost" full onClick={()=>setShareStreamId(null)}>Close</Btn>
        </div>
      )}

      {/* Past streams */}
      {past.length > 0 && (
        <div>
          <div style={{ fontSize:11, color:C.dim, fontFamily:"'IBM Plex Mono'", letterSpacing:'.1em', marginBottom:10 }}>PAST STREAMS — {past.length}</div>
          {past.map(s => (
            <div key={s.id} style={{ display:'flex', alignItems:'center', gap:12, padding:'10px 14px', background:C.bg2, border:`1px solid ${C.border}`, borderRadius:10, marginBottom:8, opacity:0.6 }}>
              <span style={{ fontSize:14 }}>📺</span>
              <div style={{ flex:1, fontSize:12, color:C.ghost, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{s.title}</div>
              <div style={{ fontSize:10, color:C.dim }}>{s.start.toLocaleDateString()}</div>
              <Btn size="sm" variant="ghost">▶ Replay</Btn>
            </div>
          ))}
        </div>
      )}

      {streams.length === 0 && !creating && (
        <div style={{ textAlign:'center', padding:'40px 0', color:C.dim }}>
          <div style={{ fontSize:40, marginBottom:12 }}>📅</div>
          <div style={{ fontSize:14, color:C.ghost, marginBottom:8 }}>No streams scheduled yet</div>
          <div style={{ fontSize:11, color:C.dim, marginBottom:16 }}>Schedule your first stream to start building your audience</div>
          <Btn variant="gold" onClick={()=>setCreating(true)}>+ SCHEDULE YOUR FIRST STREAM</Btn>
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// SUBSCRIBERS PAGE
// ═══════════════════════════════════════════════════════════════════════════════
interface Subscriber { id:number; user:string; tier:'Fan'|'Supporter'|'Ride or Die'; since:string; monthlyCents:number; ltv:number; active:boolean; }

const TIER_MONTHLY: Record<string,number> = { 'Fan':500, 'Supporter':1000, 'Ride or Die':2000 };
const TIER_COL: Record<string,string> = { 'Fan':C.sky, 'Supporter':C.amber, 'Ride or Die':C.accent };

const DEMO_SUBS: Subscriber[] = [
  { id:1, user:'@crunchtime99',   tier:'Ride or Die', since:'Jan 2026', monthlyCents:2000, ltv:12000, active:true },
  { id:2, user:'@jaybird_live',   tier:'Supporter',   since:'Feb 2026', monthlyCents:1000, ltv:3000,  active:true },
  { id:3, user:'@queenb_x',      tier:'Fan',          since:'Mar 2026', monthlyCents:500,  ltv:500,   active:true },
  { id:4, user:'@lowkey_fan',    tier:'Fan',          since:'Mar 2026', monthlyCents:500,  ltv:1000,  active:true },
  { id:5, user:'@drip_official', tier:'Supporter',   since:'Apr 2026', monthlyCents:1000, ltv:4000,  active:true },
  { id:6, user:'@oldschool_D',   tier:'Ride or Die', since:'Dec 2025', monthlyCents:2000, ltv:16000, active:false },
  { id:7, user:'@west_coast_K',  tier:'Fan',          since:'Apr 2026', monthlyCents:500,  ltv:500,   active:true },
  { id:8, user:'@vibe_check99',  tier:'Supporter',   since:'Feb 2026', monthlyCents:1000, ltv:5000,  active:true },
];

export function SubscribersPage() {
  const token = localStorage.getItem('token');
  const [subs, setSubs] = useState<Subscriber[]>(DEMO_SUBS);
  const [filterTier, setFilterTier] = useState<string>('all');
  const [filterActive, setFilterActive] = useState(true);
  const [msgTarget, setMsgTarget] = useState<number|null>(null);
  const [msgText, setMsgText] = useState('');

  useEffect(() => {
    if (!token) return;
    fetch('/api/subscriptions', { headers: { Authorization:`Bearer ${token}` } })
      .then(r => r.json())
      .then(d => { if (d.success && Array.isArray(d.data)) setSubs(d.data); })
      .catch(() => {});
  }, [token]);

  const activeSubs = subs.filter(s => s.active);
  const mrr = activeSubs.reduce((sum,s) => sum + s.monthlyCents, 0);
  const creatorMrr = mrr - Math.floor(mrr * 0.10);
  const ltv = subs.reduce((sum,s) => sum + s.ltv, 0);

  const tierCounts = (['Fan','Supporter','Ride or Die'] as const).map(t => ({
    tier: t,
    count: activeSubs.filter(s => s.tier===t).length,
    rev: activeSubs.filter(s=>s.tier===t).reduce((a,s)=>a+s.monthlyCents,0),
  }));

  const displayed = subs.filter(s =>
    (filterTier==='all' || s.tier===filterTier) &&
    (!filterActive || s.active)
  );

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
        <div>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>👥 SUBSCRIBERS</div>
          <div style={{ fontSize:12, color:C.dim }}>Fan · Supporter · Ride or Die — 90% creator split</div>
        </div>
        <div style={{ background:C.goldSoft, border:`1px solid ${C.gold}44`, borderRadius:12, padding:'10px 20px', textAlign:'center' }}>
          <div style={{ fontFamily:"'Orbitron'", fontSize:20, color:C.gold, fontWeight:700 }}>${(creatorMrr/100).toFixed(0)}/mo</div>
          <div style={{ fontSize:9, color:C.goldDim, marginTop:2 }}>YOUR MRR (after 10% fee)</div>
        </div>
      </div>

      {/* KPI strip */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:10 }}>
        {[['ACTIVE SUBS',String(activeSubs.length),C.emerald],['GROSS MRR',`$${(mrr/100).toFixed(0)}`,C.gold],['LTV TOTAL',`$${(ltv/100).toFixed(0)}`,C.violet],['CHURNED',String(subs.filter(s=>!s.active).length),C.crimson]].map(([l,v,c]) => (
          <Card key={String(l)} style={{ padding:14 }}>
            <div style={{ fontFamily:"'Orbitron'", fontSize:20, fontWeight:700, color:c as string }}>{v}</div>
            <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", letterSpacing:'.08em', marginTop:3 }}>{l}</div>
          </Card>
        ))}
      </div>

      {/* Tier breakdown */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:12 }}>
        {tierCounts.map(({ tier, count, rev }) => (
          <div key={tier} style={{ background:C.bg2, border:`1px solid ${TIER_COL[tier]}44`, borderRadius:12, padding:16, textAlign:'center' }}>
            <div style={{ fontFamily:"'Bebas Neue'", fontSize:18, color:TIER_COL[tier], letterSpacing:.5 }}>{tier}</div>
            <div style={{ fontFamily:"'Orbitron'", fontSize:22, color:C.snow, fontWeight:700, margin:'6px 0' }}>{count}</div>
            <div style={{ fontSize:10, color:C.dim }}>subscribers</div>
            <div style={{ marginTop:8, fontSize:11, color:TIER_COL[tier], fontWeight:600 }}>${(rev/100).toFixed(0)}/mo</div>
          </div>
        ))}
      </div>

      {/* Subscriber Milestones */}
      {(() => {
        const MILESTONES = [
          { count:10,    icon:'🌱', label:'Seedling',   desc:'First 10 fans'    },
          { count:50,    icon:'🌿', label:'Growing',    desc:'50 community'      },
          { count:100,   icon:'💫', label:'Influencer', desc:'100 subscribers'  },
          { count:500,   icon:'🏆', label:'Creator',    desc:'500 strong'        },
          { count:1000,  icon:'💎', label:'Elite',      desc:'1K milestone'     },
          { count:5000,  icon:'👑', label:'Royalty',    desc:'5K fans'           },
          { count:10000, icon:'🌟', label:'Icon',       desc:'10K legend'        },
        ];
        const total = activeSubs.length;
        const nextMilestone = MILESTONES.find(m => m.count > total);
        return (
          <Card>
            <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:14 }}>
              <Lbl>SUBSCRIBER MILESTONES</Lbl>
              {nextMilestone && <span style={{ fontSize:9, color:C.amber, fontFamily:"'IBM Plex Mono'" }}>Next: {nextMilestone.label} @ {nextMilestone.count} · {nextMilestone.count - total} to go</span>}
            </div>
            <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
              {MILESTONES.map(m => {
                const unlocked = total >= m.count;
                return (
                  <div key={m.count} title={m.desc} style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:4, padding:'10px 12px', background:unlocked?`${C.gold}14`:C.bg3, border:`1px solid ${unlocked?C.gold+'44':C.border}`, borderRadius:10, minWidth:68, flex:'0 0 auto', opacity:unlocked?1:0.5, transition:'all .2s' }}>
                    <span style={{ fontSize:22, filter:unlocked?'none':'grayscale(1)' }}>{m.icon}</span>
                    <div style={{ fontSize:9, fontWeight:700, color:unlocked?C.gold:C.dim, fontFamily:"'IBM Plex Mono'", textAlign:'center' }}>{m.label}</div>
                    <div style={{ fontSize:8, color:C.dim, textAlign:'center' }}>{m.count >= 1000 ? `${m.count/1000}K` : m.count}</div>
                    {unlocked && <div style={{ width:8, height:8, borderRadius:99, background:C.emerald }} />}
                  </div>
                );
              })}
            </div>
            {nextMilestone && (
              <div style={{ marginTop:12 }}>
                <div style={{ display:'flex', justifyContent:'space-between', marginBottom:4 }}>
                  <span style={{ fontSize:9, color:C.dim }}>Progress to {nextMilestone.label}</span>
                  <span style={{ fontSize:9, color:C.amber, fontFamily:"'IBM Plex Mono'" }}>{total} / {nextMilestone.count}</span>
                </div>
                <div style={{ background:C.bg3, borderRadius:4, height:7, overflow:'hidden' }}>
                  <div style={{ width:`${Math.min(100, (total / nextMilestone.count) * 100).toFixed(1)}%`, height:'100%', background:`linear-gradient(90deg, ${C.gold}, ${C.amber})`, borderRadius:4, transition:'width .6s ease' }} />
                </div>
              </div>
            )}
          </Card>
        );
      })()}

      {/* Filters */}
      <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
        <div style={{ display:'flex', gap:4 }}>
          {(['all','Fan','Supporter','Ride or Die']).map(t => (
            <button key={t} onClick={()=>setFilterTier(t)} style={{ background:filterTier===t?`${t==='all'?C.gold:TIER_COL[t]}22`:C.bg3, border:`1px solid ${filterTier===t?(t==='all'?C.gold:TIER_COL[t]):C.border}`, borderRadius:7, padding:'5px 11px', fontSize:11, color:filterTier===t?(t==='all'?C.gold:TIER_COL[t]):C.ghost, cursor:'pointer' }}>{t==='all'?'All':t}</button>
          ))}
        </div>
        <button onClick={()=>setFilterActive(a=>!a)} style={{ background:!filterActive?`${C.crimson}22`:C.bg3, border:`1px solid ${!filterActive?C.crimson:C.border}`, borderRadius:7, padding:'5px 11px', fontSize:11, color:!filterActive?C.crimson:C.ghost, cursor:'pointer' }}>{filterActive?'Active only':'Show churned'}</button>
      </div>

      {/* Subscriber table */}
      <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
        {displayed.map(s => (
          <div key={s.id} style={{ background:C.bg2, border:`1px solid ${s.active?C.border:C.bg3}`, borderRadius:11, padding:'12px 16px', opacity:s.active?1:0.5 }}>
            <div style={{ display:'flex', alignItems:'center', gap:12 }}>
              <div style={{ width:36, height:36, borderRadius:11, background:`${TIER_COL[s.tier]}22`, border:`2px solid ${TIER_COL[s.tier]}44`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, fontWeight:700, color:TIER_COL[s.tier], flexShrink:0 }}>{s.user[1].toUpperCase()}</div>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                  <span style={{ fontSize:13, fontWeight:600, color:C.snow }}>{s.user}</span>
                  <span style={{ background:`${TIER_COL[s.tier]}22`, color:TIER_COL[s.tier], borderRadius:5, padding:'1px 7px', fontSize:9, fontWeight:700 }}>{s.tier.toUpperCase()}</span>
                  {!s.active && <span style={{ background:`${C.crimson}22`, color:C.crimson, borderRadius:5, padding:'1px 6px', fontSize:9, fontWeight:700 }}>CHURNED</span>}
                </div>
                <div style={{ fontSize:10, color:C.dim, marginTop:2 }}>since {s.since} · LTV ${(s.ltv/100).toFixed(0)}</div>
              </div>
              <div style={{ textAlign:'right', flexShrink:0 }}>
                <div style={{ fontFamily:"'Orbitron'", fontSize:13, color:C.gold, fontWeight:700 }}>${(s.monthlyCents/100).toFixed(0)}/mo</div>
                <div style={{ fontSize:9, color:C.dim }}>creator: ${((s.monthlyCents - Math.floor(s.monthlyCents * 0.10))/100).toFixed(0)}</div>
              </div>
              <div style={{ display:'flex', gap:6, flexShrink:0 }}>
                <button onClick={()=>setMsgTarget(msgTarget===s.id?null:s.id)} style={{ background:`${C.violet}22`, border:`1px solid ${C.violet}44`, color:C.violet, borderRadius:7, padding:'0 10px', fontSize:12, cursor:'pointer', minHeight:36 }}>💬</button>
                {s.active && <button onClick={()=>setSubs(ss=>ss.map(x=>x.id===s.id?{...x,active:false}:x))} style={{ background:`${C.crimson}11`, border:`1px solid ${C.crimson}22`, color:C.dim, borderRadius:7, padding:'0 8px', fontSize:12, cursor:'pointer', minHeight:36 }}>✕</button>}
              </div>
            </div>
            {msgTarget===s.id && (
              <div style={{ marginTop:10, display:'flex', gap:8 }}>
                <input value={msgText} onChange={e=>setMsgText(e.target.value)} placeholder={`Message ${s.user}…`} style={{ flex:1, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:7, padding:'7px 12px', color:C.snow, fontSize:12, outline:'none' }} />
                <Btn size="sm" variant="violet" onClick={()=>{ setMsgTarget(null); setMsgText(''); }}>Send</Btn>
              </div>
            )}
          </div>
        ))}
        {displayed.length === 0 && (
          <div style={{ textAlign:'center', padding:'30px 0', color:C.dim, fontSize:12 }}>No subscribers match the current filter.</div>
        )}
      </div>

      {/* Tier pricing reference */}
      <div style={{ background:C.bg2, border:`1px solid ${C.border}`, borderRadius:12, padding:14 }}>
        <div style={{ fontSize:10, color:C.dim, fontFamily:"'IBM Plex Mono'", letterSpacing:'.1em', marginBottom:10 }}>VIEWER SUBSCRIPTION TIERS</div>
        <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:8 }}>
          {(['Fan','Supporter','Ride or Die'] as const).map(t => (
            <div key={t} style={{ background:C.bg3, border:`1px solid ${TIER_COL[t]}33`, borderRadius:9, padding:'10px 12px', textAlign:'center' }}>
              <div style={{ fontSize:12, fontWeight:700, color:TIER_COL[t] }}>{t}</div>
              <div style={{ fontFamily:"'Orbitron'", fontSize:16, color:C.snow, margin:'4px 0' }}>${(TIER_MONTHLY[t]/100).toFixed(0)}/mo</div>
              <div style={{ fontSize:9, color:C.dim }}>You earn ${((TIER_MONTHLY[t] - Math.floor(TIER_MONTHLY[t]*0.10))/100).toFixed(0)}/sub</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// AUDIO ROOM PAGE  (Clubhouse-style drop-in audio)
// ═══════════════════════════════════════════════════════════════════════════════
interface RoomSpeaker {
  id: number;
  name: string;
  role: 'HOST' | 'CO-HOST' | 'SPEAKER';
  muted: boolean;
  speaking: boolean;
  level: number;
  color: string;
}

interface RoomListener {
  id: number;
  name: string;
  raised: boolean;
}

const ROOM_COLORS = [C.gold, C.sky, C.violet, C.emerald, C.rose, C.amber, C.cyan];


export function AudioRoomPage() {
  const app = useApp();
  const [roomActive, setRoomActive] = useState(false);
  const [roomTitle, setRoomTitle] = useState(() => {
    try { return localStorage.getItem('sw-audioroom-title') || ''; } catch { return ''; }
  });
  const [roomTopic, setRoomTopic] = useState(() => {
    try { return localStorage.getItem('sw-audioroom-topic') || ''; } catch { return ''; }
  });
  const [myRole, setMyRole] = useState<'HOST'|'SPEAKER'|'LISTENER'>('HOST');
  const [muted, setMuted] = useState(false);
  const [speakers, setSpeakers] = useState<RoomSpeaker[]>([]);
  const [listeners, setListeners] = useState<RoomListener[]>([]);
  const [reactions, setReactions] = useState<{ id:number; emoji:string; x:number }[]>([]);
  const [raised, setRaised] = useState(false);
  const [selectedSpeaker, setSelectedSpeaker] = useState<number|null>(null);
  const [listenerCount] = useState(0);
  const [roomId] = useState(() => `room_${Date.now()}`);

  useEffect(() => { try { localStorage.setItem('sw-audioroom-title', roomTitle); } catch {} }, [roomTitle]);
  useEffect(() => { try { localStorage.setItem('sw-audioroom-topic', roomTopic); } catch {} }, [roomTopic]);

  useEffect(() => {
    if (!roomActive) return;
    const iv = setInterval(() => {
      setSpeakers(ss => ss.map(s => ({
        ...s,
        speaking: !s.muted && (s.role==='HOST' ? Math.random()>0.35 : Math.random()>0.65),
        level: !s.muted ? Math.random() * 0.9 + 0.1 : 0,
      })));
    }, 700);
    return () => clearInterval(iv);
  }, [roomActive]);

  useEffect(() => {
    if (!roomActive) return;
    const socket = socketService.connect();
    socket.emit('room:join', `audioroom:${roomId}`);
    const onReact = (data: { emoji?: string }) => {
      if (!data.emoji) return;
      const id = Date.now();
      const x = 10 + Math.random() * 80;
      setReactions(rs => [...rs, { id, emoji: data.emoji!, x }]);
      setTimeout(() => setReactions(rs => rs.filter(r => r.id !== id)), 2600);
    };
    socketService.on('audio:react', onReact);
    return () => { socketService.off('audio:react', onReact); };
  }, [roomActive, roomId]);

  const startRoom = () => {
    if (!roomTitle.trim()) return;
    const hostName = app?.username || 'Host';
    setSpeakers([{ id: Date.now(), name: hostName, role: 'HOST', muted: false, speaking: false, level: 0, color: C.gold }]);
    setListeners([]);
    setRoomActive(true);
    setMyRole('HOST');
    setMuted(false);
  };

  const promoteSpeaker = (l: RoomListener) => {
    setSpeakers(ss => [...ss, { id:l.id, name:l.name, role:'SPEAKER', muted:false, speaking:false, level:0, color:ROOM_COLORS[(l.id) % ROOM_COLORS.length] }]);
    setListeners(ls => ls.filter(x => x.id !== l.id));
    socketService.connect().emit('audio:promote', { roomId, name: l.name });
  };

  const removeSpeaker = (id: number) => {
    const s = speakers.find(x => x.id===id);
    if (!s || s.role==='HOST') return;
    setSpeakers(ss => ss.filter(x => x.id!==id));
    setListeners(ls => [...ls, { id, name:s.name, raised:false }]);
    setSelectedSpeaker(null);
  };

  const muteToggle = (id: number) => {
    setSpeakers(ss => ss.map(s => s.id===id ? {...s, muted:!s.muted} : s));
    setSelectedSpeaker(null);
    socketService.connect().emit('audio:mute', { roomId, speakerId: id });
  };

  const sendReaction = (emoji: string) => {
    const id = Date.now();
    const x = 10 + Math.random() * 80;
    setReactions(rs => [...rs, { id, emoji, x }]);
    setTimeout(() => setReactions(rs => rs.filter(r => r.id!==id)), 2600);
    socketService.connect().emit('audio:react', { roomId, emoji });
  };

  const endRoom = () => {
    socketService.connect().emit('audio:end', { roomId });
    setRoomActive(false);
    setSpeakers([]);
    setListeners([]);
    setReactions([]);
    setRaised(false);
    setSelectedSpeaker(null);
  };

  if (!roomActive) {
    return (
      <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease', maxWidth:560, margin:'0 auto' }}>
        <div style={{ textAlign:'center', padding:'30px 0' }}>
          <div style={{ fontSize:60, marginBottom:12, animation:'float 3s ease infinite' }}>🎙</div>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:30, letterSpacing:'.1em', color:C.gold, marginBottom:6 }}>AUDIO ROOM</div>
          <div style={{ fontSize:13, color:C.ghost, lineHeight:1.6 }}>Drop-in audio for your community. Host, co-host, or listen. Raise your hand to speak.</div>
        </div>
        <Card>
          <Lbl>ROOM TOPIC</Lbl>
          <input value={roomTitle} onChange={e=>setRoomTitle(e.target.value)} placeholder="What's this room about?" style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'10px 14px', color:C.snow, fontSize:14, width:'100%', outline:'none', marginBottom:10 }} />
          <input value={roomTopic} onChange={e=>setRoomTopic(e.target.value)} placeholder="Tags or description (optional)" style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 14px', color:C.snow, fontSize:12, width:'100%', outline:'none', marginBottom:14 }} />
          <Btn variant="gold" full disabled={!roomTitle.trim()} onClick={startRoom}>🎙 START AUDIO ROOM</Btn>
        </Card>
        <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:10 }}>
          {[['No Video','📵','Audio-only experience'],['Drop-in','🚪','Join and leave freely'],['Raise Hand','🤚','Listeners request to speak']].map(([t,ic,d]) => (
            <div key={String(t)} style={{ background:C.bg2, border:`1px solid ${C.border}`, borderRadius:12, padding:14, textAlign:'center' }}>
              <div style={{ fontSize:24, marginBottom:6 }}>{ic}</div>
              <div style={{ fontSize:11, fontWeight:700, color:C.snow, marginBottom:3 }}>{t}</div>
              <div style={{ fontSize:10, color:C.dim, lineHeight:1.4 }}>{d}</div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const raisedListeners = listeners.filter(l => l.raised);

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:16, animation:'fadeUp .35s ease', position:'relative' }}>

      {/* Floating reactions */}
      <div style={{ position:'fixed', bottom:120, left:0, right:0, pointerEvents:'none', zIndex:100 }}>
        {reactions.map(r => (
          <span key={r.id} style={{ position:'absolute', bottom:0, left:`${r.x}%`, fontSize:28, animation:'floatUp 2.6s ease-out forwards' }}>
            {r.emoji}
          </span>
        ))}
      </div>

      {/* Room header */}
      <div style={{ background:C.bg2, border:`1px solid ${C.border}`, borderRadius:12, padding:'12px 16px', display:'flex', alignItems:'center', gap:12 }}>
        <LiveDot color={C.crimson} size={8} />
        <div style={{ flex:1 }}>
          <div style={{ fontSize:14, fontWeight:700, color:C.snow }}>{roomTitle}</div>
          {roomTopic && <div style={{ fontSize:11, color:C.dim, marginTop:1 }}>{roomTopic}</div>}
        </div>
        <Badge color={C.emerald}>👥 {listenerCount + speakers.length + listeners.length}</Badge>
        <Btn size="sm" variant={myRole==='HOST'?'burgundy':'ghost'} onClick={endRoom}>{myRole==='HOST'?'END ROOM':'LEAVE'}</Btn>
      </div>

      {/* Stage */}
      <div>
        <div style={{ fontSize:10, color:C.dim, fontFamily:"'IBM Plex Mono'", letterSpacing:'.1em', marginBottom:12 }}>ON STAGE — {speakers.length}</div>
        <div style={{ display:'flex', flexWrap:'wrap', gap:14 }}>
          {speakers.map(s => {
            const sel = selectedSpeaker===s.id;
            const barHeights = Array.from({length:6},(_,i) => s.speaking ? 2 + Math.abs(Math.sin(s.level * 10 + i * 1.3)) * 12 : 2);
            return (
              <div key={s.id} onClick={() => myRole==='HOST' && s.role!=='HOST' && setSelectedSpeaker(sel?null:s.id)} style={{ position:'relative', display:'flex', flexDirection:'column', alignItems:'center', gap:6, padding:'18px 14px', background:sel?`${s.color}18`:C.bg2, border:`1px solid ${sel?s.color:C.border}`, borderRadius:16, minWidth:96, cursor:myRole==='HOST'&&s.role!=='HOST'?'pointer':'default', transition:'all .2s' }}>
                {/* Avatar */}
                <div style={{ width:72, height:72, borderRadius:'50%', background:`${s.color}22`, border:`3px solid ${s.speaking?C.emerald:s.muted?C.crimson:s.color}44`, display:'flex', alignItems:'center', justifyContent:'center', animation:s.speaking?'speakRing 1.4s ease infinite':undefined, transition:'border-color .3s', position:'relative' }}>
                  <span style={{ fontSize:24, fontWeight:800, color:s.color }}>{(s.name[0]==='@'?s.name[1]:s.name[0]).toUpperCase()}</span>
                  {s.muted && <div style={{ position:'absolute', bottom:-2, right:-2, width:22, height:22, borderRadius:'50%', background:C.crimson, border:`2px solid ${C.bg2}`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:10 }}>🔇</div>}
                  {s.role==='HOST' && <div style={{ position:'absolute', top:-5, left:'50%', transform:'translateX(-50%)', background:C.gold, color:C.bg0, fontSize:7, fontWeight:900, padding:'1px 6px', borderRadius:4, letterSpacing:'.08em', whiteSpace:'nowrap' }}>HOST</div>}
                </div>
                {/* Waveform */}
                <div style={{ display:'flex', gap:2, alignItems:'flex-end', height:16 }}>
                  {barHeights.map((h,i) => (
                    <div key={i} style={{ width:3, height:h, background:s.speaking?C.emerald:`${s.color}33`, borderRadius:1, transition:'height .12s' }} />
                  ))}
                </div>
                <div style={{ fontSize:11, fontWeight:700, color:C.snow, maxWidth:84, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', textAlign:'center' }}>{s.name}</div>
                <span style={{ background:s.role==='HOST'?`${C.gold}22`:s.role==='CO-HOST'?`${C.violet}22`:`${C.ghost}18`, color:s.role==='HOST'?C.gold:s.role==='CO-HOST'?C.violet:C.ghost, borderRadius:5, padding:'2px 7px', fontSize:8, fontWeight:700 }}>{s.role}</span>
                {/* Host context menu */}
                {sel && (
                  <div style={{ position:'absolute', top:'calc(100% + 6px)', left:'50%', transform:'translateX(-50%)', zIndex:60, background:C.bg1, border:`1px solid ${C.borderHi}`, borderRadius:11, padding:8, display:'flex', flexDirection:'column', gap:5, minWidth:130, boxShadow:'0 8px 32px rgba(0,0,0,.5)' }} onClick={e=>e.stopPropagation()}>
                    <button onClick={()=>muteToggle(s.id)} style={{ background:C.bg3, border:`1px solid ${C.border}`, color:C.ghost, borderRadius:7, padding:'7px 12px', fontSize:11, cursor:'pointer', textAlign:'left' }}>{s.muted?'🎙 Unmute':'🔇 Mute'}</button>
                    <button onClick={()=>removeSpeaker(s.id)} style={{ background:`${C.crimson}18`, border:`1px solid ${C.crimson}33`, color:C.crimson, borderRadius:7, padding:'7px 12px', fontSize:11, cursor:'pointer', textAlign:'left' }}>Remove from Stage</button>
                  </div>
                )}
              </div>
            );
          })}
          {/* Empty slots */}
          {speakers.length < 6 && Array.from({length: Math.min(2, 6-speakers.length)}).map((_,i) => (
            <div key={`empty-${i}`} style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:6, padding:'18px 14px', border:`1px dashed ${C.border}`, borderRadius:16, minWidth:96, opacity:0.35 }}>
              <div style={{ width:72, height:72, borderRadius:'50%', background:C.bg3, display:'flex', alignItems:'center', justifyContent:'center', fontSize:22, color:C.muted }}>+</div>
              <div style={{ fontSize:10, color:C.dim }}>Empty</div>
            </div>
          ))}
        </div>
      </div>

      {/* Raised hands */}
      {myRole==='HOST' && raisedListeners.length > 0 && (
        <div style={{ background:`${C.amber}0A`, border:`1px solid ${C.amber}33`, borderRadius:12, padding:14 }}>
          <div style={{ fontSize:10, color:C.amber, fontFamily:"'IBM Plex Mono'", letterSpacing:'.1em', marginBottom:10 }}>🤚 RAISED HANDS — {raisedListeners.length}</div>
          <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
            {raisedListeners.map(l => (
              <div key={l.id} style={{ display:'flex', alignItems:'center', gap:10 }}>
                <div style={{ width:30, height:30, borderRadius:'50%', background:`${C.amber}22`, border:`1px solid ${C.amber}44`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:12, color:C.amber, fontWeight:700, flexShrink:0 }}>{(l.name[1]||'?').toUpperCase()}</div>
                <span style={{ flex:1, fontSize:12, color:C.snow }}>{l.name}</span>
                <Btn size="sm" variant="gold" onClick={()=>promoteSpeaker(l)}>Bring On Stage</Btn>
                <button onClick={()=>setListeners(ls=>ls.map(x=>x.id===l.id?{...x,raised:false}:x))} style={{ background:'transparent', border:'none', color:C.dim, cursor:'pointer', fontSize:16, padding:'0 4px' }}>✕</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Listeners */}
      <div>
        <div style={{ fontSize:10, color:C.dim, fontFamily:"'IBM Plex Mono'", letterSpacing:'.1em', marginBottom:10 }}>LISTENING — {listenerCount + listeners.length}</div>
        <div style={{ display:'flex', flexWrap:'wrap', gap:7 }}>
          {listeners.slice(0, 20).map(l => (
            <div key={l.id} title={l.name} style={{ position:'relative', width:36, height:36, borderRadius:'50%', background:`${C.ghost}18`, border:`1px solid ${l.raised?C.amber:C.border}`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:12, color:C.ghost, cursor:'default' }}>
              {(l.name[1]||'?').toUpperCase()}
              {l.raised && <div style={{ position:'absolute', top:-4, right:-4, fontSize:11 }}>🤚</div>}
            </div>
          ))}
          {listenerCount > 0 && <div style={{ width:36, height:36, borderRadius:'50%', background:C.bg3, border:`1px solid ${C.border}`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:10, color:C.dim }}>+{listenerCount}</div>}
        </div>
      </div>

      {/* Controls bar */}
      <div style={{ position:'sticky', bottom:0, background:`${C.bg0}F0`, backdropFilter:'blur(10px)', borderTop:`1px solid ${C.border}`, margin:'0 -24px', padding:'12px 24px', display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
        {myRole !== 'LISTENER' ? (
          <Btn variant={muted?'crimson':'emerald'} onClick={()=>{ setMuted(m=>!m); muteToggle(1); }}>
            {muted?'🔇 MUTED':'🎙 LIVE'}
          </Btn>
        ) : (
          <Btn variant={raised?'amber':'ghost'} onClick={()=>{setRaised(r=>!r); sendReaction('🤚');}}>
            {raised?'🤚 HAND RAISED':'🤚 ASK TO SPEAK'}
          </Btn>
        )}
        <div style={{ display:'flex', gap:5 }}>
          {['❤','🔥','😂','👏','⚡','💯'].map(e => (
            <button key={e} onClick={()=>sendReaction(e)} style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'0 8px', fontSize:16, cursor:'pointer', minHeight:40, minWidth:40 }}>{e}</button>
          ))}
        </div>
        <div style={{ flex:1 }} />
        {myRole==='HOST' && (
          <Btn size="sm" variant="ghost" onClick={()=>{ const n = `New Speaker ${speakers.length+1}`; setSpeakers(ss=>[...ss,{id:Date.now(),name:n,role:'SPEAKER',muted:false,speaking:false,level:0,color:ROOM_COLORS[ss.length%ROOM_COLORS.length]}]); }}>+ Invite</Btn>
        )}
        <Btn size="sm" variant={myRole==='HOST'?'burgundy':'ghost'} onClick={endRoom}>{myRole==='HOST'?'🔴 END':'← LEAVE'}</Btn>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// CLIPS PAGE
// ═══════════════════════════════════════════════════════════════════════════════

function MockWaveform({ seed }: { seed: string }) {
  let h = 5381;
  for (let j = 0; j < seed.length; j++) h = ((h << 5) + h) ^ seed.charCodeAt(j);
  const bars = Array.from({ length: 32 }, () => {
    h = ((h * 1664525) + 1013904223) | 0;
    return 18 + Math.abs(h % 64);
  });
  return (
    <div style={{ display:'flex', gap:1.5, alignItems:'flex-end', height:52 }}>
      {bars.map((bh, i) => (
        <div key={i} style={{ flex:1, height:`${bh}%`, background:`linear-gradient(to top, ${C.gold}, ${C.amber}66)`, borderRadius:1 }} />
      ))}
    </div>
  );
}

interface Clip {
  id: string; title: string; streamTitle: string; streamDate: string;
  durationSecs: number; inPct: number; outPct: number; published: boolean; pinned: boolean;
}

const DEMO_CLIPS: Clip[] = [
  { id:'cl1', title:'🔥 Hype peak at the domino throw', streamTitle:'Washington Classic 2026', streamDate:'Dec 10', durationSecs:45, inPct:12, outPct:88, published:false, pinned:false },
  { id:'cl2', title:'💡 Strategy breakdown moment', streamTitle:'Members Q&A — Dec 8', streamDate:'Dec 8', durationSecs:92, inPct:5, outPct:72, published:true, pinned:false },
  { id:'cl3', title:'😂 Crowd loses it on that play', streamTitle:'Washington Classic 2026', streamDate:'Dec 10', durationSecs:28, inPct:0, outPct:100, published:false, pinned:false },
  { id:'cl4', title:'⚡ Plot twist — final round reveal', streamTitle:'Washington Classic 2026', streamDate:'Dec 10', durationSecs:65, inPct:20, outPct:95, published:false, pinned:false },
];

export function ClipsPage() {
  const token = localStorage.getItem('token');
  const [clips, setClips] = useState<Clip[]>(DEMO_CLIPS);
  const [filter, setFilter] = useState<'all'|'drafts'|'published'>('all');
  const [editing, setEditing] = useState<string|null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [autoHighlightsOpen, setAutoHighlightsOpen] = useState(false);
  const [reelIds, setReelIds] = useState<string[]>([]);
  const [showReelBuilder, setShowReelBuilder] = useState(false);
  const [reelName, setReelName] = useState('');
  const [reelSaved, setReelSaved] = useState(false);

  useEffect(() => {
    if (!token) return;
    fetch('/api/clips', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        if (d.success && Array.isArray(d.data)) {
          setClips(d.data.map((c: { id: number; title: string; stream_title: string; stream_date: string; duration_secs: number; in_pct: number; out_pct: number; published: boolean; pinned?: boolean }) => ({
            id: String(c.id), title: c.title, streamTitle: c.stream_title,
            streamDate: new Date(c.stream_date).toLocaleDateString(),
            durationSecs: c.duration_secs, inPct: c.in_pct, outPct: c.out_pct, published: c.published, pinned: c.pinned ?? false,
          })));
        }
      })
      .catch(() => {});
  }, [token]);

  const updateClip = (id: string, patch: Partial<Clip>) => {
    setClips(cs => cs.map(c => c.id === id ? { ...c, ...patch } : c));
    if (!token) return;
    const { inPct, outPct, published, title } = patch;
    fetch(`/api/clips/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type':'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ inPct, outPct, published, title }),
    }).catch(() => {});
  };
  const fmtS = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const displayed = clips
    .filter(c => filter === 'all' || (filter === 'published' ? c.published : !c.published))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:10 }}>
        <div>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>✂ CLIPS</div>
          <div style={{ fontSize:12, color:C.dim }}>Highlight moments from your streams — trim, publish, share</div>
        </div>
        <div style={{ display:'flex', gap:6, flexWrap:'wrap', alignItems:'center' }}>
          {(['all','drafts','published'] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)} style={{ background:filter===f?`${C.violet}22`:C.bg3, border:`1px solid ${filter===f?C.violet:C.border}`, borderRadius:7, padding:'5px 12px', fontSize:11, color:filter===f?C.violet:C.ghost, cursor:'pointer', textTransform:'capitalize' }}>{f}</button>
          ))}
          <button onClick={() => setAutoHighlightsOpen(p => !p)} style={{ background:autoHighlightsOpen?`${C.violet}22`:'transparent', border:`1px solid ${autoHighlightsOpen?C.violet:C.border}`, color:autoHighlightsOpen?C.violet:C.ghost, borderRadius:8, padding:'5px 14px', fontSize:11, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:6 }}>
            🎙 Auto-highlights
          </button>
        </div>
      </div>

      {autoHighlightsOpen && (
        <div style={{ background:`${C.violet}08`, border:`1px solid ${C.violet}22`, borderRadius:12, padding:14 }}>
          <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:12 }}>
            <div style={{ fontFamily:"'Bebas Neue'", fontSize:16, letterSpacing:'.06em', color:C.violet }}>🎙 SPEECH-TO-TEXT HIGHLIGHTS</div>
            <div style={{ background:`${C.amber}18`, border:`1px solid ${C.amber}33`, borderRadius:6, padding:'2px 8px', fontSize:9, color:C.amber, fontFamily:"'IBM Plex Mono'", fontWeight:700 }}>BETA</div>
          </div>
          <div style={{ background:`${C.amber}0A`, border:`1px solid ${C.amber}22`, borderRadius:8, padding:'10px 14px', marginBottom:12, fontSize:11, color:C.amber }}>
            Connect a speech-to-text provider (Whisper / AssemblyAI) in Settings → Integrations to auto-detect key moments.
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
            {[
              { ts:'02:14', text:'crowd erupts after the final domino throw', score:94 },
              { ts:'07:51', text:'host calls out the surprise rule change', score:88 },
              { ts:'12:03', text:'big reaction when prize money announced', score:91 },
            ].map(h => (
              <div key={h.ts} style={{ background:C.bg2, border:`1px solid ${C.border}`, borderRadius:8, padding:'10px 12px', display:'flex', alignItems:'center', gap:12 }}>
                <div style={{ fontFamily:"'IBM Plex Mono'", fontSize:10, color:C.sky, flexShrink:0 }}>{h.ts}</div>
                <div style={{ flex:1, fontSize:11, color:C.ghost, fontStyle:'italic' }}>"{h.text}"</div>
                <div style={{ fontSize:9, color:h.score>90?C.emerald:C.amber, fontFamily:"'IBM Plex Mono'", fontWeight:700, flexShrink:0 }}>{h.score}%</div>
                <button className="sw-inline" onClick={() => { setClips(cs => [...cs, { id:'ah_'+Date.now(), title:`✨ ${h.text.slice(0,40)}`, streamTitle:'Auto-detected', streamDate:'Today', durationSecs:15, inPct:0, outPct:100, published:false, pinned:false }]); }} style={{ background:C.gold, color:'#000', border:'none', borderRadius:7, padding:'5px 10px', fontSize:10, fontWeight:800, cursor:'pointer', flexShrink:0 }}>
                  + Clip
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {previewId && (() => {
        const clip = clips.find(c => c.id === previewId);
        if (!clip) return null;
        const trimDur = Math.round(clip.durationSecs * (clip.outPct - clip.inPct) / 100);
        return (
          <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.85)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center' }} onClick={() => { setPreviewId(null); setPreviewPlaying(false); }}>
            <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:12 }} onClick={e => e.stopPropagation()}>
              <div style={{ display:'flex', alignItems:'center', gap:10, alignSelf:'flex-start' }}>
                <div style={{ fontFamily:"'Bebas Neue'", fontSize:18, color:C.gold, letterSpacing:'.06em' }}>📱 REEL PREVIEW · 9:16</div>
                <div style={{ fontSize:10, color:C.dim, fontFamily:"'IBM Plex Mono'" }}>{Math.floor(trimDur/60)}:{String(trimDur%60).padStart(2,'0')}</div>
              </div>
              <div style={{ width:220, aspectRatio:'9/16', background:`linear-gradient(180deg,${C.bg2},${C.bg3})`, border:`2px solid ${C.gold}44`, borderRadius:16, overflow:'hidden', position:'relative', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'space-between', padding:'20px 12px' }}>
                <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center' }}>
                  <div style={{ fontSize:60, opacity:0.15 }}>🎬</div>
                </div>
                <div style={{ background:'rgba(0,0,0,0.6)', borderRadius:8, padding:'6px 10px', textAlign:'center', zIndex:1 }}>
                  <div style={{ fontSize:11, fontWeight:700, color:C.snow }}>{clip.title}</div>
                  <div style={{ fontSize:9, color:C.dim }}>{clip.streamTitle}</div>
                </div>
                <div style={{ width:'100%', zIndex:1 }}>
                  <div style={{ background:'rgba(0,0,0,0.5)', borderRadius:6, height:3, marginBottom:10, position:'relative' }}>
                    <div style={{ position:'absolute', left:0, top:0, height:'100%', width:previewPlaying?'60%':'0%', background:C.gold, borderRadius:6, transition:previewPlaying?'width 10s linear':'none' }} />
                  </div>
                  <div style={{ display:'flex', justifyContent:'center', gap:12 }}>
                    <button className="sw-inline" onClick={() => setPreviewPlaying(p => !p)} style={{ background:C.gold, color:'#000', border:'none', borderRadius:99, width:40, height:40, fontSize:16, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' }}>
                      {previewPlaying ? '⏸' : '▶'}
                    </button>
                    <button className="sw-inline" onClick={() => { navigator.clipboard.writeText(`https://seewhylive.online/clip/${clip.id}`); }} style={{ background:'transparent', border:`1px solid ${C.border}`, color:C.ghost, borderRadius:99, width:40, height:40, fontSize:14, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' }}>📤</button>
                  </div>
                </div>
              </div>
              <div style={{ display:'flex', gap:8 }}>
                <button onClick={() => { updateClip(previewId, { published: true }); setPreviewId(null); }} style={{ background:C.emerald, color:'#000', border:'none', borderRadius:9, padding:'9px 20px', fontSize:12, fontWeight:800, cursor:'pointer' }}>▶ Post to Reels</button>
                <button onClick={() => { setPreviewId(null); setPreviewPlaying(false); }} style={{ background:'transparent', border:`1px solid ${C.border}`, color:C.ghost, borderRadius:9, padding:'9px 20px', fontSize:12, cursor:'pointer' }}>Close</button>
              </div>
            </div>
          </div>
        );
      })()}

      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(280px,1fr))', gap:14 }}>
        {displayed.map(clip => {
          const isEditing = editing === clip.id;
          const trimDur = Math.round(clip.durationSecs * (clip.outPct - clip.inPct) / 100);
          return (
            <div key={clip.id} style={{ background:C.bg2, border:`1px solid ${clip.published ? C.emerald+'44' : C.border}`, borderRadius:14, overflow:'hidden' }}>
              <div style={{ background:C.bg3, padding:'10px 12px 4px', position:'relative' }}>
                <MockWaveform seed={clip.id} />
                <div style={{ position:'absolute', top:10, bottom:4, left:`calc(12px + ${(clip.inPct * 0.76).toFixed(1)}%)`, right:`calc(12px + ${((100 - clip.outPct) * 0.76).toFixed(1)}%)`, background:`${C.gold}18`, borderLeft:`2px solid ${C.gold}`, borderRight:`2px solid ${C.gold}`, pointerEvents:'none' }} />
                {clip.published && <div style={{ position:'absolute', top:6, right:8, background:`${C.emerald}EE`, color:C.bg0, borderRadius:5, padding:'2px 7px', fontSize:9, fontWeight:800 }}>✓ PUBLISHED</div>}
              </div>
              {isEditing && (
                <div style={{ padding:'8px 12px', background:C.bg3, borderBottom:`1px solid ${C.border}` }}>
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:6 }}>
                    <div>
                      <div style={{ fontSize:9, color:C.dim, marginBottom:3 }}>IN ({Math.round(clip.inPct)}%)</div>
                      <input type="range" min={0} max={clip.outPct - 5} value={clip.inPct} onChange={e => updateClip(clip.id, { inPct: Number(e.target.value) })} style={{ width:'100%', accentColor:C.gold }} />
                    </div>
                    <div>
                      <div style={{ fontSize:9, color:C.dim, marginBottom:3 }}>OUT ({Math.round(clip.outPct)}%)</div>
                      <input type="range" min={clip.inPct + 5} max={100} value={clip.outPct} onChange={e => updateClip(clip.id, { outPct: Number(e.target.value) })} style={{ width:'100%', accentColor:C.gold }} />
                    </div>
                  </div>
                  <div style={{ fontSize:10, color:C.amber }}>⏱ Clip: {fmtS(trimDur)} of {fmtS(clip.durationSecs)}</div>
                </div>
              )}
              <div style={{ padding:'10px 12px' }}>
                <div style={{ fontSize:13, fontWeight:700, color:C.snow, marginBottom:3 }}>{clip.title}</div>
                <div style={{ fontSize:10, color:C.dim, marginBottom:10 }}>{clip.streamTitle} · {clip.streamDate} · {fmtS(clip.durationSecs)}</div>
                <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
                  <Btn size="sm" variant="ghost" onClick={() => { setPreviewId(clip.id); setPreviewPlaying(false); }}>📱 Reel</Btn>
                  <button className="sw-inline" onClick={() => updateClip(clip.id, { pinned: !clip.pinned })} style={{ background:clip.pinned?`${C.gold}22`:'transparent', border:`1px solid ${clip.pinned?C.gold:C.border}`, color:clip.pinned?C.gold:C.ghost, borderRadius:7, padding:'4px 8px', fontSize:12, cursor:'pointer' }} title={clip.pinned?'Unpin':'Pin to top'}>📌</button>
                  <Btn size="sm" variant="ghost" onClick={() => setEditing(isEditing ? null : clip.id)}>✂ {isEditing ? 'Done' : 'Trim'}</Btn>
                  {!clip.published && <Btn size="sm" variant="emerald" onClick={() => updateClip(clip.id, { published: true })}>▶ Publish</Btn>}
                  <Btn size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(`https://seewhylive.online/clip/${clip.id}`)}>📤 Share</Btn>
                  <button className="sw-inline" onClick={() => setReelIds(ids => ids.includes(clip.id) ? ids.filter(i=>i!==clip.id) : [...ids, clip.id])} style={{ background:reelIds.includes(clip.id)?`${C.amber}22`:C.bg3, border:`1px solid ${reelIds.includes(clip.id)?C.amber:C.border}`, color:reelIds.includes(clip.id)?C.amber:C.ghost, borderRadius:7, padding:'4px 9px', fontSize:11, cursor:'pointer', fontWeight:700 }}>{reelIds.includes(clip.id)?'🎞 ✓':'🎞'}</button>
                  <Btn size="sm" variant="ghost" style={{ color:C.crimson }} onClick={() => {
                    setClips(cs => cs.filter(c => c.id !== clip.id));
                    if (token) fetch(`/api/clips/${clip.id}`, { method:'DELETE', headers:{ Authorization:`Bearer ${token}` } }).catch(()=>{});
                  }}>🗑</Btn>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {displayed.length === 0 && (
        <div style={{ textAlign:'center', padding:'40px 0' }}>
          <div style={{ fontSize:40, marginBottom:12 }}>✂</div>
          <div style={{ fontSize:14, color:C.ghost, marginBottom:6 }}>No clips yet</div>
          <div style={{ fontSize:11, color:C.dim }}>Mark moments using ✂ AI MOMENTS in the AURA page during your next stream</div>
        </div>
      )}

      {/* Reel builder */}
      {reelIds.length > 0 && (
        <Card style={{ border:`1px solid ${C.amber}44`, background:`${C.amber}06` }}>
          <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:showReelBuilder?12:0 }}>
            <span style={{ fontSize:16 }}>🎞</span>
            <div style={{ flex:1 }}>
              <div style={{ fontSize:12, fontWeight:700, color:C.amber }}>Highlight Reel — {reelIds.length} clip{reelIds.length>1?'s':''}</div>
              {!showReelBuilder && <div style={{ fontSize:10, color:C.dim }}>Click Build Reel to arrange and save</div>}
            </div>
            <Btn size="sm" variant="amber" onClick={() => setShowReelBuilder(r => !r)}>{showReelBuilder ? '✕ Collapse' : '🎬 Build Reel'}</Btn>
            <button className="sw-inline" onClick={() => { setReelIds([]); setShowReelBuilder(false); setReelName(''); }} style={{ background:'transparent', border:'none', color:C.dim, cursor:'pointer', fontSize:14, padding:'0 4px' }}>✕</button>
          </div>
          {showReelBuilder && (
            <>
              <Inp value={reelName} onChange={e => setReelName(e.target.value)} placeholder="Name your reel…" style={{ marginBottom:12 }} />
              <div style={{ display:'flex', flexDirection:'column', gap:6, marginBottom:12 }}>
                {reelIds.map((rid, idx) => {
                  const clip = clips.find(c => c.id === rid);
                  if (!clip) return null;
                  return (
                    <div key={rid} style={{ display:'flex', alignItems:'center', gap:8, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'8px 12px' }}>
                      <span style={{ fontSize:12, color:C.dim, fontFamily:"'IBM Plex Mono'", width:18, flexShrink:0 }}>{idx+1}</span>
                      <span style={{ flex:1, fontSize:12, color:C.snow, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{clip.title}</span>
                      <span style={{ fontSize:10, color:C.dim }}>{(() => { const t = Math.round(clip.durationSecs*(clip.outPct-clip.inPct)/100); return `${Math.floor(t/60)}:${String(t%60).padStart(2,'0')}`; })()}</span>
                      <div style={{ display:'flex', gap:3, flexShrink:0 }}>
                        <button className="sw-inline" disabled={idx===0} onClick={() => setReelIds(ids => { const a=[...ids]; [a[idx-1],a[idx]]=[a[idx],a[idx-1]]; return a; })} style={{ background:'transparent', border:`1px solid ${C.border}`, borderRadius:5, padding:'2px 6px', fontSize:10, color:C.ghost, cursor:'pointer', opacity:idx===0?0.3:1 }}>↑</button>
                        <button className="sw-inline" disabled={idx===reelIds.length-1} onClick={() => setReelIds(ids => { const a=[...ids]; [a[idx],a[idx+1]]=[a[idx+1],a[idx]]; return a; })} style={{ background:'transparent', border:`1px solid ${C.border}`, borderRadius:5, padding:'2px 6px', fontSize:10, color:C.ghost, cursor:'pointer', opacity:idx===reelIds.length-1?0.3:1 }}>↓</button>
                        <button className="sw-inline" onClick={() => setReelIds(ids => ids.filter(i=>i!==rid))} style={{ background:'transparent', border:`1px solid ${C.border}`, borderRadius:5, padding:'2px 6px', fontSize:10, color:C.crimson, cursor:'pointer' }}>✕</button>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div style={{ display:'flex', gap:8 }}>
                <Btn variant="amber" full disabled={!reelName.trim()} onClick={() => {
                  const totalSecs = reelIds.reduce((sum, rid) => { const c = clips.find(x=>x.id===rid); return sum + (c ? Math.round(c.durationSecs*(c.outPct-c.inPct)/100) : 0); }, 0);
                  if (token) {
                    fetch('/api/reels', { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` }, body: JSON.stringify({ title: reelName.trim(), clipIds: reelIds }) }).catch(()=>{});
                  }
                  try { localStorage.setItem('sw-reels', JSON.stringify([...(JSON.parse(localStorage.getItem('sw-reels')||'[]') as unknown[]), { name: reelName.trim(), clipIds: reelIds, totalSecs, savedAt: Date.now() }])); } catch {}
                  setReelSaved(true); setTimeout(() => { setReelSaved(false); setShowReelBuilder(false); setReelIds([]); setReelName(''); }, 2000);
                }}>
                  {reelSaved ? '✓ Reel Saved!' : `💾 Save Reel (${reelIds.length} clips)`}
                </Btn>
              </div>
            </>
          )}
        </Card>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// OBS ALERTS PAGE
// ═══════════════════════════════════════════════════════════════════════════════

type AlertKey = 'tip' | 'follow' | 'sub' | 'raid' | 'pk';

const ALERT_TYPES_CFG: { key: AlertKey; label: string; icon: string; color: string; testable: boolean }[] = [
  { key:'tip',    label:'Tip Alert',          icon:'💰', color:C.gold,    testable:true  },
  { key:'follow', label:'New Follower',        icon:'👋', color:C.emerald, testable:true  },
  { key:'sub',    label:'Subscription',        icon:'🎁', color:C.violet,  testable:true  },
  { key:'raid',   label:'Raid Incoming',       icon:'⚔️', color:C.crimson, testable:true  },
  { key:'pk',     label:'PK Battle Challenge', icon:'🔴', color:C.amber,   testable:false },
];

const ALERT_PREVIEWS: Record<Exclude<AlertKey,'pk'>, { icon:string; title:string; msg:string; color:string }> = {
  tip:    { icon:'💰', title:'TIP RECEIVED',    msg:'@crunchtime99 tipped $20.00! 🔥',       color:C.gold    },
  follow: { icon:'👋', title:'NEW FOLLOWER',     msg:'@newcomer_live just followed you!',      color:C.emerald },
  sub:    { icon:'🎁', title:'NEW SUBSCRIBER',  msg:'@drip_official → Ride or Die 👑',         color:C.violet  },
  raid:   { icon:'⚔️', title:'RAID INCOMING',   msg:'@CaliBones_23 raiding with 150 viewers!', color:C.crimson },
};

export function OBSAlertsPage() {
  const streamKey = localStorage.getItem('sw-stream-key') ?? 'DEMO-KEY-XXXX';
  const alertUrl = `https://seewhylive.online/alerts/${streamKey}`;
  const [alertTypes, setAlertTypes] = useState<Record<AlertKey, boolean>>({ tip:true, follow:true, sub:true, raid:true, pk:false });
  const [duration, setDuration] = useState(5);
  const [preview, setPreview] = useState<Exclude<AlertKey,'pk'>|null>(null);
  const [copied, setCopied] = useState(false);
  const [testSent, setTestSent] = useState<Exclude<AlertKey,'pk'>|null>(null);

  const testAlert = (key: Exclude<AlertKey,'pk'>) => {
    setPreview(key);
    setTimeout(() => setPreview(null), duration * 1000 + 600);
    const token = localStorage.getItem('token');
    if (token) {
      setTestSent(key);
      fetch('/api/alerts/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          streamKey,
          type: key,
          username: 'TestUser',
          amount: key === 'tip' ? 20 : key === 'raid' ? 150 : undefined,
          message: 'Test alert from dashboard',
        }),
      }).catch(() => {});
      setTimeout(() => setTestSent(null), 2500);
    }
  };

  const alert = preview ? ALERT_PREVIEWS[preview] : null;

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div>
        <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>📺 OBS ALERTS</div>
        <div style={{ fontSize:12, color:C.dim }}>Browser source overlay configuration for OBS / Streamlabs</div>
      </div>

      {alert && (
        <div style={{ position:'fixed', top:90, left:20, zIndex:400, animation:'slideLeft .4s ease' }}>
          <div style={{ background:C.bg1, border:`2px solid ${alert.color}`, borderRadius:14, padding:'16px 20px', maxWidth:420, boxShadow:`0 8px 40px ${alert.color}44`, display:'flex', gap:14, alignItems:'center' }}>
            <div style={{ width:52, height:52, borderRadius:14, background:`${alert.color}22`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:26, flexShrink:0 }}>{alert.icon}</div>
            <div>
              <div style={{ fontFamily:"'Bebas Neue'", fontSize:16, color:alert.color, letterSpacing:1 }}>{alert.title}</div>
              <div style={{ fontSize:13, color:C.snow, marginTop:3, lineHeight:1.4 }}>{alert.msg}</div>
            </div>
          </div>
        </div>
      )}

      <Card>
        <Lbl>BROWSER SOURCE URL</Lbl>
        <div style={{ fontSize:11, color:C.ghost, marginBottom:12 }}>Add as Browser Source in OBS · 1920×1080 · background transparent</div>
        <div style={{ display:'flex', gap:8, marginBottom:12 }}>
          <div style={{ flex:1, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 13px', fontFamily:"'IBM Plex Mono'", fontSize:11, color:C.sky, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{alertUrl}</div>
          <Btn variant={copied ? 'emerald' : 'ghost'} size="sm" onClick={() => { navigator.clipboard.writeText(alertUrl); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? '✓ Copied' : '📋 Copy'}</Btn>
        </div>
        <div style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'10px 14px' }}>
          <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", marginBottom:5 }}>OBS CUSTOM CSS</div>
          <code style={{ fontSize:11, color:C.emerald, fontFamily:"'IBM Plex Mono'" }}>body {"{ background: transparent !important; }"}</code>
        </div>
      </Card>

      <Card>
        <Lbl>ALERT TYPES</Lbl>
        <div style={{ display:'flex', flexDirection:'column', gap:0 }}>
          {ALERT_TYPES_CFG.map((a, i) => (
            <div key={a.key} style={{ display:'flex', alignItems:'center', gap:12, padding:'11px 0', borderBottom:i < ALERT_TYPES_CFG.length - 1 ? `1px solid ${C.border}` : 'none' }}>
              <span style={{ fontSize:20, width:28, textAlign:'center' }}>{a.icon}</span>
              <span style={{ flex:1, fontSize:13, color:C.snow }}>{a.label}</span>
              {a.testable && (
                <button onClick={() => testAlert(a.key as Exclude<AlertKey,'pk'>)} style={{ background:testSent===a.key?`${C.emerald}22`:`${a.color}18`, border:`1px solid ${testSent===a.key?C.emerald:a.color}44`, color:testSent===a.key?C.emerald:a.color, borderRadius:7, padding:'4px 10px', fontSize:10, cursor:'pointer', fontWeight:700 }}>
                  {testSent === a.key ? '✓ SENT' : 'TEST'}
                </button>
              )}
              <button onClick={() => setAlertTypes(t => ({ ...t, [a.key]: !t[a.key] } as Record<AlertKey,boolean>))} style={{ background:alertTypes[a.key] ? `${a.color}22` : C.bg3, border:`1px solid ${alertTypes[a.key] ? a.color : C.border}`, color:alertTypes[a.key] ? a.color : C.ghost, borderRadius:7, padding:'4px 14px', fontSize:11, cursor:'pointer', fontWeight:700, minWidth:46 }}>
                {alertTypes[a.key] ? 'ON' : 'OFF'}
              </button>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <Lbl>ALERT DURATION</Lbl>
        <div style={{ display:'flex', gap:8 }}>
          {[3,5,8,10].map(d => (
            <button key={d} onClick={() => setDuration(d)} style={{ flex:1, background:duration===d ? `${C.violet}22` : C.bg3, border:`1px solid ${duration===d ? C.violet : C.border}`, borderRadius:8, padding:'10px 0', fontSize:14, fontWeight:700, color:duration===d ? C.violet : C.ghost, cursor:'pointer' }}>{d}s</button>
          ))}
        </div>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// LEADERBOARD PAGE
// ═══════════════════════════════════════════════════════════════════════════════

interface LBEntry { rank:number; user:string; tier:string; value:number; change:number; }

const LB_DATA: Record<'tippers'|'gifters'|'chatters', LBEntry[]> = {
  tippers: [
    { rank:1, user:'@crunchtime99',  tier:'Ride or Die', value:12000, change:0  },
    { rank:2, user:'@oldschool_D',   tier:'Ride or Die', value:8500,  change:+1 },
    { rank:3, user:'@drip_official', tier:'Supporter',   value:3500,  change:-1 },
    { rank:4, user:'@jaybird_live',  tier:'Supporter',   value:3000,  change:0  },
    { rank:5, user:'@queenb_x',      tier:'Fan',          value:1500,  change:+2 },
    { rank:6, user:'@west_coast_K',  tier:'Fan',          value:1000,  change:0  },
    { rank:7, user:'@vibe_check99',  tier:'Fan',          value:800,   change:-2 },
  ],
  gifters: [
    { rank:1, user:'@queenb_x',      tier:'Ride or Die', value:5000, change:+2 },
    { rank:2, user:'@crunchtime99',  tier:'Ride or Die', value:4200, change:-1 },
    { rank:3, user:'@drip_official', tier:'Supporter',   value:2800, change:0  },
    { rank:4, user:'@lowkey_fan',    tier:'Fan',          value:1200, change:+1 },
    { rank:5, user:'@fanbase_rep',   tier:'Fan',          value:800,  change:0  },
  ],
  chatters: [
    { rank:1, user:'@west_coast_K',  tier:'Fan',          value:234, change:0  },
    { rank:2, user:'@vibe_check99',  tier:'Supporter',   value:189, change:+1 },
    { rank:3, user:'@lowkey_fan',    tier:'Fan',          value:142, change:0  },
    { rank:4, user:'@crunchtime99',  tier:'Ride or Die', value:98,  change:-1 },
    { rank:5, user:'@fanbase_rep',   tier:'Fan',          value:76,  change:+3 },
  ],
};

const LB_TIER_COL: Record<string,string> = { 'Fan':C.sky, 'Supporter':C.amber, 'Ride or Die':C.accent };

export function LeaderboardPage() {
  const [tab, setTab] = useState<'tippers'|'gifters'|'chatters'>('tippers');
  const [timeframe, setTimeframe] = useState<'stream'|'month'|'alltime'>('stream');
  const [liveTippers, setLiveTippers] = useState<LBEntry[]>([]);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch('/api/tips/leaderboard', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        if (d.success && Array.isArray(d.data) && d.data.length > 0) {
          setLiveTippers((d.data as { user: { name: string } | null; totalTipped: number }[]).map((e, i) => ({
            rank: i + 1,
            user: `@${(e.user?.name ?? 'anonymous').replace(/\s+/g, '_').toLowerCase()}`,
            tier: e.totalTipped >= 2000 ? 'Ride or Die' : e.totalTipped >= 1000 ? 'Supporter' : 'Fan',
            value: e.totalTipped,
            change: 0,
          })));
        }
      })
      .catch(() => {});
  }, []);

  const entries = tab === 'tippers' && liveTippers.length > 0 ? liveTippers : LB_DATA[tab];
  const isMoney = tab !== 'chatters';

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>🏆 LEADERBOARD</div>

      <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
        <div style={{ display:'flex', gap:4, padding:'4px', background:C.bg2, borderRadius:9, border:`1px solid ${C.border}` }}>
          {(['tippers','gifters','chatters'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)} style={{ background:tab===t ? C.goldSoft : 'transparent', border:`1px solid ${tab===t ? C.goldDim : 'transparent'}`, color:tab===t ? C.gold : C.ghost, borderRadius:6, padding:'0 14px', fontSize:11, fontFamily:"'IBM Plex Mono'", fontWeight:700, cursor:'pointer', textTransform:'uppercase', letterSpacing:'.06em', minHeight:36 }}>
              {t==='tippers' ? '💰 TIPPERS' : t==='gifters' ? '🎁 GIFTERS' : '💬 CHAT'}
            </button>
          ))}
        </div>
        <div style={{ display:'flex', gap:4 }}>
          {(['stream','month','alltime'] as const).map(tf => (
            <button key={tf} onClick={() => setTimeframe(tf)} style={{ background:timeframe===tf ? `${C.violet}22` : C.bg3, border:`1px solid ${timeframe===tf ? C.violet : C.border}`, color:timeframe===tf ? C.violet : C.ghost, borderRadius:7, padding:'5px 12px', fontSize:11, cursor:'pointer' }}>
              {tf==='stream' ? 'This Stream' : tf==='month' ? 'This Month' : 'All Time'}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
        {entries.map((e, i) => (
          <div key={e.user} style={{ display:'flex', alignItems:'center', gap:12, padding:'14px 16px', background:i===0 ? `linear-gradient(90deg,${C.gold}0A,${C.bg2})` : C.bg2, border:`1px solid ${i===0 ? C.gold+'44' : i===1 ? C.ghost+'22' : C.border}`, borderRadius:12 }}>
            <div style={{ width:38, height:38, borderRadius:10, background:i===0 ? C.goldSoft : i===1 ? `${C.ghost}18` : i===2 ? `${C.amber}18` : C.bg3, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
              {i===0 ? <span style={{ fontSize:20 }}>👑</span> : <span style={{ fontFamily:"'Orbitron'", fontSize:13, fontWeight:700, color:i===1 ? C.ghost : i===2 ? C.amber : C.dim }}>{e.rank}</span>}
            </div>
            <div style={{ width:36, height:36, borderRadius:11, background:`${LB_TIER_COL[e.tier] ?? C.ghost}22`, border:`1px solid ${LB_TIER_COL[e.tier] ?? C.ghost}44`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, fontWeight:700, color:LB_TIER_COL[e.tier] ?? C.ghost, flexShrink:0 }}>
              {(e.user[1] ?? '?').toUpperCase()}
            </div>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:13, fontWeight:700, color:C.snow }}>{e.user}</div>
              <span style={{ background:`${LB_TIER_COL[e.tier] ?? C.ghost}22`, color:LB_TIER_COL[e.tier] ?? C.ghost, borderRadius:5, padding:'1px 7px', fontSize:9, fontWeight:700 }}>{e.tier.toUpperCase()}</span>
            </div>
            <div style={{ textAlign:'right', flexShrink:0 }}>
              <div style={{ fontFamily:"'Orbitron'", fontSize:15, fontWeight:700, color:i===0 ? C.gold : C.snow }}>
                {isMoney ? `$${(e.value / 100).toFixed(0)}` : e.value}
              </div>
              <div style={{ fontSize:9, fontFamily:"'IBM Plex Mono'", fontWeight:700, color:e.change>0 ? C.emerald : e.change<0 ? C.crimson : C.dim }}>
                {e.change>0 ? `↑${e.change}` : e.change<0 ? `↓${Math.abs(e.change)}` : '—'}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div style={{ background:`${C.violet}0A`, border:`1px solid ${C.violet}33`, borderRadius:12, padding:'12px 16px', display:'flex', alignItems:'center', gap:12 }}>
        <div style={{ width:38, height:38, borderRadius:10, background:`${C.violet}22`, display:'flex', alignItems:'center', justifyContent:'center', fontFamily:"'Orbitron'", fontSize:11, fontWeight:700, color:C.violet }}>--</div>
        <div style={{ flex:1 }}>
          <div style={{ fontSize:12, color:C.snow, fontWeight:600 }}>Your viewer position</div>
          <div style={{ fontSize:10, color:C.dim }}>Tip or gift to appear on the leaderboard</div>
        </div>
        <Btn size="sm" variant="violet">💎 Tip Now</Btn>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// NOTIFICATIONS PAGE
// ═══════════════════════════════════════════════════════════════════════════════

type NotifType = 'tip' | 'sub' | 'follow' | 'raid' | 'pk' | 'milestone';
interface NotifItem { id:string; type:NotifType; read:boolean; ts:string; user:string; detail:string; amount?:number; }

const NOTIF_META: Record<NotifType, { icon:string; color:string }> = {
  tip:       { icon:'💰', color:C.gold    },
  sub:       { icon:'🎁', color:C.violet  },
  follow:    { icon:'👋', color:C.emerald },
  raid:      { icon:'⚔️', color:C.crimson },
  pk:        { icon:'🔴', color:C.amber   },
  milestone: { icon:'🏆', color:C.sky     },
};

const DEMO_NOTIFS: NotifItem[] = [
  { id:'n1', type:'tip',       read:false, ts:'2 min ago',   user:'@crunchtime99',  detail:'tipped $20.00',              amount:2000 },
  { id:'n2', type:'sub',       read:false, ts:'15 min ago',  user:'@drip_official', detail:'subscribed — Ride or Die',   amount:2000 },
  { id:'n3', type:'follow',    read:false, ts:'1 hr ago',    user:'@newcomer_live', detail:'started following you' },
  { id:'n4', type:'raid',      read:true,  ts:'3 hr ago',    user:'@CaliBones_23',  detail:'raided with 150 viewers',    amount:150  },
  { id:'n5', type:'pk',        read:true,  ts:'Yesterday',   user:'@StreamKing_X',  detail:'challenged you to a PK Battle' },
  { id:'n6', type:'milestone', read:true,  ts:'Yesterday',   user:'System',         detail:'You reached 500 followers! 🎉' },
  { id:'n7', type:'tip',       read:true,  ts:'2 days ago',  user:'@west_coast_K',  detail:'tipped $5.00',               amount:500  },
  { id:'n8', type:'sub',       read:true,  ts:'2 days ago',  user:'@jaybird_live',  detail:'subscribed — Supporter',     amount:1000 },
];

export function NotificationsPage() {
  const [notifs, setNotifs] = useState<NotifItem[]>([]);
  const [filter, setFilter] = useState<NotifType|'all'>('all');
  const [socketLive, setSocketLive] = useState(false);

  useEffect(() => {
    const socket = socketService.connect();
    setSocketLive(socket.connected);
    socket.on('connect', () => setSocketLive(true));
    socket.on('disconnect', () => setSocketLive(false));

    const onTip = (d: { user?:string; amountCents?:number }) => {
      setNotifs(ns => [{ id: `rt-${Date.now()}`, type:'tip', user: d.user || 'Someone', detail:`tipped $${((d.amountCents??0)/100).toFixed(2)}`, ts:'just now', read:false }, ...ns.slice(0, 49)]);
    };
    const onGift = (d: { user?:string; giftName?:string; amountCents?:number }) => {
      setNotifs(ns => [{ id: `rt-${Date.now()}`, type:'tip', user: d.user || 'Someone', detail:`sent a ${d.giftName||'gift'} ($${((d.amountCents??0)/100).toFixed(2)})`, ts:'just now', read:false }, ...ns.slice(0, 49)]);
    };
    const onRaid = (d: { from?:string; viewerCount?:number }) => {
      setNotifs(ns => [{ id: `rt-${Date.now()}`, type:'raid', user: d.from || 'Unknown', detail:`raided with ${d.viewerCount||0} viewers`, ts:'just now', read:false }, ...ns.slice(0, 49)]);
    };

    socketService.on('tip:received', onTip);
    socketService.on('gift:received', onGift);
    socketService.on('raid:incoming', onRaid);
    return () => {
      socket.off('connect');
      socket.off('disconnect');
      socketService.off('tip:received', onTip);
      socketService.off('gift:received', onGift);
      socketService.off('raid:incoming', onRaid);
    };
  }, []);

  const unread = notifs.filter(n => !n.read).length;
  const markRead = (id: string) => setNotifs(ns => ns.map(n => n.id===id ? {...n, read:true} : n));
  const markAllRead = () => setNotifs(ns => ns.map(n => ({...n, read:true})));

  const displayed = notifs.filter(n => filter==='all' || n.type===filter);

  const groups: { label:string; items:NotifItem[] }[] = [
    { label:'Today',     items:displayed.filter(n => n.ts.includes('min') || n.ts.includes('hr') || n.ts==='just now') },
    { label:'Yesterday', items:displayed.filter(n => n.ts==='Yesterday') },
    { label:'Earlier',   items:displayed.filter(n => n.ts.includes('days ago') || n.ts.includes('wk')) },
  ].filter(g => g.items.length > 0);

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:10 }}>
        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>🔔 NOTIFICATIONS</div>
          {unread > 0 && <div style={{ background:C.crimson, color:'#fff', borderRadius:99, padding:'2px 8px', fontSize:11, fontWeight:800 }}>{unread}</div>}
          <div style={{ display:'flex', alignItems:'center', gap:4, background:socketLive?`${C.emerald}18`:C.bg3, border:`1px solid ${socketLive?C.emerald+'44':C.border}`, borderRadius:7, padding:'2px 9px', fontSize:9, color:socketLive?C.emerald:C.dim }}>
            <div style={{ width:5, height:5, borderRadius:99, background:socketLive?C.emerald:C.dim }} />
            {socketLive ? 'LIVE' : 'OFFLINE'}
          </div>
        </div>
        {unread > 0 && <Btn variant="ghost" size="sm" onClick={markAllRead}>✓ Mark all read</Btn>}
      </div>

      <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
        {(['all','tip','sub','follow','raid','pk','milestone'] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)} style={{ background:filter===f ? (f==='all'?C.goldSoft:`${NOTIF_META[f as NotifType]?.color??C.gold}22`) : C.bg3, border:`1px solid ${filter===f ? (f==='all'?C.goldDim:`${NOTIF_META[f as NotifType]?.color??C.gold}66`) : C.border}`, color:filter===f ? (f==='all'?C.gold:NOTIF_META[f as NotifType]?.color??C.gold) : C.ghost, borderRadius:7, padding:'4px 12px', fontSize:11, cursor:'pointer', textTransform:'capitalize', fontWeight:filter===f?700:400 }}>
            {f==='all' ? 'All' : f==='tip' ? '💰 Tips' : f==='sub' ? '🎁 Subs' : f==='follow' ? '👋 Follows' : f==='raid' ? '⚔️ Raids' : f==='pk' ? '🔴 PK' : '🏆 Milestones'}
          </button>
        ))}
      </div>

      {groups.map(g => (
        <div key={g.label}>
          <div style={{ fontSize:10, fontFamily:"'IBM Plex Mono'", color:C.dim, fontWeight:700, letterSpacing:'.08em', marginBottom:8 }}>{g.label.toUpperCase()}</div>
          <div style={{ display:'flex', flexDirection:'column', gap:4 }}>
            {g.items.map(n => {
              const meta = NOTIF_META[n.type];
              return (
                <div key={n.id} onClick={() => markRead(n.id)} style={{ display:'flex', alignItems:'center', gap:12, padding:'12px 14px', background:n.read ? C.bg2 : `${meta.color}0A`, border:`1px solid ${n.read ? C.border : meta.color+'33'}`, borderRadius:11, cursor:'pointer', transition:'background .2s' }}>
                  <div style={{ width:40, height:40, borderRadius:12, background:`${meta.color}22`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:20, flexShrink:0 }}>{meta.icon}</div>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:13, color:C.snow }}><span style={{ fontWeight:700, color:meta.color }}>{n.user}</span> {n.detail}</div>
                    <div style={{ fontSize:10, color:C.dim, marginTop:2 }}>{n.ts}</div>
                  </div>
                  {!n.read && <div style={{ width:8, height:8, borderRadius:99, background:meta.color, flexShrink:0 }} />}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {displayed.length === 0 && (
        <div style={{ textAlign:'center', padding:'40px 0' }}>
          <div style={{ fontSize:36, marginBottom:12 }}>🔔</div>
          <div style={{ fontSize:13, color:C.ghost }}>No notifications</div>
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// STREAM SETTINGS PAGE
// ═══════════════════════════════════════════════════════════════════════════════

const SETTING_CATEGORIES = ['Dominos','IRL / Just Chatting','Gaming','Music','Sports','Talk Show','Other'] as const;
const SOCIAL_PLATFORMS = [
  { key:'youtube',   label:'YouTube',    icon:'▶', placeholder:'https://youtube.com/@yourhandle' },
  { key:'tiktok',    label:'TikTok',     icon:'◈', placeholder:'https://tiktok.com/@yourhandle'  },
  { key:'instagram', label:'Instagram',  icon:'◎', placeholder:'https://instagram.com/yourhandle' },
  { key:'twitter',   label:'X / Twitter',icon:'✕', placeholder:'https://x.com/yourhandle'         },
  { key:'facebook',  label:'Facebook',   icon:'ƒ', placeholder:'https://facebook.com/yourpage'    },
  { key:'discord',   label:'Discord',    icon:'◉', placeholder:'https://discord.gg/yourinvite'    },
];

export function SettingsPage() {
  const [settingsTab, setSettingsTab] = useState<'profile'|'stream'|'socials'|'emails'>('profile');
  const [displayName, setDisplayName] = useState('T-Smooth');
  const [bio, setBio] = useState('Domino artist & entertainer. Home of the Washington Classic. Live every Friday.');
  const [avatarColor, setAvatarColor] = useState(C.gold);
  const [category, setCategory] = useState<typeof SETTING_CATEGORIES[number]>('Dominos');
  const [streamTitle, setStreamTitle] = useState('🎲 {date} — {category} with T-Smooth');
  const [defaultPrivacy, setDefaultPrivacy] = useState<'public'|'members'|'private'>('public');
  const [socials, setSocials] = useState<Record<string,string>>({});
  const [emails, setEmails] = useState({ sub:true, tip:true, follow:false, raid:true, pk:true });
  const [saved, setSaved] = useState(false);

  const token2 = localStorage.getItem('token');

  useEffect(() => {
    if (!token2) return;
    fetch('/api/user-settings', { headers: { Authorization: `Bearer ${token2}` } })
      .then(r => r.json())
      .then(d => {
        if (d.success && d.data) {
          const s = d.data;
          if (s.stream_title_tpl) setStreamTitle(s.stream_title_tpl);
          if (s.default_privacy) setDefaultPrivacy(s.default_privacy as 'public'|'members'|'private');
          setEmails({ sub: s.email_subs, tip: s.email_tips, follow: s.email_follows, raid: s.email_raids, pk: s.email_milestones });
        }
      })
      .catch(() => {});
  }, [token2]);

  const save = () => {
    if (token2) {
      fetch('/api/user-settings', {
        method: 'PUT',
        headers: { 'Content-Type':'application/json', Authorization: `Bearer ${token2}` },
        body: JSON.stringify({ streamTitleTpl: streamTitle, defaultPrivacy, emailTips: emails.tip, emailSubs: emails.sub, emailFollows: emails.follow, emailRaids: emails.raid, emailMilestones: emails.pk }),
      }).catch(() => {});
    }
    setSaved(true); setTimeout(() => setSaved(false), 2500);
  };

  const AVATAR_COLORS = [C.gold, C.violet, C.emerald, C.crimson, C.sky, C.amber, C.accent];

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>⚙ SETTINGS</div>

      <div style={{ display:'flex', gap:4, padding:'4px', background:C.bg2, borderRadius:9, border:`1px solid ${C.border}`, alignSelf:'flex-start', flexWrap:'wrap' }}>
        {(['profile','stream','socials','emails'] as const).map(t => (
          <button key={t} onClick={() => setSettingsTab(t)} style={{ background:settingsTab===t?C.goldSoft:'transparent', border:`1px solid ${settingsTab===t?C.goldDim:'transparent'}`, color:settingsTab===t?C.gold:C.ghost, borderRadius:6, padding:'0 16px', fontSize:11, fontFamily:"'IBM Plex Mono'", fontWeight:700, cursor:'pointer', textTransform:'uppercase', letterSpacing:'.06em', minHeight:36 }}>{t}</button>
        ))}
      </div>

      {settingsTab === 'profile' && (
        <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
          <Card>
            <Lbl>AVATAR COLOR</Lbl>
            <div style={{ display:'flex', gap:10, alignItems:'center', marginBottom:16 }}>
              <div style={{ width:64, height:64, borderRadius:18, background:avatarColor, display:'flex', alignItems:'center', justifyContent:'center', fontSize:24, fontWeight:800, color:'#000', flexShrink:0 }}>T</div>
              <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                {AVATAR_COLORS.map(col => (
                  <button key={col} onClick={() => setAvatarColor(col)} style={{ width:32, height:32, borderRadius:10, background:col, border:`2px solid ${avatarColor===col?'#fff':col+'66'}`, cursor:'pointer' }} />
                ))}
              </div>
            </div>
            <Lbl>DISPLAY NAME</Lbl>
            <input value={displayName} onChange={e => setDisplayName(e.target.value)} style={{ width:'100%', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 13px', fontSize:14, color:C.snow, fontWeight:700, outline:'none', marginBottom:14, boxSizing:'border-box' }} />
            <Lbl>BIO</Lbl>
            <textarea value={bio} onChange={e => setBio(e.target.value)} rows={3} style={{ width:'100%', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 13px', fontSize:12, color:C.snow, outline:'none', resize:'vertical', fontFamily:'inherit', lineHeight:1.5, boxSizing:'border-box' }} />
          </Card>
        </div>
      )}

      {settingsTab === 'stream' && (
        <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
          <Card>
            <Lbl>TITLE TEMPLATE</Lbl>
            <div style={{ fontSize:10, color:C.dim, marginBottom:8 }}>Use {'{date}'} and {'{category}'} as placeholders</div>
            <input value={streamTitle} onChange={e => setStreamTitle(e.target.value)} style={{ width:'100%', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 13px', fontSize:13, color:C.snow, outline:'none', marginBottom:14, boxSizing:'border-box' }} />
            <Lbl>CATEGORY</Lbl>
            <select value={category} onChange={e => setCategory(e.target.value as typeof category)} style={{ width:'100%', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 13px', fontSize:13, color:C.snow, outline:'none', marginBottom:14 }}>
              {SETTING_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <Lbl>DEFAULT VISIBILITY</Lbl>
            <div style={{ display:'flex', gap:8 }}>
              {(['public','members','private'] as const).map(p => (
                <button key={p} onClick={() => setDefaultPrivacy(p)} style={{ flex:1, background:defaultPrivacy===p?`${C.violet}22`:C.bg3, border:`1px solid ${defaultPrivacy===p?C.violet:C.border}`, borderRadius:8, padding:'9px 0', fontSize:11, fontWeight:700, color:defaultPrivacy===p?C.violet:C.ghost, cursor:'pointer', textTransform:'capitalize' }}>{p==='public'?'🌐 Public':p==='members'?'🎁 Members':'🔒 Private'}</button>
              ))}
            </div>
          </Card>
        </div>
      )}

      {settingsTab === 'socials' && (
        <Card>
          <Lbl>SOCIAL LINKS</Lbl>
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            {SOCIAL_PLATFORMS.map(sp => (
              <div key={sp.key} style={{ display:'flex', alignItems:'center', gap:10 }}>
                <div style={{ width:36, height:36, borderRadius:10, background:C.bg3, border:`1px solid ${C.border}`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, color:C.ghost, flexShrink:0, fontFamily:'monospace' }}>{sp.icon}</div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:9, color:C.dim, marginBottom:3 }}>{sp.label.toUpperCase()}</div>
                  <input value={socials[sp.key]??''} onChange={e => setSocials(s => ({...s,[sp.key]:e.target.value}))} placeholder={sp.placeholder} style={{ width:'100%', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:7, padding:'7px 11px', fontSize:11, color:C.snow, outline:'none', boxSizing:'border-box' }} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {settingsTab === 'emails' && (
        <Card>
          <Lbl>EMAIL NOTIFICATIONS</Lbl>
          <div style={{ display:'flex', flexDirection:'column', gap:0 }}>
            {([
              { key:'sub',    label:'New subscriber',       icon:'🎁' },
              { key:'tip',    label:'Tip received',         icon:'💰' },
              { key:'follow', label:'New follower',         icon:'👋' },
              { key:'raid',   label:'Raid incoming',        icon:'⚔️' },
              { key:'pk',     label:'PK Battle challenge',  icon:'🔴' },
            ] as const).map((item, i, arr) => (
              <div key={item.key} style={{ display:'flex', alignItems:'center', gap:12, padding:'11px 0', borderBottom:i<arr.length-1?`1px solid ${C.border}`:'none' }}>
                <span style={{ fontSize:18, width:28, textAlign:'center' }}>{item.icon}</span>
                <span style={{ flex:1, fontSize:13, color:C.snow }}>{item.label}</span>
                <button onClick={() => setEmails(e => ({...e,[item.key]:!e[item.key as keyof typeof e]}))} style={{ background:emails[item.key as keyof typeof emails]?`${C.emerald}22`:C.bg3, border:`1px solid ${emails[item.key as keyof typeof emails]?C.emerald:C.border}`, color:emails[item.key as keyof typeof emails]?C.emerald:C.ghost, borderRadius:7, padding:'4px 14px', fontSize:11, cursor:'pointer', fontWeight:700, minWidth:46 }}>
                  {emails[item.key as keyof typeof emails] ? 'ON' : 'OFF'}
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Btn variant="gold" full onClick={save}>{saved ? '✓ SAVED' : 'SAVE CHANGES'}</Btn>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// GIFT SHOP PAGE
// ═══════════════════════════════════════════════════════════════════════════════

interface Gift { id:string; icon:string; name:string; priceCents:number; active:boolean; }

const DEFAULT_GIFTS: Gift[] = [
  { id:'g1', icon:'💝', name:'Heart',      priceCents:50,    active:true  },
  { id:'g2', icon:'🌟', name:'Star',       priceCents:100,   active:true  },
  { id:'g3', icon:'🔥', name:'Fire',       priceCents:200,   active:true  },
  { id:'g4', icon:'💎', name:'Diamond',    priceCents:500,   active:true  },
  { id:'g5', icon:'👑', name:'Crown',      priceCents:1000,  active:true  },
  { id:'g6', icon:'🚀', name:'Rocket',     priceCents:2000,  active:true  },
  { id:'g7', icon:'💰', name:'Money Bag',  priceCents:5000,  active:false },
  { id:'g8', icon:'🏆', name:'Trophy',     priceCents:10000, active:false },
];

const GIFT_ICONS = ['💝','🌟','🔥','💎','👑','🚀','💰','🏆','🎯','🎲','⚡','🌈','🦁','🐉','🎸','🏅'] as const;

export function GiftShopPage() {
  const token = localStorage.getItem('token');
  const [gifts, setGifts] = useState<Gift[]>(DEFAULT_GIFTS);
  const [editingId, setEditingId] = useState<string|null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [newIcon, setNewIcon] = useState<string>('🎯');
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('300');

  useEffect(() => {
    if (!token) return;
    fetch('/api/gift-shop', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        if (d.success && d.data.length > 0) {
          setGifts(d.data.map((g: { id: number; icon: string; name: string; price_cents: number; active: boolean }) => ({
            id: String(g.id), icon: g.icon, name: g.name, priceCents: g.price_cents, active: g.active,
          })));
        }
      })
      .catch(() => {});
  }, [token]);

  const updateGift = (id: string, patch: Partial<Gift>) => {
    setGifts(gs => gs.map(g => g.id===id ? {...g,...patch} : g));
    if (!token) return;
    const { name, priceCents, active, icon } = patch;
    fetch(`/api/gift-shop/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type':'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name, priceCents, active, icon }),
    }).catch(() => {});
  };

  const addGift = () => {
    const price = Math.max(50, parseInt(newPrice, 10) || 50);
    if (!token) {
      setGifts(gs => [...gs, { id:`g${Date.now()}`, icon:newIcon, name:newName||'Custom', priceCents:price, active:true }]);
    } else {
      fetch('/api/gift-shop', {
        method: 'POST',
        headers: { 'Content-Type':'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ icon:newIcon, name:newName||'Custom', priceCents:price }),
      }).then(r => r.json()).then(d => {
        if (d.success) setGifts(gs => [...gs, { id:String(d.data.id), icon:d.data.icon, name:d.data.name, priceCents:d.data.price_cents, active:d.data.active }]);
      }).catch(() => {});
    }
    setAddOpen(false); setNewName(''); setNewPrice('300');
  };

  const creatorTake = (priceCents: number) => priceCents - Math.floor(priceCents * 0.10);

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:10 }}>
        <div>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>🎁 GIFT SHOP</div>
          <div style={{ fontSize:12, color:C.dim }}>Configure virtual gifts viewers can send — you keep 90%</div>
        </div>
        <Btn variant="gold" size="sm" onClick={() => setAddOpen(o => !o)}>+ Add Gift</Btn>
      </div>

      {addOpen && (
        <Card>
          <Lbl>NEW GIFT</Lbl>
          <div style={{ display:'flex', gap:10, flexWrap:'wrap', marginBottom:12 }}>
            {GIFT_ICONS.map(ic => (
              <button key={ic} onClick={() => setNewIcon(ic)} style={{ width:38, height:38, borderRadius:10, background:newIcon===ic?C.goldSoft:C.bg3, border:`1px solid ${newIcon===ic?C.goldDim:C.border}`, fontSize:20, cursor:'pointer' }}>{ic}</button>
            ))}
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:12 }}>
            <div>
              <Lbl>NAME</Lbl>
              <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Gift name" style={{ width:'100%', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'8px 12px', fontSize:13, color:C.snow, outline:'none', boxSizing:'border-box' }} />
            </div>
            <div>
              <Lbl>PRICE (cents)</Lbl>
              <input type="number" value={newPrice} onChange={e => setNewPrice(e.target.value)} min={1} style={{ width:'100%', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'8px 12px', fontSize:13, color:C.snow, outline:'none', boxSizing:'border-box' }} />
            </div>
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <Btn variant="gold" size="sm" onClick={addGift}>Add Gift</Btn>
            <Btn variant="ghost" size="sm" onClick={() => setAddOpen(false)}>Cancel</Btn>
          </div>
        </Card>
      )}

      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(220px,1fr))', gap:12 }}>
        {gifts.map(g => {
          const take = creatorTake(g.priceCents);
          const isEditing = editingId === g.id;
          return (
            <div key={g.id} style={{ background:C.bg2, border:`1px solid ${g.active?C.gold+'33':C.border}`, borderRadius:14, overflow:'hidden', opacity:g.active?1:0.55 }}>
              <div style={{ background:`linear-gradient(135deg,${C.bg3},${C.bg2})`, padding:'20px', display:'flex', flexDirection:'column', alignItems:'center', gap:8 }}>
                <div style={{ fontSize:40 }}>{g.icon}</div>
                {isEditing ? (
                  <input value={g.name} onChange={e => updateGift(g.id, {name:e.target.value})} style={{ background:'transparent', border:`1px solid ${C.gold}`, borderRadius:6, padding:'3px 8px', fontSize:14, fontWeight:700, color:C.snow, textAlign:'center', outline:'none', width:'100%', boxSizing:'border-box' }} />
                ) : (
                  <div style={{ fontSize:14, fontWeight:700, color:C.snow }}>{g.name}</div>
                )}
              </div>
              <div style={{ padding:'10px 14px' }}>
                {isEditing ? (
                  <div style={{ display:'flex', gap:6, alignItems:'center', marginBottom:8 }}>
                    <span style={{ fontSize:11, color:C.dim }}>¢</span>
                    <input type="number" value={g.priceCents} onChange={e => updateGift(g.id, {priceCents:Math.max(1,parseInt(e.target.value,10)||1)})} style={{ flex:1, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:6, padding:'5px 8px', fontSize:13, color:C.snow, outline:'none' }} />
                  </div>
                ) : (
                  <div style={{ display:'flex', justifyContent:'space-between', marginBottom:8 }}>
                    <span style={{ fontFamily:"'Orbitron'", fontSize:15, fontWeight:700, color:C.gold }}>${(g.priceCents/100).toFixed(2)}</span>
                    <span style={{ fontSize:10, color:C.emerald }}>You earn ${(take/100).toFixed(2)}</span>
                  </div>
                )}
                <div style={{ display:'flex', gap:6 }}>
                  <button onClick={() => setEditingId(isEditing?null:g.id)} style={{ flex:1, background:isEditing?`${C.gold}22`:C.bg3, border:`1px solid ${isEditing?C.gold:C.border}`, color:isEditing?C.gold:C.ghost, borderRadius:7, padding:'5px 0', fontSize:10, fontWeight:700, cursor:'pointer' }}>{isEditing?'✓ Save':'✏ Edit'}</button>
                  <button onClick={() => updateGift(g.id, {active:!g.active})} style={{ flex:1, background:g.active?`${C.emerald}18`:C.bg3, border:`1px solid ${g.active?C.emerald:C.border}`, color:g.active?C.emerald:C.ghost, borderRadius:7, padding:'5px 0', fontSize:10, fontWeight:700, cursor:'pointer' }}>{g.active?'ON':'OFF'}</button>
                  <button onClick={() => {
                    setGifts(gs => gs.filter(x => x.id!==g.id));
                    if (token) fetch(`/api/gift-shop/${g.id}`, { method:'DELETE', headers:{ Authorization:`Bearer ${token}` } }).catch(()=>{});
                  }} style={{ background:C.bg3, border:`1px solid ${C.border}`, color:C.dim, borderRadius:7, padding:'5px 8px', fontSize:10, cursor:'pointer' }}>🗑</button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// DASHBOARD PAGE
// ═══════════════════════════════════════════════════════════════════════════════

export function DashboardPage() {
  const app = useApp();
  const totalRevenue = app?.totalRevenue ?? 0;
  const [nextStream, setNextStream] = useState<{ title: string; startMs: number } | null>(null);
  const [countdown, setCountdown] = useState(0);
  const nextStreamMsRef = useRef(0);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch('/api/schedule', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then((d: { data?: Array<{ title: string; start_time: string }> }) => {
        const upcoming = (d.data ?? []).filter(s => new Date(s.start_time).getTime() > Date.now());
        if (upcoming.length > 0) {
          const ms = new Date(upcoming[0].start_time).getTime();
          nextStreamMsRef.current = ms;
          setNextStream({ title: upcoming[0].title, startMs: ms });
          setCountdown(Math.max(0, Math.floor((ms - Date.now()) / 1000)));
        }
      }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!nextStream) return;
    const id = setInterval(() => setCountdown(Math.max(0, Math.floor((nextStreamMsRef.current - Date.now()) / 1000))), 1000);
    return () => clearInterval(id);
  }, [nextStream]);
  const [dashBackdropId] = useState<string | null>(() => {
    try { return localStorage.getItem('sw-active-backdrop'); } catch { return null; }
  });
  const [dashStreamKey] = useState(() => { try { return !!localStorage.getItem('sw-stream-key'); } catch { return false; } });
  const activeBdrop = BACKDROPS.find(b => b.id === dashBackdropId) ?? null;

  const [liveViewers, setLiveViewers] = useState(0);
  const [sessionTipCents, setSessionTipCents] = useState(0);
  const [peakViewers, setPeakViewers] = useState(0);
  const [sessionSecs, setSessionSecs] = useState(0);
  const [dashIsLive, setDashIsLive] = useState(false);
  const prevLiveRef = useRef(false);
  const [lastSession, setLastSession] = useState<{ secs:number; peak:number; tipCents:number } | null>(null);
  const [recentActivity, setRecentActivity] = useState<NotifItem[]>(DEMO_NOTIFS.slice(0, 5));

  useEffect(() => {
    if (prevLiveRef.current && !dashIsLive) {
      setLastSession({ secs: sessionSecs, peak: peakViewers, tipCents: sessionTipCents });
    }
    prevLiveRef.current = dashIsLive;
  }, [dashIsLive, sessionSecs, peakViewers, sessionTipCents]);

  useEffect(() => {
    const key = (() => { try { return localStorage.getItem('sw-stream-key'); } catch { return null; } })();
    if (!key) return;
    const es = new EventSource(`/api/ingest/watch/${encodeURIComponent(key)}`);
    es.onmessage = (e) => {
      try {
        const d = JSON.parse(e.data as string) as { live?: boolean; viewers?: number };
        if (d.live !== undefined) setDashIsLive(d.live);
        if (d.viewers !== undefined) {
          setLiveViewers(d.viewers);
          setPeakViewers(p => Math.max(p, d.viewers ?? 0));
        }
      } catch {}
    };
    const socket = socketService.connect();
    socket.emit('room:join', `stream:${key}`);
    const onTip = (data: { amountCents?: number; user?: string }) => {
      if (data.amountCents) setSessionTipCents(c => c + data.amountCents!);
      setRecentActivity(prev => [{
        id: `rt-${Date.now()}`,
        type: 'tip',
        user: data.user || 'Someone',
        detail: `tipped $${((data.amountCents ?? 0) / 100).toFixed(2)}`,
        ts: 'just now',
        read: false,
      }, ...prev.slice(0, 4)]);
    };
    socketService.on('tip:received', onTip);
    return () => { es.close(); socketService.off('tip:received', onTip); };
  }, []);

  useEffect(() => {
    if (!dashIsLive) return;
    const iv = setInterval(() => setSessionSecs(s => s + 1), 1000);
    return () => clearInterval(iv);
  }, [dashIsLive]);

  const fmtSession = (s: number) => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h > 0 ? `${h}h ${String(m).padStart(2,'0')}m` : `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
  };

  const fmtCD = (s: number) => {
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return d > 0 ? `${d}d ${h}h ${m}m` : `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
  };

  const DASH_STATS = [
    { label: dashIsLive ? "Session Tips"   : "Today's Revenue", value: dashIsLive ? `$${(sessionTipCents/100).toFixed(2)}` : `$${(totalRevenue/100).toFixed(2)}`, icon:'💰', color:C.gold    },
    { label: dashIsLive ? 'Live Viewers'   : 'Live Viewers',    value: dashIsLive ? String(liveViewers)                    : '0',                                   icon:'👁',  color:C.emerald },
    { label: dashIsLive ? 'Peak Viewers'   : 'New Subs',        value: dashIsLive ? String(peakViewers)                   : '0',                                   icon: dashIsLive ? '📈' : '🎁', color:C.violet  },
    { label: dashIsLive ? 'On Air'         : 'Next Stream',     value: dashIsLive ? fmtSession(sessionSecs)               : fmtCD(countdown),                     icon: dashIsLive ? '⏱' : '📅', color:C.sky     },
  ];

  const QUICK = [
    { label:'🎬 Go Live',    page:'panel',      variant:'gold'   as const },
    { label:'📊 Analytics', page:'analytics',  variant:'ghost'  as const },
    { label:'📅 Schedule',  page:'schedule',   variant:'ghost'  as const },
    { label:'🏆 Leaderboard',page:'leaderboard',variant:'ghost' as const },
  ];

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div>
        <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>🏠 HOME</div>
        <div style={{ fontSize:12, color:C.dim }}>Welcome back, {app?.username ?? 'Creator'}</div>
      </div>

      {/* Session end recap */}
      {lastSession && (
        <div style={{ background:`linear-gradient(135deg,${C.gold}18,${C.bg2})`, border:`1px solid ${C.gold}44`, borderRadius:14, padding:'16px 20px', marginBottom:0, position:'relative' }}>
          <button onClick={() => setLastSession(null)} style={{ position:'absolute', top:10, right:12, background:'transparent', border:'none', color:C.dim, fontSize:16, cursor:'pointer', lineHeight:1 }}>✕</button>
          <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:10 }}>
            <span style={{ fontSize:22 }}>🏆</span>
            <div style={{ fontFamily:"'Bebas Neue'", fontSize:18, color:C.gold, letterSpacing:1 }}>SESSION RECAP</div>
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:10 }}>
            {[
              { label:'Duration',  value: fmtSession(lastSession.secs), icon:'⏱' },
              { label:'Peak Viewers', value: String(lastSession.peak),  icon:'👁' },
              { label:'Tips Earned',  value: `$${(lastSession.tipCents/100).toFixed(2)}`, icon:'💰' },
            ].map(s => (
              <div key={s.label} style={{ background:C.bg3, borderRadius:10, padding:'10px 14px', textAlign:'center' }}>
                <div style={{ fontSize:20, marginBottom:4 }}>{s.icon}</div>
                <div style={{ fontSize:16, fontWeight:700, color:C.snow, fontFamily:"'Bebas Neue'", letterSpacing:.5 }}>{s.value}</div>
                <div style={{ fontSize:9, color:C.dim, marginTop:2 }}>{s.label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Stream status */}
      <div style={{ background: dashIsLive ? `linear-gradient(135deg,${C.crimson}18,${C.bg2})` : `linear-gradient(135deg,${C.bg2},${C.bg3})`, border:`1px solid ${dashIsLive ? C.crimson+'44' : C.border}`, borderRadius:14, padding:'16px 20px', display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:12 }}>
        <div style={{ display:'flex', alignItems:'center', gap:12 }}>
          <div style={{ width:12, height:12, borderRadius:99, background: dashIsLive ? C.crimson : C.dim, boxShadow: dashIsLive ? `0 0 8px ${C.crimson}` : 'none', animation: dashIsLive ? 'livePulse 1.4s ease infinite' : 'none' }} />
          <div>
            <div style={{ fontSize:16, fontFamily:"'Bebas Neue'", color: dashIsLive ? C.crimson : C.ghost, letterSpacing:1 }}>{dashIsLive ? '● LIVE NOW' : 'OFFLINE'}</div>
            <div style={{ fontSize:10, color:C.dim }}>
              {dashIsLive
                ? <span style={{ color:C.ghost }}>{liveViewers.toLocaleString()} viewers · {fmtSession(sessionSecs)} on air</span>
                : <>Head to PANEL to start streaming ·{' '}<button className="sw-inline" onClick={() => app?.navigate?.('streamkey')} style={{ background:'transparent', border:'none', color:C.sky, fontSize:10, cursor:'pointer', padding:0, textDecoration:'underline' }}>🔑 RTMP key →</button></>}
            </div>
          </div>
        </div>
        <Btn variant={dashIsLive ? 'burgundy' : 'gold'} size="sm" onClick={() => app?.navigate?.('panel')}>{dashIsLive ? '📡 Manage' : '🎬 Go Live'}</Btn>
      </div>

      {/* Go Live pre-flight checklist */}
      <Card>
        <Lbl>GO LIVE PRE-FLIGHT</Lbl>
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
          {/* Backdrop thumbnail */}
          <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 12px', background:C.bg3, border:`1px solid ${activeBdrop?C.emerald+'44':C.border}`, borderRadius:9 }}>
            <div style={{ width:64, height:36, borderRadius:5, overflow:'hidden', flexShrink:0, border:`1px solid ${C.border}` }}>
              {activeBdrop ? (
                <CanvasThumb accent={activeBdrop.accent} width={64} height={36} />
              ) : (
                <div style={{ width:'100%', height:'100%', background:C.bg2, display:'flex', alignItems:'center', justifyContent:'center', fontSize:11 }}>🌑</div>
              )}
            </div>
            <div>
              <div style={{ fontSize:10, fontWeight:700, color:activeBdrop?C.emerald:C.dim }}>{activeBdrop?'✓':'○'} Backdrop</div>
              <div style={{ fontSize:9, color:C.ghost }}>{activeBdrop?.name ?? 'None — set in Panel'}</div>
            </div>
          </div>
          {/* Stream key */}
          <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 12px', background:C.bg3, border:`1px solid ${dashStreamKey?C.emerald+'44':C.amber+'44'}`, borderRadius:9 }}>
            <div style={{ width:36, height:36, borderRadius:8, background:dashStreamKey?`${C.emerald}18`:`${C.amber}18`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:18, flexShrink:0 }}>{dashStreamKey?'🔑':'⚠️'}</div>
            <div>
              <div style={{ fontSize:10, fontWeight:700, color:dashStreamKey?C.emerald:C.amber }}>{dashStreamKey?'✓ Stream Key':'⚠ Stream Key'}</div>
              <div style={{ fontSize:9, color:C.ghost }}>{dashStreamKey?'RTMP key saved':'Set key → Stream Key'}</div>
            </div>
          </div>
          {/* Camera */}
          <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 12px', background:C.bg3, border:`1px solid ${C.emerald}44`, borderRadius:9 }}>
            <div style={{ width:36, height:36, borderRadius:8, background:`${C.emerald}18`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:18, flexShrink:0 }}>📷</div>
            <div>
              <div style={{ fontSize:10, fontWeight:700, color:C.emerald }}>✓ Camera</div>
              <div style={{ fontSize:9, color:C.ghost }}>Configured in Panel</div>
            </div>
          </div>
          {/* Destination */}
          <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 12px', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:9 }}>
            <div style={{ width:36, height:36, borderRadius:8, background:`${C.ghost}12`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:18, flexShrink:0 }}>🔀</div>
            <div>
              <div style={{ fontSize:10, fontWeight:700, color:C.ghost }}>○ Destinations</div>
              <div style={{ fontSize:9, color:C.ghost }}>Set up in Destinations</div>
            </div>
          </div>
        </div>
      </Card>

      {/* KPI strip */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(140px,1fr))', gap:10 }}>
        {DASH_STATS.map(s => (
          <div key={s.label} style={{ background:C.bg2, border:`1px solid ${s.color}22`, borderRadius:12, padding:'14px 16px' }}>
            <div style={{ fontSize:22, marginBottom:6 }}>{s.icon}</div>
            <div style={{ fontFamily:"'Orbitron'", fontSize:17, fontWeight:700, color:s.color, marginBottom:3 }}>{s.value}</div>
            <div style={{ fontSize:10, color:C.dim }}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* Quick actions */}
      <Card>
        <Lbl>QUICK ACTIONS</Lbl>
        <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
          {QUICK.map(q => (
            <Btn key={q.page} variant={q.variant} size="sm" onClick={() => app?.navigate?.(q.page)}>{q.label}</Btn>
          ))}
        </div>
      </Card>

      {/* Next stream */}
      {nextStream && (
        <Card>
          <Lbl>NEXT SCHEDULED STREAM</Lbl>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:10 }}>
            <div>
              <div style={{ fontSize:14, fontWeight:700, color:C.snow, marginBottom:3 }}>{nextStream.title}</div>
              <div style={{ fontSize:11, color:C.dim }}>📅 {new Date(nextStream.startMs).toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' })} · {new Date(nextStream.startMs).toLocaleTimeString('en-US', { hour:'numeric', minute:'2-digit' })}</div>
            </div>
            <div style={{ textAlign:'right' }}>
              <div style={{ fontFamily:"'Orbitron'", fontSize:20, fontWeight:700, color:C.gold }}>{fmtCD(countdown)}</div>
              <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'" }}>TIME REMAINING</div>
            </div>
          </div>
        </Card>
      )}

      {/* Recent activity */}
      <Card>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:12 }}>
          <Lbl>RECENT ACTIVITY</Lbl>
          <Btn variant="ghost" size="sm" onClick={() => app?.navigate?.('notifications')}>See all →</Btn>
        </div>
        <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
          {recentActivity.map(n => {
            const meta = NOTIF_META[n.type];
            return (
              <div key={n.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'9px 12px', background:n.read?C.bg3:`${meta.color}0A`, border:`1px solid ${n.read?C.border:meta.color+'22'}`, borderRadius:9 }}>
                <span style={{ fontSize:16 }}>{meta.icon}</span>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:12, color:C.snow, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}><span style={{ fontWeight:700, color:meta.color }}>{n.user}</span> {n.detail}</div>
                </div>
                <div style={{ fontSize:9, color:C.dim, flexShrink:0 }}>{n.ts}</div>
                {!n.read && <div style={{ width:6, height:6, borderRadius:99, background:meta.color, flexShrink:0 }} />}
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// CHAT MODERATION PAGE
// ═══════════════════════════════════════════════════════════════════════════════

interface ChatCmd { id?: string; trigger: string; response: string; }

function loadChatModLS<T>(key: string, def: T): T {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : def; } catch { return def; }
}

export function ChatModPage() {
  const [slowMode, setSlowMode] = useState(() => loadChatModLS('sw-chatmod-slow', false));
  const [slowDelay, setSlowDelay] = useState(() => loadChatModLS('sw-chatmod-slow-delay', 5));
  const [subOnly, setSubOnly] = useState(() => loadChatModLS('sw-chatmod-subonly', false));
  const [emoteOnly, setEmoteOnly] = useState(() => loadChatModLS('sw-chatmod-emoteonly', false));
  const [bannedWords, setBannedWords] = useState<string[]>(() => loadChatModLS('sw-chatmod-banned-words', ['spam', 'bot', 'scam', 'gg ez']));
  const [wordInput, setWordInput] = useState('');
  const [bannedUsers, setBannedUsers] = useState<string[]>(() => loadChatModLS('sw-chatmod-banned-users', ['@troll_123', '@spam_bot']));
  const [banInput, setBanInput] = useState('');
  const [mods, setMods] = useState<string[]>(() => loadChatModLS('sw-chatmod-mods', ['@OfficialMod1', '@BibleBoss', '@ChessKing22']));
  const [modInput, setModInput] = useState('');
  const [commands, setCommands] = useState<ChatCmd[]>([]);
  const [cmdTrigger, setCmdTrigger] = useState('');
  const [cmdResponse, setCmdResponse] = useState('');

  const persistLS = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch('/api/chat-commands', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then((d: { data: Array<{ id: string; trigger: string; response: string }> }) => {
        if (d.data?.length) setCommands(d.data);
      })
      .catch(() => {});
  }, []);

  const addCmd = async () => {
    const t = cmdTrigger.trim().toLowerCase();
    const r = cmdResponse.trim();
    if (!t.startsWith('!') || !r || commands.some(c => c.trigger === t)) return;
    const token = localStorage.getItem('token');
    let id: string | undefined;
    if (token) {
      try {
        const res = await fetch('/api/chat-commands', { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` }, body: JSON.stringify({ trigger:t, response:r }) });
        const json = await res.json() as { data?: { id: string } };
        id = json.data?.id;
      } catch {}
    }
    setCommands(cs => [...cs, { id, trigger:t, response:r }]);
    setCmdTrigger(''); setCmdResponse('');
  };

  const deleteCmd = (cmd: ChatCmd) => {
    if (cmd.id) {
      const token = localStorage.getItem('token');
      if (token) fetch(`/api/chat-commands/${cmd.id}`, { method:'DELETE', headers:{ Authorization:`Bearer ${token}` } }).catch(()=>{});
    }
    setCommands(cs => cs.filter(c => c.trigger !== cmd.trigger));
  };

  const addWord = () => {
    const w = wordInput.trim().toLowerCase();
    if (w && !bannedWords.includes(w)) {
      const next = [...bannedWords, w];
      setBannedWords(next);
      persistLS('sw-chatmod-banned-words', next);
    }
    setWordInput('');
  };
  const removeWord = (w: string) => {
    const next = bannedWords.filter(x => x !== w);
    setBannedWords(next);
    persistLS('sw-chatmod-banned-words', next);
  };
  const addBan = () => {
    const u = banInput.trim();
    if (u && !bannedUsers.includes(u)) {
      const next = [...bannedUsers, u];
      setBannedUsers(next);
      persistLS('sw-chatmod-banned-users', next);
    }
    setBanInput('');
  };
  const removeBan = (u: string) => {
    const next = bannedUsers.filter(x => x !== u);
    setBannedUsers(next);
    persistLS('sw-chatmod-banned-users', next);
  };
  const addMod = () => {
    const m = modInput.trim();
    if (m && !mods.includes(m)) {
      const next = [...mods, m];
      setMods(next);
      persistLS('sw-chatmod-mods', next);
    }
    setModInput('');
  };
  const removeMod = (m: string) => {
    const next = mods.filter(x => x !== m);
    setMods(next);
    persistLS('sw-chatmod-mods', next);
  };

  const ToggleRow = ({ label, icon, on, onToggle }: { label:string; icon:string; on:boolean; onToggle:()=>void }) => (
    <div style={{ display:'flex', alignItems:'center', gap:12, padding:'11px 0', borderBottom:`1px solid ${C.border}` }}>
      <span style={{ fontSize:18, width:28, textAlign:'center' }}>{icon}</span>
      <span style={{ flex:1, fontSize:13, color:C.snow }}>{label}</span>
      <button onClick={onToggle} style={{ background:on?`${C.emerald}22`:C.bg3, border:`1px solid ${on?C.emerald:C.border}`, color:on?C.emerald:C.ghost, borderRadius:7, padding:'4px 14px', fontSize:11, cursor:'pointer', fontWeight:700, minWidth:46 }}>{on?'ON':'OFF'}</button>
    </div>
  );

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div>
        <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>🛡 CHAT MOD</div>
        <div style={{ fontSize:12, color:C.dim }}>Manage your chat environment and moderation settings</div>
      </div>

      <Card>
        <Lbl>STREAM SETTINGS</Lbl>
        <ToggleRow label="Slow Mode" icon="⏱" on={slowMode} onToggle={() => { const v = !slowMode; setSlowMode(v); persistLS('sw-chatmod-slow', v); }} />
        {slowMode && (
          <div style={{ display:'flex', gap:6, padding:'8px 0 4px', paddingLeft:40 }}>
            <div style={{ fontSize:10, color:C.dim, alignSelf:'center', marginRight:4 }}>Delay:</div>
            {[3,5,10,30].map(d => (
              <button key={d} onClick={() => { setSlowDelay(d); persistLS('sw-chatmod-slow-delay', d); }} style={{ background:slowDelay===d?`${C.violet}22`:C.bg3, border:`1px solid ${slowDelay===d?C.violet:C.border}`, color:slowDelay===d?C.violet:C.ghost, borderRadius:6, padding:'4px 12px', fontSize:11, fontWeight:700, cursor:'pointer' }}>{d}s</button>
            ))}
          </div>
        )}
        <ToggleRow label="Subscriber-Only Mode" icon="🎁" on={subOnly} onToggle={() => { const v = !subOnly; setSubOnly(v); persistLS('sw-chatmod-subonly', v); }} />
        <div style={{ borderBottom:'none' }}>
          <ToggleRow label="Emote-Only Mode" icon="😀" on={emoteOnly} onToggle={() => { const v = !emoteOnly; setEmoteOnly(v); persistLS('sw-chatmod-emoteonly', v); }} />
        </div>
      </Card>

      <Card>
        <Lbl>BANNED WORDS</Lbl>
        <div style={{ display:'flex', flexWrap:'wrap', gap:6, marginBottom:10 }}>
          {bannedWords.map(w => (
            <div key={w} style={{ background:`${C.crimson}18`, border:`1px solid ${C.crimson}44`, borderRadius:7, padding:'3px 10px', display:'flex', alignItems:'center', gap:6 }}>
              <span style={{ fontSize:11, color:C.crimson, fontFamily:"'IBM Plex Mono'" }}>{w}</span>
              <button onClick={() => removeWord(w)} style={{ background:'none', border:'none', color:C.crimson, cursor:'pointer', fontSize:12, padding:0, lineHeight:1 }}>×</button>
            </div>
          ))}
        </div>
        <div style={{ display:'flex', gap:8 }}>
          <input value={wordInput} onChange={e => setWordInput(e.target.value)} onKeyDown={e => e.key==='Enter' && addWord()} placeholder="Add word or phrase…" style={{ flex:1, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'8px 12px', fontSize:12, color:C.snow, outline:'none' }} />
          <Btn variant="ghost" size="sm" onClick={addWord}>+ Add</Btn>
        </div>
      </Card>

      <Card>
        <Lbl>BANNED USERS</Lbl>
        <div style={{ display:'flex', flexDirection:'column', gap:6, marginBottom:10 }}>
          {bannedUsers.map(u => (
            <div key={u} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 12px', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:9 }}>
              <span style={{ flex:1, fontSize:12, color:C.snow, fontFamily:"'IBM Plex Mono'" }}>{u}</span>
              <Btn variant="ghost" size="sm" style={{ color:C.emerald }} onClick={() => removeBan(u)}>Unban</Btn>
            </div>
          ))}
        </div>
        <div style={{ display:'flex', gap:8 }}>
          <input value={banInput} onChange={e => setBanInput(e.target.value)} onKeyDown={e => e.key==='Enter' && addBan()} placeholder="@username to ban…" style={{ flex:1, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'8px 12px', fontSize:12, color:C.snow, outline:'none' }} />
          <Btn variant="ghost" size="sm" style={{ color:C.crimson }} onClick={addBan}>Ban</Btn>
        </div>
      </Card>

      <Card>
        <Lbl>MODERATORS</Lbl>
        <div style={{ display:'flex', flexDirection:'column', gap:6, marginBottom:10 }}>
          {mods.map(m => (
            <div key={m} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 12px', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:9 }}>
              <div style={{ width:32, height:32, borderRadius:9, background:`${C.violet}22`, border:`1px solid ${C.violet}44`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:13, fontWeight:700, color:C.violet, flexShrink:0 }}>{(m[1]??'?').toUpperCase()}</div>
              <span style={{ flex:1, fontSize:12, color:C.snow }}>{m}</span>
              <span style={{ fontSize:9, background:`${C.violet}22`, color:C.violet, borderRadius:5, padding:'2px 7px', fontWeight:700 }}>MOD</span>
              <Btn variant="ghost" size="sm" style={{ color:C.dim }} onClick={() => removeMod(m)}>✕</Btn>
            </div>
          ))}
        </div>
        <div style={{ display:'flex', gap:8 }}>
          <input value={modInput} onChange={e => setModInput(e.target.value)} onKeyDown={e => e.key==='Enter' && addMod()} placeholder="@username to add as mod…" style={{ flex:1, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'8px 12px', fontSize:12, color:C.snow, outline:'none' }} />
          <Btn variant="violet" size="sm" onClick={addMod}>+ Add Mod</Btn>
        </div>
      </Card>

      <Card>
        <Lbl>CHAT COMMANDS</Lbl>
        <div style={{ fontSize:11, color:C.dim, marginBottom:10 }}>Custom !commands that auto-respond when viewers type them in chat</div>
        <div style={{ display:'flex', flexDirection:'column', gap:6, marginBottom:10 }}>
          {commands.map(c => (
            <div key={c.trigger} style={{ display:'flex', alignItems:'center', gap:10, padding:'9px 12px', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:9 }}>
              <span style={{ fontFamily:"'IBM Plex Mono'", fontSize:11, color:C.amber, minWidth:88, flexShrink:0 }}>{c.trigger}</span>
              <span style={{ flex:1, fontSize:11, color:C.ghost }}>→ {c.response}</span>
              <button onClick={() => deleteCmd(c)} style={{ background:'none', border:'none', color:C.dim, cursor:'pointer', fontSize:14, padding:0, lineHeight:1 }}>×</button>
            </div>
          ))}
        </div>
        <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
          <div style={{ display:'flex', gap:6 }}>
            <input value={cmdTrigger} onChange={e => setCmdTrigger(e.target.value)} placeholder="!command" style={{ width:110, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'8px 10px', fontSize:12, color:C.amber, outline:'none', fontFamily:"'IBM Plex Mono'" }} />
            <input value={cmdResponse} onChange={e => setCmdResponse(e.target.value)} onKeyDown={e => e.key==='Enter' && addCmd()} placeholder="Response text…" style={{ flex:1, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'8px 12px', fontSize:12, color:C.snow, outline:'none' }} />
            <Btn variant="ghost" size="sm" onClick={addCmd}>+ Add</Btn>
          </div>
          <div style={{ display:'flex', flexWrap:'wrap', gap:5, marginTop:2 }}>
            {['!discord','!merch','!schedule','!socials','!donate','!clip'].map(preset => (
              <button key={preset} onClick={() => setCmdTrigger(preset)} style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:6, padding:'3px 10px', fontSize:9, color:C.ghost, cursor:'pointer', fontFamily:"'IBM Plex Mono'" }}>{preset}</button>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// RECORDINGS PAGE
// ═══════════════════════════════════════════════════════════════════════════════

interface RecordingSession {
  id: string; title: string; date: string; durationMins: number;
  status: 'complete' | 'failed' | 'live'; sizeMB: number; retentionDays: number;
}

const DEMO_RECORDINGS: RecordingSession[] = [
  { id:'rec1', title:'Washington Classic 2026',  date:'Dec 10, 2026', durationMins:154, status:'complete', sizeMB:4820, retentionDays:29 },
  { id:'rec2', title:'Members Q&A — Dec 8',       date:'Dec 8, 2026',  durationMins:72,  status:'complete', sizeMB:2240, retentionDays:27 },
  { id:'rec3', title:'Friday Night Stream',       date:'Dec 5, 2026',  durationMins:210, status:'complete', sizeMB:6400, retentionDays:24 },
  { id:'rec4', title:'PK Battle Special',         date:'Nov 28, 2026', durationMins:95,  status:'complete', sizeMB:2900, retentionDays:17 },
  { id:'rec5', title:'Late Night Q&A',            date:'Nov 15, 2026', durationMins:88,  status:'complete', sizeMB:2700, retentionDays:4  },
];

export function RecordingsPage() {
  const [recordings, setRecordings] = useState<RecordingSession[]>(DEMO_RECORDINGS);
  const [recsLoading, setRecsLoading] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const app = useApp();

  useEffect(() => {
    const token = (() => { try { return localStorage.getItem('token'); } catch { return null; } })();
    const key = (() => { try { return localStorage.getItem('sw-stream-key'); } catch { return null; } })();
    if (!token || !key) return;
    setRecsLoading(true);
    fetch(`/api/recordings?streamKey=${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null)
      .then((d: { data: Array<{ id:string; started_at:string; ended_at:string|null; chunk_count:number; total_bytes:number; retain_until:string|null }> } | null) => {
        if (!d?.data) return;
        const now = Date.now();
        setRecordings(d.data.map(r => ({
          id: r.id,
          title: `Stream — ${new Date(r.started_at).toLocaleDateString('en-US',{ month:'short', day:'numeric', year:'numeric' })}`,
          date: new Date(r.started_at).toLocaleDateString('en-US',{ month:'short', day:'numeric', year:'numeric' }),
          durationMins: Math.max(1, Math.floor(r.chunk_count * 5)),
          status: r.ended_at ? 'complete' : 'live',
          sizeMB: Math.floor((r.total_bytes ?? 0) / (1024 * 1024)),
          retentionDays: r.retain_until
            ? Math.max(0, Math.floor((new Date(r.retain_until).getTime() - now) / 86400000))
            : 30,
        })));
      })
      .catch(() => {})
      .finally(() => setRecsLoading(false));
  }, []);

  const deleteRecording = async (id: string) => {
    const token = (() => { try { return localStorage.getItem('token'); } catch { return null; } })();
    if (token) {
      try { await fetch(`/api/recordings/${id}`, { method:'DELETE', headers: { Authorization: `Bearer ${token}` } }); } catch {}
    }
    setRecordings(rs => rs.filter(r => r.id !== id));
    setDeleteConfirm(null);
  };

  const fmtMins = (m: number) => `${Math.floor(m/60)}h ${m%60}m`;
  const fmtSize = (mb: number) => mb >= 1024 ? `${(mb/1024).toFixed(1)} GB` : `${mb} MB`;
  const retColor = (d: number) => d < 1 ? C.crimson : d < 7 ? C.amber : C.emerald;
  const totalMB = recordings.reduce((s, r) => s + r.sizeMB, 0);

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:10 }}>
        <div>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>⏺ RECORDINGS</div>
          <div style={{ fontSize:12, color:C.dim }}>{recsLoading ? 'Loading…' : `${recordings.length} sessions · ${fmtSize(totalMB)} total · 30-day retention`}</div>
        </div>
        {recordings.filter(r => r.retentionDays < 7).length > 0 && (
          <div style={{ fontSize:10, color:C.amber, background:`${C.amber}18`, border:`1px solid ${C.amber}44`, borderRadius:7, padding:'5px 12px' }}>⚠ Expiring soon: {recordings.filter(r => r.retentionDays < 7).length}</div>
        )}
      </div>

      <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
        {recordings.map(r => {
          const rc = retColor(r.retentionDays);
          return (
            <div key={r.id} style={{ background:C.bg2, border:`1px solid ${r.retentionDays < 7 ? rc+'44' : C.border}`, borderRadius:14, padding:'16px 18px' }}>
              <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', flexWrap:'wrap', gap:10, marginBottom:12 }}>
                <div>
                  <div style={{ fontSize:14, fontWeight:700, color:C.snow, marginBottom:3 }}>{r.title}</div>
                  <div style={{ display:'flex', gap:10, alignItems:'center', flexWrap:'wrap' }}>
                    <span style={{ fontSize:10, color:C.dim }}>📅 {r.date}</span>
                    <span style={{ fontSize:10, color:C.dim }}>⏱ {fmtMins(r.durationMins)}</span>
                    <span style={{ fontSize:10, color:C.dim }}>💾 {fmtSize(r.sizeMB)}</span>
                    <span style={{ background:`${rc}22`, color:rc, borderRadius:5, padding:'1px 8px', fontSize:9, fontWeight:800 }}>
                      {r.retentionDays < 1 ? '⚠ EXPIRING TODAY' : r.retentionDays < 7 ? `⚠ ${r.retentionDays}d left` : `✓ ${r.retentionDays}d left`}
                    </span>
                  </div>
                </div>
                <span style={{ background:r.status==='complete'?`${C.emerald}22`:`${C.amber}22`, color:r.status==='complete'?C.emerald:C.amber, borderRadius:6, padding:'2px 10px', fontSize:9, fontWeight:800, flexShrink:0 }}>
                  {r.status.toUpperCase()}
                </span>
              </div>
              <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                <Btn variant="ghost" size="sm" onClick={() => window.open(`https://seewhylive.online/api/recordings/${r.id}/download`)}>⬇ Download</Btn>
                <Btn variant="ghost" size="sm" onClick={() => app?.navigate?.('clips')}>✂ Create Clip</Btn>
                {deleteConfirm === r.id ? (
                  <>
                    <Btn variant="burgundy" size="sm" onClick={() => deleteRecording(r.id)}>Confirm Delete</Btn>
                    <Btn variant="ghost" size="sm" onClick={() => setDeleteConfirm(null)}>Cancel</Btn>
                  </>
                ) : (
                  <Btn variant="ghost" size="sm" onClick={() => setDeleteConfirm(r.id)}>🗑 Delete</Btn>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {recordings.length === 0 && (
        <div style={{ textAlign:'center', padding:'40px 0' }}>
          <div style={{ fontSize:36, marginBottom:12 }}>⏺</div>
          <div style={{ fontSize:13, color:C.ghost }}>No recordings yet</div>
          <div style={{ fontSize:11, color:C.dim, marginTop:4 }}>Recordings appear here automatically when you go live</div>
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// STREAM KEY PAGE
// ═══════════════════════════════════════════════════════════════════════════════

const SW_SOFTWARE_GUIDES = {
  obs: [
    { label:'Service',    value:'Custom RTMP'                      },
    { label:'Server',     value:'rtmp://seewhylive.online/live'    },
    { label:'Stream Key', value:'<your stream key>'                },
  ],
  streamlabs: [
    { label:'Stream Type', value:'Custom RTMP'                     },
    { label:'URL',         value:'rtmp://seewhylive.online/live'   },
    { label:'Stream Key',  value:'<your stream key>'               },
  ],
  larix: [
    { label:'URL (with key)', value:'rtmp://seewhylive.online/live/<key>' },
    { label:'Transport',      value:'TCP'                           },
    { label:'Video codec',    value:'H.264'                        },
  ],
} as const;

export function StreamKeyPage() {
  const token = localStorage.getItem('token');
  const [streamKey, setStreamKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rotated, setRotated] = useState(false);
  const [copied, setCopied] = useState<string|null>(null);
  const [testState, setTestState] = useState<null | 'testing' | { reachable: boolean; latencyMs: number }>(null);

  useEffect(() => {
    if (!token) { setLoading(false); return; }
    fetch('/api/stream-key', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => { if (d.success) setStreamKey(d.data.key); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [token]);
  const [softTab, setSoftTab] = useState<'obs'|'streamlabs'|'larix'>('obs');

  const rtmpServer = 'rtmp://seewhylive.online/live';
  const rtmpFull   = `${rtmpServer}/${streamKey}`;
  const whipUrl    = `https://seewhylive.online/api/whip/${streamKey}`;

  const copy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  };

  const runTest = () => {
    if (!token) return;
    setTestState('testing');
    fetch('/api/stream-key/test', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => { if (d.success) setTestState(d.data); else setTestState({ reachable: false, latencyMs: 0 }); })
      .catch(() => setTestState({ reachable: false, latencyMs: 0 }));
  };

  const CopyBtn = ({ text, label }: { text: string; label: string }) => (
    <button onClick={() => copy(text, label)} style={{ background:copied===label?`${C.emerald}22`:C.bg3, border:`1px solid ${copied===label?C.emerald:C.border}`, color:copied===label?C.emerald:C.ghost, borderRadius:7, padding:'4px 12px', fontSize:10, cursor:'pointer', fontWeight:700, flexShrink:0 }}>
      {copied===label ? '✓' : '📋'}
    </button>
  );

  const copyToastVisible = copied !== null;

  const guides = SW_SOFTWARE_GUIDES[softTab];

  if (loading) return <div style={{ color:C.dim, padding:32, textAlign:'center' }}>Loading…</div>;

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      {copyToastVisible && (
        <div style={{ position:'fixed', top:88, right:20, background:C.emerald, color:'#000', borderRadius:9, padding:'9px 18px', fontSize:12, fontWeight:800, zIndex:500, animation:'fadeUp .2s ease', boxShadow:'0 4px 16px rgba(14,207,124,0.3)' }}>
          ✓ Copied to clipboard
        </div>
      )}
      <div>
        <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>🔑 STREAM KEY</div>
        <div style={{ fontSize:12, color:C.dim }}>Your RTMP credentials — keep these private</div>
      </div>

      <Card>
        <Lbl>STREAM KEY</Lbl>
        <div style={{ display:'flex', gap:8, marginBottom:12 }}>
          <div style={{ flex:1, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 13px', fontFamily:"'IBM Plex Mono'", fontSize:11, color:C.sky, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
            {streamKey ? (revealed ? streamKey : '●'.repeat(Math.min(streamKey.length, 28))) : '—'}
          </div>
          <button onClick={() => setRevealed(v => !v)} style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'0 12px', cursor:'pointer', fontSize:14 }}>{revealed ? '🙈' : '👁'}</button>
          <CopyBtn text={streamKey} label="key" />
        </div>
        {!rotating ? (
          <Btn variant="ghost" size="sm" style={{ color:C.amber }} onClick={() => setRotating(true)}>🔄 Rotate Key</Btn>
        ) : (
          <div style={{ background:`${C.crimson}0A`, border:`1px solid ${C.crimson}33`, borderRadius:9, padding:'12px 14px' }}>
            <div style={{ fontSize:12, color:C.snow, marginBottom:10 }}>⚠️ Rotating your key will disconnect any active stream software. Update OBS/Streamlabs after rotating.</div>
            <div style={{ display:'flex', gap:8 }}>
              <Btn variant="ghost" size="sm" style={{ color:C.crimson }} onClick={() => {
            if (!token) return;
            fetch('/api/stream-key/rotate', { method:'POST', headers:{ Authorization:`Bearer ${token}` } })
              .then(r => r.json()).then(d => { if (d.success) setStreamKey(d.data.key); })
              .catch(() => {});
            setRotated(true); setRotating(false); setRevealed(false);
          }}>Confirm Rotate</Btn>
              <Btn variant="ghost" size="sm" onClick={() => setRotating(false)}>Cancel</Btn>
            </div>
          </div>
        )}
        {rotated && <div style={{ fontSize:11, color:C.emerald, marginTop:8 }}>✓ Key rotated — update your streaming software</div>}
        <div style={{ marginTop:12, display:'flex', alignItems:'center', gap:10 }}>
          <button onClick={runTest} disabled={testState === 'testing' || !streamKey} style={{ background:'transparent', border:`1px solid ${C.border}`, color:testState && testState !== 'testing' && (testState as { reachable: boolean; latencyMs: number }).reachable ? C.emerald : C.ghost, borderRadius:8, padding:'6px 14px', fontSize:11, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:6 }}>
            {testState === 'testing' ? '⏳ Testing…' : '🔌 Test Connection'}
          </button>
          {testState && testState !== 'testing' && (
            <div style={{ display:'flex', alignItems:'center', gap:6, fontSize:11 }}>
              <div style={{ width:8, height:8, borderRadius:'50%', background:(testState as { reachable: boolean; latencyMs: number }).reachable ? C.emerald : C.crimson }} />
              <span style={{ color:(testState as { reachable: boolean; latencyMs: number }).reachable ? C.emerald : C.crimson, fontFamily:"'IBM Plex Mono'", fontSize:10 }}>
                {(testState as { reachable: boolean; latencyMs: number }).reachable ? `Ingest reachable · ${(testState as { reachable: boolean; latencyMs: number }).latencyMs}ms` : 'Ingest unreachable — check VPS'}
              </span>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <Lbl>INGEST ENDPOINTS</Lbl>
        {[
          { label:'RTMP Server', value:rtmpServer, id:'server' },
          { label:'Full RTMP URL', value:rtmpFull, id:'full'   },
          { label:'WHIP (Browser)', value:whipUrl, id:'whip'   },
        ].map(row => (
          <div key={row.id} style={{ marginBottom:10 }}>
            <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", marginBottom:4 }}>{row.label}</div>
            <div style={{ display:'flex', gap:8 }}>
              <div style={{ flex:1, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'8px 12px', fontFamily:"'IBM Plex Mono'", fontSize:10, color:C.sky, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{row.value}</div>
              <CopyBtn text={row.value} label={row.id} />
            </div>
          </div>
        ))}
      </Card>

      <Card>
        <Lbl>SOFTWARE SETUP</Lbl>
        <div style={{ display:'flex', gap:4, marginBottom:14, padding:'4px', background:C.bg3, borderRadius:8, alignSelf:'flex-start' }}>
          {(['obs','streamlabs','larix'] as const).map(t => (
            <button key={t} onClick={() => setSoftTab(t)} style={{ background:softTab===t?C.goldSoft:'transparent', border:`1px solid ${softTab===t?C.goldDim:'transparent'}`, color:softTab===t?C.gold:C.ghost, borderRadius:6, padding:'4px 14px', fontSize:11, fontFamily:"'IBM Plex Mono'", fontWeight:700, cursor:'pointer' }}>
              {t==='obs'?'OBS':t==='streamlabs'?'Streamlabs':'Larix'}
            </button>
          ))}
        </div>
        <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
          {guides.map((row, i) => (
            <div key={i} style={{ display:'grid', gridTemplateColumns:'130px 1fr', gap:10, alignItems:'center', padding:'8px 0', borderBottom:i<guides.length-1?`1px solid ${C.border}`:'none' }}>
              <div style={{ fontSize:10, color:C.dim, fontFamily:"'IBM Plex Mono'" }}>{row.label.toUpperCase()}</div>
              <div style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:7, padding:'6px 10px', fontFamily:"'IBM Plex Mono'", fontSize:11, color:C.sky }}>{row.value.includes('<key>') ? row.value.replace('<key>', streamKey) : row.value}</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// PAYWALL PAGE
// ═══════════════════════════════════════════════════════════════════════════════

type PwTier = 'free' | 'fan' | 'supporter' | 'rideordie';
const PW_TIERS: { key: PwTier; label: string; price: string; color: string }[] = [
  { key:'free',      label:'Free',         price:'$0',    color:C.ghost  },
  { key:'fan',       label:'Fan',          price:'$5/mo', color:C.sky    },
  { key:'supporter', label:'Supporter',    price:'$10/mo',color:C.amber  },
  { key:'rideordie', label:'Ride or Die',  price:'$20/mo',color:C.accent },
];
const PW_CONTENT = [
  { key:'live',    label:'Live Streams',      icon:'🔴' },
  { key:'vods',    label:'Recorded VODs',     icon:'📹' },
  { key:'posts',   label:'Video Posts',       icon:'🎞' },
  { key:'audio',   label:'Audio Rooms',       icon:'🎙' },
  { key:'clips',   label:'Exclusive Clips',   icon:'✂' },
] as const;

export function PaywallPage() {
  const [rules, setRules] = useState<Record<string, PwTier>>({ live:'free', vods:'fan', posts:'fan', audio:'supporter', clips:'rideordie' });
  const [preview, setPreview] = useState<number>(30);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch('/api/user-settings', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        if (d.success && d.data?.paywall_rules) {
          setRules(d.data.paywall_rules as Record<string, PwTier>);
        }
      })
      .catch(() => {});
  }, []);

  const setRule = (key: string, tier: PwTier) => setRules(r => ({ ...r, [key]: tier }));
  const save = () => {
    const token = localStorage.getItem('token');
    if (token) {
      fetch('/api/user-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ paywallRules: rules }),
      }).catch(() => {});
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  const tierIndex = (t: PwTier) => PW_TIERS.findIndex(x => x.key===t);
  const tierFor = (key: string) => PW_TIERS.find(t => t.key===rules[key]);

  const gatedCount = Object.values(rules).filter(v => v !== 'free').length;
  const potentialMRR = 500 * 5 + 200 * 10 + 50 * 20;

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div>
        <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>🔒 PAYWALL</div>
        <div style={{ fontSize:12, color:C.dim }}>Gate content by subscriber tier — configure access for each content type</div>
      </div>

      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(140px,1fr))', gap:10 }}>
        {[
          { label:'Gated content types', value:`${gatedCount} / ${PW_CONTENT.length}`, color:C.violet },
          { label:'Potential MRR',        value:`$${(potentialMRR/100).toFixed(0)}`,    color:C.gold   },
          { label:'Creator keep',         value:'90%',                                  color:C.emerald},
        ].map(s => (
          <div key={s.label} style={{ background:C.bg2, border:`1px solid ${s.color}22`, borderRadius:12, padding:'14px 16px' }}>
            <div style={{ fontFamily:"'Orbitron'", fontSize:17, fontWeight:700, color:s.color, marginBottom:4 }}>{s.value}</div>
            <div style={{ fontSize:10, color:C.dim }}>{s.label}</div>
          </div>
        ))}
      </div>

      <Card>
        <Lbl>PREVIEW WINDOW</Lbl>
        <div style={{ fontSize:11, color:C.ghost, marginBottom:10 }}>How long free viewers can watch before the paywall appears</div>
        <div style={{ display:'flex', gap:8 }}>
          {[0, 30, 60, 300].map(s => (
            <button key={s} onClick={() => setPreview(s)} style={{ flex:1, background:preview===s?`${C.violet}22`:C.bg3, border:`1px solid ${preview===s?C.violet:C.border}`, borderRadius:8, padding:'9px 0', fontSize:12, fontWeight:700, color:preview===s?C.violet:C.ghost, cursor:'pointer' }}>
              {s===0?'None':s<60?`${s}s`:s===60?'1 min':'5 min'}
            </button>
          ))}
        </div>
      </Card>

      <Card>
        <Lbl>ACCESS RULES</Lbl>
        <div style={{ display:'flex', flexDirection:'column', gap:0 }}>
          {PW_CONTENT.map((c, ci) => {
            const tf = tierFor(c.key);
            const isGated = rules[c.key] !== 'free';
            return (
              <div key={c.key} style={{ padding:'12px 0', borderBottom:ci<PW_CONTENT.length-1?`1px solid ${C.border}`:'none' }}>
                <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:10 }}>
                  <span style={{ fontSize:18 }}>{c.icon}</span>
                  <span style={{ flex:1, fontSize:13, color:C.snow, fontWeight:600 }}>{c.label}</span>
                  <span style={{ background:isGated?`${tf?.color??C.ghost}22`:C.bg3, color:isGated?tf?.color??C.ghost:C.dim, borderRadius:6, padding:'2px 10px', fontSize:9, fontWeight:800 }}>
                    {isGated ? `🔒 ${tf?.label?.toUpperCase()}+` : '🌐 PUBLIC'}
                  </span>
                </div>
                <div style={{ display:'flex', gap:6, paddingLeft:28 }}>
                  {PW_TIERS.map((t, ti) => (
                    <button key={t.key} onClick={() => setRule(c.key, t.key)} style={{ flex:1, background:rules[c.key]===t.key?`${t.color}22`:C.bg3, border:`1px solid ${rules[c.key]===t.key?t.color:C.border}`, borderRadius:7, padding:'5px 0', fontSize:9, fontWeight:700, color:rules[c.key]===t.key?t.color:C.ghost, cursor:'pointer', opacity:tierIndex(rules[c.key] as PwTier)<ti?0.4:1 }}>{t.label}</button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Btn variant="gold" full onClick={save}>{saved ? '✓ SAVED' : 'SAVE PAYWALL RULES'}</Btn>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// PUBLIC PROFILE PAGE
// ═══════════════════════════════════════════════════════════════════════════════

const PROFILE_AVATAR_COLORS = ['#D4AF37','#A78BFA','#34D399','#FF1564','#38BDF8','#F59E0B','#F87171'] as const;

export function ProfilePage() {
  const app = useApp();
  const token = localStorage.getItem('token');
  const [displayName, setDisplayName] = useState(app?.username ?? 'T-Smooth');
  const [handle, setHandle] = useState('tsmooth');
  const [bio, setBio] = useState('Domino artist & entertainer. Home of the Washington Classic. Live every Friday 🎲');
  const [avatarColor, setAvatarColor] = useState<string>(PROFILE_AVATAR_COLORS[0]);
  const [bannerColor, setBannerColor] = useState<string>('#1a1030');
  const [tipEnabled, setTipEnabled] = useState(true);
  const [subEnabled, setSubEnabled] = useState(true);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!token) return;
    fetch('/api/profile', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        if (d.success && d.data) {
          const p = d.data;
          if (p.handle) setHandle(p.handle);
          if (p.display_name) setDisplayName(p.display_name);
          if (p.bio) setBio(p.bio);
          if (p.avatar_color) setAvatarColor(p.avatar_color);
          if (p.banner_color) setBannerColor(p.banner_color);
          setTipEnabled(p.show_tip_btn ?? true);
          setSubEnabled(p.show_sub_btn ?? true);
        }
      })
      .catch(() => {});
  }, [token]);

  const profileUrl = `https://seewhylive.online/@${handle}`;

  const copyLink = () => { navigator.clipboard.writeText(profileUrl); setCopied(true); setTimeout(() => setCopied(false), 2000); };

  const saveProfile = () => {
    if (token) {
      fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type':'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ handle, displayName, bio, avatarColor, bannerColor, showTipBtn: tipEnabled, showSubBtn: subEnabled }),
      }).catch(() => {});
    }
    setSaved(true); setTimeout(() => setSaved(false), 2500);
  };

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div>
        <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>👤 PUBLIC PROFILE</div>
        <div style={{ fontSize:12, color:C.dim }}>Your creator page — what fans see when they visit your profile</div>
      </div>

      {/* Profile URL card */}
      <Card>
        <Lbl>YOUR PROFILE LINK</Lbl>
        <div style={{ display:'flex', gap:8 }}>
          <div style={{ flex:1, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 13px', fontFamily:"'IBM Plex Mono'", fontSize:11, color:C.sky }}>{profileUrl}</div>
          <Btn variant={copied?'emerald':'ghost'} size="sm" onClick={copyLink}>{copied?'✓ Copied':'📋 Copy'}</Btn>
        </div>
      </Card>

      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16 }}>
        {/* Edit panel */}
        <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
          <Card>
            <Lbl>AVATAR COLOR</Lbl>
            <div style={{ display:'flex', gap:8, flexWrap:'wrap', marginBottom:14 }}>
              {PROFILE_AVATAR_COLORS.map(col => (
                <button key={col} onClick={() => setAvatarColor(col)} style={{ width:32, height:32, borderRadius:10, background:col, border:`2px solid ${avatarColor===col?'#fff':col+'66'}`, cursor:'pointer' }} />
              ))}
            </div>
            <Lbl>HANDLE</Lbl>
            <div style={{ display:'flex', alignItems:'center', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, overflow:'hidden', marginBottom:12 }}>
              <span style={{ padding:'0 10px', fontSize:12, color:C.dim }}>@</span>
              <input value={handle} onChange={e => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g,''))} style={{ flex:1, background:'transparent', border:'none', padding:'9px 0', fontSize:12, color:C.snow, outline:'none', fontFamily:"'IBM Plex Mono'" }} />
            </div>
            <Lbl>DISPLAY NAME</Lbl>
            <input value={displayName} onChange={e => setDisplayName(e.target.value)} style={{ width:'100%', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 13px', fontSize:13, color:C.snow, outline:'none', fontWeight:700, marginBottom:12, boxSizing:'border-box' }} />
            <Lbl>BIO</Lbl>
            <textarea value={bio} onChange={e => setBio(e.target.value)} rows={3} maxLength={160} style={{ width:'100%', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 13px', fontSize:12, color:C.snow, outline:'none', resize:'vertical', fontFamily:'inherit', lineHeight:1.5, boxSizing:'border-box' }} />
            <div style={{ fontSize:9, color:C.dim, textAlign:'right', marginTop:3 }}>{bio.length}/160</div>
          </Card>
          <Card>
            <Lbl>PROFILE FEATURES</Lbl>
            {[
              { label:'Tip button visible',         state:tipEnabled, set:setTipEnabled },
              { label:'Subscribe button visible',   state:subEnabled, set:setSubEnabled },
            ].map(f => (
              <div key={f.label} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'8px 0', borderBottom:`1px solid ${C.border}` }}>
                <span style={{ fontSize:12, color:C.snow }}>{f.label}</span>
                <button onClick={() => f.set(v => !v)} style={{ background:f.state?`${C.emerald}22`:C.bg3, border:`1px solid ${f.state?C.emerald:C.border}`, color:f.state?C.emerald:C.ghost, borderRadius:7, padding:'4px 14px', fontSize:11, cursor:'pointer', fontWeight:700 }}>{f.state?'ON':'OFF'}</button>
              </div>
            ))}
          </Card>
        </div>

        {/* Live preview */}
        <div>
          <div style={{ fontSize:10, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, letterSpacing:'.08em', marginBottom:10 }}>PREVIEW</div>
          <div style={{ background:C.bg1, border:`1px solid ${C.border}`, borderRadius:16, overflow:'hidden' }}>
            <div style={{ height:80, background:bannerColor, display:'flex', alignItems:'flex-end', padding:'0 16px 0 16px' }}>
              <div style={{ display:'flex', gap:8 }}>
                {(['#1a1030','#0D1F2D','#1a2a0d','#2d0a0a','#1a1a2e'] as const).map(col => (
                  <button key={col} onClick={() => setBannerColor(col)} style={{ width:20, height:20, borderRadius:5, background:col, border:`2px solid ${bannerColor===col?'#fff':col+'88'}`, cursor:'pointer', marginBottom:6 }} />
                ))}
              </div>
            </div>
            <div style={{ padding:'16px', marginTop:-24 }}>
              <div style={{ width:56, height:56, borderRadius:16, background:avatarColor, display:'flex', alignItems:'center', justifyContent:'center', fontSize:24, fontWeight:800, color:'#000', border:`3px solid ${C.bg1}`, marginBottom:10 }}>
                {displayName[0]?.toUpperCase()}
              </div>
              <div style={{ fontSize:16, fontWeight:800, color:C.snow }}>{displayName}</div>
              <div style={{ fontSize:11, color:C.dim, marginBottom:8 }}>@{handle}</div>
              <div style={{ fontSize:12, color:C.ghost, lineHeight:1.5, marginBottom:12 }}>{bio}</div>
              <div style={{ display:'flex', gap:6 }}>
                {tipEnabled && <div style={{ background:`${C.gold}22`, border:`1px solid ${C.gold}44`, color:C.gold, borderRadius:8, padding:'6px 14px', fontSize:11, fontWeight:700 }}>💰 Tip</div>}
                {subEnabled && <div style={{ background:`${C.violet}22`, border:`1px solid ${C.violet}44`, color:C.violet, borderRadius:8, padding:'6px 14px', fontSize:11, fontWeight:700 }}>🎁 Subscribe</div>}
              </div>
            </div>
          </div>
        </div>
      </div>

      <Btn variant="gold" full onClick={saveProfile}>{saved ? '✓ SAVED' : '✓ Save Profile'}</Btn>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MEDIA LIBRARY
// ═══════════════════════════════════════════════════════════════════════════════

function CanvasThumb({ gradient, accent, width = 160, height = 90 }: { gradient?: string; accent: string; width?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width, H = canvas.height;
    const src = gradient || `linear-gradient(135deg, ${accent}44, ${accent}11)`;
    const colors = src.match(/#[0-9a-fA-F]{3,8}/g) || [accent, accent + '22'];
    const grd = ctx.createLinearGradient(0, 0, W, H);
    colors.forEach((c, i) => { grd.addColorStop(i / Math.max(colors.length - 1, 1), c); });
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, W, H);
    const vig = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.7);
    vig.addColorStop(0, 'transparent');
    vig.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
  }, [gradient, accent]);
  return <canvas ref={ref} width={width} height={height} style={{ display: 'block', width: '100%', height: '100%' }} />;
}

type AssetCategory = 'backgrounds' | 'overlays' | 'transitions' | 'music';

const LIBRARY_ASSETS = [
  { id:'bg1', cat:'backgrounds' as AssetCategory, name:'Dark Studio',    tags:['dark','minimal'],  accent:C.border,    icon:'🌑' },
  { id:'bg2', cat:'backgrounds' as AssetCategory, name:'Neon City',      tags:['neon','urban'],    accent:'#8B5CF6',   icon:'🌆' },
  { id:'bg3', cat:'backgrounds' as AssetCategory, name:'Gold Rush',      tags:['gold','luxury'],   accent:C.gold,      icon:'✨' },
  { id:'bg4', cat:'backgrounds' as AssetCategory, name:'Ocean Deep',     tags:['blue','calm'],     accent:C.sky,       icon:'🌊' },
  { id:'bg5', cat:'backgrounds' as AssetCategory, name:'Forest Night',   tags:['green','nature'],  accent:C.emerald,   icon:'🌲' },
  { id:'bg6', cat:'backgrounds' as AssetCategory, name:'Crimson Stage',  tags:['red','dramatic'],  accent:C.crimson,   icon:'🎭' },
  { id:'bg7', cat:'backgrounds' as AssetCategory, name:'Midnight Violet', tags:['violet','night'],  accent:C.violet,    icon:'🌌' },
  { id:'ov1', cat:'overlays' as AssetCategory,    name:'Gold Frame',     tags:['frame','elegant'], accent:C.gold,      icon:'🖼' },
  { id:'ov2', cat:'overlays' as AssetCategory,    name:'Breaking Bar',   tags:['ticker','news'],   accent:C.crimson,   icon:'📰' },
  { id:'ov3', cat:'overlays' as AssetCategory,    name:'Sub Alert',      tags:['alert','sub'],     accent:C.violet,    icon:'🔔' },
  { id:'ov4', cat:'overlays' as AssetCategory,    name:'Social Links',   tags:['social','links'],  accent:C.sky,       icon:'🔗' },
  { id:'ov5', cat:'overlays' as AssetCategory,    name:'Donation Goal',  tags:['goal','donation'], accent:C.emerald,   icon:'🎯' },
  { id:'tr1', cat:'transitions' as AssetCategory, name:'Fade to Black',  tags:['fade','smooth'],   accent:C.dim,       icon:'⬛' },
  { id:'tr2', cat:'transitions' as AssetCategory, name:'Flash Cut',      tags:['flash','dynamic'], accent:C.amber,     icon:'⚡' },
  { id:'tr3', cat:'transitions' as AssetCategory, name:'Swipe Left',     tags:['swipe','lateral'], accent:C.sky,       icon:'↔️' },
  { id:'tr4', cat:'transitions' as AssetCategory, name:'Zoom Burst',     tags:['zoom','energy'],   accent:C.crimson,   icon:'🔭' },
  { id:'mu1', cat:'music' as AssetCategory,       name:'Lo-fi Chill',    tags:['lofi','chill'],    accent:C.violet,    icon:'🎧' },
  { id:'mu2', cat:'music' as AssetCategory,       name:'Hype Intro',     tags:['hype','intro'],    accent:C.gold,      icon:'🔥' },
  { id:'mu3', cat:'music' as AssetCategory,       name:'Smooth R&B',     tags:['rnb','smooth'],    accent:C.rose,      icon:'🎵' },
  { id:'mu4', cat:'music' as AssetCategory,       name:'Urban Beats',    tags:['urban','beats'],   accent:C.amber,     icon:'🥁' },
];

const ASSET_TABS: { id: AssetCategory; label: string; icon: string }[] = [
  { id:'backgrounds', label:'Backgrounds', icon:'🌅' },
  { id:'overlays',    label:'Overlays',    icon:'🖼' },
  { id:'transitions', label:'Transitions', icon:'🔄' },
  { id:'music',       label:'Music Packs', icon:'🎵' },
];

export function MediaLibraryPage() {
  const [tab, setTab] = useState<AssetCategory>('backgrounds');
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState<string | null>(null);
  type CustomAsset = { id:string; cat:AssetCategory; name:string; tags:string[]; accent:string; icon:string; gradient?:string; custom:true };
  const [customAssets, setCustomAssets] = useState<CustomAsset[]>(() => {
    try {
      const raw = localStorage.getItem('sw-media-custom');
      return raw ? JSON.parse(raw) as CustomAsset[] : [];
    } catch { return []; }
  });

  useEffect(() => {
    try { localStorage.setItem('sw-media-custom', JSON.stringify(customAssets)); } catch {}
  }, [customAssets]);
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState('');
  const [showAiPanel, setShowAiPanel] = useState(false);

  const filtered = [...LIBRARY_ASSETS, ...customAssets].filter(a =>
    a.cat === tab && (search === '' || a.name.toLowerCase().includes(search.toLowerCase()) || a.tags.some(t => t.includes(search.toLowerCase())))
  );

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCustomAssets(prev => [...prev, {
      id: 'custom_' + Date.now(),
      cat: tab,
      name: file.name.replace(/\.[^.]+$/, ''),
      tags: ['custom','upload'],
      accent: C.gold,
      icon: tab === 'music' ? '🎵' : '📂',
      custom: true,
    }]);
    e.target.value = '';
  };

  const generateAiBg = async () => {
    if (!aiPrompt.trim()) return;
    setAiGenerating(true); setAiError('');
    try {
      const token = localStorage.getItem('token');
      const r = await fetch('/api/ai/background', {
        method: 'POST',
        headers: { 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify({ prompt: aiPrompt.trim() }),
      });
      const d = await r.json();
      if (!d.success) throw new Error(d.error || 'Generation failed');
      setCustomAssets(prev => [...prev, {
        id: 'aibg_' + Date.now(),
        cat: 'backgrounds' as AssetCategory,
        name: d.data.name,
        tags: d.data.tags,
        accent: C.violet,
        icon: '✨',
        gradient: d.data.gradient,
        custom: true,
      }]);
      setAiPrompt(''); setShowAiPanel(false);
      setTab('backgrounds');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Generation failed');
    } finally {
      setAiGenerating(false);
    }
  };

  return (
    <div style={{ animation:'fadeUp .35s ease' }}>
      <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:16 }}>
        <div>
          <div style={{ fontFamily:"'Bebas Neue'", fontSize:24, letterSpacing:'.08em', color:C.gold }}>🖼 MEDIA LIBRARY</div>
          <div style={{ fontSize:10, color:C.ghost, fontFamily:"'IBM Plex Mono'" }}>{LIBRARY_ASSETS.length + customAssets.length} assets · Free to use</div>
        </div>
        <div style={{ marginLeft:'auto', display:'flex', gap:8 }}>
          <input ref={uploadRef} type="file" accept="image/*,audio/*,video/*" style={{ display:'none' }} onChange={handleUpload} />
          <Btn onClick={() => setShowAiPanel(p => !p)} style={{ background:showAiPanel?`${C.violet}22`:'transparent', border:`1px solid ${showAiPanel?C.violet:C.border}`, color:showAiPanel?C.violet:C.ghost }}>✨ AI Generate</Btn>
          <Btn onClick={() => uploadRef.current?.click()}>⬆ Upload</Btn>
        </div>
      </div>

      {/* AI background generator panel */}
      {showAiPanel && (
        <div style={{ background:`${C.violet}10`, border:`1px solid ${C.violet}33`, borderRadius:12, padding:14, marginBottom:14 }}>
          <Lbl color={C.violet}>✨ AI BACKGROUND GENERATOR</Lbl>
          <div style={{ fontSize:11, color:C.dim, marginBottom:10 }}>Describe your stream vibe — Claude generates a custom gradient background.</div>
          <div style={{ display:'flex', gap:6, marginBottom:8, flexWrap:'wrap' }}>
            {[
              { label:'🎌 Anime', prompt:'vibrant anime-style dark stage with neon sakura petals and electric blue energy glow' },
              { label:'🏺 3D Clay', prompt:'soft 3D clay render pastel world with gentle studio lighting and rounded organic forms' },
              { label:'🕹 Pixel Art', prompt:'retro 8-bit pixel art dark arcade scene with neon scanlines and CRT monitor glow' },
            ].map(p => (
              <button key={p.label} className="sw-inline" onClick={() => setAiPrompt(p.prompt)} style={{ background:`${C.violet}12`, border:`1px solid ${C.violet}33`, color:C.violet, borderRadius:7, padding:'5px 10px', fontSize:10, fontWeight:700, cursor:'pointer' }}>
                {p.label}
              </button>
            ))}
          </div>
          <div style={{ display:'flex', gap:8, marginBottom:8 }}>
            <Inp value={aiPrompt} onChange={e => setAiPrompt(e.target.value)} placeholder="e.g. late-night neon city rooftop, golden luxury casino, deep ocean darkness…" />
            <Btn variant="gold" onClick={generateAiBg} disabled={aiGenerating || !aiPrompt.trim()}>
              {aiGenerating ? '⏳ Generating…' : '✨ Generate'}
            </Btn>
          </div>
          {aiError && <div style={{ color:C.crimson, fontSize:11 }}>⚠ {aiError}</div>}
          <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'" }}>Powered by Claude · backgrounds tab · max 200 chars</div>
        </div>
      )}

      {/* tabs */}
      <div style={{ display:'flex', gap:8, marginBottom:14 }}>
        {ASSET_TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{ background:tab===t.id?`${C.gold}18`:'transparent', border:`1px solid ${tab===t.id?C.gold:C.border}`, color:tab===t.id?C.gold:C.ghost, borderRadius:8, padding:'7px 14px', fontSize:11, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:6 }}>
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* search */}
      <div style={{ marginBottom:14, position:'relative' }}>
        <Inp value={search} onChange={e => setSearch(e.target.value)} placeholder={`Search ${tab}…`} />
      </div>

      {tab === 'backgrounds' && (
        <div style={{ marginBottom:14 }}>
          <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, letterSpacing:'.08em', marginBottom:8 }}>BACKDROP PRESETS</div>
          <div style={{ display:'flex', gap:8, overflowX:'auto', paddingBottom:4 }}>
            {[...LIBRARY_ASSETS, ...customAssets].filter(a => a.cat === 'backgrounds').map(a => (
              <div key={`strip_${a.id}`} onClick={() => { setApplied(a.id); setSearch(''); }} style={{ flexShrink:0, width:100, cursor:'pointer', borderRadius:10, overflow:'hidden', border:`2px solid ${applied===a.id?C.gold:C.border}`, transition:'border-color .15s' }}>
                <div style={{ height:56, position:'relative' }}>
                  <CanvasThumb gradient={'gradient' in a && a.gradient ? String(a.gradient) : undefined} accent={a.accent} width={100} height={56} />
                  {applied === a.id && <div style={{ position:'absolute', top:3, right:3, background:C.gold, color:'#000', borderRadius:4, padding:'1px 5px', fontSize:7, fontWeight:800 }}>✓</div>}
                </div>
                <div style={{ background:C.bg2, padding:'4px 6px', fontSize:9, color:C.ghost, fontFamily:"'IBM Plex Mono'", whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{a.name}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* grid */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(160px,1fr))', gap:12 }}>
        {filtered.map(a => (
          <div key={a.id} style={{ background:C.bg2, border:`1px solid ${applied===a.id?a.accent+'88':C.border}`, borderRadius:12, overflow:'hidden', transition:'all .2s', cursor:'pointer' }}
            onClick={() => setApplied(a.id)}>
            <div style={{ height:90, position:'relative', overflow:'hidden' }}>
              <div style={{ position:'absolute', inset:0 }}><CanvasThumb gradient={'gradient' in a && a.gradient ? String(a.gradient) : undefined} accent={a.accent} /></div>
              <div style={{ position:'relative', zIndex:1, height:'100%', display:'flex', alignItems:'center', justifyContent:'center', fontSize:36 }}>{a.icon}</div>
              {'custom' in a && !('gradient' in a) && <div style={{ position:'absolute', top:6, right:6, background:C.gold, color:'#000', borderRadius:5, padding:'2px 6px', fontSize:8, fontWeight:800, zIndex:2 }}>CUSTOM</div>}
              {'gradient' in a && Boolean(a.gradient) && <div style={{ position:'absolute', top:6, right:6, background:C.violet, color:'#fff', borderRadius:5, padding:'2px 6px', fontSize:8, fontWeight:800, zIndex:2 }}>✨ AI</div>}
              {applied === a.id && <div style={{ position:'absolute', top:6, left:6, background:C.emerald, color:'#000', borderRadius:5, padding:'2px 6px', fontSize:8, fontWeight:800, zIndex:2 }}>✓ APPLIED</div>}
            </div>
            <div style={{ padding:'10px 12px' }}>
              <div style={{ fontWeight:700, fontSize:12, color:C.snow, marginBottom:4 }}>{a.name}</div>
              <div style={{ display:'flex', flexWrap:'wrap', gap:4 }}>
                {a.tags.map(t => (
                  <span key={t} style={{ background:C.bg3, border:`1px solid ${C.border}`, color:C.dim, borderRadius:4, padding:'2px 6px', fontSize:9, fontFamily:"'IBM Plex Mono'" }}>{t}</span>
                ))}
              </div>
              <div style={{ display:'flex', gap:6, marginTop:10 }}>
                <button className="sw-inline" onClick={e => { e.stopPropagation(); setApplied(a.id); }} style={{ flex:1, background:applied===a.id?C.emerald:C.gold, color:'#000', border:'none', borderRadius:7, padding:'6px', fontSize:10, fontWeight:800, cursor:'pointer' }}>
                  {applied===a.id?'✓ APPLIED':'APPLY'}
                </button>
                <button className="sw-inline" onClick={e => { e.stopPropagation(); navigator.clipboard?.writeText(a.name); }} style={{ background:'transparent', border:`1px solid ${C.border}`, color:C.ghost, borderRadius:7, padding:'6px 8px', fontSize:10, cursor:'pointer' }} title="Copy name">
                  📋
                </button>
              </div>
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div style={{ gridColumn:'1/-1', textAlign:'center', color:C.dim, padding:40, fontSize:13 }}>
            No {tab} match "{search}" — try uploading one.
          </div>
        )}
      </div>

      {applied && (
        <div style={{ marginTop:16, background:`${C.emerald}10`, border:`1px solid ${C.emerald}33`, borderRadius:10, padding:'12px 16px', fontSize:11, color:C.emerald, display:'flex', alignItems:'center', gap:8 }}>
          ✓ Applied: <strong>{[...LIBRARY_ASSETS, ...customAssets].find(a => a.id === applied)?.name}</strong> — head to Studio to preview in your stream.
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// SCENES
// ═══════════════════════════════════════════════════════════════════════════════

type SceneLayout = '1' | '2' | '3' | '4' | '6' | '9';

interface Scene {
  id: string;
  name: string;
  layout: SceneLayout;
  active: boolean;
  bg: string;
  sourceCount: number;
}

const SCENE_INIT: Scene[] = [
  { id:'s1', name:'Opening Shot',   layout:'1', active:true,  bg:C.bg3,         sourceCount:1 },
  { id:'s2', name:'Full Panel',     layout:'3', active:false, bg:'#0a1a2e',     sourceCount:3 },
  { id:'s3', name:'Battle Mode',    layout:'2', active:false, bg:'#1a0000',     sourceCount:2 },
  { id:'s4', name:'Outro Screen',   layout:'1', active:false, bg:'#0a000a',     sourceCount:1 },
];

const LAYOUT_ICONS: Record<SceneLayout, string> = {
  '1':'⬛','2':'◼◼','3':'◼◼ ◼','4':'◼◼◼◼','6':'6-Grid','9':'9-Grid',
};

export function ScenesPage() {
  const [scenes, setScenes] = useState<Scene[]>(() => {
    try {
      const raw = localStorage.getItem('sw-scenes');
      return raw ? (JSON.parse(raw) as Scene[]) : SCENE_INIT;
    } catch { return SCENE_INIT; }
  });
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLayout, setNewLayout] = useState<SceneLayout>('1');
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const isLive = false;

  useEffect(() => {
    try { localStorage.setItem('sw-scenes', JSON.stringify(scenes)); } catch {}
  }, [scenes]);

  const switchScene = (id: string) => {
    setScenes(ss => ss.map(s => ({ ...s, active: s.id === id })));
  };

  const createScene = () => {
    if (!newName.trim()) return;
    setScenes(ss => [...ss, {
      id: 'sc_' + Date.now(),
      name: newName.trim(),
      layout: newLayout,
      active: false,
      bg: C.bg3,
      sourceCount: parseInt(newLayout),
    }]);
    setNewName(''); setCreating(false);
  };

  const deleteScene = (id: string) => {
    if (scenes.length <= 1) return;
    setScenes(ss => {
      const remaining = ss.filter(s => s.id !== id);
      if (ss.find(s => s.id === id)?.active && remaining.length > 0) {
        remaining[0].active = true;
      }
      return remaining;
    });
  };

  const saveEditName = (id: string) => {
    if (!editName.trim()) return;
    setScenes(ss => ss.map(s => s.id === id ? { ...s, name: editName.trim() } : s));
    setEditId(null);
  };

  const active = scenes.find(s => s.active);

  return (
    <div style={{ animation:'fadeUp .35s ease', display:'grid', gridTemplateColumns:'1fr 300px', gap:16 }}>
      <div>
        <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:16 }}>
          <div>
            <div style={{ fontFamily:"'Bebas Neue'", fontSize:24, letterSpacing:'.08em', color:C.violet }}>🎬 SCENES</div>
            <div style={{ fontSize:10, color:C.ghost, fontFamily:"'IBM Plex Mono'" }}>OBS-style scene switching · {scenes.length} scenes</div>
          </div>
          <div style={{ marginLeft:'auto' }}>
            <Btn onClick={() => setCreating(c => !c)}>+ NEW SCENE</Btn>
          </div>
        </div>

        {creating && (
          <div style={{ background:`${C.violet}10`, border:`1px solid ${C.violet}33`, borderRadius:12, padding:14, marginBottom:14 }}>
            <Lbl color={C.violet}>NEW SCENE</Lbl>
            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              <Inp value={newName} onChange={e => setNewName(e.target.value)} placeholder="Scene name (e.g. 'Intermission')" />
              <div>
                <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:6 }}>LAYOUT</div>
                <div style={{ display:'flex', gap:6 }}>
                  {(['1','2','3','4','6','9'] as SceneLayout[]).map(l => (
                    <button key={l} className="sw-inline" onClick={() => setNewLayout(l)} style={{ background:newLayout===l?`${C.violet}22`:'transparent', border:`1px solid ${newLayout===l?C.violet:C.border}`, color:newLayout===l?C.violet:C.ghost, borderRadius:7, padding:'6px 12px', fontSize:11, fontWeight:700, cursor:'pointer' }}>{l}</button>
                  ))}
                </div>
              </div>
              <div style={{ display:'flex', gap:8 }}>
                <Btn variant="gold" onClick={createScene}>CREATE</Btn>
                <Btn onClick={() => setCreating(false)}>CANCEL</Btn>
              </div>
            </div>
          </div>
        )}

        <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
          {scenes.map((s, idx) => (
            <div key={s.id} style={{ background:C.bg2, border:`1px solid ${s.active?C.violet+'66':C.border}`, borderLeft:`3px solid ${s.active?C.violet:C.border}`, borderRadius:10, padding:14, transition:'all .2s' }}>
              <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                <div style={{ width:48, height:34, borderRadius:7, background:s.bg, border:`1px solid ${C.border}`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:10, color:C.ghost, fontWeight:700, fontFamily:"'IBM Plex Mono'" }}>
                  {s.layout}P
                </div>
                <div style={{ flex:1 }}>
                  {editId === s.id ? (
                    <div style={{ display:'flex', gap:6, alignItems:'center' }}>
                      <Inp value={editName} onChange={e => setEditName(e.target.value)} placeholder="Scene name" />
                      <button className="sw-inline" onClick={() => saveEditName(s.id)} style={{ background:C.emerald, border:'none', color:'#000', borderRadius:7, padding:'6px 10px', fontSize:11, fontWeight:800, cursor:'pointer' }}>✓</button>
                      <button className="sw-inline" onClick={() => setEditId(null)} style={{ background:'transparent', border:`1px solid ${C.border}`, color:C.ghost, borderRadius:7, padding:'6px 10px', fontSize:11, cursor:'pointer' }}>✕</button>
                    </div>
                  ) : (
                    <>
                      <div style={{ fontWeight:700, fontSize:13, display:'flex', alignItems:'center', gap:8 }}>
                        {s.name}
                        {s.active && <Badge color={C.violet}>ACTIVE</Badge>}
                        {isLive && s.active && <Badge color={C.crimson}><LiveDot size={5}/>LIVE</Badge>}
                      </div>
                      <div style={{ fontSize:10, color:C.dim }}>
                        {LAYOUT_ICONS[s.layout]} · {s.sourceCount} source{s.sourceCount !== 1 ? 's' : ''} · Scene {idx + 1}
                      </div>
                    </>
                  )}
                </div>
                <div style={{ display:'flex', gap:6 }}>
                  <button className="sw-inline" onClick={() => { setEditId(s.id); setEditName(s.name); }} style={{ background:'transparent', border:`1px solid ${C.border}`, color:C.ghost, borderRadius:7, padding:'5px 8px', fontSize:12, cursor:'pointer' }}>✏️</button>
                  {!s.active && (
                    <button className="sw-inline" onClick={() => deleteScene(s.id)} style={{ background:'transparent', border:`1px solid ${C.border}`, color:C.crimson, borderRadius:7, padding:'5px 8px', fontSize:12, cursor:'pointer' }}>🗑</button>
                  )}
                  {!s.active && (
                    <Btn variant="gold" onClick={() => switchScene(s.id)}>CUT TO</Btn>
                  )}
                  {s.active && (
                    <div style={{ background:`${C.violet}18`, border:`1px solid ${C.violet}44`, color:C.violet, borderRadius:7, padding:'5px 14px', fontSize:10, fontWeight:800 }}>ON AIR</div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Active scene preview */}
      <div>
        <Card>
          <Lbl color={C.violet}>ACTIVE SCENE</Lbl>
          {active && (
            <>
              <div style={{ background:active.bg, borderRadius:10, aspectRatio:'16/9', display:'flex', alignItems:'center', justifyContent:'center', marginBottom:12, border:`1px solid ${C.border}`, position:'relative' }}>
                <div style={{ color:C.ghost, fontSize:12, fontWeight:700 }}>{active.layout}-panel</div>
                {isLive && (
                  <div style={{ position:'absolute', top:8, right:8 }}>
                    <Badge color={C.crimson}><LiveDot size={5}/>LIVE</Badge>
                  </div>
                )}
              </div>
              <div style={{ fontWeight:700, fontSize:14, color:C.snow, marginBottom:4 }}>{active.name}</div>
              <div style={{ fontSize:11, color:C.dim, marginBottom:12 }}>{active.sourceCount} source{active.sourceCount !== 1 ? 's' : ''} · {active.layout}-panel layout</div>
              <Divider />
              <div style={{ fontSize:10, color:C.ghost, marginTop:10 }}>Quick cut to scene: press number key or click CUT TO on any scene above.</div>
            </>
          )}
        </Card>
        <Card style={{ marginTop:12 }}>
          <Lbl>SCENE TIPS</Lbl>
          {[
            'Cut between scenes mid-stream — no dead air',
            'Use 1-panel for intros/outros',
            'Layout mirrors your Live Panel grid',
            'Rename scenes for quick identification',
          ].map(tip => (
            <div key={tip} style={{ display:'flex', gap:8, alignItems:'flex-start', padding:'6px 0', borderBottom:`1px solid ${C.border}`, fontSize:11, color:C.ghost }}>
              <span style={{ color:C.violet, marginTop:1 }}>›</span>
              {tip}
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TRANSCRIPTION
// ═══════════════════════════════════════════════════════════════════════════════

type CaptionEntry = { id: number; ts: string; lang: string; text: string; confidence: number };

const CAPTION_SAMPLES: Record<string, string[]> = {
  en: ["Welcome to the stream, everybody!", "Let's get started with tonight's first topic.", "Big shoutout to everyone in the chat right now.", "We've got a special guest joining us in just a moment.", "If you're enjoying this, hit that follow button!"],
  es: ["¡Bienvenidos a la transmisión!", "Vamos a empezar con el primer tema de hoy.", "Un gran saludo a todos en el chat ahora mismo.", "Tenemos un invitado especial uniéndose en un momento.", "¡Si te está gustando esto, dale a seguir!"],
  fr: ["Bienvenue sur le stream, tout le monde!", "Commençons par le premier sujet de ce soir.", "Un grand shoutout à tout le monde dans le chat.", "Nous avons un invité spécial qui nous rejoint dans un instant.", "Si vous appréciez, cliquez sur Suivre!"],
  pt: ["Bem-vindos à live, pessoal!", "Vamos começar com o primeiro assunto desta noite.", "Grande salve para todos no chat agora!", "Temos um convidado especial chegando em instantes.", "Se você está curtindo, dê um follow!"],
  de: ["Willkommen im Stream, alle zusammen!", "Fangen wir mit dem ersten Thema des Abends an.", "Ein großes Shoutout an alle im Chat.", "Wir haben gleich einen besonderen Gast.", "Wenn euch das gefällt, drückt auf Folgen!"],
};

export function TranscriptionPage() {
  const [activeLang, setActiveLang] = useState('en');
  const [outputLang, setOutputLang] = useState(() => {
    try { return localStorage.getItem('sw-tx-outlang') || 'en'; } catch { return 'en'; }
  });
  const [captions, setCaptions] = useState<CaptionEntry[]>([]);
  const [isActive, setIsActive] = useState(false);
  const [fontSize, setFontSize] = useState(() => {
    try { return parseInt(localStorage.getItem('sw-tx-fontsize') || '14', 10); } catch { return 14; }
  });
  const [fontStyle, setFontStyle] = useState<'default' | 'mono' | 'orbitron'>(() => {
    try { return (localStorage.getItem('sw-tx-fontstyle') as 'default' | 'mono' | 'orbitron') || 'default'; } catch { return 'default'; }
  });
  const [showConfidence, setShowConfidence] = useState(() => {
    try { return localStorage.getItem('sw-tx-confidence') === 'true'; } catch { return false; }
  });
  const captionRef = useRef<HTMLDivElement | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sampleIdx = useRef(0);

  useEffect(() => {
    const navLang = navigator.language?.split('-')[0] ?? 'en';
    const matched = LANGUAGES.find(l => l.code === navLang);
    if (matched) {
      setActiveLang(matched.code);
      try {
        if (!localStorage.getItem('sw-tx-outlang')) setOutputLang(matched.code);
      } catch { setOutputLang(matched.code); }
    }
  }, []);

  useEffect(() => { try { localStorage.setItem('sw-tx-outlang', outputLang); } catch {} }, [outputLang]);
  useEffect(() => { try { localStorage.setItem('sw-tx-fontsize', String(fontSize)); } catch {} }, [fontSize]);
  useEffect(() => { try { localStorage.setItem('sw-tx-fontstyle', fontStyle); } catch {} }, [fontStyle]);
  useEffect(() => { try { localStorage.setItem('sw-tx-confidence', String(showConfidence)); } catch {} }, [showConfidence]);

  useEffect(() => {
    if (!isActive) {
      if (intervalRef.current) clearInterval(intervalRef.current);
      return;
    }
    intervalRef.current = setInterval(() => {
      const samples = CAPTION_SAMPLES[outputLang] || CAPTION_SAMPLES['en'];
      const text = samples[sampleIdx.current % samples.length];
      sampleIdx.current++;
      setCaptions(prev => [...prev.slice(-49), {
        id: Date.now(),
        ts: new Date().toLocaleTimeString().slice(0, 8),
        lang: outputLang,
        text,
        confidence: Math.floor(88 + Math.random() * 12),
      }]);
    }, 3200);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [isActive, outputLang]);

  useEffect(() => {
    if (captionRef.current) captionRef.current.scrollTop = captionRef.current.scrollHeight;
  }, [captions]);

  const exportSrt = () => {
    const srt = captions.map((c, i) => {
      const toTs = (ms: number) => {
        const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000);
        return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')},000`;
      };
      const start = i * 3200, end = start + 3000;
      return `${i+1}\n${toTs(start)} --> ${toTs(end)}\n${c.text}\n`;
    }).join('\n');
    const blob = new Blob([srt], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `captions_${activeLang}.srt`; a.click();
    URL.revokeObjectURL(url);
  };

  const fontFamily = fontStyle === 'mono' ? "'IBM Plex Mono'" : fontStyle === 'orbitron' ? "'Orbitron'" : "'DM Sans',sans-serif";
  const displayLang = LANGUAGES.find(l => l.code === outputLang);

  return (
    <div style={{ animation:'fadeUp .35s ease', display:'grid', gridTemplateColumns:'1fr 280px', gap:16 }}>
      <div>
        <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:16 }}>
          <div>
            <div style={{ fontFamily:"'Bebas Neue'", fontSize:24, letterSpacing:'.08em', color:C.sky }}>💬 LIVE TRANSCRIPTION</div>
            <div style={{ fontSize:10, color:C.ghost, fontFamily:"'IBM Plex Mono'" }}>Real-time captions · 12 languages · SRT export</div>
          </div>
          <div style={{ marginLeft:'auto', display:'flex', gap:8 }}>
            {!isActive
              ? <Btn variant="gold" onClick={() => setIsActive(true)}>▶ START CAPTIONS</Btn>
              : <Btn variant="burgundy" onClick={() => setIsActive(false)}>⏹ STOP</Btn>}
            {captions.length > 0 && <Btn onClick={exportSrt}>⬇ SRT</Btn>}
          </div>
        </div>

        {isActive && (
          <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:12 }}>
            <Badge color={C.emerald}><LiveDot size={5}/>CAPTIONING</Badge>
            <span style={{ fontSize:10, color:C.dim, fontFamily:"'IBM Plex Mono'" }}>Source: {LANGUAGES.find(l=>l.code===activeLang)?.flag} {activeLang.toUpperCase()} → {displayLang?.flag} {outputLang.toUpperCase()}</span>
          </div>
        )}

        {/* Caption display */}
        <div ref={captionRef} style={{ background:C.bg1, border:`1px solid ${C.border}`, borderRadius:12, padding:16, minHeight:260, maxHeight:400, overflowY:'auto', marginBottom:14 }}>
          {captions.length === 0 && (
            <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:200, color:C.dim, fontSize:13, flexDirection:'column', gap:8 }}>
              <div style={{ fontSize:32 }}>💬</div>
              {isActive ? 'Waiting for speech…' : 'Start captions to see live transcription here.'}
            </div>
          )}
          {captions.map(c => (
            <div key={c.id} style={{ marginBottom:10, animation:'fadeUp .2s ease' }}>
              <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:3 }}>
                <span style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'" }}>{c.ts}</span>
                <span style={{ fontSize:9, color:C.sky, fontFamily:"'IBM Plex Mono'" }}>{LANGUAGES.find(l=>l.code===c.lang)?.flag}</span>
                {showConfidence && <span style={{ fontSize:9, color:c.confidence>95?C.emerald:c.confidence>90?C.amber:C.crimson, fontFamily:"'IBM Plex Mono'" }}>{c.confidence}%</span>}
              </div>
              <div style={{ fontSize, fontFamily, color:C.snow, lineHeight:1.5 }}>{c.text}</div>
            </div>
          ))}
        </div>

        {/* OBS overlay preview */}
        <Card>
          <Lbl>OBS CAPTION OVERLAY PREVIEW</Lbl>
          <div style={{ background:'#000', borderRadius:8, padding:'12px 16px', minHeight:52, display:'flex', alignItems:'flex-end' }}>
            <div style={{ background:'rgba(0,0,0,0.7)', borderRadius:4, padding:'4px 10px', fontSize:fontSize+2, fontFamily, color:'#fff', textShadow:'0 1px 3px #000', maxWidth:'80%' }}>
              {captions[captions.length-1]?.text || (isActive ? '…' : 'Caption text appears here')}
            </div>
          </div>
        </Card>
      </div>

      <div>
        <Card>
          <Lbl>LANGUAGE SETTINGS</Lbl>
          <div style={{ marginBottom:12 }}>
            <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:6 }}>SPOKEN LANGUAGE (INPUT)</div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:4, maxHeight:160, overflowY:'auto' }}>
              {LANGUAGES.map(l => (
                <button key={l.code} className="sw-inline" onClick={() => setActiveLang(l.code)} style={{ background:activeLang===l.code?`${C.sky}22`:'transparent', border:`1px solid ${activeLang===l.code?C.sky:C.border}`, color:activeLang===l.code?C.sky:C.ghost, borderRadius:6, padding:'5px 8px', fontSize:10, cursor:'pointer', display:'flex', alignItems:'center', gap:4 }}>
                  {l.flag} {l.code.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <Divider />
          <div style={{ marginTop:12 }}>
            <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:6 }}>CAPTION LANGUAGE (OUTPUT)</div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:4, maxHeight:160, overflowY:'auto' }}>
              {LANGUAGES.map(l => (
                <button key={l.code} className="sw-inline" onClick={() => setOutputLang(l.code)} style={{ background:outputLang===l.code?`${C.violet}22`:'transparent', border:`1px solid ${outputLang===l.code?C.violet:C.border}`, color:outputLang===l.code?C.violet:C.ghost, borderRadius:6, padding:'5px 8px', fontSize:10, cursor:'pointer', display:'flex', alignItems:'center', gap:4 }}>
                  {l.flag} {l.code.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </Card>
        <Card style={{ marginTop:12 }}>
          <Lbl>DISPLAY OPTIONS</Lbl>
          <div style={{ marginBottom:10 }}>
            <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:4 }}>FONT SIZE: {fontSize}px</div>
            <input type="range" min={10} max={24} value={fontSize} onChange={e => setFontSize(Number(e.target.value))} style={{ width:'100%', accentColor:C.sky }} />
          </div>
          <div style={{ marginBottom:10 }}>
            <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:4 }}>FONT STYLE</div>
            <div style={{ display:'flex', gap:4 }}>
              {(['default','mono','orbitron'] as const).map(s => (
                <button key={s} className="sw-inline" onClick={() => setFontStyle(s)} style={{ flex:1, background:fontStyle===s?`${C.sky}22`:'transparent', border:`1px solid ${fontStyle===s?C.sky:C.border}`, color:fontStyle===s?C.sky:C.ghost, borderRadius:6, padding:'5px 4px', fontSize:9, cursor:'pointer', fontWeight:700 }}>{s}</button>
              ))}
            </div>
          </div>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'8px 0' }}>
            <span style={{ fontSize:11, color:C.ghost }}>Show confidence %</span>
            <button className="sw-inline" onClick={() => setShowConfidence(v => !v)} style={{ background:showConfidence?`${C.emerald}22`:C.bg3, border:`1px solid ${showConfidence?C.emerald:C.border}`, color:showConfidence?C.emerald:C.ghost, borderRadius:7, padding:'4px 12px', fontSize:11, cursor:'pointer', fontWeight:700 }}>{showConfidence?'ON':'OFF'}</button>
          </div>
          <Divider />
          <div style={{ marginTop:10, fontSize:10, color:C.dim }}>
            OBS: add browser source → alerts endpoint, check "Shut down when not visible". SRT export captures the full caption history.
          </div>
        </Card>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// STREAM OVERLAY PAGE
// ═══════════════════════════════════════════════════════════════════════════════

interface OverlayWidget {
  id: string; type: 'text' | 'goal' | 'viewers' | 'countdown' | 'alerts';
  label: string; enabled: boolean; text: string; color: string;
  pos: 'tl' | 'tr' | 'bl' | 'br' | 'bc';
}

const OVERLAY_DEFAULTS: OverlayWidget[] = [
  { id:'w1', type:'text',      label:'Stream Title',     enabled:true,  text:'Washington Classic 2026', color:C.snow,    pos:'tl' },
  { id:'w2', type:'viewers',   label:'Viewer Count',     enabled:true,  text:'',                        color:C.emerald, pos:'tr' },
  { id:'w3', type:'goal',      label:'Tip Goal Bar',     enabled:false, text:'New Rig Fund',             color:C.amber,   pos:'bl' },
  { id:'w4', type:'alerts',    label:'Tip Alert',        enabled:true,  text:'',                        color:C.gold,    pos:'bc' },
  { id:'w5', type:'countdown', label:'Countdown Timer',  enabled:false, text:'',                        color:C.sky,     pos:'br' },
];

export function StreamOverlayPage() {
  const [widgets, setWidgets] = useState<OverlayWidget[]>(() => {
    try {
      const raw = localStorage.getItem('sw-overlay-widgets');
      return raw ? (JSON.parse(raw) as OverlayWidget[]) : OVERLAY_DEFAULTS;
    } catch { return OVERLAY_DEFAULTS; }
  });

  useEffect(() => {
    try { localStorage.setItem('sw-overlay-widgets', JSON.stringify(widgets)); } catch {}
  }, [widgets]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [obsUrlCopied, setObsUrlCopied] = useState(false);
  const streamKey = (() => { try { return localStorage.getItem('sw-stream-key') || 'your-stream-key'; } catch { return 'your-stream-key'; } })();
  const overlayUrl = `https://seewhylive.online/alerts/${streamKey}`;

  const update = (id: string, patch: Partial<OverlayWidget>) =>
    setWidgets(ws => ws.map(w => w.id === id ? { ...w, ...patch } : w));
  const sel = widgets.find(w => w.id === selectedId) ?? null;

  const posStyle = (pos: string): { position:'absolute'; top?:number; left?:number; right?:number; bottom?:number; transform?:string; textAlign?:'right'|'left'|'center'; maxWidth:string } => {
    const base = { position:'absolute' as const, maxWidth:'65%' };
    if (pos==='tl') return { ...base, top:12, left:14 };
    if (pos==='tr') return { ...base, top:12, right:14, textAlign:'right' as const };
    if (pos==='bl') return { ...base, bottom:12, left:14 };
    if (pos==='br') return { ...base, bottom:12, right:14, textAlign:'right' as const };
    return { ...base, bottom:12, left:'50%' as unknown as number, transform:'translateX(-50%)' };
  };

  const copyObsUrl = async () => {
    try { await navigator.clipboard.writeText(overlayUrl); setObsUrlCopied(true); setTimeout(() => setObsUrlCopied(false), 2000); } catch {}
  };

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20, animation:'fadeUp .35s ease' }}>
      <div>
        <div style={{ fontFamily:"'Bebas Neue'", fontSize:28, letterSpacing:'.08em', color:C.gold }}>🎨 STREAM OVERLAY</div>
        <div style={{ fontSize:12, color:C.dim }}>Compose your OBS browser-source overlay — configure widgets, preview live, copy URL</div>
      </div>

      {/* 16:9 preview canvas */}
      <Card style={{ padding:0, overflow:'hidden' }}>
        <div style={{ background:`${C.gold}18`, borderBottom:`1px solid ${C.border}`, padding:'8px 14px', display:'flex', alignItems:'center', gap:8 }}>
          <span style={{ fontSize:10, color:C.amber, fontFamily:"'IBM Plex Mono'", fontWeight:700 }}>16:9 PREVIEW</span>
          <span style={{ fontSize:9, color:C.dim }}>Click a widget to select it</span>
        </div>
        <div style={{ position:'relative', paddingBottom:'56.25%', background:'#0a0a12' }}>
          <div style={{ position:'absolute', inset:0 }}>
            <div style={{ position:'absolute', inset:0, backgroundImage:`linear-gradient(${C.border}44 1px,transparent 1px),linear-gradient(90deg,${C.border}44 1px,transparent 1px)`, backgroundSize:'12.5% 12.5%', opacity:.25 }} />
            <div style={{ position:'absolute', top:'50%', left:'50%', transform:'translate(-50%,-50%)', fontSize:11, color:`${C.border}88`, fontFamily:"'IBM Plex Mono'", textAlign:'center', pointerEvents:'none', userSelect:'none' }}>Stream video fills this area</div>
            {widgets.filter(w => w.enabled).map(w => (
              <div key={w.id} onClick={() => setSelectedId(w.id)} style={{ ...posStyle(w.pos), cursor:'pointer', background:selectedId===w.id?`${C.violet}22`:'transparent', borderRadius:5, padding:'2px 6px', border:`1px dashed ${selectedId===w.id?C.violet:'transparent'}`, transition:'border-color .15s' }}>
                {w.type==='text' && <div style={{ fontSize:14, fontWeight:700, color:w.color, fontFamily:"'DM Sans'", textShadow:'0 1px 6px #000c' }}>{w.text}</div>}
                {w.type==='viewers' && <div style={{ fontSize:12, color:w.color, fontFamily:"'IBM Plex Mono'", fontWeight:700, textShadow:'0 1px 6px #000c' }}>👁 890</div>}
                {w.type==='goal' && (
                  <div style={{ background:'rgba(0,0,0,0.7)', borderRadius:8, padding:'6px 12px', backdropFilter:'blur(4px)', minWidth:160 }}>
                    <div style={{ fontSize:9, color:C.amber, fontWeight:700, marginBottom:4 }}>🎯 {w.text}</div>
                    <div style={{ background:'rgba(255,255,255,0.1)', borderRadius:99, height:7, overflow:'hidden' }}>
                      <div style={{ height:'100%', background:`linear-gradient(90deg,${C.amber},${C.gold})`, width:'43%', borderRadius:99 }} />
                    </div>
                    <div style={{ fontSize:8, color:C.ghost, marginTop:3 }}>$217 / $500 · 43%</div>
                  </div>
                )}
                {w.type==='alerts' && <div style={{ fontSize:13, color:w.color, fontWeight:700, textShadow:`0 0 20px ${w.color}99`, fontFamily:"'Bebas Neue'", letterSpacing:'.06em' }}>💰 TIP: $5.00 — @viewer123</div>}
                {w.type==='countdown' && <div style={{ fontSize:20, color:w.color, fontFamily:"'Orbitron'", fontWeight:700, textShadow:`0 0 20px ${w.color}88` }}>02:47:33</div>}
              </div>
            ))}
          </div>
        </div>
      </Card>

      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16 }}>
        {/* Widget list */}
        <Card>
          <Lbl>WIDGETS</Lbl>
          {widgets.map(w => (
            <div key={w.id} onClick={() => setSelectedId(w.id)} style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 12px', background:selectedId===w.id?`${C.violet}18`:C.bg3, border:`1px solid ${selectedId===w.id?C.violet:C.border}`, borderRadius:9, marginBottom:6, cursor:'pointer', transition:'all .15s' }}>
              <span style={{ flex:1, fontSize:12, color:C.snow }}>{w.label}</span>
              <span style={{ fontSize:9, background:w.type==='goal'?`${C.amber}22`:w.type==='viewers'?`${C.emerald}22`:w.type==='countdown'?`${C.sky}22`:w.type==='alerts'?`${C.gold}22`:`${C.ghost}22`, color:w.type==='goal'?C.amber:w.type==='viewers'?C.emerald:w.type==='countdown'?C.sky:w.type==='alerts'?C.gold:C.ghost, borderRadius:4, padding:'2px 7px', fontWeight:700, textTransform:'uppercase' as const }}>{w.type}</span>
              <button className="sw-inline" onClick={e => { e.stopPropagation(); update(w.id,{enabled:!w.enabled}); }} style={{ background:w.enabled?`${C.emerald}22`:C.bg3, border:`1px solid ${w.enabled?C.emerald:C.border}`, color:w.enabled?C.emerald:C.ghost, borderRadius:7, padding:'3px 12px', fontSize:10, cursor:'pointer', fontWeight:700 }}>{w.enabled?'ON':'OFF'}</button>
            </div>
          ))}
        </Card>

        {/* Properties panel */}
        <Card>
          {sel ? (
            <>
              <Lbl>CONFIGURE — {sel.label.toUpperCase()}</Lbl>
              {(sel.type==='text'||sel.type==='goal') && (
                <div style={{ marginBottom:12 }}>
                  <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:5 }}>TEXT</div>
                  <input value={sel.text} onChange={e => update(sel.id,{text:e.target.value})} style={{ width:'100%', background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'8px 12px', fontSize:12, color:C.snow, outline:'none' }} />
                </div>
              )}
              <div style={{ marginBottom:12 }}>
                <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:6 }}>POSITION</div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:5 }}>
                  {(['tl','tr','bl','br'] as const).map(p => (
                    <button key={p} onClick={() => update(sel.id,{pos:p})} style={{ background:sel.pos===p?`${C.violet}22`:C.bg3, border:`1px solid ${sel.pos===p?C.violet:C.border}`, color:sel.pos===p?C.violet:C.ghost, borderRadius:7, padding:'7px 0', fontSize:10, cursor:'pointer', fontWeight:700 }}>{p==='tl'?'↖ Top Left':p==='tr'?'↗ Top Right':p==='bl'?'↙ Bottom Left':'↘ Bottom Right'}</button>
                  ))}
                </div>
              </div>
              <div>
                <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:6 }}>COLOR</div>
                <div style={{ display:'flex', flexWrap:'wrap', gap:5 }}>
                  {[C.snow,C.gold,C.emerald,C.amber,C.sky,C.violet,C.crimson,C.rose].map(c => (
                    <button key={c} className="sw-inline" onClick={() => update(sel.id,{color:c})} style={{ width:28, height:28, borderRadius:7, background:c, border:`3px solid ${sel.color===c?C.snow:'transparent'}`, cursor:'pointer', transition:'border-color .15s' }} />
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', minHeight:140, gap:8 }}>
              <div style={{ fontSize:30 }}>✏️</div>
              <div style={{ fontSize:11, color:C.dim, textAlign:'center' }}>Click any widget to configure its text, position and color</div>
            </div>
          )}
        </Card>
      </div>

      {/* OBS setup */}
      <Card>
        <Lbl>OBS BROWSER SOURCE SETUP</Lbl>
        <div style={{ fontSize:11, color:C.ghost, marginBottom:12 }}>Add this URL in OBS → Sources → Browser. Set width=1920, height=1080. Paste the CSS below.</div>
        <div style={{ display:'flex', gap:8, marginBottom:12 }}>
          <input readOnly value={overlayUrl} style={{ flex:1, background:C.bg3, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 12px', fontSize:11, color:C.amber, fontFamily:"'IBM Plex Mono'", outline:'none' }} />
          <Btn variant={obsUrlCopied?'amber':'ghost'} size="sm" onClick={copyObsUrl}>{obsUrlCopied?'✓ Copied':'📋 Copy URL'}</Btn>
        </div>
        <div style={{ background:C.bg3, borderRadius:8, padding:'10px 14px', border:`1px solid ${C.border}` }}>
          <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:6 }}>CUSTOM CSS — paste into OBS Browser Source custom CSS field</div>
          <div style={{ fontSize:11, color:C.emerald, fontFamily:"'IBM Plex Mono'" }}>{`body { background: transparent !important; overflow: hidden; }`}</div>
        </div>
        <div style={{ marginTop:12, display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8 }}>
          {[['1920×1080','16:9 Full HD'],['1280×720','16:9 HD'],['360×640','9:16 Vertical']].map(([res,label]) => (
            <div key={res} style={{ background:C.bg3, borderRadius:8, padding:'10px', border:`1px solid ${C.border}`, textAlign:'center' }}>
              <div style={{ fontSize:11, fontFamily:"'IBM Plex Mono'", color:C.amber, fontWeight:700 }}>{res}</div>
              <div style={{ fontSize:9, color:C.dim, marginTop:2 }}>{label}</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// BRAND KIT
// ═══════════════════════════════════════════════════════════════════════════════
const BK_SWATCHES = [C.gold, C.emerald, C.violet, C.sky, C.amber, C.crimson, C.rose, '#FFFFFF'];
const BK_FONTS = ['DM Sans', 'IBM Plex Mono', 'Bebas Neue', 'Orbitron'] as const;
type BkFont = typeof BK_FONTS[number];

interface BrandKit {
  logoEmoji: string;
  displayName: string;
  primaryColor: string;
  accentColor: string;
  font: BkFont;
  tagline: string;
}
const BK_DEFAULT: BrandKit = { logoEmoji:'🎲', displayName:'T-Smooth Productions', primaryColor:C.gold, accentColor:C.emerald, font:'Bebas Neue', tagline:'Live. Real. Unfiltered.' };

function loadBrandKit(): BrandKit {
  try {
    const raw = localStorage.getItem('sw-brandkit');
    return raw ? { ...BK_DEFAULT, ...(JSON.parse(raw) as Partial<BrandKit>) } : BK_DEFAULT;
  } catch { return BK_DEFAULT; }
}

export function BrandKitPage() {
  const [kit, setKit] = useState<BrandKit>(loadBrandKit);
  const [saved, setSaved] = useState(false);
  const [customPrimary, setCustomPrimary] = useState('');
  const [customAccent, setCustomAccent] = useState('');

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch('/api/brand-kit', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        if (d.success && d.data) {
          const loaded = { ...BK_DEFAULT, ...(d.data as Partial<BrandKit>) };
          setKit(loaded);
          try { localStorage.setItem('sw-brandkit', JSON.stringify(loaded)); } catch {}
        }
      })
      .catch(() => {});
  }, []);

  const save = async () => {
    try { localStorage.setItem('sw-brandkit', JSON.stringify(kit)); } catch {}
    const token = localStorage.getItem('token');
    if (token) {
      fetch('/api/brand-kit', {
        method:'PUT',
        headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify(kit),
      }).catch(() => {});
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  const upd = (patch: Partial<BrandKit>) => setKit(k => ({ ...k, ...patch }));

  const previewStyle: React.CSSProperties = {
    background: `linear-gradient(135deg, ${kit.primaryColor}22, ${kit.accentColor}11)`,
    border: `2px solid ${kit.primaryColor}66`,
    borderRadius: 16,
    padding: 24,
    textAlign: 'center' as const,
    fontFamily: kit.font === 'DM Sans' ? "'DM Sans',sans-serif" : kit.font === 'IBM Plex Mono' ? "'IBM Plex Mono',monospace" : kit.font === 'Bebas Neue' ? "'Bebas Neue',sans-serif" : "'Orbitron',sans-serif",
  };

  return (
    <div style={{ animation:'fadeUp .35s ease' }}>
      <div style={{ fontFamily:"'Bebas Neue'", fontSize:24, letterSpacing:'.08em', color:C.gold, marginBottom:4 }}>🖌 BRAND KIT</div>
      <div style={{ fontSize:10, color:C.ghost, fontFamily:"'IBM Plex Mono'", marginBottom:18 }}>Configure your creator identity — logo, colors, font, tagline</div>

      <div style={{ display:'grid', gridTemplateColumns:'1fr 320px', gap:18 }}>
        <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
          {/* Identity */}
          <Card>
            <Lbl>IDENTITY</Lbl>
            <div style={{ display:'grid', gridTemplateColumns:'80px 1fr', gap:10, marginTop:8 }}>
              <div>
                <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:5 }}>LOGO EMOJI</div>
                <Inp value={kit.logoEmoji} onChange={e => upd({ logoEmoji: e.target.value.slice(-2) || kit.logoEmoji })} style={{ textAlign:'center', fontSize:22, padding:'6px 4px' }} />
              </div>
              <div>
                <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:5 }}>DISPLAY NAME</div>
                <Inp value={kit.displayName} onChange={e => upd({ displayName: e.target.value })} placeholder="Your creator name" />
              </div>
            </div>
            <div style={{ marginTop:12 }}>
              <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:5 }}>TAGLINE</div>
              <Inp value={kit.tagline} onChange={e => upd({ tagline: e.target.value })} placeholder="One line that defines your brand…" />
            </div>
          </Card>

          {/* Colors */}
          <Card>
            <Lbl>COLORS</Lbl>
            {([['PRIMARY', 'primaryColor'], ['ACCENT', 'accentColor']] as const).map(([label, key]) => (
              <div key={key} style={{ marginTop:12 }}>
                <div style={{ fontSize:9, color:C.dim, fontFamily:"'IBM Plex Mono'", fontWeight:700, marginBottom:7 }}>{label}</div>
                <div style={{ display:'flex', flexWrap:'wrap', gap:7, alignItems:'center' }}>
                  {BK_SWATCHES.map(c => (
                    <button key={c} onClick={() => upd({ [key]: c })} style={{ width:30, height:30, borderRadius:8, background:c, border:`3px solid ${kit[key]===c?C.snow:'transparent'}`, cursor:'pointer', transition:'border-color .15s', flexShrink:0 }} />
                  ))}
                  <input
                    type="text"
                    placeholder="#hex"
                    maxLength={7}
                    value={key==='primaryColor'?customPrimary:customAccent}
                    onChange={e => { const v=e.target.value; if(key==='primaryColor') setCustomPrimary(v); else setCustomAccent(v); if(/^#[0-9a-fA-F]{6}$/.test(v)) upd({ [key]: v }); }}
                    style={{ background:C.bg3, border:`1px solid ${C.border}`, borderRadius:7, padding:'5px 9px', fontSize:11, color:C.snow, outline:'none', width:70, fontFamily:"'IBM Plex Mono'" }}
                  />
                  <div style={{ width:28, height:28, borderRadius:7, background:kit[key], border:`1px solid ${C.border}`, flexShrink:0 }} />
                </div>
              </div>
            ))}
          </Card>

          {/* Font */}
          <Card>
            <Lbl>FONT</Lbl>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginTop:8 }}>
              {BK_FONTS.map(f => (
                <button key={f} onClick={() => upd({ font: f })} style={{ background:kit.font===f?`${C.gold}18`:C.bg3, border:`1px solid ${kit.font===f?C.gold:C.border}`, borderRadius:9, padding:'10px 12px', cursor:'pointer', textAlign:'left' as const, transition:'all .15s' }}>
                  <div style={{ fontFamily: f==='DM Sans'?"'DM Sans',sans-serif":f==='IBM Plex Mono'?"'IBM Plex Mono',monospace":f==='Bebas Neue'?"'Bebas Neue',sans-serif":"'Orbitron',sans-serif", fontSize:14, color:kit.font===f?C.gold:C.snow, letterSpacing:f==='Bebas Neue'?'.06em':f==='Orbitron'?'.05em':0 }}>{f}</div>
                  <div style={{ fontSize:9, color:C.dim, marginTop:2 }}>{f==='DM Sans'?'Clean · Modern':f==='IBM Plex Mono'?'Techy · Mono':f==='Bebas Neue'?'Bold · Display':'Futuristic'}</div>
                </button>
              ))}
            </div>
          </Card>

          <Btn variant="amber" full onClick={save} style={{ fontSize:14 }}>
            {saved ? '✓ Brand Kit Saved!' : '💾 SAVE BRAND KIT'}
          </Btn>
        </div>

        {/* Preview */}
        <div style={{ position:'sticky', top:16 }}>
          <Card>
            <Lbl>LIVE PREVIEW</Lbl>
            <div style={{ marginTop:12, ...previewStyle }}>
              <div style={{ fontSize:48, marginBottom:8 }}>{kit.logoEmoji}</div>
              <div style={{ fontSize:kit.font==='Bebas Neue'?26:20, fontWeight:800, color:kit.primaryColor, letterSpacing:kit.font==='Bebas Neue'?'.06em':'.01em', marginBottom:4 }}>{kit.displayName}</div>
              <div style={{ fontSize:11, color:kit.accentColor, opacity:0.9, marginBottom:16 }}>{kit.tagline}</div>
              <div style={{ display:'flex', gap:6, justifyContent:'center', flexWrap:'wrap' }}>
                {['📡 GOING LIVE','💎 SUBSCRIBE','🎁 SEND GIFT'].map(label => (
                  <div key={label} style={{ background:kit.primaryColor+'33', border:`1px solid ${kit.primaryColor}66`, borderRadius:8, padding:'5px 10px', fontSize:9, color:kit.primaryColor, fontWeight:700, fontFamily: kit.font==='IBM Plex Mono'?"'IBM Plex Mono',monospace":`'${kit.font}',sans-serif` }}>{label}</div>
                ))}
              </div>
            </div>
            <div style={{ marginTop:12, display:'flex', gap:8 }}>
              <div style={{ flex:1, background:kit.primaryColor, borderRadius:8, padding:'10px', textAlign:'center' as const }}>
                <div style={{ fontSize:9, color:C.bg0, fontWeight:700, fontFamily:"'IBM Plex Mono'" }}>PRIMARY</div>
                <div style={{ fontSize:10, color:C.bg0, fontFamily:"'IBM Plex Mono'", marginTop:2 }}>{kit.primaryColor}</div>
              </div>
              <div style={{ flex:1, background:kit.accentColor, borderRadius:8, padding:'10px', textAlign:'center' as const }}>
                <div style={{ fontSize:9, color:C.bg0, fontWeight:700, fontFamily:"'IBM Plex Mono'" }}>ACCENT</div>
                <div style={{ fontSize:10, color:C.bg0, fontFamily:"'IBM Plex Mono'", marginTop:2 }}>{kit.accentColor}</div>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
