import { useState } from 'react';
import { C } from './design';
import { Card, Btn, Lbl } from './primitives';

type ReportReason = 'harassment' | 'spam' | 'explicit' | 'underage' | 'hate' | 'impersonation' | 'other';

interface ReportModalProps {
  targetUser?: string;
  onClose: () => void;
}

const REASONS: { v: ReportReason; l: string; icon: string }[] = [
  { v: 'harassment', l: 'Harassment or bullying', icon: '🚫' },
  { v: 'spam', l: 'Spam or scam', icon: '📢' },
  { v: 'explicit', l: 'Explicit / adult content', icon: '🔞' },
  { v: 'underage', l: 'Underage user concern', icon: '⚠️' },
  { v: 'hate', l: 'Hate speech or discrimination', icon: '🛑' },
  { v: 'impersonation', l: 'Impersonation', icon: '🎭' },
  { v: 'other', l: 'Other violation', icon: '📋' },
];

export function ReportModal({ targetUser, onClose }: ReportModalProps) {
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [detail, setDetail] = useState('');
  const [submitted, setSubmitted] = useState(false);

  if (submitted) {
    return (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: 16 }}>
        <Card style={{ maxWidth: 380, width: '100%', textAlign: 'center', padding: 32 }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>✅</div>
          <div style={{ color: C.snow, fontSize: 16, fontWeight: 700, marginBottom: 8 }}>Report Submitted</div>
          <div style={{ color: C.ghost, fontSize: 13, marginBottom: 24, lineHeight: 1.6 }}>
            Our Trust & Safety team will review this within 24 hours.<br />
            Thank you for helping keep SeeWhy Live safe.
          </div>
          <Btn variant="ghost" onClick={onClose}>Close</Btn>
        </Card>
      </div>
    );
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: 16 }}>
      <Card style={{ maxWidth: 400, width: '100%', padding: 28, maxHeight: '80vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <Lbl>Report {targetUser ? `@${targetUser}` : 'Content'}</Lbl>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: C.ghost, cursor: 'pointer', fontSize: 20, lineHeight: 1 }}>✕</button>
        </div>
        <div style={{ color: C.ghost, fontSize: 11, marginBottom: 14, lineHeight: 1.5 }}>
          All reports are confidential. False reports may result in account action under our Community Guidelines.
        </div>

        {REASONS.map(r => (
          <div
            key={r.v}
            onClick={() => setReason(r.v)}
            role="radio"
            aria-checked={reason === r.v}
            style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, marginBottom: 4, cursor: 'pointer', background: reason === r.v ? `${C.crimson}22` : C.bg3, border: `1px solid ${reason === r.v ? C.crimson : C.border}`, transition: 'all .15s' }}
          >
            <div style={{ width: 16, height: 16, borderRadius: '50%', border: `2px solid ${reason === r.v ? C.crimson : C.border}`, background: reason === r.v ? C.crimson : 'transparent', flexShrink: 0 }} />
            <span style={{ fontSize: 11 }}>{r.icon}</span>
            <span style={{ fontSize: 13, color: reason === r.v ? C.snow : C.ghost }}>{r.l}</span>
          </div>
        ))}

        {reason === 'underage' && (
          <div style={{ background: `${C.amber}18`, border: `1px solid ${C.amber}44`, borderRadius: 8, padding: '10px 12px', margin: '8px 0', fontSize: 12, color: C.amber, lineHeight: 1.5 }}>
            ⚠️ Reporting a potentially underage user triggers an <strong>immediate account review</strong> and temporary access restriction pending age verification.
          </div>
        )}

        {reason === 'explicit' && (
          <div style={{ background: `${C.crimson}12`, border: `1px solid ${C.crimson}33`, borderRadius: 8, padding: '10px 12px', margin: '8px 0', fontSize: 12, color: '#fca5a5', lineHeight: 1.5 }}>
            🔞 Content violations are reviewed within 2 hours. CSAM reports are escalated to NCMEC immediately.
          </div>
        )}

        <textarea
          value={detail}
          onChange={e => setDetail(e.target.value)}
          placeholder="Additional context (optional) — timestamps, screenshots, etc."
          style={{ width: '100%', background: C.bg3, border: `1px solid ${C.border}`, borderRadius: 8, padding: '10px 12px', color: C.snow, fontSize: 12, resize: 'vertical', minHeight: 72, marginTop: 10, outline: 'none', boxSizing: 'border-box' }}
        />

        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <Btn variant="crimson" onClick={() => { if (reason) setSubmitted(true); }} disabled={!reason} full>Submit Report</Btn>
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        </div>
      </Card>
    </div>
  );
}

export function SafetyBadge() {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: 'rgba(14,207,124,0.1)', border: '1px solid rgba(14,207,124,0.3)', borderRadius: 20, padding: '3px 10px' }}>
      <span style={{ fontSize: 10 }}>🛡️</span>
      <span style={{ fontSize: 10, color: '#0ECF7C', fontWeight: 700, fontFamily: "'IBM Plex Mono'" }}>SAFE SPACE</span>
    </div>
  );
}

export function ContentWarningBanner({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div style={{ background: `${C.amber}18`, border: `1px solid ${C.amber}44`, borderRadius: 10, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
      <span style={{ fontSize: 20, flexShrink: 0 }}>⚠️</span>
      <div style={{ flex: 1 }}>
        <div style={{ color: C.amber, fontSize: 12, fontWeight: 700, marginBottom: 2 }}>Content Advisory</div>
        <div style={{ color: C.ghost, fontSize: 11 }}>This room may contain mature themes. Viewer discretion is advised.</div>
      </div>
      <button onClick={onDismiss} style={{ background: 'none', border: 'none', color: C.ghost, cursor: 'pointer', fontSize: 16 }}>✕</button>
    </div>
  );
}
