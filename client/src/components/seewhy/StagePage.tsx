import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { C } from './design';
import { socketService } from '../../services/socket';
import { publishStageWhip } from '../../services/whep';
import { StageView } from './stage/StageView';
import { useStageRoster } from './stage/useStageRoom';
import AgeGate from '../AgeGate';

type MediaMode = 'av' | 'audio' | 'none';

function deviceId(): string {
  try {
    const existing = localStorage.getItem('sw-device-id');
    if (existing) return existing;
    const id = typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `d${Date.now()}${Math.random().toString(36).slice(2)}`;
    localStorage.setItem('sw-device-id', id);
    return id;
  } catch {
    return 'default';
  }
}

// Camera + mic, then mic only, then nothing: a guest who denies permissions can still watch and wait.
async function openMedia(): Promise<{ stream: MediaStream | null; mode: MediaMode; note: string | null }> {
  if (!navigator.mediaDevices?.getUserMedia) return { stream: null, mode: 'none', note: 'This browser has no camera access — you can still watch.' };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: { echoCancellation: true, noiseSuppression: true } });
    return { stream, mode: 'av', note: null };
  } catch {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } });
      return { stream, mode: 'audio', note: 'Camera unavailable — joining with audio only.' };
    } catch {
      return { stream: null, mode: 'none', note: 'Camera and mic blocked — allow them in your browser settings to go on stage. You can still watch.' };
    }
  }
}

const pill = (color: string, active = true) => ({
  background: active ? `${color}22` : C.bg3, border: `1px solid ${active ? color : C.border}`, color: active ? color : C.ghost,
  borderRadius: 8, padding: '8px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
} as const);

export default function StagePage() {
  const { streamKey } = useParams<{ streamKey: string }>();
  const token = localStorage.getItem('token');
  const { roster } = useStageRoster(streamKey);
  const [media, setMedia] = useState<{ stream: MediaStream | null; mode: MediaMode; note: string | null } | null>(null);
  const [name, setName] = useState('');
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [removed, setRemoved] = useState(false);
  const [joining, setJoining] = useState(false);
  const [ageStep, setAgeStep] = useState<'none' | 'asking' | 'ok' | 'denied'>('none');
  const [publishState, setPublishState] = useState<'idle' | 'connecting' | 'live' | 'retrying'>('idle');
  const previewRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);

  const me = participantId
    ? roster.onStage.find(m => m.id === participantId) ?? roster.waiting.find(m => m.id === participantId) ?? null
    : null;
  const onStage = me?.status === 'on_stage';

  useEffect(() => {
    let stream: MediaStream | null = null;
    openMedia().then(m => { stream = m.stream; setMedia(m); });
    return () => { stream?.getTracks().forEach(t => t.stop()); };
  }, []);

  useEffect(() => {
    if (previewRef.current && media?.stream) previewRef.current.srcObject = media.stream;
  }, [media, participantId, onStage, ageStep]);

  // Once we've appeared in the roster, disappearing from it means the host removed us.
  const seenRef = useRef(false);
  useEffect(() => {
    if (!participantId) { seenRef.current = false; return; }
    if (me) { seenRef.current = true; return; }
    if (seenRef.current) { seenRef.current = false; setRemoved(true); setParticipantId(null); }
  }, [participantId, me]);

  // Publish while on stage; stop the moment the host removes us.
  useEffect(() => {
    if (!participantId || !onStage || !media?.stream) {
      pcRef.current?.close();
      pcRef.current = null;
      setPublishState('idle');
      return;
    }
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const start = async () => {
      setPublishState(s => (s === 'idle' ? 'connecting' : 'retrying'));
      try {
        const pc = await publishStageWhip(participantId, media.stream!);
        if (cancelled) { pc.close(); return; }
        pcRef.current = pc;
        if (pc.connectionState === 'connected') setPublishState('live');
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') setPublishState('live');
          if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            pc.close();
            if (!cancelled) { setPublishState('retrying'); retry = setTimeout(start, 3000); }
          }
        };
      } catch {
        if (!cancelled) { setPublishState('retrying'); retry = setTimeout(start, 4000); }
      }
    };
    start();
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
      pcRef.current?.close();
      pcRef.current = null;
    };
  }, [participantId, onStage, media]);

  useEffect(() => {
    if (!participantId) return;
    const onMute = (d: { participantId?: string }) => {
      if (d.participantId !== participantId) return;
      media?.stream?.getAudioTracks().forEach(t => { t.enabled = false; });
      setMicOn(false);
    };
    socketService.on('stage:mute', onMute);
    return () => { socketService.off('stage:mute', onMute); };
  }, [participantId, media]);

  useEffect(() => {
    if (!participantId || !token) return;
    const leave = () => {
      fetch(`/api/stage/leave/${participantId}`, { method: 'POST', keepalive: true, headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
    };
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [participantId, token]);

  const join = () => {
    if (!streamKey || !token || !name.trim()) return;
    // Same rule as hosting: co-hosts on stage must be 21+.
    if (ageStep !== 'ok') { setAgeStep('asking'); return; }
    doJoin();
  };

  const doJoin = async () => {
    if (!streamKey || !token || !name.trim() || joining) return;
    setJoining(true);
    setError(null);
    setRemoved(false);
    try {
      const r = await fetch('/api/stage/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ streamKey, name: name.trim(), deviceId: deviceId() }),
      });
      const d = await r.json() as { data?: { id: string }; error?: string };
      if (!r.ok || !d.data) { setError(d.error ?? 'Could not join'); return; }
      setParticipantId(d.data.id);
    } catch {
      setError('Could not join — check your connection');
    } finally {
      setJoining(false);
    }
  };

  const leave = async () => {
    if (!participantId || !token) return;
    await fetch(`/api/stage/leave/${participantId}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
    setParticipantId(null);
    setRemoved(true);
  };

  const raiseHand = () => {
    if (!participantId || !token) return;
    fetch(`/api/stage/raise-hand/${participantId}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
  };

  const toggleMic = () => {
    const next = !micOn;
    media?.stream?.getAudioTracks().forEach(t => { t.enabled = next; });
    setMicOn(next);
  };
  const toggleCam = () => {
    const next = !camOn;
    media?.stream?.getVideoTracks().forEach(t => { t.enabled = next; });
    setCamOn(next);
  };

  if (!streamKey) return null;

  if (ageStep === 'asking') {
    return (
      <AgeGate
        minAge={21}
        context="You must be 21 or older to co-host on a SeeWhy Live stage. You can still watch."
        onConfirm={() => { setAgeStep('ok'); doJoin(); }}
        onDeny={() => setAgeStep('denied')}
      />
    );
  }

  if (!token) {
    return (
      <div style={{ minHeight: '100vh', background: C.bg0, color: C.snow, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <div style={{ textAlign: 'center', maxWidth: 360 }}>
          <div style={{ fontSize: 40 }}>🎙</div>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 26, letterSpacing: '.08em', color: C.gold, marginTop: 8 }}>JOIN THE STAGE</div>
          <div style={{ fontSize: 13, color: C.ghost, margin: '8px 0 16px' }}>Sign in so the host knows who's joining.</div>
          <a href={`/login?next=${encodeURIComponent(`/stage/${streamKey}`)}`} style={{ ...pill(C.gold), textDecoration: 'none', display: 'inline-block' }}>Sign in to join</a>
        </div>
      </div>
    );
  }

  const status = !participantId
    ? (removed ? 'You are no longer on stage — rejoin any time' : null)
    : onStage ? (publishState === 'live' ? 'You are LIVE on stage' : publishState === 'retrying' ? 'Reconnecting your camera…' : 'Going on stage…')
    : 'In the green room — the host will bring you on';

  return (
    <div style={{ minHeight: '100vh', background: C.bg0, color: C.snow, fontFamily: "'DM Sans', sans-serif", padding: '16px max(16px, env(safe-area-inset-left, 0px))' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 26, letterSpacing: '.08em', color: C.gold }}>🎙 STAGE</div>
          {status && (
            <div style={{ fontSize: 12, fontWeight: 700, color: onStage && publishState === 'live' ? C.crimson : C.ghost, background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 7, padding: '4px 10px' }}>
              {onStage && publishState === 'live' ? '● ' : ''}{status}
            </div>
          )}
        </div>

        <StageView
          streamKey={streamKey}
          roster={roster}
          selfId={onStage ? participantId : null}
          selfStream={onStage ? media?.stream ?? null : null}
          muted={!participantId}
        />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14, marginTop: 16 }}>
          {!onStage && (
            <div style={{ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 12, padding: 12 }}>
              <div style={{ fontSize: 10, color: C.dim, fontFamily: "'IBM Plex Mono', monospace", letterSpacing: '.1em', marginBottom: 8 }}>YOUR CAMERA</div>
              <div style={{ aspectRatio: '16 / 9', background: C.bg3, borderRadius: 8, overflow: 'hidden', position: 'relative' }}>
                {media?.mode === 'av'
                  ? <video ref={previewRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />
                  : <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: C.dim, padding: 12, textAlign: 'center' }}>{media ? (media.mode === 'audio' ? '🎤 Audio only' : '📺 Watching only') : 'Checking camera…'}</div>}
              </div>
              {media?.note && <div style={{ fontSize: 11, color: C.amber, marginTop: 8 }}>{media.note}</div>}
            </div>
          )}

          <div style={{ background: C.bg2, border: `1px solid ${C.border}`, borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {!participantId ? (
              <>
                <div style={{ fontSize: 10, color: C.dim, fontFamily: "'IBM Plex Mono', monospace", letterSpacing: '.1em' }}>JOIN AS</div>
                <input
                  value={name}
                  onChange={e => setName(e.target.value)}
                  maxLength={40}
                  placeholder="Your name on stage"
                  style={{ background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 7, padding: '9px 12px', color: C.snow, fontSize: 13, outline: 'none' }}
                />
                <button onClick={join} disabled={joining || !name.trim() || !media || media.mode === 'none' || ageStep === 'denied'} style={{ ...pill(C.gold), opacity: joining || !name.trim() || !media || media.mode === 'none' || ageStep === 'denied' ? 0.5 : 1 }}>
                  {joining ? 'Joining…' : 'Join the green room'}
                </button>
                {ageStep === 'denied' && <div style={{ fontSize: 11, color: C.amber }}>Co-hosting is 21+. You can keep watching.</div>}
                {media?.mode === 'none' && <div style={{ fontSize: 11, color: C.dim }}>You're watching. Allow camera or mic to request a panel.</div>}
              </>
            ) : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {media?.stream?.getAudioTracks().length ? <button onClick={toggleMic} style={pill(micOn ? C.emerald : C.crimson)}>{micOn ? '🎤 Mic on' : '🔇 Mic off'}</button> : null}
                {media?.stream?.getVideoTracks().length ? <button onClick={toggleCam} style={pill(camOn ? C.emerald : C.crimson)}>{camOn ? '📷 Cam on' : '🚫 Cam off'}</button> : null}
                {!onStage && <button onClick={raiseHand} style={pill(C.amber)}>✋ Raise hand</button>}
                <button onClick={leave} style={pill(C.crimson)}>Leave</button>
              </div>
            )}
            {error && <div role="alert" style={{ fontSize: 11, color: C.crimson }}>{error}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
