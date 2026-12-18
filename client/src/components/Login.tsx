import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Film } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export default function Login() {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { login, register } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (isRegister) {
        await register(email, password, name);
      } else {
        await login(email, password);
      }
      // Only same-site paths, so ?next= can't bounce users to another domain.
      const next = new URLSearchParams(window.location.search).get('next');
      navigate(next && next.startsWith('/') && !next.startsWith('//') ? next : '/');
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4"
      style={{ backgroundImage: 'linear-gradient(135deg, #1e1b4b 0%, #2d2a6e 40%, #1e3a5f 100%)' }}
    >
      <div
        className="rounded-2xl p-8 w-full max-w-md"
        style={{ background: 'rgba(79,70,229,0.12)', backdropFilter: 'blur(24px)', border: '1px solid rgba(129,140,248,0.25)' }}
      >
        <div className="text-center mb-8">
          <div className="flex justify-center mb-4">
            <div className="p-3 rounded-full" style={{ background: 'linear-gradient(135deg,#4f46e5,#7c3aed)' }}>
              <Film className="w-8 h-8 text-white" />
            </div>
          </div>
          <h1 className="text-3xl font-bold text-white mb-2">T-Smooth Productions</h1>
          <p style={{ color: '#a5b4fc' }}>SwanyThree & Domino Entertainment Ent.</p>
          {isRegister && (
            <div className="mt-3 text-xs" style={{ color: '#818cf8', background: 'rgba(79,70,229,0.15)', border: '1px solid rgba(99,102,241,0.3)', borderRadius: 8, padding: '8px 12px' }}>
              🔒 You must be <strong>18+</strong> to view · <strong>21+</strong> to host or co-host rooms
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {isRegister && (
            <div>
              <label className="block text-sm font-medium mb-2" style={{ color: '#c7d2fe' }}>
                Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-4 py-2 rounded-lg text-white focus:outline-none"
                style={{ background: 'rgba(30,27,75,0.8)', border: '1px solid rgba(99,102,241,0.3)' }}
                required={isRegister}
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium mb-2" style={{ color: '#c7d2fe' }}>
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-2 rounded-lg text-white focus:outline-none"
              style={{ background: 'rgba(30,27,75,0.8)', border: '1px solid rgba(99,102,241,0.3)' }}
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-2" style={{ color: '#c7d2fe' }}>
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-2 rounded-lg text-white focus:outline-none"
              style={{ background: 'rgba(30,27,75,0.8)', border: '1px solid rgba(99,102,241,0.3)' }}
              required
            />
          </div>

          {error && (
            <div className="bg-red-500/20 border border-red-500/50 text-red-300 px-4 py-2 rounded-lg text-sm">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full text-white font-semibold py-2 px-4 rounded-lg transition-colors disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg,#4f46e5,#7c3aed)' }}
          >
            {loading ? 'Please wait...' : isRegister ? 'Create Account' : 'Sign In'}
          </button>
        </form>

        <div className="mt-6 text-center">
          <button
            onClick={() => { setIsRegister(!isRegister); setError(''); }}
            style={{ color: '#818cf8' }}
            className="text-sm hover:opacity-80 transition-opacity"
          >
            {isRegister ? 'Already have an account? Sign In' : "New here? Create Account"}
          </button>
        </div>

        <p className="mt-4 text-center text-xs" style={{ color: 'rgba(129,140,248,0.5)' }}>
          By signing in you agree to our Terms of Service & Privacy Policy
        </p>
      </div>
    </div>
  );
}
