export class WhepError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// Non-trickle WHEP: gather ICE first, then exchange one offer/answer through the server proxy,
// which also enforces the creator's live paywall.
export async function connectWhep(
  streamKey: string,
  opts: { video?: boolean; audio?: boolean } = {},
): Promise<{ pc: RTCPeerConnection; stream: MediaStream }> {
  const { video = true, audio = true } = opts;
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  const stream = new MediaStream();
  pc.ontrack = (e) => {
    if ((e.track.kind === 'video' && video) || (e.track.kind === 'audio' && audio)) stream.addTrack(e.track);
  };
  pc.addTransceiver('video', { direction: video ? 'recvonly' : 'inactive' });
  pc.addTransceiver('audio', { direction: audio ? 'recvonly' : 'inactive' });
  await pc.setLocalDescription(await pc.createOffer());
  await new Promise<void>(resolve => {
    if (pc.iceGatheringState === 'complete') { resolve(); return; }
    const h = () => {
      if (pc.iceGatheringState === 'complete') { pc.removeEventListener('icegatheringstatechange', h); resolve(); }
    };
    pc.addEventListener('icegatheringstatechange', h);
    setTimeout(resolve, 2500);
  });

  const token = localStorage.getItem('token');
  const r = await fetch(`/api/whip/whep/${encodeURIComponent(streamKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: pc.localDescription?.sdp ?? '',
  });
  if (!r.ok) {
    pc.close();
    throw new WhepError(r.status, r.status === 402 ? 'Subscription required' : 'Stream unavailable');
  }
  await pc.setRemoteDescription({ type: 'answer', sdp: await r.text() });
  return { pc, stream };
}
