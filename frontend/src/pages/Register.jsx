import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [regions, setRegions] = useState([]);
  const [form, setForm] = useState({
    fullName: '',
    username: '',
    email: '',
    organization: '',
    region: 'Andhra Pradesh',
    password: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/api/auth/regions', { auth: false })
      .then((list) => {
        const stateRegions = list.filter((r) => r.name !== 'All India');
        setRegions(stateRegions);
        if (stateRegions.length) {
          setForm((f) => ({ ...f, region: f.region || stateRegions[0].name }));
        }
      })
      .catch(() => {});
  }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await register(form);
      navigate('/inspections');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="brand" style={{ padding: '0 0 12px' }}>
          <img src="/freshguard-logo.svg" alt="FreshGuard" className="brand-logo" />
          <div className="brand-text">
            <strong>FreshGuard</strong>
            <small>Create your Inspector account</small>
          </div>
        </div>

        <img
          src="/freshguard-login-mascot.jpg"
          alt="FreshGuard coastal inspector"
          className="login-mascot login-mascot-compact"
        />

        {error && <div className="error-box" style={{ marginBottom: 14 }}>{error}</div>}

        <form onSubmit={onSubmit} className="stack">
          <div className="field">
            <label>Full name *</label>
            <input className="input" value={form.fullName} onChange={set('fullName')} placeholder="e.g. R. Kumar (QC)" required />
          </div>
          <div className="field">
            <label>Username *</label>
            <input className="input" value={form.username} onChange={set('username')} required />
          </div>
          <div className="field">
            <label>State / Region *</label>
            <select className="select" value={form.region} onChange={set('region')} required>
              {(regions.length ? regions : [{ name: 'Andhra Pradesh' }]).map((r) => (
                <option key={r.name} value={r.name}>
                  {r.name}{r.zone ? ` (${r.zone})` : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Email (optional)</label>
            <input className="input" type="email" value={form.email} onChange={set('email')} />
          </div>
          <div className="field">
            <label>Organization</label>
            <input className="input" value={form.organization} onChange={set('organization')} placeholder="Cooperative or cold store" />
          </div>
          <div className="field">
            <label>Passcode / Password (min 6 characters) *</label>
            <input className="input" type="password" value={form.password} onChange={set('password')} minLength={6} required />
          </div>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Creating…' : 'Create Inspector Account'}
          </button>
        </form>

        <p style={{ fontSize: 13, textAlign: 'center', margin: '16px 0 0', color: 'var(--text-muted)' }}>
          Already have an account? <Link to="/login" style={{ color: 'var(--primary)', fontWeight: 500 }}>Sign in</Link>
        </p>
      </div>
    </div>
  );
}
