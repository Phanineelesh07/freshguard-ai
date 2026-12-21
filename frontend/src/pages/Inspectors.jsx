import { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Search, KeyRound, Trash2, MapPin } from 'lucide-react';
import { api, fmtDate } from '../api';
import { useAuth } from '../context/AuthContext';

export default function Inspectors() {
  const { user, notify } = useAuth();
  const [users, setUsers] = useState(null);
  const [search, setSearch] = useState('');
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  if (user?.role !== 'admin') {
    return <Navigate to="/inspections" replace />;
  }

  const load = () => {
    api('/api/auth/users')
      .then(setUsers)
      .catch((e) => notify(e.message, 'error'));
  };

  useEffect(load, []);

  const inspectorList = useMemo(() => (users || []).filter((u) => u.role === 'inspector'), [users]);
  const adminCount = useMemo(() => (users || []).filter((u) => u.role === 'admin').length, [users]);
  const totalOpenAssigned = useMemo(
    () => inspectorList.reduce((sum, u) => sum + (u.assignedOpen || 0), 0),
    [inspectorList]
  );

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = users || [];
    if (!q) return list;
    return list.filter(
      (u) =>
        (u.fullName || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.region || '').toLowerCase().includes(q) ||
        (u.role || '').toLowerCase().includes(q)
    );
  }, [users, search]);

  const handleDelete = async (u) => {
    if (!window.confirm(`Delete ${u.fullName} (@${u.username})? Any open inspections assigned to them will become unassigned.`)) {
      return;
    }
    try {
      const res = await api(`/api/auth/users/${u.id}`, { method: 'DELETE' });
      notify(res.message);
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const changeRole = async (id, role) => {
    try {
      await api(`/api/auth/users/${id}/role`, { method: 'PATCH', body: { role } });
      notify('Role updated');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleReset = async (e) => {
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
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Inspectors</h1>
          <p>View all inspector accounts, open inspection assignments, roles, and reset passwords.</p>
        </div>
      </div>

      <div className="grid-4">
        <div className="card">
          <div className="kpi-label">Total Inspectors</div>
          <div className="kpi-value" style={{ color: 'var(--primary)' }}>{inspectorList.length}</div>
          <div className="kpi-note">Active QC accounts</div>
        </div>
        <div className="card">
          <div className="kpi-label">Assigned Open</div>
          <div className="kpi-value">{totalOpenAssigned}</div>
          <div className="kpi-note">Pending / In Progress</div>
        </div>
        <div className="card">
          <div className="kpi-label">Admins</div>
          <div className="kpi-value">{adminCount}</div>
          <div className="kpi-note">Management accounts</div>
        </div>
        <div className="card">
          <div className="kpi-label">Total Accounts</div>
          <div className="kpi-value">{(users || []).length}</div>
          <div className="kpi-note">All registered users</div>
        </div>
      </div>

      <div className="card stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 className="card-title">All Inspectors &amp; Accounts</h2>
          <div style={{ position: 'relative', width: 250, maxWidth: '100%' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 30, paddingTop: 6, paddingBottom: 6, fontSize: 12.5 }}
              placeholder="Search name, username, email…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {!users ? (
          <div className="empty">Loading inspectors…</div>
        ) : visible.length === 0 ? (
          <div className="empty">No matching accounts found.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Username</th>
                  <th>Region</th>
                  <th>Assigned Open</th>
                  <th>Joined</th>
                  <th>Role</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{u.fullName}</div>
                      {u.email && <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{u.email}</div>}
                    </td>
                    <td className="mono">@{u.username}</td>
                    <td>
                      <span className="badge badge-neutral">
                        <MapPin size={11} /> {u.region || 'Andhra Pradesh'}
                      </span>
                    </td>
                    <td>
                      {u.role === 'inspector' ? (
                        <span className={`badge ${u.assignedOpen > 0 ? 'badge-high' : 'badge-neutral'}`}>
                          {u.assignedOpen || 0} open
                        </span>
                      ) : '—'}
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{fmtDate(u.createdAt)}</td>
                    <td>
                      <select
                        className="select"
                        style={{ width: 120, paddingTop: 5, paddingBottom: 5, fontSize: 12.5 }}
                        value={u.role}
                        onChange={(e) => changeRole(u.id, e.target.value)}
                      >
                        <option value="inspector">inspector</option>
                        <option value="admin">admin</option>
                      </select>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 6, flexWrap: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setResetTarget(u);
                            setResetPassword('');
                          }}
                        >
                          <KeyRound size={13} /> Reset Password
                        </button>
                        {u.id !== user?.id && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDelete(u)}
                            title={`Delete ${u.fullName}`}
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {resetTarget && (
        <div className="modal-backdrop" onClick={() => setResetTarget(null)}>
          <form className="modal stack" onClick={(e) => e.stopPropagation()} onSubmit={handleReset}>
            <div>
              <h2 className="card-title">Reset Password — {resetTarget.fullName}</h2>
              <p className="card-sub">
                Username: <span className="mono">@{resetTarget.username}</span> ({resetTarget.role})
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
