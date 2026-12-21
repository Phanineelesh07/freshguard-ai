import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import { api, fmtINR, timeAgo } from '../api';
import { useAuth } from '../context/AuthContext';
import RiskBadge from '../components/RiskBadge';

const RISK_COLORS = {
  Low: '#15803d',
  Medium: '#b45309',
  High: '#c2410c',
  Critical: '#b91c1c',
};

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setData(null);
    api('/api/dashboard')
      .then(setData)
      .catch((e) => setError(e.message));
  }, [user?.activeRegion]);

  if (error) return <div className="error-box">{error}</div>;
  if (!data) return <div className="empty">Loading overview…</div>;

  const { stats, queue, activity, trend } = data;
  const riskData = ['Low', 'Medium', 'High', 'Critical']
    .map((k) => ({ name: k, value: stats.riskCounts[k] || 0 }))
    .filter((d) => d.value > 0);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Overview{user?.activeRegion ? ` · ${user.activeRegion}` : ''}</h1>
          <p>Live status across {user?.activeRegion === 'All India' ? 'all Indian regions' : `${user?.activeRegion || 'your region'}`} — batches, cold-chain readings, and inspections.</p>
        </div>
        <Link to="/alerts" className="btn btn-sm">
          {stats.unreadAlerts > 0 ? `${stats.unreadAlerts} unread alerts` : 'Alerts Inbox'}
        </Link>
      </div>

      {/* KPIs */}
      <div className="grid-4">
        <div className="card">
          <div className="kpi-label">Active Batches</div>
          <div className="kpi-value">{stats.totalBatches}</div>
          <div className="kpi-note">{Math.round(stats.totalQuantity).toLocaleString()} kg monitored</div>
        </div>
        <div className="card">
          <div className="kpi-label">High / Critical Risk</div>
          <div className="kpi-value" style={{ color: stats.highRisk > 0 ? 'var(--critical)' : undefined }}>
            {stats.highRisk}
          </div>
          <div className="kpi-note">{stats.critical} critical priority</div>
        </div>
        <div className="card">
          <div className="kpi-label">Open Inspections</div>
          <div className="kpi-value">{stats.inspectionNeeded}</div>
          <div className="kpi-note" style={{ color: stats.overdueInspections > 0 ? 'var(--critical)' : undefined }}>
            {stats.overdueInspections > 0
              ? `${stats.overdueInspections} overdue · ${stats.temperatureAlerts} temp alerts`
              : `${stats.temperatureAlerts} temperature alerts`}
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">Value at Risk</div>
          <div className="kpi-value">{fmtINR(stats.valueAtRisk)}</div>
          <div className="kpi-note">Planning estimate</div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid-main-side">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">7-Day Batch Volume</h2>
              <p className="card-sub">Registrations by collection date</p>
            </div>
          </div>
          <div style={{ width: '100%', height: 220 }}>
            <ResponsiveContainer>
              <BarChart data={trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#6b7280' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#6b7280' }} />
                <Tooltip />
                <Bar dataKey="batches" name="Batches" fill="#0f766e" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Risk Distribution</h2>
              <p className="card-sub">Preliminary inspection bands</p>
            </div>
          </div>
          {riskData.length === 0 ? (
            <div className="empty">No batches yet.</div>
          ) : (
            <div style={{ width: '100%', height: 185 }}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={riskData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={72} paddingAngle={2}>
                    {riskData.map((d) => (
                      <Cell key={d.name} fill={RISK_COLORS[d.name]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="row" style={{ justifyContent: 'center', marginTop: 4 }}>
            {['Low', 'Medium', 'High', 'Critical'].map((k) => (
              <span key={k} style={{ fontSize: 12, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 8, height: 8, borderRadius: 99, background: RISK_COLORS[k] }} />
                {k} ({stats.riskCounts[k] || 0})
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Priority Queue & Activity */}
      <div className="grid-main-side">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Priority Inspection Queue</h2>
              <p className="card-sub">Highest risk batches waiting for inspection</p>
            </div>
            <Link to="/inspections" className="btn btn-sm">View all</Link>
          </div>
          {queue.length === 0 ? (
            <div className="empty">No pending inspections right now.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Batch</th>
                    <th>Product</th>
                    <th>Risk</th>
                    <th>Inspect By</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.map((i) => {
                    const overdue = i.dueAt && new Date(i.dueAt).getTime() < Date.now();
                    return (
                      <tr key={i._id}>
                        <td>
                          <Link to={`/batches/${i.batch.batchCode}`} className="mono" style={{ color: 'var(--primary)', fontWeight: 600 }}>
                            {i.batch.batchCode}
                          </Link>
                        </td>
                        <td>{i.batch.productName}</td>
                        <td><RiskBadge category={i.batch.riskCategory} score={i.batch.riskScore} /></td>
                        <td>
                          {i.dueAt ? (
                            <span className={`badge ${overdue ? 'badge-critical' : 'badge-neutral'}`}>
                              {overdue ? 'Overdue' : `${i.targetDelayHours}h`}
                            </span>
                          ) : '—'}
                        </td>
                        <td><span className="badge badge-neutral">{i.status}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Recent Activity</h2>
          </div>
          {activity.length === 0 ? (
            <div className="empty">No activity yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {activity.map((a, idx) => (
                <Link
                  key={idx}
                  to={`/batches/${a.code}`}
                  style={{ display: 'flex', justifyContent: 'space-between', gap: 10, paddingBottom: 9, borderBottom: idx < activity.length - 1 ? '1px solid #f1f5f9' : 'none' }}
                >
                  <span style={{ fontSize: 12.5 }}>{a.text}</span>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{timeAgo(a.time)}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="notice">
        Scores are <strong>preliminary operational risk estimates</strong> to help prioritize physical inspections — not freshness tests or food-safety certificates.
      </div>
    </div>
  );
}
