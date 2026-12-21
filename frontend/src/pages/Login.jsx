import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { MapPin, ShieldCheck, ArrowRight, ArrowLeft, ClipboardCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const panel = params.get('panel') || '';
  const selectedRegion = params.get('region') || '';
  const isAdminRegionLogin = panel === 'admin' && Boolean(selectedRegion);
  const isInspectorLogin = panel === 'inspector';
  const showPanelPicker = !isAdminRegionLogin && !isInspectorLogin;

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Reset fields cleanly when switching between Admin / Inspector login steps
  useEffect(() => {
    setUsername(isAdminRegionLogin ? 'admin' : '');
    setPassword('');
    setError('');
  }, [panel, selectedRegion]);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const signedIn = await login(username, password, isAdminRegionLogin ? selectedRegion : undefined);
      if (isInspectorLogin && signedIn.role === 'inspector') {
        navigate('/inspections');
      } else {
        navigate('/');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="brand" style={{ padding: '0 0 14px' }}>
          <img src="/freshguard-logo.svg" alt="FreshGuard" className="brand-logo" />
          <div className="brand-text">
            <strong>FreshGuard</strong>
            <small>Cold-chain risk &amp; inspection platform</small>
          </div>
        </div>

        <img
          src="/freshguard-login-mascot.jpg"
          alt="FreshGuard coastal inspector checking chilled seafood crate"
          className="login-mascot"
        />

        {/* Step 1: Choose Panel (Admin → Select Region, Inspector → Username/Passcode) */}
        {showPanelPicker && (
          <div className="stack" style={{ gap: 10 }}>
            <div>
              <h1 style={{ fontSize: 18, margin: '0 0 4px' }}>Choose your panel</h1>
              <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: 0 }}>
                Select Admin or Inspector to continue to login.
              </p>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', justifyContent: 'space-between', padding: '12px 14px' }}
              onClick={() => navigate('/admin/select-region')}
            >
              <span className="row" style={{ gap: 8 }}>
                <ShieldCheck size={17} /> Admin Panel (Select Region)
              </span>
              <ArrowRight size={15} />
            </button>

            <button
              type="button"
              className="btn"
              style={{ width: '100%', justifyContent: 'space-between', padding: '12px 14px' }}
              onClick={() => navigate('/login?panel=inspector')}
            >
              <span className="row" style={{ gap: 8 }}>
                <ClipboardCheck size={17} color="var(--primary)" /> Inspector Panel
              </span>
              <ArrowRight size={15} />
            </button>

            <p style={{ fontSize: 13, textAlign: 'center', margin: '10px 0 0', color: 'var(--text-muted)' }}>
              New inspector?{' '}
              <Link to="/register" style={{ color: 'var(--primary)', fontWeight: 500 }}>
                Create account
              </Link>
            </p>
          </div>
        )}

        {/* Step 2A: Regional Admin Login */}
        {isAdminRegionLogin && (
          <>
            <div
              className="notice"
              style={{
                marginBottom: 16,
                background: 'var(--primary-soft)',
                borderColor: '#99f6e4',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--primary)', textTransform: 'uppercase' }}>
                  Admin Panel Login
                </div>
                <div className="row" style={{ gap: 5, fontWeight: 700, color: 'var(--text)', fontSize: 14, marginTop: 2 }}>
                  <MapPin size={14} color="var(--primary)" /> {selectedRegion}
                </div>
              </div>
              <Link to="/admin/select-region" className="btn btn-sm">Change</Link>
            </div>

            <h1 style={{ fontSize: 18, margin: '0 0 4px' }}>Sign in to {selectedRegion}</h1>
            <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: '0 0 16px' }}>
              Manage regional batches, deadlines, inspectors, and reports.
            </p>
          </>
        )}

        {/* Step 2B: Inspector Login (enter username & passcode first — no auto-login) */}
        {isInspectorLogin && (
          <>
            <Link to="/login" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0, marginBottom: 8 }}>
              <ArrowLeft size={14} /> Back to panel selection
            </Link>
            <div
              className="notice"
              style={{
                marginBottom: 16,
                background: 'var(--primary-soft)',
                borderColor: '#99f6e4',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <ClipboardCheck size={17} color="var(--primary)" />
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--primary)', textTransform: 'uppercase' }}>
                  Inspector Panel
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text)' }}>
                  Enter your personal username &amp; passcode to view your assigned inspections.
                </div>
              </div>
            </div>

            <h1 style={{ fontSize: 18, margin: '0 0 4px' }}>Inspector Sign In</h1>
            <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: '0 0 16px' }}>
              Sign in with your own QC account.
            </p>
          </>
        )}

        {/* Shared login form (shown only after choosing a panel) */}
        {!showPanelPicker && (
          <>
            {error && <div className="error-box" style={{ marginBottom: 14 }}>{error}</div>}

            <form onSubmit={onSubmit} className="stack">
              <div className="field">
                <label>Username</label>
                <input
                  className="input"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={isAdminRegionLogin ? 'admin' : 'Enter your username'}
                  required
                  autoFocus
                />
              </div>
              <div className="field">
                <label>{isInspectorLogin ? 'Passcode / Password' : 'Password'}</label>
                <input
                  className="input"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </div>
              <button className="btn btn-primary" disabled={busy} style={{ width: '100%', marginTop: 4 }}>
                {busy
                  ? 'Signing in…'
                  : isAdminRegionLogin
                  ? `Enter ${selectedRegion} Admin`
                  : 'Sign in to Your Inspections'}
              </button>
            </form>

            {isInspectorLogin && (
              <p style={{ fontSize: 11.5, textAlign: 'center', margin: '14px 0 0', color: 'var(--text-muted)' }}>
                Demo inspectors: <code>inspector</code>, <code>anitha</code>, <code>rao</code>, <code>fatima</code>
                <br />
                Don&apos;t have an account?{' '}
                <Link to="/register" style={{ color: 'var(--primary)', fontWeight: 500 }}>Register here</Link>
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
