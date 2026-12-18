import { useCallback, useEffect, useState } from 'react';
import { C } from '../design';
import { StageGrid, StageTile } from './StageGrid';
import { RemoteState, StageRoster, useRemoteStream } from './useStageRoom';

function RemoteSource({ streamKey, source, onChange }: { streamKey: string; source: string; onChange: (id: string, s: RemoteState | null) => void }) {
  const state = useRemoteStream(streamKey, source, true);
  useEffect(() => { onChange(source, state); }, [source, state, onChange]);
  useEffect(() => () => onChange(source, null), [source, onChange]);
  return null;
}

const STATUS_TEXT: Record<string, string> = {
  connecting: 'Connecting…', offline: 'Offline — retrying…', locked: '🔒 Subscribers only', idle: 'Waiting…',
};

type Props = {
  streamKey: string;
  roster: StageRoster;
  hostLabel?: string;
  selfId?: string | null;
  selfStream?: MediaStream | null;
  muted: boolean;
  hostIsSelf?: boolean;
  onSelect?: (id: string) => void;
  onHostState?: (s: RemoteState) => void;
};

// One unified grid for host, guests and viewers: the host's broadcast plus every publishing guest panel.
export function StageView({ streamKey, roster, hostLabel = 'Host', selfId, selfStream, muted, hostIsSelf, onSelect, onHostState }: Props) {
  const [remote, setRemote] = useState<Record<string, RemoteState>>({});
  const onChange = useCallback((id: string, s: RemoteState | null) => {
    setRemote(prev => {
      const next = { ...prev };
      if (s) next[id] = s; else delete next[id];
      return next;
    });
  }, []);

  useEffect(() => { if (remote.host) onHostState?.(remote.host); }, [remote.host, onHostState]);

  const guests = roster.onStage.filter(m => m.publishing || m.id === selfId);
  const tiles: StageTile[] = [
    {
      id: 'host', label: hostLabel, isHost: true, muteAudio: hostIsSelf,
      stream: remote.host?.stream ?? null, status: STATUS_TEXT[remote.host?.status ?? 'connecting'],
    },
    ...guests.map(m => m.id === selfId
      ? { id: m.id, label: m.name, isHost: false, isSelf: true, stream: selfStream ?? null, status: selfStream ? undefined : 'Camera off' }
      : { id: m.id, label: m.name, isHost: false, stream: remote[m.id]?.stream ?? null, status: STATUS_TEXT[remote[m.id]?.status ?? 'connecting'] }),
  ];

  return (
    <div>
      <RemoteSource streamKey={streamKey} source="host" onChange={onChange} />
      {guests.filter(m => m.id !== selfId).map(m => (
        <RemoteSource key={m.id} streamKey={streamKey} source={m.id} onChange={onChange} />
      ))}
      <StageGrid tiles={tiles} focusId={roster.focusId} muted={muted} onSelect={onSelect} />
      {roster.onStage.some(m => !m.publishing && m.id !== selfId) && (
        <div style={{ fontSize: 10, color: C.dim, marginTop: 6 }}>
          {roster.onStage.filter(m => !m.publishing && m.id !== selfId).map(m => m.name).join(', ')} joining the stage…
        </div>
      )}
    </div>
  );
}
