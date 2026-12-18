import { useEffect, useState } from 'react';
import { socketService } from '../../../services/socket';
import { connectStageWhep, connectWhep, WhepError } from '../../../services/whep';

export type StageMember = {
  id: string;
  name: string;
  role: string;
  status: 'waiting' | 'on_stage';
  slot: number | null;
  publishing: boolean;
  hand_raised_at: string | null;
};

export type StageRoster = {
  onStage: StageMember[];
  waiting: StageMember[];
  focusId: string | null;
  panelLimit: number;
};

const EMPTY: StageRoster = { onStage: [], waiting: [], focusId: null, panelLimit: 1 };

// Every device renders from the same server roster: fetched once, then kept current by stage:roster.
export function useStageRoster(streamKey: string | undefined): { roster: StageRoster; refresh: () => void } {
  const [roster, setRoster] = useState<StageRoster>(EMPTY);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!streamKey) return;
    let cancelled = false;
    const load = () => {
      fetch(`/api/stage/roster?streamKey=${encodeURIComponent(streamKey)}`)
        .then(r => r.json())
        .then((d: { data?: StageRoster }) => { if (!cancelled && d.data) setRoster(d.data); })
        .catch(() => {});
    };
    load();

    const socket = socketService.connect();
    const room = `stream:${streamKey}`;
    // After a reconnect, roster events sent while offline are lost, so re-join and re-fetch.
    const join = () => { socket.emit('room:join', room); load(); };
    socket.emit('room:join', room);
    socket.on('connect', join);
    const onRoster = (d: StageRoster & { streamKey?: string }) => {
      if (!d.streamKey || d.streamKey === streamKey) setRoster(d);
    };
    socketService.on('stage:roster', onRoster);
    return () => {
      cancelled = true;
      socket.off('connect', join);
      socketService.off('stage:roster', onRoster);
    };
  }, [streamKey, nonce]);

  return { roster, refresh: () => setNonce(n => n + 1) };
}

export type RemoteState = { stream: MediaStream | null; status: 'idle' | 'connecting' | 'playing' | 'locked' | 'offline' };

// Reads one panel over WHEP and reconnects when it drops; `source` is 'host' or a participant id.
export function useRemoteStream(streamKey: string | undefined, source: string, enabled: boolean): RemoteState {
  const [state, setState] = useState<RemoteState>({ stream: null, status: 'idle' });

  useEffect(() => {
    if (!streamKey || !enabled) { setState({ stream: null, status: 'idle' }); return; }
    let cancelled = false;
    let pc: RTCPeerConnection | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const schedule = () => { if (!cancelled) retry = setTimeout(start, 5000); };
    async function start() {
      pc?.close();
      setState(s => ({ stream: s.stream, status: 'connecting' }));
      try {
        const conn = source === 'host' ? await connectWhep(streamKey!) : await connectStageWhep(source);
        if (cancelled) { conn.pc.close(); return; }
        pc = conn.pc;
        pc.onconnectionstatechange = () => {
          if (pc && (pc.connectionState === 'failed' || pc.connectionState === 'disconnected')) {
            setState({ stream: null, status: 'offline' });
            schedule();
          }
        };
        setState({ stream: conn.stream, status: 'playing' });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof WhepError && err.status === 402) { setState({ stream: null, status: 'locked' }); return; }
        setState({ stream: null, status: 'offline' });
        schedule();
      }
    }
    start();
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
      pc?.close();
    };
  }, [streamKey, source, enabled]);

  return state;
}

let audioCtx: AudioContext | null = null;

// Real "speaking" indicator from the panel's audio level (replaces the old random flicker).
export function useSpeaking(stream: MediaStream | null): boolean {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    const track = stream?.getAudioTracks()[0];
    if (!stream || !track) { setSpeaking(false); return; }
    try {
      audioCtx = audioCtx ?? new AudioContext();
    } catch {
      return;
    }
    const ctx = audioCtx;
    const src = ctx.createMediaStreamSource(new MediaStream([track]));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    const iv = setInterval(() => {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) { const d = (v - 128) / 128; sum += d * d; }
      setSpeaking(Math.sqrt(sum / buf.length) > 0.04 && track.enabled);
    }, 250);
    return () => { clearInterval(iv); src.disconnect(); };
  }, [stream]);

  return speaking;
}
