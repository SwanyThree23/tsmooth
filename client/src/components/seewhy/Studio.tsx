import { useState, useEffect, useRef, useCallback } from 'react';
import type React from 'react';
import { C } from './design';
import { Card, Btn, Badge, Lbl, Divider } from './primitives';
import { RecordingList, useChunkRecorder } from './Recording';

// ── Audio level meter ─────────────────────────────────────────────────────────
function AudioMeter({ level }: { level: number }) {
  const bars = 12;
  return (
    <div style={{ display: 'flex', gap: 2, alignItems: 'flex-end', height: 24 }}>
      {Array.from({ length: bars }, (_, i) => {
        const threshold = (i + 1) / bars;
        const active = level > threshold;
        const color = i < 6 ? C.emerald : i < 10 ? C.amber : C.crimson;
        return <div key={i} style={{ width: 5, height: 4 + i * 1.5, background: active ? color : C.bg3, borderRadius: 1, transition: 'background .08s' }} />;
      })}
    </div>
  );
}

// ── Keyless RTMP credential generator ───────────────────────────────────────
function genKey(): string {
  const seg = () => Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${seg()}-${seg()}-${seg()}`;
}

const RTMP_HOST = 'rtmp://live.seewhylive.online/stream';

function downloadOBSProfile(url: string, key: string) {
  const profile = {
    name: 'SeeWhy Live',
    settings: {
      server: url,
      key,
      use_auth: false,
      bitrate: 5000,
      keyint_sec: 2,
      rate_control: 'CBR',
      encoder: 'obs_x264',
      audio_bitrate: 128,
    },
    version: '1.0',
  };
  const blob = new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'seewhy-obs-profile.json';
  a.click();
}

// ── Web Audio soundboard ──────────────────────────────────────────────────────
function playTone(type: 'applause' | 'buzzer' | 'chime') {
  const ctx = new AudioContext();
  const gain = ctx.createGain();
  gain.connect(ctx.destination);
  if (type === 'chime') {
    [523, 659, 784].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(gain);
      osc.start(ctx.currentTime + i * 0.18);
      osc.stop(ctx.currentTime + i * 0.18 + 0.4);
    });
  } else if (type === 'buzzer') {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(80, ctx.currentTime + 0.5);
    osc.connect(gain);
    osc.start(); osc.stop(ctx.currentTime + 0.5);
  } else {
    for (let i = 0; i < 12; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 400 + Math.random() * 1200;
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.03, ctx.currentTime + i * 0.04);
      g2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.04 + 0.3);
      osc.connect(g2).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.04);
      osc.stop(ctx.currentTime + i * 0.04 + 0.3);
    }
  }
}

// ── Voice changer presets ─────────────────────────────────────────────────────
const VOICE_EFFECTS = [
  { key: 'off',        label: 'Off',        icon: '🎙', color: '#888' },
  { key: 'ghost',      label: 'Ghost',      icon: '👻', color: '#93C5FD' },
  { key: 'robot',      label: 'Robot',      icon: '🤖', color: '#A78BFA' },
  { key: 'monster',    label: 'Monster',    icon: '👹', color: '#F87171' },
  { key: 'chipmunk',   label: 'Chipmunk',   icon: '🐿', color: '#FCD34D' },
  { key: 'cave',       label: 'Cave',       icon: '🗿', color: '#34D399' },
  { key: 'underwater', label: 'Underwater', icon: '🌊', color: '#38BDF8' },
] as const;
type VoiceEffect = typeof VOICE_EFFECTS[number]['key'];

// ── Live poll ─────────────────────────────────────────────────────────────────
interface Poll { q: string; opts: string[]; votes: number[]; open: boolean; }

function PollCard({ poll, onVote, winner }: { poll: Poll; onVote: (i: number) => void; winner?: string | null }) {
  const total = poll.votes.reduce((a, b) => a + b, 0) || 1;
  return (
    <Card style={{ marginTop: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: C.snow, marginBottom: 10 }}>{poll.q}</div>
      {poll.opts.map((opt, i) => {
        const isWinner = winner === opt;
        return (
          <div key={i} style={{ marginBottom: 7, border: isWinner ? `2px solid ${C.gold}` : '2px solid transparent', borderRadius: 7, padding: isWinner ? '2px' : 0, transition: 'border .3s' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: isWinner ? C.gold : C.ghost, marginBottom: 3, padding: '0 2px' }}>
              <span>{isWinner ? '✓ ' : ''}{opt}</span><span>{Math.round(poll.votes[i] / total * 100)}%</span>
            </div>
            <div style={{ position: 'relative', height: 22, background: isWinner ? C.gold + '22' : C.bg3, borderRadius: 5, overflow: 'hidden', cursor: poll.open ? 'pointer' : 'default' }}
              onClick={() => poll.open && onVote(i)}>
              <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${poll.votes[i] / total * 100}%`, background: isWinner ? C.gold + '88' : C.gold + '55', transition: 'width .4s' }} />
              <span style={{ position: 'relative', fontSize: 10, paddingLeft: 8, lineHeight: '22px', color: C.snow }}>{poll.votes[i]} votes</span>
            </div>
          </div>
        );
      })}
    </Card>
  );
}

// ── Confetti burst ────────────────────────────────────────────────────────────
const CONFETTI_COLORS = ['#D4AF37','#0ECF7C','#5C6BC0','#F03E3E','#9B59B6','#00B8D4'];

function ConfettiBurst({ onDone }: { onDone: () => void }) {
  const particles = Array.from({ length: 54 }, (_, i) => ({
    id: i,
    x: 30 + Math.random() * 40,
    delay: Math.random() * 0.5,
    dur: 1.1 + Math.random() * 0.9,
    size: 6 + Math.random() * 7,
    color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
    rot: Math.random() * 360,
    dx: (Math.random() - 0.5) * 160,
  }));
  useEffect(() => { const t = setTimeout(onDone, 2600); return () => clearTimeout(t); }, [onDone]);
  return (
    <div style={{ position:'fixed', inset:0, pointerEvents:'none', zIndex:9999, overflow:'hidden' }}>
      {particles.map(p => (
        <div key={p.id} style={{
          position:'absolute', top:'50%', left:`${p.x}%`,
          width: p.size, height: p.size * 0.5,
          background: p.color, borderRadius: 2,
          transform: `rotate(${p.rot}deg)`,
          animation: `sw-confetti ${p.dur}s ${p.delay}s ease-in forwards`,
        }} />
      ))}
      <style>{`@keyframes sw-confetti{0%{transform:translateY(-10px) translateX(0) rotate(0deg);opacity:1;}100%{transform:translateY(80vh) translateX(${Math.random()>0.5?'+':'-'}${Math.floor(Math.random()*80)}px) rotate(540deg);opacity:0;}}`}</style>
    </div>
  );
}

export function StudioPage() {
  const [streamKey, setStreamKey] = useState(genKey);
  const [ingress, setIngress] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [isLive, setIsLive] = useState(false);
  const [goLiveError, setGoLiveError] = useState<string | null>(null);
  const [recSessionId, setRecSessionId] = useState<string | null>(null);
  const { recording: hostRecording, start: startHostRec, stop: stopHostRec } = useChunkRecorder(recSessionId, streamKey);
  const [checklist, setChecklist] = useState({ audio: false, scene: false, encoder: false, test: false });
  const [poll, setPoll] = useState<Poll | null>(null);
  const [pollQ, setPollQ] = useState('');
  const [pollOpts, setPollOpts] = useState('Yes,No,Maybe');
  const [showConfetti, setShowConfetti] = useState(false);
  const [pollClosing, setPollClosing] = useState<number | null>(null);
  const [pollWinner, setPollWinner] = useState<string | null>(null);
  const [winnerBanner, setWinnerBanner] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Camera pipeline
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Audio Pro mode
  const [audioPro, setAudioPro] = useState(false);
  const [noiseGate, setNoiseGate] = useState(20);
  const [eqBassBoost, setEqBassBoost] = useState(false);
  const [eqPresence, setEqPresence] = useState(false);
  const [eqLowCut, setEqLowCut] = useState(false);
  const [voiceEffect, setVoiceEffect] = useState<VoiceEffect>('off');

  // Persist stream key to localStorage so PanelPage RTMP pill can read it
  useEffect(() => {
    try { localStorage.setItem('sw-stream-key', streamKey); } catch { /* storage blocked */ }
  }, [streamKey]);

  const startCamera = useCallback(async (isRetry = false) => {
    if (!isRetry) setReconnectAttempt(0);
    setCameraError(null);
    try {
      const audioConstraints: MediaTrackConstraints = audioPro
        ? { sampleRate: 48000, channelCount: 2, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        : { echoCancellation: true, noiseSuppression: true };
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: audioConstraints });

      // Auto-reconnect: when any track ends unexpectedly, retry after 3s
      stream.getTracks().forEach(track => {
        track.addEventListener('ended', () => {
          if (reconnectTimerRef.current) return;
          setReconnectAttempt(a => a + 1);
          setPreviewStream(null);
          setAudioLevel(0);
          reconnectTimerRef.current = setTimeout(() => {
            reconnectTimerRef.current = null;
            startCamera(true);
          }, 3000);
        });
      });

      setPreviewStream(stream);
      if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play(); }

      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;

      const wireVoice = (input: AudioNode) => {
        if (voiceEffect === 'ghost') {
          const delay = ctx.createDelay(0.03);
          delay.delayTime.value = 0.015;
          const lfo = ctx.createOscillator();
          lfo.frequency.value = 1.5;
          const lfoG = ctx.createGain();
          lfoG.gain.value = 0.01;
          lfo.connect(lfoG);
          lfoG.connect(delay.delayTime);
          lfo.start();
          const fb = ctx.createGain();
          fb.gain.value = 0.6;
          input.connect(analyser);
          input.connect(delay);
          delay.connect(fb);
          fb.connect(delay);
          delay.connect(analyser);
        } else if (voiceEffect === 'robot') {
          const shaper = ctx.createWaveShaper();
          const curve = new Float32Array(256);
          for (let i = 0; i < 256; i++) {
            const x = (i * 2) / 256 - 1;
            curve[i] = Math.round(x * 8) / 8;
          }
          shaper.curve = curve;
          const osc = ctx.createOscillator();
          osc.frequency.value = 80;
          const ring = ctx.createGain();
          ring.gain.value = 0;
          osc.connect(ring.gain);
          osc.start();
          input.connect(shaper);
          shaper.connect(ring);
          ring.connect(analyser);
        } else if (voiceEffect === 'monster') {
          const vlp = ctx.createBiquadFilter();
          vlp.type = 'lowpass';
          vlp.frequency.value = 1200;
          vlp.Q.value = 2;
          const vshaper = ctx.createWaveShaper();
          const vcurve = new Float32Array(256);
          for (let i = 0; i < 256; i++) {
            const x = (i * 2) / 256 - 1;
            vcurve[i] = Math.tanh(x * 3);
          }
          vshaper.curve = vcurve;
          const vbass = ctx.createBiquadFilter();
          vbass.type = 'lowshelf';
          vbass.frequency.value = 300;
          vbass.gain.value = 8;
          input.connect(vlp);
          vlp.connect(vshaper);
          vshaper.connect(vbass);
          vbass.connect(analyser);
        } else if (voiceEffect === 'chipmunk') {
          const hs = ctx.createBiquadFilter();
          hs.type = 'highshelf';
          hs.frequency.value = 2000;
          hs.gain.value = 10;
          const vg = ctx.createGain();
          vg.gain.value = 1.3;
          input.connect(hs);
          hs.connect(vg);
          vg.connect(analyser);
        } else if (voiceEffect === 'cave') {
          const d1 = ctx.createDelay(0.5);
          d1.delayTime.value = 0.22;
          const f1 = ctx.createGain();
          f1.gain.value = 0.5;
          const d2 = ctx.createDelay(0.5);
          d2.delayTime.value = 0.38;
          const f2 = ctx.createGain();
          f2.gain.value = 0.4;
          const vlp2 = ctx.createBiquadFilter();
          vlp2.type = 'lowpass';
          vlp2.frequency.value = 3000;
          input.connect(analyser);
          input.connect(d1);
          d1.connect(f1);
          f1.connect(d1);
          d1.connect(vlp2);
          vlp2.connect(analyser);
          input.connect(d2);
          d2.connect(f2);
          f2.connect(d2);
          d2.connect(analyser);
        } else if (voiceEffect === 'underwater') {
          const ulp = ctx.createBiquadFilter();
          ulp.type = 'lowpass';
          ulp.frequency.value = 600;
          ulp.Q.value = 5;
          const trem = ctx.createGain();
          trem.gain.value = 0.8;
          const lfo = ctx.createOscillator();
          lfo.frequency.value = 5;
          const lfoG = ctx.createGain();
          lfoG.gain.value = 0.2;
          lfo.connect(lfoG);
          lfoG.connect(trem.gain);
          lfo.start();
          input.connect(ulp);
          ulp.connect(trem);
          trem.connect(analyser);
        } else {
          input.connect(analyser);
        }
      };

      // Audio Pro: wire basic EQ nodes if enabled
      if (audioPro) {
        const lp = ctx.createBiquadFilter();
        lp.type = eqLowCut ? 'highpass' : 'allpass';
        lp.frequency.value = 80;
        const bass = ctx.createBiquadFilter();
        bass.type = 'lowshelf';
        bass.frequency.value = 200;
        bass.gain.value = eqBassBoost ? 4 : 0;
        const presence = ctx.createBiquadFilter();
        presence.type = 'highshelf';
        presence.frequency.value = 5000;
        presence.gain.value = eqPresence ? 3 : 0;
        src.connect(lp);
        lp.connect(bass);
        bass.connect(presence);
        wireVoice(presence);
      } else {
        wireVoice(src);
      }
      analyserRef.current = analyser;

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const raw = data.reduce((a, b) => a + b, 0) / data.length / 255;
        // Noise gate: attenuate below threshold
        const gated = audioPro && raw < noiseGate / 100 ? 0 : raw;
        setAudioLevel(gated);
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch (e: unknown) {
      setCameraError(e instanceof Error ? e.message : 'Camera access denied');
    }
  }, [audioPro, eqBassBoost, eqPresence, eqLowCut, noiseGate, voiceEffect]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (previewStream) previewStream.getTracks().forEach(t => t.stop());
    };
  }, [previewStream]);

  // Poll /api/ingest/status every 2 s; stop when live, restart when key changes
  useEffect(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    setIngress('idle');

    const token = localStorage.getItem('token');
    if (!token) return;

    const check = async () => {
      try {
        const res = await fetch(`/api/ingest/status?key=${encodeURIComponent(streamKey)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const { data } = await res.json();
        setIngress(data.live ? 'live' : 'idle');
        if (data.live && pollRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = null;
        }
      } catch { /* network hiccup — keep polling */ }
    };

    check();
    pollRef.current = setInterval(check, 2000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [streamKey]);

  const allChecked = Object.values(checklist).every(Boolean);
  const canGoLive = allChecked && previewStream !== null;
  const checkItem = (k: keyof typeof checklist) => setChecklist(p => ({ ...p, [k]: !p[k] }));

  const goLive = useCallback(async () => {
    if (!canGoLive) return;
    setGoLiveError(null);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch('/api/streaming/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ platforms: { rtmp: true }, streamKey }),
      });
      if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || 'Failed to start stream'); }
      setIsLive(true);

      // Start host recording session
      if (previewStream && token) {
        const recRes = await fetch('/api/recordings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ streamKey, participant: 'Host', role: 'HOST' }),
        });
        if (recRes.ok) {
          const { data } = await recRes.json();
          setRecSessionId(data.id);
          await startHostRec(previewStream);
        }
      }
    } catch (err: unknown) {
      setGoLiveError(err instanceof Error ? err.message : 'Failed to go live');
    }
  }, [canGoLive, streamKey, previewStream, startHostRec]);

  const createPoll = () => {
    const opts = pollOpts.split(',').map(s => s.trim()).filter(Boolean);
    if (pollQ && opts.length >= 2) setPoll({ q: pollQ, opts, votes: opts.map(() => 0), open: true });
  };
  const vote = (i: number) => setPoll(p => p ? { ...p, votes: p.votes.map((v, j) => j === i ? v + 1 : v) } : p);

  const closePoll = () => {
    if (pollClosing !== null) return;
    setPollClosing(2);
    const tick = (n: number) => {
      if (n <= 0) {
        setPollClosing(null);
        setPoll(p => {
          if (!p) return p;
          const maxVotes = Math.max(...p.votes);
          const winIdx = p.votes.findIndex(v => v === maxVotes);
          const winOpt = p.opts[winIdx] ?? p.opts[0];
          setPollWinner(winOpt);
          setWinnerBanner(winOpt);
          setShowConfetti(true);
          setTimeout(() => setWinnerBanner(null), 3000);
          return { ...p, open: false };
        });
      } else {
        setTimeout(() => { setPollClosing(n - 1); tick(n - 1); }, 1000);
      }
    };
    tick(2);
  };

  return (
    <div style={{ padding: 20, maxWidth: 700, margin: '0 auto' }}>
      {showConfetti && <ConfettiBurst onDone={() => setShowConfetti(false)} />}
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 18, fontWeight: 800, color: C.snow, fontFamily: "'DM Sans'" }}>STUDIO</div>
        <Badge color={ingress === 'live' ? C.emerald : C.ghost}>
          {ingress === 'live' ? '● INGRESS CONNECTED' : '○ INGRESS IDLE'}
        </Badge>
        {isLive && <Badge color={C.crimson}>🔴 LIVE</Badge>}
        {ingress === 'idle' && <span style={{ fontSize: 11, color: C.dim }}>Point OBS at the RTMP URL below to connect</span>}
      </div>

      {/* RTMP Credentials */}
      <Card style={{ marginBottom: 16 }}>
        <Lbl>Keyless RTMP Ingest</Lbl>
        <div style={{ fontSize: 11, color: C.ghost, marginBottom: 10 }}>No vendor account required — credentials generated on-device.</div>
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 11, color: C.dim, marginBottom: 4, fontFamily: "'IBM Plex Mono'" }}>RTMP URL</div>
          <div style={{ background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 7, padding: '8px 12px', fontFamily: "'IBM Plex Mono'", fontSize: 12, color: C.sky, wordBreak: 'break-all' }}>{RTMP_HOST}</div>
        </div>
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11, color: C.dim, marginBottom: 4, fontFamily: "'IBM Plex Mono'" }}>STREAM KEY</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 1, background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 7, padding: '8px 12px', fontFamily: "'IBM Plex Mono'", fontSize: 11, color: C.gold }}>{streamKey}</div>
            <Btn variant="ghost" size="sm" aria-label="Regenerate stream key" onClick={() => setStreamKey(genKey())}>Regen</Btn>
            <Btn variant="sky" size="sm" aria-label="Download OBS profile JSON" onClick={() => downloadOBSProfile(RTMP_HOST, streamKey)}>Send to OBS ↓</Btn>
          </div>
        </div>
        <Divider />
      </Card>

      {/* Camera preview */}
      <Card style={{ marginBottom: 16 }}>
        <Lbl>Camera Preview</Lbl>
        <div style={{ fontSize: 11, color: C.ghost, marginBottom: 10 }}>Real-time preview with audio meter — confirm before going live.</div>
        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
          <div style={{ position: 'relative', width: 220, aspectRatio: '16/9', background: C.bg3, borderRadius: 8, overflow: 'hidden', border: `1px solid ${C.border}`, flexShrink: 0 }}>
            {previewStream ? (
              <video ref={videoRef} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 32 }}>📷</div>
            )}
          </div>
          <div style={{ flex: 1 }}>
            {!previewStream && (
              <Btn variant="sky" onClick={() => startCamera(false)} style={{ marginBottom: 10 }}>Start Camera &amp; Mic</Btn>
            )}
            {reconnectAttempt > 0 && !previewStream && (
              <div style={{ fontSize: 11, color: C.amber, marginBottom: 8 }}>
                ◌ Reconnecting… (attempt {reconnectAttempt})
              </div>
            )}
            {previewStream && (
              <div style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 11, color: C.ghost, marginBottom: 6, fontFamily: "'IBM Plex Mono'" }}>MIC LEVEL</div>
                <AudioMeter level={audioLevel} />
                {audioPro && <div style={{ fontSize: 10, color: C.emerald, marginTop: 4, fontFamily: "'IBM Plex Mono'" }}>PRO · 48kHz · Stereo · {noiseGate}% gate{eqBassBoost?' · Bass+':''}
                  {eqPresence?' · Presence+':''}{eqLowCut?' · LoCut':''}</div>}
              </div>
            )}
            {cameraError && (
              <div style={{ background: `${C.crimson}18`, border: `1px solid ${C.crimson}44`, borderRadius: 7, padding: '8px 12px', fontSize: 11, color: '#fca5a5' }}>{cameraError}</div>
            )}
            {previewStream && (
              <Btn variant="ghost" size="sm" onClick={() => {
                if (reconnectTimerRef.current) { clearTimeout(reconnectTimerRef.current); reconnectTimerRef.current = null; }
                previewStream.getTracks().forEach(t => t.stop());
                setPreviewStream(null); setAudioLevel(0); setReconnectAttempt(0);
              }} style={{ marginTop: 8 }}>Stop Preview</Btn>
            )}
          </div>
        </div>
      </Card>

      {/* Audio Pro mode */}
      <Card style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: audioPro ? 14 : 0 }}>
          <div style={{ fontSize: 11, color: C.dim, fontFamily: "'IBM Plex Mono'", letterSpacing: '.1em', textTransform: 'uppercase' }}>Audio Pro Mode</div>
          <button onClick={() => setAudioPro(p => !p)} aria-pressed={audioPro} style={{ background: audioPro ? C.emerald : C.bg3, border: `1px solid ${audioPro ? C.emerald : C.border}`, borderRadius: 12, padding: '3px 10px', fontSize: 11, fontWeight: 700, color: audioPro ? C.bg0 : C.ghost, cursor: 'pointer', transition: 'all .15s' }}>{audioPro ? 'ON' : 'OFF'}</button>
        </div>
        {audioPro && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 11, color: C.ghost }}>48 kHz · Stereo · Raw capture — no browser DSP. Restart camera to apply.</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {([
                [eqLowCut,   setEqLowCut,   '80Hz Low Cut'    ],
                [eqBassBoost, setEqBassBoost, 'Bass Boost +4dB'],
                [eqPresence,  setEqPresence,  'Presence +3dB'  ],
              ] as [boolean, React.Dispatch<React.SetStateAction<boolean>>, string][]).map(([val, setter, label]) => (
                <button key={label} onClick={() => setter(v => !v)} aria-pressed={val}
                  style={{ background: val ? `${C.violet}33` : C.bg3, border: `1px solid ${val ? C.violet : C.border}`, borderRadius: 7, padding: '4px 10px', fontSize: 11, color: val ? C.violet : C.ghost, cursor: 'pointer' }}>{label}</button>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 11, color: C.ghost, whiteSpace: 'nowrap' }}>Noise gate</span>
              <input type="range" min={0} max={60} value={noiseGate} onChange={e => setNoiseGate(Number(e.target.value))}
                style={{ flex: 1, accentColor: C.violet }} />
              <span style={{ fontSize: 11, color: C.snow, fontFamily: "'IBM Plex Mono'", minWidth: 32 }}>{noiseGate}%</span>
            </div>
            <div style={{ fontSize: 10, color: C.dim, fontFamily: "'IBM Plex Mono'" }}>TARGET BITRATE · 320 kbps AAC</div>
          </div>
        )}
      </Card>

      {/* Voice Changer */}
      <Card style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ fontSize: 11, color: C.dim, fontFamily: "'IBM Plex Mono'", letterSpacing: '.1em', textTransform: 'uppercase' }}>Voice Changer</div>
          {voiceEffect !== 'off' && <div style={{ fontSize: 10, color: C.amber, fontFamily: "'IBM Plex Mono'" }}>Restart camera to apply</div>}
        </div>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          {VOICE_EFFECTS.map(fx => (
            <button key={fx.key} onClick={() => setVoiceEffect(fx.key)} aria-pressed={voiceEffect === fx.key}
              style={{ background: voiceEffect === fx.key ? `${fx.color}22` : C.bg3, border: `1px solid ${voiceEffect === fx.key ? fx.color : C.border}`, borderRadius: 8, padding: '6px 12px', fontSize: 12, color: voiceEffect === fx.key ? fx.color : C.ghost, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, transition: 'all .15s' }}>
              <span style={{ fontSize: 14 }}>{fx.icon}</span>
              <span style={{ fontWeight: voiceEffect === fx.key ? 700 : 400 }}>{fx.label}</span>
            </button>
          ))}
        </div>
      </Card>

      {/* Pre-flight checklist */}
      <Card style={{ marginBottom: 16 }}>
        <Lbl>Go Live Pre-Flight</Lbl>
        {([['audio', 'Audio levels checked'], ['scene', 'Scene / camera set'], ['encoder', 'Encoder settings confirmed'], ['test', 'Test stream passed']] as const).map(([k, label]) => (
          <div key={k} onClick={() => checkItem(k)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', cursor: 'pointer', borderBottom: `1px solid ${C.border}` }}>
            <div style={{ width: 18, height: 18, borderRadius: 4, border: `2px solid ${checklist[k] ? C.emerald : C.border}`, background: checklist[k] ? C.emerald : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all .15s' }}>
              {checklist[k] && <span style={{ color: C.bg0, fontSize: 10, fontWeight: 900 }}>✓</span>}
            </div>
            <span style={{ fontSize: 12, color: checklist[k] ? C.snow : C.ghost }}>{label}</span>
          </div>
        ))}
        <div style={{ marginTop: 14 }}>
          {!previewStream && allChecked && (
            <div style={{ background: `${C.amber}12`, border: `1px solid ${C.amber}44`, borderRadius: 7, padding: '7px 12px', fontSize: 11, color: C.amber, marginBottom: 8 }}>
              ⚠️ Start Camera &amp; Mic above before going live.
            </div>
          )}
          {goLiveError && (
            <div style={{ background: `${C.crimson}18`, border: `1px solid ${C.crimson}44`, borderRadius: 7, padding: '7px 12px', fontSize: 11, color: '#fca5a5', marginBottom: 8 }}>{goLiveError}</div>
          )}
          {isLive ? (
            <Btn variant="burgundy" size="lg" full onClick={() => { setIsLive(false); stopHostRec(); setRecSessionId(null); }}>⏹ END STREAM{hostRecording ? ' ● REC' : ''}</Btn>
          ) : (
            <Btn variant={canGoLive ? 'emerald' : 'ghost'} size="lg" full disabled={!canGoLive} onClick={goLive}>
              {allChecked && !previewStream ? '🎥 Camera required' : allChecked ? '🔴 GO LIVE' : `Complete checklist (${Object.values(checklist).filter(Boolean).length}/4)`}
            </Btn>
          )}
        </div>
      </Card>

      {/* Soundboard */}
      <Card style={{ marginBottom: 16 }}>
        <Lbl>Soundboard</Lbl>
        <div style={{ display: 'flex', gap: 10 }}>
          <Btn variant="amber" onClick={() => playTone('applause')}>👏 Applause</Btn>
          <Btn variant="crimson" onClick={() => playTone('buzzer')}>🔔 Buzzer</Btn>
          <Btn variant="sky" onClick={() => playTone('chime')}>🎵 Chime</Btn>
        </div>
      </Card>

      {/* Live Poll */}
      <Card style={{ marginBottom: 16 }}>
        <Lbl>Live Audience Poll</Lbl>
        {!poll ? (
          <div>
            <input value={pollQ} onChange={e => setPollQ(e.target.value)} placeholder="Poll question…" style={{ background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 7, padding: '8px 12px', color: C.snow, fontSize: 12, width: '100%', marginBottom: 8, outline: 'none' }} />
            <input value={pollOpts} onChange={e => setPollOpts(e.target.value)} placeholder="Option A, Option B, Option C" style={{ background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 7, padding: '8px 12px', color: C.snow, fontSize: 12, width: '100%', marginBottom: 10, outline: 'none' }} />
            <Btn variant="violet" onClick={createPoll} disabled={!pollQ || pollOpts.split(',').length < 2}>Launch Poll</Btn>
          </div>
        ) : (
          <div>
            {winnerBanner && (
              <div style={{ background: `${C.gold}22`, border: `1px solid ${C.gold}66`, borderRadius: 10, padding: '10px 16px', marginBottom: 10, textAlign: 'center', fontSize: 14, fontWeight: 700, color: C.gold, animation: 'sw-fadein .3s ease' }}>
                🏆 {winnerBanner} WINS!
              </div>
            )}
            <PollCard poll={poll} onVote={vote} winner={pollWinner} />
            <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
              {pollClosing !== null ? (
                <span style={{ fontSize: 12, color: C.amber, fontWeight: 700 }}>Closing in {pollClosing}…</span>
              ) : (
                <Btn variant="ghost" size="sm" onClick={closePoll} disabled={!poll.open}>Close Poll</Btn>
              )}
              <Btn variant="crimson" size="sm" onClick={() => { setPoll(null); setPollWinner(null); setWinnerBanner(null); setPollClosing(null); }}>Reset</Btn>
            </div>
          </div>
        )}
      </Card>

      {/* Recordings */}
      <Card>
        <Lbl>Recordings</Lbl>
        <div style={{ fontSize: 11, color: C.ghost, marginBottom: 10 }}>Per-participant chunks · 30-day retention · one-tap trim.</div>
        <RecordingList streamKey={streamKey} />
      </Card>
    </div>
  );
}
