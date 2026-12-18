export type StreamKeys = { key: string; publishKey: string };

export class StreamKeyError extends Error {}

async function call(path: string, init?: RequestInit): Promise<StreamKeys> {
  const token = localStorage.getItem('token');
  if (!token) throw new StreamKeyError('Sign in to get your stream key');
  let r: Response;
  try {
    r = await fetch(path, { ...init, headers: { ...(init?.headers ?? {}), Authorization: `Bearer ${token}` } });
  } catch {
    throw new StreamKeyError('Could not reach the server — check your connection');
  }
  if (r.status === 401) throw new StreamKeyError('Your session expired — sign in again');
  const d = await r.json().catch(() => null) as { success?: boolean; data?: { key?: string; publishKey?: string }; error?: string } | null;
  if (!r.ok || !d?.success || !d.data?.key) throw new StreamKeyError(d?.error ?? 'Could not load your stream key');
  // A server without publish secrets returns only `key`; that key is then also what OBS uses.
  return { key: d.data.key, publishKey: d.data.publishKey ?? d.data.key };
}

export const fetchStreamKey = () => call('/api/stream-key');
export const rotateStreamKey = () => call('/api/stream-key/rotate', { method: 'POST' });

// Public links built from the public key only (never the publish secret).
export function streamLinks(key: string) {
  const origin = window.location.origin;
  return {
    watchUrl: `${origin}/watch/${encodeURIComponent(key)}`,
    whepUrl: `${origin}/api/whip/whep/${encodeURIComponent(key)}`,
    embedUrl: `${origin}/embed/${encodeURIComponent(key)}`,
  };
}
