import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';

interface AgeGateProps {
  minAge?: number;
  context?: string;
  onConfirm: (age: number) => void;
  onDeny: () => void;
}

export default function AgeGate({ minAge = 18, context, onConfirm, onDeny }: AgeGateProps) {
  const [year, setYear] = useState('');
  const [error, setError] = useState('');

  const check = () => {
    const y = parseInt(year, 10);
    if (!y || y < 1900 || y > new Date().getFullYear() - 1) {
      setError('Enter a valid birth year (e.g. 1995)');
      return;
    }
    const age = new Date().getFullYear() - y;
    if (age < minAge) {
      onDeny();
      return;
    }
    onConfirm(age);
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'linear-gradient(135deg,#1e1b4b,#0f172a)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 16 }}>
      <div style={{ background: 'rgba(79,70,229,0.14)', backdropFilter: 'blur(24px)', border: '1px solid rgba(129,140,248,0.3)', borderRadius: 20, padding: '40px 32px', maxWidth: 400, width: '100%', textAlign: 'center' }}>
        <ShieldCheck style={{ width: 48, height: 48, color: '#818cf8', margin: '0 auto 16px' }} />
        <h1 style={{ color: '#e0e7ff', fontSize: 22, fontWeight: 800, marginBottom: 8 }}>Age Verification</h1>
        <p style={{ color: '#a5b4fc', fontSize: 14, marginBottom: 24, lineHeight: 1.6 }}>
          {context || (
            <>
              You must be <strong style={{ color: '#c7d2fe' }}>18 or older</strong> to view SeeWhy Live.<br />
              Hosting or co-hosting rooms requires <strong style={{ color: '#c7d2fe' }}>21+</strong>.
            </>
          )}
        </p>
        <input
          type="number"
          placeholder="Birth year (e.g. 1995)"
          value={year}
          min={1900}
          max={new Date().getFullYear()}
          onChange={e => { setYear(e.target.value); setError(''); }}
          onKeyDown={e => e.key === 'Enter' && check()}
          style={{ width: '100%', background: 'rgba(30,27,75,0.8)', border: '1px solid rgba(129,140,248,0.3)', borderRadius: 10, padding: '12px 16px', color: '#e0e7ff', fontSize: 16, outline: 'none', marginBottom: 12, boxSizing: 'border-box' }}
        />
        {error && <p style={{ color: '#f87171', fontSize: 12, marginBottom: 8 }}>{error}</p>}
        <button
          onClick={check}
          style={{ width: '100%', background: 'linear-gradient(135deg,#4f46e5,#7c3aed)', border: 'none', borderRadius: 10, padding: '12px', color: 'white', fontSize: 16, fontWeight: 700, cursor: 'pointer', marginBottom: 10 }}
        >
          Verify Age
        </button>
        <p style={{ color: 'rgba(99,102,241,0.7)', fontSize: 11, lineHeight: 1.5 }}>
          By continuing you confirm you meet the age requirement and agree to our Terms of Service and Privacy Policy.
        </p>
      </div>
    </div>
  );
}
