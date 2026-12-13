import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { C } from './design';

type State = 'loading' | 'success' | 'error' | 'already';

export default function AcceptInvitePage() {
  const { token } = useParams<{ token: string }>();
  const [state, setState] = useState<State>('loading');
  const [workspace, setWorkspace] = useState<{ name: string; slug: string } | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) { setState('error'); setMessage('Invalid invite link.'); return; }
    const authToken = localStorage.getItem('token');
    fetch(`/api/workspaces/accept-invite/${token}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
    })
      .then(r => r.json())
      .then(data => {
        if (data.error) {
          if (data.error.includes('already')) { setState('already'); setMessage(data.error); }
          else { setState('error'); setMessage(data.error); }
        } else {
          setState('success');
          setWorkspace(data.workspace ?? null);
        }
      })
      .catch(() => { setState('error'); setMessage('Something went wrong. Please try again.'); });
  }, [token]);

  return (
    <div style={{
      minHeight: '100vh',
      background: C.bg0,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontFamily: 'DM Sans,system-ui,sans-serif',
    }}>
      <div style={{
        background: C.bg2,
        border: `1px solid ${C.borderHi}`,
        borderRadius: 12,
        padding: 36,
        width: 380,
        maxWidth: '90vw',
        textAlign: 'center',
      }}>
        {state === 'loading' && (
          <>
            <div style={{ fontFamily: 'Bebas Neue,sans-serif', fontSize: 24, color: C.goldDim, letterSpacing: '0.08em', marginBottom: 10 }}>
              Accepting Invite…
            </div>
            <div style={{ fontSize: 13, color: C.dim }}>One moment</div>
          </>
        )}

        {state === 'success' && (
          <>
            <div style={{ fontSize: 36, marginBottom: 10 }}>✓</div>
            <div style={{ fontFamily: 'Bebas Neue,sans-serif', fontSize: 24, color: C.emerald, letterSpacing: '0.06em', marginBottom: 8 }}>
              Invite Accepted!
            </div>
            {workspace && (
              <div style={{ fontSize: 13, color: C.dim, marginBottom: 20 }}>
                You've joined <strong style={{ color: C.snow }}>{workspace.name}</strong>
              </div>
            )}
            <a
              href={workspace ? `/dashboard/${workspace.slug}` : '/'}
              style={{
                display: 'block',
                background: C.gold,
                color: C.bg0,
                borderRadius: 7,
                padding: '11px',
                fontWeight: 700,
                fontSize: 14,
                textDecoration: 'none',
              }}
            >
              Go to Workspace →
            </a>
          </>
        )}

        {(state === 'error' || state === 'already') && (
          <>
            <div style={{ fontSize: 36, marginBottom: 10 }}>{state === 'already' ? '👋' : '⚠️'}</div>
            <div style={{ fontFamily: 'Bebas Neue,sans-serif', fontSize: 22, color: state === 'already' ? C.amber : C.crimson, letterSpacing: '0.06em', marginBottom: 8 }}>
              {state === 'already' ? 'Already a member' : 'Invite invalid'}
            </div>
            <div style={{ fontSize: 13, color: C.dim, marginBottom: 20 }}>{message}</div>
            <a href="/" style={{ display: 'block', background: C.bg3, color: C.ghost, borderRadius: 7, padding: '11px', fontWeight: 600, fontSize: 14, textDecoration: 'none', border: `1px solid ${C.border}` }}>
              Go to Dashboard
            </a>
          </>
        )}
      </div>
    </div>
  );
}
