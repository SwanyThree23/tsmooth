export class WhepError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let iceCache: { servers: RTCIceServer[]; expires: number } | null = null;

// STUN plus short-lived TURN credentials from the API, so strict networks can relay.
export async function getIceServers(): Promise<RTCIceServer[]> {
  if (iceCache && iceCache.expires > Date.now()) return iceCache.servers;
  try {
    const r = await fetch('/api/turn/ice');
    const d = await r.json() as { iceServers: RTCIceServer[]; ttl: number };
    iceCache = { servers: d.iceServers, expires: Date.now() + Math.min(d.ttl, 600) * 1000 };
    return d.iceServers;
  } catch {
    return [{ urls: 'stun:stun.l.google.com:19302' }];
  }
}

async function gatherIce(pc: RTCPeerConnection): Promise<void> {
  await new Promise<void>(resolve => {
    if (pc.iceGatheringState === 'complete') { resolve(); return; }
    const h = () => {
      if (pc.iceGatheringState === 'complete') { pc.removeEventListener('icegatheringstatechange', h); resolve(); }
    };
    pc.addEventListener('icegatheringstatechange', h);
    setTimeout(resolve, 2500);
  });
}

// Closes the peer connection on any failure: callers retry every few seconds, and leaked
// connections would pile up until the browser refuses to create more.
async function exchange(pc: RTCPeerConnection, url: string): Promise<void> {
  try {
    await pc.setLocalDescription(await pc.createOffer());
    await gatherIce(pc);
    const token = localStorage.getItem('token');
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/sdp', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: pc.localDescription?.sdp ?? '',
    });
    if (!r.ok) throw new WhepError(r.status, r.status === 402 ? 'Subscription required' : 'Stream unavailable');
    await pc.setRemoteDescription({ type: 'answer', sdp: await r.text() });
  } catch (err) {
    pc.close();
    throw err;
  }
}

// Non-trickle WHEP read through the API proxy, which enforces the creator's live paywall.
export async function connectWhepUrl(
  url: string,
  opts: { video?: boolean; audio?: boolean } = {},
): Promise<{ pc: RTCPeerConnection; stream: MediaStream }> {
  const { video = true, audio = true } = opts;
  const pc = new RTCPeerConnection({ iceServers: await getIceServers() });
  const stream = new MediaStream();
  pc.ontrack = (e) => {
    if ((e.track.kind === 'video' && video) || (e.track.kind === 'audio' && audio)) stream.addTrack(e.track);
  };
  pc.addTransceiver('video', { direction: video ? 'recvonly' : 'inactive' });
  pc.addTransceiver('audio', { direction: audio ? 'recvonly' : 'inactive' });
  await exchange(pc, url);
  return { pc, stream };
}

export function connectWhep(streamKey: string, opts: { video?: boolean; audio?: boolean } = {}) {
  return connectWhepUrl(`/api/whip/whep/${encodeURIComponent(streamKey)}`, opts);
}

export function connectStageWhep(participantId: string) {
  return connectWhepUrl(`/api/whip/whep-stage/${encodeURIComponent(participantId)}`);
}

// Publishes a guest's camera/mic to their panel. Simulcast is left off: MediaMTX forwards one layer.
export async function publishStageWhip(participantId: string, media: MediaStream): Promise<RTCPeerConnection> {
  const pc = new RTCPeerConnection({ iceServers: await getIceServers() });
  for (const track of media.getTracks()) pc.addTransceiver(track, { direction: 'sendonly', streams: [media] });
  await exchange(pc, `/api/whip/stage/${encodeURIComponent(participantId)}`);
  return pc;
}
