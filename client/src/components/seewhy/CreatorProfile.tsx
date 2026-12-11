import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { C } from './design';
import { Card, Badge, Btn } from './primitives';

interface StreamInfo {
  streamKey: string;
  live: boolean;
  viewerCount: number;
}

interface VideoPost {
  id: string;
  title: string;
  description: string | null;
  duration_secs: number | null;
  status: string;
  paywall: boolean;
  view_count: number;
  created_at: string;
}

interface SubTier {
  id: string;
  name: string;
  price_cents: number;
  perks: string;
}

function fmtDur(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}

export default function CreatorProfile() {
  const { username } = useParams<{ username: string }>();
  const [stream] = useState<StreamInfo | null>(null);
  const [posts, setPosts] = useState<VideoPost[]>([]);
  const [subTiers, setSubTiers] = useState<SubTier[]>([]);
  const [loading, setLoading] = useState(true);
  const [subbing, setSubbing] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);

  const TIER_ICONS: Record<string, string> = { 'Fan': '🎵', 'Supporter': '❤️', 'Ride or Die': '💯' };
  const TIER_COLORS: Record<string, string> = { 'Fan': C.sky, 'Supporter': C.amber, 'Ride or Die': C.gold };

  useEffect(() => {
    if (!username) return;
    const load = async () => {
      try {
        const [postsRes, tiersRes] = await Promise.all([
          fetch(`/api/video-posts/public?username=${encodeURIComponent(username)}`),
          fetch(`/api/subscriptions/tiers?username=${encodeURIComponent(username)}`),
        ]);
        if (postsRes.ok) { const { data } = await postsRes.json(); setPosts((data as VideoPost[]).filter(p => p.status === 'ready')); }
        if (tiersRes.ok) { const { data } = await tiersRes.json(); setSubTiers(data as SubTier[]); }
      } catch { /* silent */ } finally { setLoading(false); }
    };
    load();
  }, [username]);

  const subscribe = async (tierId: string) => {
    const token = localStorage.getItem('token');
    if (!token) { window.location.href = '/login'; return; }
    setSubbing(true);
    setSubError(null);
    try {
      const res = await fetch('/api/subscriptions/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ creatorUsername: username, subTierId: tierId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Subscribe failed');
      if (json.data?.checkoutUrl) window.location.href = json.data.checkoutUrl;
    } catch (err: unknown) {
      setSubError(err instanceof Error ? err.message : 'Subscribe failed');
    } finally { setSubbing(false); }
  };

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', background: C.bg0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ color: C.ghost, fontSize: 14 }}>Loading…</div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: C.bg0, color: C.snow, fontFamily: "'DM Sans',sans-serif" }}>
      {/* Header */}
      <div style={{ background: `linear-gradient(135deg, ${C.bg1} 0%, ${C.bg2} 100%)`, borderBottom: `1px solid ${C.border}`, padding: '32px 24px 24px' }}>
        <div style={{ maxWidth: 720, margin: '0 auto', display: 'flex', alignItems: 'center', gap: 20 }}>
          <div style={{ width: 72, height: 72, borderRadius: '50%', background: `linear-gradient(135deg, ${C.gold}, ${C.amber})`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28, fontWeight: 800, color: C.bg0, flexShrink: 0, border: stream?.live ? `3px solid ${C.crimson}` : `3px solid ${C.border}` }}>
            {username?.[0]?.toUpperCase() ?? '?'}
          </div>
          <div>
            <div style={{ fontSize: 22, fontWeight: 800, color: C.snow }}>{username}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
              {stream?.live
                ? <Badge color={C.crimson}>🔴 LIVE · {stream.viewerCount.toLocaleString()} watching</Badge>
                : <Badge color={C.ghost}>○ OFFLINE</Badge>
              }
            </div>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 720, margin: '0 auto', padding: '24px 24px' }}>

        {/* Live stream embed when live */}
        {stream?.live && (
          <Card style={{ marginBottom: 24 }}>
            <div style={{ aspectRatio: '16/9', background: C.bg3, borderRadius: 8, overflow: 'hidden', position: 'relative' }}>
              <iframe
                src={`/embed/${stream.streamKey}`}
                style={{ width: '100%', height: '100%', border: 'none' }}
                allow="autoplay; fullscreen"
                title="Live stream"
              />
              <div style={{ position: 'absolute', top: 10, left: 10, background: C.crimson, borderRadius: 6, padding: '3px 8px', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#fff', display: 'inline-block' }} />
                LIVE
              </div>
            </div>
          </Card>
        )}

        {/* Subscription tiers */}
        {subTiers.length > 0 && (
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.ghost, letterSpacing: '.1em', textTransform: 'uppercase', marginBottom: 12 }}>Support {username}</div>
            {subError && <div style={{ background: `${C.crimson}18`, border: `1px solid ${C.crimson}44`, borderRadius: 7, padding: '7px 12px', fontSize: 11, color: '#fca5a5', marginBottom: 10 }}>{subError}</div>}
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {subTiers.map(tier => {
                const color = TIER_COLORS[tier.name] || C.sky;
                const icon = TIER_ICONS[tier.name] || '⭐';
                const creatorReceives = (tier.price_cents - Math.floor(tier.price_cents * 0.10)) / 100;
                return (
                  <div key={tier.id} style={{ background: `${color}12`, border: `1px solid ${color}44`, borderRadius: 12, padding: '16px 20px', flex: '1 1 180px', maxWidth: 220 }}>
                    <div style={{ fontSize: 20, marginBottom: 6 }}>{icon}</div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: C.snow, marginBottom: 2 }}>{tier.name}</div>
                    <div style={{ fontSize: 20, fontWeight: 800, color, marginBottom: 8 }}>${(tier.price_cents / 100).toFixed(2)}<span style={{ fontSize: 11, color: C.ghost }}>/mo</span></div>
                    {tier.perks && <div style={{ fontSize: 11, color: C.ghost, marginBottom: 10 }}>{tier.perks}</div>}
                    <div style={{ fontSize: 10, color: C.dim, marginBottom: 10 }}>Creator gets ${creatorReceives.toFixed(2)}/mo</div>
                    <Btn variant="emerald" size="sm" full disabled={subbing} onClick={() => subscribe(tier.id)}>Subscribe</Btn>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Video posts */}
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: C.ghost, letterSpacing: '.1em', textTransform: 'uppercase', marginBottom: 12 }}>Videos</div>
          {posts.length === 0 ? (
            <div style={{ fontSize: 12, color: C.dim, padding: '24px 0' }}>No videos posted yet.</div>
          ) : (
            posts.map(post => (
              <div key={post.id} style={{ display: 'flex', gap: 14, padding: '12px 0', borderBottom: `1px solid ${C.border}` }}>
                <div style={{ width: 100, height: 60, background: C.bg3, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, flexShrink: 0 }}>🎬</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.snow, marginBottom: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{post.title}</div>
                  {post.description && <div style={{ fontSize: 11, color: C.ghost, marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{post.description}</div>}
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {post.paywall && <Badge color={C.gold} style={{ fontSize: 9 }}>🔒 SUBSCRIBER ONLY</Badge>}
                    {post.duration_secs != null && <span style={{ fontSize: 10, color: C.dim }}>{fmtDur(post.duration_secs)}</span>}
                    <span style={{ fontSize: 10, color: C.dim }}>👁 {post.view_count}</span>
                    <span style={{ fontSize: 10, color: C.dim }}>{new Date(post.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
