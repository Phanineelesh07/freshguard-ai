import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, ReferenceLine, Tooltip, CartesianGrid } from 'recharts';
import { api, fmtDate } from '../api';
import RiskBadge from '../components/RiskBadge';

export default function Passport() {
  const { code } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/api/public/passport/${code}`, { auth: false })
      .then(setData)
      .catch((e) => setError(e.message));
  }, [code]);

  if (error) {
    return (
      <div className="auth-page">
        <div className="auth-card"><div className="error-box">{error}</div></div>
      </div>
    );
  }
  if (!data) return <div className="empty" style={{ paddingTop: 60 }}>Loading passport…</div>;

  const { batch, assessment, temperatures, inspections, events } = data;
  const chartData = temperatures.map((r) => ({
    time: new Date(r.recordedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
    temp: r.temperatureC,
  }));

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: '28px 16px' }} className="stack">
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <div className="row">
            <img src="/freshguard-logo.svg" alt="FreshGuard" className="brand-logo" />
            <div>
              <strong style={{ fontSize: 15 }}>FreshGuard Digital Passport</strong>
              <div className="mono" style={{ color: 'var(--text-muted)', fontSize: 12 }}>{batch.batchCode}</div>
            </div>
          </div>
          <div className="row">
            {batch.isDemo && <span className="badge badge-demo">DEMO</span>}
            <RiskBadge category={batch.riskCategory} score={batch.riskScore} />
          </div>
        </div>

        <h1 style={{ fontSize: 22, margin: '6px 0 4px' }}>{batch.productName}</h1>
        <p style={{ color: 'var(--text-muted)', margin: 0 }}>
          {batch.category} · {batch.quantityKg} kg · Origin: {batch.sourceLocation} · Status: {batch.status}
        </p>

        <div className="grid-3" style={{ marginTop: 16 }}>
          <div className="notice"><strong>Collected</strong><br />{fmtDate(batch.collectionTime)}</div>
          <div className="notice"><strong>Storage</strong><br />{batch.storageType}</div>
          <div className="notice"><strong>Latest Temp</strong><br />{batch.currentTemperature !== null ? `${batch.currentTemperature.toFixed(1)}°C` : '—'} (max {batch.thresholdC}°C)</div>
        </div>
      </div>

      {chartData.length > 0 && (
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Temperature History</h2>
          <div style={{ width: '100%', height: 220 }}>
            <ResponsiveContainer>
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="time" tick={{ fontSize: 11 }} minTickGap={24} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <ReferenceLine y={batch.thresholdC} stroke="#b91c1c" strokeDasharray="4 4" />
                <Line type="monotone" dataKey="temp" stroke="#0f766e" strokeWidth={2} dot={{ r: 2.5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Supply-Chain Journey</h2>
          {events.map((e, i) => (
            <div key={i} style={{ padding: '7px 0', borderBottom: i < events.length - 1 ? '1px solid #f1f5f9' : 'none', fontSize: 13 }}>
              <strong>{e.stage}</strong> — {e.location}
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{fmtDate(e.occurredAt)}</div>
            </div>
          ))}
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Inspections</h2>
          {inspections.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>No inspections recorded yet.</div>
          ) : (
            inspections.map((ins, i) => (
              <div key={i} style={{ padding: '7px 0', borderBottom: i < inspections.length - 1 ? '1px solid #f1f5f9' : 'none', fontSize: 13 }}>
                <span className="badge badge-neutral">{ins.status}</span> {ins.outcome || ''}
                {ins.completedAt && <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{fmtDate(ins.completedAt)}</div>}
              </div>
            ))
          )}
        </div>
      </div>

      <div className="notice">
        {assessment?.explanation || 'Scores are preliminary operational risk estimates, not food-safety certificates.'}
        {' '}Private supplier details and prices are intentionally excluded from this public passport.
      </div>
    </div>
  );
}
