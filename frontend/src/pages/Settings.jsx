import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';

export default function Settings() {
  const { user, setUser, notify } = useAuth();
  const [profile, setProfile] = useState({
    fullName: user?.fullName || '',
    email: user?.email || '',
    organization: user?.organization || '',
    language: user?.language || 'en',
  });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [cfg, setCfg] = useState(null);
  const [users, setUsers] = useState([]);
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  const isAdmin = user?.role === 'admin';
  const canEditCfg = user?.role === 'admin';
  const inspectorCount = users.filter((u) => u.role === 'inspector').length;
  const adminCount = users.filter((u) => u.role === 'admin').length;

  useEffect(() => {
    api('/api/settings').then((d) => setCfg(d.settings)).catch(() => {});
    if (isAdmin) {
      api('/api/auth/users').then(setUsers).catch(() => {});
    }
  }, [isAdmin]);

  const saveProfile = async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/auth/profile', { method: 'PUT', body: profile });
      setUser(res.user);
      notify('Profile updated');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const savePassword = async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/password', { method: 'PUT', body: pw });
      setPw({ currentPassword: '', newPassword: '' });
      notify('Password changed');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const saveCfg = async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/settings', { method: 'PUT', body: cfg });
      setCfg(res.settings);
      notify('App settings saved');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const genKey = async () => {
    const res = await api('/api/settings/generate-iot-key', { method: 'POST' });
    setCfg((c) => ({ ...c, iot_device_key: res.key }));
    notify('Generated new IoT device key');
  };

  const demoAction = async (action) => {
    if (action === 'clear' && !window.confirm('Remove all demo batches? Real batches stay untouched.')) return;
    try {
      const res = await api(`/api/settings/demo/${action}`, { method: 'POST' });
      notify(res.message);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const changeRole = async (id, role) => {
    try {
      await api(`/api/auth/users/${id}/role`, { method: 'PATCH', body: { role } });
      setUsers((list) => list.map((u) => (u.id === id ? { ...u, role } : u)));
      notify('User role updated');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Manage your account, application thresholds, IoT API key, demo data, and team roles.</p>
        </div>
      </div>

      <div className="grid-2">
        <form onSubmit={saveProfile} className="card stack">
          <h2 className="card-title">My Profile</h2>
          <div className="field">
            <label>Full name</label>
            <input className="input" value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} required />
          </div>
          <div className="field">
            <label>Email</label>
            <input className="input" type="email" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} />
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Organization</label>
              <input className="input" value={profile.organization} onChange={(e) => setProfile({ ...profile, organization: e.target.value })} />
            </div>
            <div className="field">
              <label>Assistant language</label>
              <select className="select" value={profile.language} onChange={(e) => setProfile({ ...profile, language: e.target.value })}>
                <option value="en">English</option>
                <option value="te">తెలుగు</option>
              </select>
            </div>
          </div>
          <button className="btn btn-primary">Save Profile</button>
        </form>

        <form onSubmit={savePassword} className="card stack">
          <h2 className="card-title">Change Password</h2>
          <div className="field">
            <label>Current password</label>
            <input className="input" type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} required />
          </div>
          <div className="field">
            <label>New password (min 6 characters)</label>
            <input className="input" type="password" minLength={6} value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} required />
          </div>
          <button className="btn">Update Password</button>
        </form>
      </div>

      {canEditCfg && cfg && (
        <form onSubmit={saveCfg} className="card stack">
          <h2 className="card-title">Operations & IoT Configuration</h2>
          <div className="grid-4">
            <div className="field">
              <label>Organization name</label>
              <input className="input" value={cfg.organization_name || ''} onChange={(e) => setCfg({ ...cfg, organization_name: e.target.value })} />
            </div>
            <div className="field">
              <label>Default price (₹/kg)</label>
              <input className="input" type="number" value={cfg.default_price_per_kg || ''} onChange={(e) => setCfg({ ...cfg, default_price_per_kg: e.target.value })} />
            </div>
            <div className="field">
              <label>Inspection delay alert (h)</label>
              <input className="input" type="number" value={cfg.inspection_delay_hours || ''} onChange={(e) => setCfg({ ...cfg, inspection_delay_hours: e.target.value })} />
            </div>
            <div className="field">
              <label>Monitoring gap alert (h)</label>
              <input className="input" type="number" value={cfg.monitoring_gap_hours || ''} onChange={(e) => setCfg({ ...cfg, monitoring_gap_hours: e.target.value })} />
            </div>
          </div>

          <div className="grid-2" style={{ alignItems: 'end' }}>
            <div className="field">
              <label>IoT Device Key (<code>POST /api/iot/readings</code> header <code>X-Device-Key</code>)</label>
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input className="input mono" value={cfg.iot_device_key || ''} readOnly placeholder="Not enabled yet" />
                {isAdmin && <button type="button" className="btn" onClick={genKey}>Generate</button>}
              </div>
            </div>
            <div className="field">
              <label>Sensor simulation mode</label>
              <select className="select" value={cfg.simulation_mode || 'on'} onChange={(e) => setCfg({ ...cfg, simulation_mode: e.target.value })}>
                <option value="on">Enabled</option>
                <option value="off">Disabled</option>
              </select>
            </div>
          </div>

          <div className="row" style={{ justifyContent: 'space-between' }}>
            <button className="btn btn-primary">Save Settings</button>
            {isAdmin && (
              <div className="row">
                <button type="button" className="btn btn-sm" onClick={() => demoAction('load')}>Reset demo data</button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => demoAction('clear')}>Clear demo data</button>
              </div>
            )}
          </div>
        </form>
      )}

      {isAdmin && (
        <div className="card stack">
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 className="card-title">Admin Panel — Inspectors &amp; Team</h2>
              <p className="card-sub">View all registered inspectors, open assignments, roles, and reset passwords.</p>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <span className="badge badge-low">{inspectorCount} {inspectorCount === 1 ? 'Inspector' : 'Inspectors'}</span>
              <span className="badge badge-demo">{adminCount} {adminCount === 1 ? 'Admin' : 'Admins'}</span>
              <span className="badge badge-neutral">{users.length} Total</span>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Username</th>
                  <th>Email</th>
                  <th>Assigned Open</th>
                  <th>Role</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td style={{ fontWeight: 500 }}>{u.fullName}</td>
                    <td className="mono">{u.username}</td>
                    <td>{u.email || '—'}</td>
                    <td>
                      {u.role === 'inspector' ? (
                        <span className="badge badge-neutral">{u.assignedOpen || 0}</span>
                      ) : '—'}
                    </td>
                    <td>
                      <select className="select" style={{ width: 130 }} value={u.role} onChange={(e) => changeRole(u.id, e.target.value)}>
                        <option value="admin">admin</option>
                        <option value="inspector">inspector</option>
                      </select>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setResetTarget(u);
                          setResetPassword('');
                        }}
                      >
                        Reset Password
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {resetTarget && (
        <div className="modal-backdrop" onClick={() => setResetTarget(null)}>
          <form
            className="modal stack"
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setResetBusy(true);
              try {
                const res = await api(`/api/auth/users/${resetTarget.id}/password`, {
                  method: 'PATCH',
                  body: { newPassword: resetPassword },
                });
                notify(res.message);
                setResetTarget(null);
                setResetPassword('');
              } catch (err) {
                notify(err.message, 'error');
              } finally {
                setResetBusy(false);
              }
            }}
          >
            <div>
              <h2 className="card-title">Reset Password — {resetTarget.fullName}</h2>
              <p className="card-sub">
                Username: <span className="mono">{resetTarget.username}</span> ({resetTarget.role})
              </p>
            </div>
            <div className="field">
              <label>New password (min 6 characters) *</label>
              <input
                className="input"
                type="password"
                minLength={6}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="Enter new password"
                required
                autoFocus
              />
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setResetTarget(null)}>Cancel</button>
              <button className="btn btn-primary" disabled={resetBusy}>
                {resetBusy ? 'Resetting…' : 'Set New Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
