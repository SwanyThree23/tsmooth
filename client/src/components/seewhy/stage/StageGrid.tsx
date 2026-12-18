import React, { useEffect, useRef, useState } from 'react';
import { C } from '../design';
import { useSpeaking } from './useStageRoom';

export type StageTile = {
  id: string;
  label: string;
  isHost: boolean;
  isSelf?: boolean;
  muteAudio?: boolean;
  stream: MediaStream | null;
  status?: string;
};

type Props = {
  tiles: StageTile[];
  focusId: string | null;
  muted: boolean;
  onSelect?: (id: string) => void;
  aspect?: '16:9' | '9:16';
};

// CLAUDE.md layout: 1 full, 2 side-by-side, 3 = 2 top + 1 centred, 4–6 auto grid, 7–9 = 3×3.
function gridFor(n: number): { columns: string; place: (i: number) => React.CSSProperties } {
  if (n <= 1) return { columns: '1fr', place: () => ({}) };
  if (n === 2) return { columns: 'repeat(2, 1fr)', place: () => ({}) };
  if (n === 3) {
    return {
      columns: 'repeat(4, 1fr)',
      place: i => (i < 2 ? { gridColumn: 'span 2' } : { gridColumn: '2 / span 2' }),
    };
  }
  if (n === 4) return { columns: 'repeat(2, 1fr)', place: () => ({}) };
  return { columns: 'repeat(3, 1fr)', place: () => ({}) };
}

function Tile({ tile, muted, big, onSelect, aspect }: { tile: StageTile; muted: boolean; big: boolean; onSelect?: (id: string) => void; aspect: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const speaking = useSpeaking(tile.stream);
  const [hasVideo, setHasVideo] = useState(false);

  // WebRTC adds tracks to the stream after it is handed over, so re-check whenever tracks change.
  useEffect(() => {
    const s = tile.stream;
    const check = () => setHasVideo(!!s?.getVideoTracks().some(t => t.readyState === 'live' && t.enabled));
    check();
    if (!s) return;
    s.addEventListener('addtrack', check);
    s.addEventListener('removetrack', check);
    const iv = setInterval(check, 1000);
    return () => { s.removeEventListener('addtrack', check); s.removeEventListener('removetrack', check); clearInterval(iv); };
  }, [tile.stream]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.srcObject !== tile.stream) v.srcObject = tile.stream;
    if (tile.stream) v.play().catch(() => {});
  }, [tile.stream]);

  const border = speaking ? C.emerald : tile.isHost ? C.gold : C.border;

  return (
    <div
      onClick={() => onSelect?.(tile.id)}
      style={{
        position: 'relative', aspectRatio: aspect, background: C.bg2, borderRadius: big ? 12 : 9, overflow: 'hidden',
        border: `2px solid ${border}`, boxShadow: speaking ? `0 0 14px ${C.emerald}55` : tile.isHost ? `0 0 10px ${C.gold}33` : 'none',
        cursor: onSelect ? 'pointer' : 'default', transition: 'border-color .2s, box-shadow .2s', minWidth: 0,
      }}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted || !!tile.isSelf || !!tile.muteAudio}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: hasVideo ? 'block' : 'none', transform: tile.isSelf ? 'scaleX(-1)' : undefined }}
      />
      {!hasVideo && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <div style={{ width: big ? 72 : 44, height: big ? 72 : 44, borderRadius: '50%', background: tile.isHost ? `${C.gold}33` : `${C.violet}33`, color: tile.isHost ? C.gold : C.violet, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: big ? 28 : 18, fontWeight: 800 }}>
            {tile.label.slice(0, 1).toUpperCase()}
          </div>
          <div style={{ fontSize: 10, color: C.dim, fontFamily: "'IBM Plex Mono', monospace" }}>{tile.status ?? (tile.stream ? 'Audio only' : 'Connecting…')}</div>
        </div>
      )}
      <div style={{ position: 'absolute', left: 8, bottom: 8, display: 'flex', alignItems: 'center', gap: 5, background: 'rgba(0,0,0,.6)', borderRadius: 5, padding: '2px 8px', maxWidth: 'calc(100% - 16px)' }}>
        {tile.isHost && <span style={{ fontSize: 9, fontWeight: 800, color: C.gold, letterSpacing: '.08em' }}>HOST</span>}
        <span style={{ fontSize: 11, color: C.snow, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tile.label}{tile.isSelf ? ' (you)' : ''}</span>
        {speaking && <span aria-label="speaking" style={{ width: 6, height: 6, borderRadius: '50%', background: C.emerald }} />}
      </div>
    </div>
  );
}

export function StageGrid({ tiles, focusId, muted, onSelect, aspect = '16:9' }: Props) {
  const ratio = aspect === '9:16' ? '9 / 16' : '16 / 9';
  const focused = focusId ? tiles.find(t => t.id === focusId) : undefined;

  if (focused && tiles.length > 1) {
    const rest = tiles.filter(t => t.id !== focused.id);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Tile tile={focused} muted={muted} big onSelect={onSelect} aspect={ratio} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
          {rest.map(t => <Tile key={t.id} tile={t} muted={muted} big={false} onSelect={onSelect} aspect={ratio} />)}
        </div>
      </div>
    );
  }

  const { columns, place } = gridFor(tiles.length);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: columns, gap: 8 }}>
      {tiles.map((t, i) => (
        <div key={t.id} style={{ ...place(i), minWidth: 0 }}>
          <Tile tile={t} muted={muted} big={tiles.length <= 2} onSelect={onSelect} aspect={ratio} />
        </div>
      ))}
    </div>
  );
}
