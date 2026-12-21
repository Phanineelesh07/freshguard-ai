import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCheck } from 'lucide-react';
import { api, timeAgo } from '../api';
import { useAuth } from '../context/AuthContext';

const SEV_CLASS = { critical: 'badge-critical', warning: 'badge-high', info: 'badge-neutral' };

export default function Alerts() {
  const { notify, user } = useAuth();
  const isInspector = user?.role === 'inspector';
  const [filter, setFilter] = useState('active');
  const [type, setType] = useState('');
  const [view, setView] = useState('mine');
  const [alerts, setAlerts] = useState(null);

  const load = () => {
    const p = new URLSearchParams({ filter });
    if (type) p.set('type', type);
    if (isInspector) p.set('view', view);
    api(`/api/alerts?${p.toString()}`)
      .then((d) => setAlerts(d.alerts))
      .catch((e) => notify(e.message, 'error'));
  };

  useEffect(load, [filter, type, view, user?.activeRegion]);

  const updateAlert = async (id, body) => {
    await api(`/api/alerts/${id}`, { method: 'PATCH', body });
    load();
  };

  const readAll = async () => {
    await api('/api/alerts/read-all', { method: 'PATCH' });
    notify('All alerts marked as read');
    load();
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Alerts</h1>
          <p>Automatic alerts from risk scores, temperature excursions, missing readings, and delayed inspections.</p>
        </div>
        <button className="btn btn-sm" onClick={readAll}><CheckCheck size={15} /> Mark all read</button>
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          {['active', 'unread', 'resolved', 'all'].map((f) => (
            <button key={f} className={`btn btn-sm ${filter === f ? 'btn-primary' : ''}`} onClick={() => setFilter(f)}>
              {f[0].toUpperCase() + f.slice(1)}
            </button>
          ))}
          {isInspector && (
            <button
              className={`btn btn-sm ${view === 'mine' ? 'btn-primary' : ''}`}
              onClick={() => setView((v) => (v === 'mine' ? 'all' : 'mine'))}
              title="Toggle between alerts sent directly to you and all regional alerts"
            >
              {view === 'mine' ? 'My Direct Alerts' : 'All Regional Alerts'}
            </button>
          )}
          <select className="select" style={{ width: 185, marginLeft: 'auto' }} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All alert types</option>
            <option value="risk_change">Risk Level Changes (AI)</option>
            <option value="delayed_inspection">Delayed Inspections</option>
            <option value="high_risk">High / Critical Risk</option>
            <option value="temperature">Temperature Spikes</option>
            <option value="missing_data">Missing Data</option>
            <option value="update">Deadlines & Updates</option>
          </select>
        </div>

        {!alerts ? (
          <div className="empty">Loading alerts…</div>
        ) : alerts.length === 0 ? (
          <div className="empty">No alerts in this view.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {alerts.map((a) => (
              <div
                key={a._id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '12px 4px',
                  borderBottom: '1px solid #f1f5f9',
                  opacity: a.resolved ? 0.6 : 1,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6, marginBottom: 3 }}>
                    <span className={`badge ${SEV_CLASS[a.severity] || 'badge-neutral'}`}>{a.severity}</span>
                    <strong style={{ fontSize: 13.5 }}>{a.title}</strong>
                    <span className="badge badge-demo">
                      {a.targetInspector
                        ? user?.fullName && a.targetInspector.toLowerCase() === user.fullName.toLowerCase()
                          ? 'Sent to you'
                          : `To: ${a.targetInspector}`
                        : 'To: All Inspectors'}
                    </span>
                    {!a.isRead && !a.resolved && <span style={{ width: 7, height: 7, borderRadius: 99, background: 'var(--primary)' }} />}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    {a.message} · {timeAgo(a.createdAt)}
                  </div>
                </div>
                <div className="row" style={{ flexShrink: 0 }}>
                  {a.batchCode && (
                    <Link to={`/batches/${a.batchCode}`} className="btn btn-sm">Open</Link>
                  )}
                  {!a.resolved && (
                    <button className="btn btn-sm" onClick={() => updateAlert(a._id, { resolved: true })}>Resolve</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
