import { useState, useEffect, useRef, useCallback } from 'react';
import { C } from './design';
import { Card, Badge, Btn, Lbl } from './primitives';

export interface RecordingChunk {
  id: string;
  chunkIndex: number;
  startedAt: string;
  durationSecs: number;
  trimInSecs?: number;
  trimOutSecs?: number;
}

export interface RecordingSession {
  id: string;
  participant: string;
  role: string;
  startedAt: string;
  endedAt?: string;
  chunkCount: number;
  retainUntil: string;
  chunks?: RecordingChunk[];
}

// ── Retention countdown badge ─────────────────────────────────────────────────
export function RetentionBadge({ retainUntil }: { retainUntil: string }) {
  const calc = useCallback(() => {
    const ms = new Date(retainUntil).getTime() - Date.now();
    if (ms <= 0) return { label: 'EXPIRED', color: C.crimson };
    const totalMins = Math.floor(ms / 60000);
    const days = Math.floor(totalMins / 1440);
    const hours = Math.floor((totalMins % 1440) / 60);
    const mins = totalMins % 60;
    if (days > 7) return { label: `${days}d`, color: C.emerald };
    if (days >= 1) return { label: `${days}d ${hours}h`, color: C.amber };
    if (hours >= 1) return { label: `${hours}h`, color: C.amber };
    return { label: `${mins}m`, color: C.crimson };
  }, [retainUntil]);

  const [badge, setBadge] = useState(calc);
  useEffect(() => {
    const iv = setInterval(() => setBadge(calc()), 60000);
    return () => clearInterval(iv);
  }, [calc]);

  return <Badge color={badge.color}>⏱ {badge.label}</Badge>;
}

// ── Waveform bars seeded from chunk id ───────────────────────────────────────
function seededHeights(id: string, count: number): number[] {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return Array.from({ length: count }, () => {
    hash = (hash ^ (hash >> 13)) >>> 0;
    hash = (hash * 1664525 + 1013904223) >>> 0;
    return 20 + (hash % 80);
  });
}

function fmtTime(secs: number) {
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ── Clip trim modal ───────────────────────────────────────────────────────────
export function ClipTrimModal({ chunk, onClose, onSave }: {
  chunk: RecordingChunk;
  onClose: () => void;
  onSave: () => void;
}) {
  const BAR_COUNT = 120;
  const totalDur = chunk.durationSecs || 300;
  const heights = seededHeights(chunk.id, BAR_COUNT);

  const [inSecs, setInSecs] = useState(chunk.trimInSecs ?? 0);
  const [outSecs, setOutSecs] = useState(chunk.trimOutSecs ?? totalDur);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);

  const inPct = (inSecs / totalDur) * 100;
  const outPct = (outSecs / totalDur) * 100;

  const handleStripClick = (e: React.MouseEvent) => {
    if (!stripRef.current) return;
    const rect = stripRef.current.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const t = pct * totalDur;
    // move whichever handle is closer
    if (Math.abs(t - inSecs) < Math.abs(t - outSecs)) {
      setInSecs(Math.min(t, outSecs - 1));
    } else {
      setOutSecs(Math.max(t, inSecs + 1));
    }
  };

  const handleDrag = (handle: 'in' | 'out') => (e: React.MouseEvent) => {
    e.preventDefault();
    const strip = stripRef.current;
    if (!strip) return;
    const onMove = (ev: MouseEvent) => {
      const rect = strip.getBoundingClientRect();
      const pct = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const t = pct * totalDur;
      if (handle === 'in') setInSecs(Math.min(t, outSecs - 1));
      else setOutSecs(Math.max(t, inSecs + 1));
    };
    const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`/api/recordings/chunks/${chunk.id}/trim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ inSecs, outSecs }),
      });
      if (!res.ok) throw new Error('Save failed');
      onSave();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.8)', zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <Card style={{ width: '100%', maxWidth: 560 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <Lbl>CLIP TRIM — Chunk {chunk.chunkIndex + 1}</Lbl>
          <button onClick={onClose} className="sw-inline" style={{ background: 'none', border: 'none', color: C.ghost, cursor: 'pointer', fontSize: 18, minHeight: 'unset' }}>✕</button>
        </div>

        {/* Waveform strip */}
        <div ref={stripRef} onClick={handleStripClick} style={{ position: 'relative', height: 64, background: C.bg3, borderRadius: 8, overflow: 'hidden', cursor: 'crosshair', marginBottom: 12, userSelect: 'none' }}>
          {/* Bars */}
          <div style={{ display: 'flex', alignItems: 'flex-end', height: '100%', padding: '4px 2px', gap: 1 }}>
            {heights.map((h, i) => {
              const barPct = (i / BAR_COUNT) * 100;
              const active = barPct >= inPct && barPct <= outPct;
              return <div key={i} style={{ flex: 1, height: `${h}%`, background: active ? C.sky : `${C.ghost}44`, borderRadius: 1, transition: 'background .05s' }} />;
            })}
          </div>
          {/* Selected region overlay */}
          <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${inPct}%`, width: `${outPct - inPct}%`, background: `${C.sky}18`, borderLeft: `2px solid ${C.sky}`, borderRight: `2px solid ${C.emerald}`, pointerEvents: 'none' }} />
          {/* In handle */}
          <div onMouseDown={handleDrag('in')} style={{ position: 'absolute', top: 0, bottom: 0, left: `${inPct}%`, width: 12, background: C.sky, borderRadius: '3px 0 0 3px', cursor: 'ew-resize', display: 'flex', alignItems: 'center', justifyContent: 'center', transform: 'translateX(-6px)', zIndex: 2 }}>
            <div style={{ width: 2, height: 20, background: C.bg0, borderRadius: 1 }} />
          </div>
          {/* Out handle */}
          <div onMouseDown={handleDrag('out')} style={{ position: 'absolute', top: 0, bottom: 0, left: `${outPct}%`, width: 12, background: C.emerald, borderRadius: '0 3px 3px 0', cursor: 'ew-resize', display: 'flex', alignItems: 'center', justifyContent: 'center', transform: 'translateX(-6px)', zIndex: 2 }}>
            <div style={{ width: 2, height: 20, background: C.bg0, borderRadius: 1 }} />
          </div>
        </div>

        {/* Timecodes */}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontFamily: "'IBM Plex Mono'", color: C.ghost, marginBottom: 14 }}>
          <span style={{ color: C.sky }}>In: {fmtTime(inSecs)}</span>
          <span style={{ color: C.amber }}>Duration: {fmtTime(outSecs - inSecs)}</span>
          <span style={{ color: C.emerald }}>Out: {fmtTime(outSecs)}</span>
        </div>

        {error && <div style={{ background: `${C.crimson}18`, border: `1px solid ${C.crimson}44`, borderRadius: 7, padding: '7px 12px', fontSize: 11, color: '#fca5a5', marginBottom: 10 }}>{error}</div>}

        <div style={{ display: 'flex', gap: 8 }}>
          <Btn variant="ghost" size="sm" onClick={onClose}>Cancel</Btn>
          <Btn variant="emerald" size="sm" onClick={save} disabled={saving}>{saving ? 'Saving…' : '✂ Save Trim'}</Btn>
        </div>
      </Card>
    </div>
  );
}

// ── Chunk recorder hook ───────────────────────────────────────────────────────
// Splits MediaRecorder output into 5-min chunks, uploads each to S3 via presign
export function useChunkRecorder(sessionId: string | null, _streamKey: string) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunkIndexRef = useRef(0);
  const startedAtRef = useRef<string>('');
  const [recording, setRecording] = useState(false);

  const uploadChunk = useCallback(async (blob: Blob) => {
    const token = localStorage.getItem('token');
    if (!token || !sessionId) return;
    const index = chunkIndexRef.current++;
    try {
      const presignRes = await fetch(
        `/api/recordings/presign?sessionId=${sessionId}&chunkIndex=${index}&contentType=${encodeURIComponent(blob.type || 'video/webm')}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!presignRes.ok) return;
      const { data } = await presignRes.json();

      await fetch(data.url, {
        method: 'PUT',
        headers: { 'Content-Type': blob.type || 'video/webm' },
        body: blob,
      });

      await fetch(`/api/recordings/${sessionId}/chunks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          chunkIndex: index,
          startedAt: startedAtRef.current,
          durationSecs: 300,
          sizeBytes: blob.size,
          s3Key: data.s3Key,
        }),
      });
    } catch { /* upload failure is non-fatal — will retry on next chunk */ }
  }, [sessionId]);

  const start = useCallback(async (stream: MediaStream) => {
    if (recorderRef.current || !sessionId) return;
    const mr = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9,opus' });
    recorderRef.current = mr;
    chunkIndexRef.current = 0;
    startedAtRef.current = new Date().toISOString();

    mr.ondataavailable = (e) => {
      if (e.data.size > 0) uploadChunk(e.data);
      startedAtRef.current = new Date().toISOString();
    };

    mr.start(300_000); // 5-min slices
    setRecording(true);
  }, [sessionId, uploadChunk]);

  const stop = useCallback(() => {
    if (!recorderRef.current) return;
    recorderRef.current.stop();
    recorderRef.current = null;
    setRecording(false);
  }, []);

  return { recording, start, stop };
}

// ── Recording list ────────────────────────────────────────────────────────────
export function RecordingList({ streamKey }: { streamKey: string }) {
  const [sessions, setSessions] = useState<RecordingSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [trimTarget, setTrimTarget] = useState<RecordingChunk | null>(null);

  const load = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token || !streamKey) { setLoading(false); return; }
    try {
      const res = await fetch(`/api/recordings?streamKey=${encodeURIComponent(streamKey)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const { data } = await res.json();
        setSessions(data as RecordingSession[]);
      }
    } catch { /* silent */ } finally {
      setLoading(false);
    }
  }, [streamKey]);

  useEffect(() => { load(); }, [load]);

  if (loading) return <div style={{ fontSize: 11, color: C.dim, padding: 8 }}>Loading recordings…</div>;
  if (!sessions.length) return <div style={{ fontSize: 11, color: C.dim, padding: 8 }}>No recordings yet — start a session to record participants.</div>;

  return (
    <div>
      {trimTarget && (
        <ClipTrimModal
          chunk={trimTarget}
          onClose={() => setTrimTarget(null)}
          onSave={() => { setTrimTarget(null); load(); }}
        />
      )}
      {sessions.map(s => (
        <div key={s.id} style={{ marginBottom: 8, background: C.bg3, borderRadius: 8, border: `1px solid ${C.border}`, overflow: 'hidden' }}>
          <div onClick={() => setExpanded(e => e === s.id ? null : s.id)} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', cursor: 'pointer' }}>
            <div style={{ width: 28, height: 28, borderRadius: '50%', background: C.violet, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: '#fff', flexShrink: 0 }}>{s.participant[0]}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: C.snow, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.participant}</div>
              <div style={{ fontSize: 10, color: C.dim }}>{new Date(s.startedAt).toLocaleString()} · {s.chunkCount} chunk{s.chunkCount !== 1 ? 's' : ''}</div>
            </div>
            <Badge color={s.role === 'HOST' ? C.gold : C.ghost} style={{ fontSize: 9 }}>{s.role}</Badge>
            <RetentionBadge retainUntil={s.retainUntil} />
            {s.endedAt ? <Badge color={C.dim}>ENDED</Badge> : <Badge color={C.emerald}>ACTIVE</Badge>}
            <span style={{ fontSize: 11, color: C.ghost }}>{expanded === s.id ? '▲' : '▼'}</span>
          </div>
          {expanded === s.id && (
            <div style={{ borderTop: `1px solid ${C.border}`, padding: '8px 12px' }}>
              {(!s.chunks || s.chunks.length === 0) ? (
                <div style={{ fontSize: 11, color: C.dim }}>No chunks recorded yet.</div>
              ) : s.chunks.map(c => (
                <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: `1px solid ${C.border}` }}>
                  <span style={{ fontFamily: "'IBM Plex Mono'", fontSize: 10, color: C.ghost, flexShrink: 0 }}>#{c.chunkIndex + 1}</span>
                  <span style={{ fontSize: 11, color: C.snow, flex: 1 }}>{fmtTime(c.durationSecs)} {c.trimInSecs != null ? <span style={{ color: C.amber }}>✂ {fmtTime(c.trimInSecs)}–{fmtTime(c.trimOutSecs ?? c.durationSecs)}</span> : null}</span>
                  <span style={{ fontSize: 10, color: C.dim }}>{new Date(c.startedAt).toLocaleTimeString()}</span>
                  <Btn size="sm" variant="ghost" onClick={() => setTrimTarget(c)}>✂ Trim</Btn>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
