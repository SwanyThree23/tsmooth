import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'react-router-dom';

type AlertType = 'tip' | 'follow' | 'sub' | 'raid';

interface Alert {
  id: number;
  type: AlertType;
  username: string;
  message?: string;
  amount?: number;
  ts: number;
}

const ALERT_CONFIG: Record<AlertType, { emoji: string; label: string; color: string; bg: string }> = {
  tip:    { emoji: '💰', label: 'Tipped',    color: '#D4AF37', bg: 'rgba(212,175,55,0.15)' },
  follow: { emoji: '⭐', label: 'Followed',   color: '#0ECF7C', bg: 'rgba(14,207,124,0.12)' },
  sub:    { emoji: '🎉', label: 'Subscribed', color: '#8B5CF6', bg: 'rgba(139,92,246,0.15)' },
  raid:   { emoji: '⚡', label: 'Raided with',color: '#3B82F6', bg: 'rgba(59,130,246,0.15)' },
};

function AlertCard({ alert, onDone }: { alert: Alert; onDone: () => void }) {
  const cfg = ALERT_CONFIG[alert.type];
  useEffect(() => {
    const t = setTimeout(onDone, 5000);
    return () => clearTimeout(t);
  }, [onDone]);

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 14,
      background: cfg.bg,
      border: `2px solid ${cfg.color}66`,
      borderRadius: 14,
      padding: '14px 20px',
      backdropFilter: 'blur(12px)',
      animation: 'sw-alert-in 0.4s cubic-bezier(.34,1.56,.64,1) forwards',
      marginBottom: 10,
      maxWidth: 480,
    }}>
      <div style={{ fontSize: 36, lineHeight: 1 }}>{cfg.emoji}</div>
      <div>
        <div style={{ fontSize: 15, fontWeight: 800, color: '#fff', fontFamily: "'DM Sans', sans-serif", letterSpacing: '.01em' }}>
          <span style={{ color: cfg.color }}>{alert.username}</span>
          {' '}{cfg.label}
          {alert.type === 'tip' && alert.amount && (
            <span style={{ color: cfg.color }}> ${(alert.amount / 100).toFixed(2)}</span>
          )}
          {alert.type === 'raid' && alert.amount && (
            <span style={{ color: cfg.color }}> {alert.amount} viewers</span>
          )}
        </div>
        {alert.message && (
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.7)', marginTop: 3, fontStyle: 'italic' }}>"{alert.message}"</div>
        )}
      </div>
    </div>
  );
}

export default function AlertOverlay() {
  const { streamKey } = useParams<{ streamKey: string }>();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const idRef = useRef(0);

  const removeAlert = useCallback((id: number) => {
    setAlerts(a => a.filter(x => x.id !== id));
  }, []);

  useEffect(() => {
    if (!streamKey) return;
    const es = new EventSource(`/api/alerts/stream/${encodeURIComponent(streamKey)}`);
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as Omit<Alert, 'id'>;
        const id = ++idRef.current;
        setAlerts(a => [...a.slice(-4), { ...data, id }]); // max 5 alerts stacked
      } catch { /* malformed event */ }
    };
    return () => es.close();
  }, [streamKey]);

  return (
    <div style={{
      position: 'fixed', inset: 0,
      background: 'transparent',
      display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
      padding: '0 20px 30px',
      pointerEvents: 'none',
      fontFamily: "'DM Sans', 'Inter', sans-serif",
    }}>
      <style>{`
        @keyframes sw-alert-in {
          from { opacity: 0; transform: translateX(-40px) scale(0.92); }
          to   { opacity: 1; transform: translateX(0)     scale(1); }
        }
      `}</style>
      {alerts.map(a => (
        <AlertCard key={a.id} alert={a} onDone={() => removeAlert(a.id)} />
      ))}
    </div>
  );
}
