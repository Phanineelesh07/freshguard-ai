import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Trash2, RefreshCw, ExternalLink } from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from 'recharts';
import { QRCodeSVG } from 'qrcode.react';
import { api, fmtDate, fmtINR } from '../api';
import { useAuth } from '../context/AuthContext';
import RiskBadge from '../components/RiskBadge';

const TABS = [
  { id: 'overview', label: 'Overview & Risk' },
  { id: 'temps', label: 'Temperatures' },
  { id: 'inspections', label: 'Inspections' },
  { id: 'journey', label: 'Journey' },
  { id: 'qr', label: 'QR Passport' },
];

const STAGES = ['Fisherman / Farm', 'Collection Centre', 'Cold Storage', 'Distributor', 'Retailer'];

export default function BatchDetail() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { notify } = useAuth();

  const [tab, setTab] = useState('overview');
  const [data, setData] = useState(null);
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState('');

  // Inline forms
  const [cond, setCond] = useState({});
  const [tempForm, setTempForm] = useState({ temperatureC: '', note: '' });
  const [stageForm, setStageForm] = useState({ stage: 'Cold Storage', location: '', responsible: '', notes: '' });

  const load = async () => {
    try {
      const res = await api(`/api/batches/${code}`);
      setData(res);
      setCond({
        status: res.batch.status,
        storageType: res.batch.storageType,
        transportCondition: res.batch.transportCondition,
        handlingCondition: res.batch.handlingCondition,
        transportDelayHours: res.batch.transportDelayHours || 0,
        pricePerKg: res.batch.pricePerKg ?? '',
      });
    } catch (e) {
      setError(e.message);
    }
  };

  useEffect(() => {
    load();
    api('/api/batches/meta').then(setMeta).catch(() => {});
  }, [code]);

  if (error) return <div className="error-box">{error}</div>;
  if (!data) return <div className="empty">Loading batch…</div>;

  const { batch, assessment, temperatures, inspections, events } = data;
  const passportUrl = `${window.location.origin}/passport/${batch.batchCode}`;
  const chartData = temperatures.map((r) => ({
    time: new Date(r.recordedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
    temp: r.temperatureC,
    source: r.source,
  }));
  const doneStages = new Set(events.map((e) => e.stage));

  const saveConditions = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/batches/${batch.batchCode}`, { method: 'PUT', body: cond });
      notify('Conditions updated & risk recalculated');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const addReading = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/batches/${batch.batchCode}/readings`, { method: 'POST', body: tempForm });
      setTempForm({ temperatureC: '', note: '' });
      notify('Temperature reading logged');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const simulate = async (scenario) => {
    try {
      await api(`/api/batches/${batch.batchCode}/simulate-readings`, { method: 'POST', body: { scenario } });
      notify(`Added simulated ${scenario} readings`);
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const addStage = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/batches/${batch.batchCode}/stages`, { method: 'POST', body: stageForm });
      setStageForm({ stage: 'Distributor', location: '', responsible: '', notes: '' });
      notify('Journey stage added');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const queueInspection = async () => {
    try {
      await api(`/api/inspections/${batch.batchCode}`, { method: 'POST', body: {} });
      notify('Inspection added to queue');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`Delete batch ${batch.batchCode} and all linked records?`)) return;
    try {
      await api(`/api/batches/${batch.batchCode}`, { method: 'DELETE' });
      notify('Batch deleted');
      navigate('/batches');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <Link to="/batches" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0, marginBottom: 4 }}>
            <ArrowLeft size={14} /> All batches
          </Link>
          <div className="row">
            <h1>{batch.productName}</h1>
            <RiskBadge category={batch.riskCategory} score={batch.riskScore} />
            {batch.isDemo && <span className="badge badge-demo">DEMO</span>}
          </div>
          <p className="mono">
            {batch.batchCode} · {batch.category} · {batch.quantityKg} kg · {batch.status}
          </p>
        </div>
        <div className="row">
          <button className="btn btn-sm" onClick={() => api(`/api/batches/${batch.batchCode}/reassess`, { method: 'POST' }).then(() => { notify('Risk recalculated'); load(); })}>
            <RefreshCw size={14} /> Recalculate
          </button>
          <button className="btn btn-danger btn-sm" onClick={handleDelete}>
            <Trash2 size={14} /> Delete
          </button>
        </div>
      </div>

      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === 'temps' && temperatures.length > 0 && ` (${temperatures.length})`}
            {t.id === 'inspections' && inspections.length > 0 && ` (${inspections.length})`}
          </button>
        ))}
      </div>

      {/* ---------- Overview & Risk ---------- */}
      {tab === 'overview' && (
        <div className="grid-main-side">
          <div className="card stack">
            <div>
              <h2 className="card-title">Why this score? ({assessment?.score ?? batch.riskScore}/100)</h2>
              <p className="card-sub">{assessment?.priority}</p>
            </div>
            <div className="stack" style={{ gap: 10 }}>
              {(assessment?.factors || []).map((f) => (
                <div key={f.key}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                    <span style={{ fontWeight: 500 }}>{f.label}</span>
                    <span className="mono">{f.points} / {f.maxPoints}</span>
                  </div>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{
                        width: `${Math.min(100, (f.points / (f.maxPoints || 1)) * 100)}%`,
                        background: f.points >= f.maxPoints * 0.65 ? 'var(--critical)' : 'var(--primary)',
                      }}
                    />
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>{f.detail}</div>
                </div>
              ))}
            </div>
            {assessment?.recommendations?.length > 0 && (
              <div className="notice">
                <strong>Recommended actions:</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {assessment.recommendations.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
              </div>
            )}
          </div>

          <form onSubmit={saveConditions} className="card stack">
            <h2 className="card-title">Batch Conditions</h2>
            <div className="notice" style={{ fontSize: 12 }}>
              <strong>Supplier (private):</strong> {batch.supplierName}<br />
              <strong>Source:</strong> {batch.sourceLocation}<br />
              <strong>Collected:</strong> {fmtDate(batch.collectionTime)}<br />
              <strong>Value:</strong> {batch.pricePerKg ? fmtINR(batch.quantityKg * batch.pricePerKg) : 'Default rate'}
            </div>
            <div className="field">
              <label>Status</label>
              <select className="select" value={cond.status || ''} onChange={(e) => setCond({ ...cond, status: e.target.value })}>
                {(meta?.statuses || []).map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Storage type</label>
              <select className="select" value={cond.storageType || ''} onChange={(e) => setCond({ ...cond, storageType: e.target.value })}>
                {(meta?.storageTypes || []).map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Transport condition</label>
              <select className="select" value={cond.transportCondition || ''} onChange={(e) => setCond({ ...cond, transportCondition: e.target.value })}>
                {(meta?.transportConditions || []).map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Handling</label>
                <select className="select" value={cond.handlingCondition || ''} onChange={(e) => setCond({ ...cond, handlingCondition: e.target.value })}>
                  {(meta?.handlingConditions || []).map((h) => <option key={h}>{h}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Delay (h)</label>
                <input className="input" type="number" min="0" step="0.5" value={cond.transportDelayHours ?? 0} onChange={(e) => setCond({ ...cond, transportDelayHours: e.target.value })} />
              </div>
            </div>
            <button className="btn btn-primary">Save & Recalculate Risk</button>
          </form>
        </div>
      )}

      {/* ---------- Temperatures ---------- */}
      {tab === 'temps' && (
        <div className="stack">
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Temperature History</h2>
                <p className="card-sub">Reference range: {batch.minTempC}°C to {batch.thresholdC}°C</p>
              </div>
              <div className="row">
                <button className="btn btn-sm" onClick={() => simulate('normal')}>Simulate normal</button>
                <button className="btn btn-danger btn-sm" onClick={() => simulate('excursion')}>Simulate spike</button>
              </div>
            </div>
            {chartData.length === 0 ? (
              <div className="empty">No readings yet.</div>
            ) : (
              <div style={{ width: '100%', height: 240 }}>
                <ResponsiveContainer>
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#6b7280' }} minTickGap={24} />
                    <YAxis tick={{ fontSize: 11, fill: '#6b7280' }} />
                    <Tooltip />
                    <ReferenceLine y={batch.thresholdC} stroke="#b91c1c" strokeDasharray="4 4" label={{ value: `Max ${batch.thresholdC}°C`, fill: '#b91c1c', fontSize: 11 }} />
                    <Line type="monotone" dataKey="temp" stroke="#0f766e" strokeWidth={2} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="grid-main-side">
            <div className="card">
              <h2 className="card-title" style={{ marginBottom: 10 }}>Readings Log</h2>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Time</th><th>Temp</th><th>Source</th><th>Note</th></tr></thead>
                  <tbody>
                    {[...temperatures].reverse().slice(0, 20).map((r) => (
                      <tr key={r._id}>
                        <td>{fmtDate(r.recordedAt)}</td>
                        <td style={{ color: r.temperatureC > batch.thresholdC ? 'var(--critical)' : undefined, fontWeight: 600 }}>
                          {r.temperatureC.toFixed(1)}°C
                        </td>
                        <td><span className="badge badge-neutral">{r.source}</span></td>
                        <td style={{ color: 'var(--text-muted)' }}>{r.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <form onSubmit={addReading} className="card stack">
              <h2 className="card-title">Log Manual Reading</h2>
              <div className="field">
                <label>Temperature (°C) *</label>
                <input className="input" type="number" step="0.1" min="-40" max="60" value={tempForm.temperatureC} onChange={(e) => setTempForm({ ...tempForm, temperatureC: e.target.value })} required />
              </div>
              <div className="field">
                <label>Note</label>
                <input className="input" value={tempForm.note} onChange={(e) => setTempForm({ ...tempForm, note: e.target.value })} placeholder="Probe check in cold room" />
              </div>
              <button className="btn btn-primary">Add Reading</button>
            </form>
          </div>
        </div>
      )}

      {/* ---------- Inspections ---------- */}
      {tab === 'inspections' && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Batch Inspections</h2>
            <div className="row">
              <button className="btn btn-primary btn-sm" onClick={queueInspection}>Queue inspection</button>
              <Link to="/inspections" className="btn btn-sm">Open full queue</Link>
            </div>
          </div>
          {inspections.length === 0 ? (
            <div className="empty">No inspections recorded for this batch.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Status</th><th>Inspector</th><th>Outcome</th><th>Rejected</th><th>Notes</th></tr></thead>
                <tbody>
                  {inspections.map((i) => (
                    <tr key={i._id}>
                      <td><span className="badge badge-neutral">{i.status}</span></td>
                      <td>{i.inspector || 'Unassigned'}</td>
                      <td>{i.outcome || '—'}</td>
                      <td>{i.rejectedKg || 0} kg</td>
                      <td>{i.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ---------- Journey ---------- */}
      {tab === 'journey' && (
        <div className="stack">
          <div className="card">
            <h2 className="card-title" style={{ marginBottom: 12 }}>Supply-Chain Progress</h2>
            <div className="journey-steps">
              {STAGES.map((st) => {
                const ev = events.find((e) => e.stage === st);
                return (
                  <div key={st} className={`journey-step ${doneStages.has(st) ? 'done' : ''}`}>
                    <strong>{st}</strong>
                    <span>{ev ? ev.location : 'Pending'}</span>
                  </div>
                );
              })}
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Stage</th><th>Location</th><th>Responsible</th><th>Time</th><th>Notes</th></tr></thead>
                <tbody>
                  {events.map((ev) => (
                    <tr key={ev._id}>
                      <td style={{ fontWeight: 500 }}>{ev.stage}</td>
                      <td>{ev.location}</td>
                      <td>{ev.responsible || '—'}</td>
                      <td>{fmtDate(ev.occurredAt)}</td>
                      <td style={{ color: 'var(--text-muted)' }}>{ev.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={addStage} className="card grid-4" style={{ alignItems: 'end' }}>
            <div className="field">
              <label>Stage</label>
              <select className="select" value={stageForm.stage} onChange={(e) => setStageForm({ ...stageForm, stage: e.target.value })}>
                {STAGES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Location *</label>
              <input className="input" value={stageForm.location} onChange={(e) => setStageForm({ ...stageForm, location: e.target.value })} required />
            </div>
            <div className="field">
              <label>Responsible</label>
              <input className="input" value={stageForm.responsible} onChange={(e) => setStageForm({ ...stageForm, responsible: e.target.value })} />
            </div>
            <button className="btn btn-primary">Add Stage</button>
          </form>
        </div>
      )}

      {/* ---------- QR Passport ---------- */}
      {tab === 'qr' && (
        <div className="card" style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ padding: 14, border: '1px solid var(--border)', borderRadius: 10, background: '#fff' }}>
            <QRCodeSVG value={passportUrl} size={168} fgColor="#0f766e" />
          </div>
          <div className="stack" style={{ flex: 1, minWidth: 240 }}>
            <div>
              <h2 className="card-title">Public Digital Passport</h2>
              <p className="card-sub">
                Scan to view origin, storage, temperature history, inspections, and journey. Supplier name, prices, and internal notes stay private.
              </p>
            </div>
            <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)', wordBreak: 'break-all' }}>{passportUrl}</div>
            <div className="row">
              <a href={passportUrl} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm">
                <ExternalLink size={14} /> Open Public Passport
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
