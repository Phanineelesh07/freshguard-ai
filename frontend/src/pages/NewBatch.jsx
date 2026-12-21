import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import RiskBadge from '../components/RiskBadge';

const toLocalInput = (d) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function NewBatch() {
  const navigate = useNavigate();
  const { notify, user } = useAuth();
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const now = useMemo(() => new Date(), []);
  const [form, setForm] = useState({
    productName: '',
    category: 'Finfish',
    quantityKg: '',
    supplierName: '',
    sourceLocation: '',
    region: user?.activeRegion && user.activeRegion !== 'All India' ? user.activeRegion : 'Andhra Pradesh',
    collectionTime: toLocalInput(new Date(now.getTime() - 2 * 36e5)),
    storageStartTime: toLocalInput(new Date(now.getTime() - 1 * 36e5)),
    currentTemperature: '',
    storageType: 'Ice (flake / slurry)',
    transportCondition: 'Not yet transported',
    transportDelayHours: '0',
    handlingCondition: 'Good',
    pricePerKg: '',
    notes: '',
  });

  useEffect(() => {
    api('/api/batches/meta').then(setMeta).catch(() => {});
  }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // Lightweight live preview matching backend rules
  const preview = useMemo(() => {
    if (!meta) return { score: 0, category: 'Low' };
    const prof = meta.profiles[form.category] || { tempMaxC: 4, refHours: 48 };
    let pts = 0;
    if (form.currentTemperature !== '') {
      const t = Number(form.currentTemperature);
      if (Number.isFinite(t)) pts += Math.min(25, Math.max(0, t - prof.tempMaxC) * 4);
    } else {
      pts += 10;
    }
    const hrs = Math.max(0, (Date.now() - new Date(form.collectionTime).getTime()) / 36e5);
    pts += Math.min(25, (hrs / prof.refHours) * 25);
    pts += meta.weights.handling[form.handlingCondition] || 0;
    let stPts = meta.weights.storage[form.storageType] || 0;
    if (form.category === 'Dried Fish' && form.storageType === 'Ambient (no cooling)') stPts = 2;
    pts += stPts;
    pts += meta.weights.transport[form.transportCondition] || 0;
    pts += Math.min(10, Math.max(0, Number(form.transportDelayHours) || 0) * 2);
    const score = Math.round(Math.min(100, pts) * 10) / 10;
    const category = score >= 75 ? 'Critical' : score >= 55 ? 'High' : score >= 30 ? 'Medium' : 'Low';
    return { score, category, maxTemp: prof.tempMaxC };
  }, [form, meta]);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api('/api/batches', { method: 'POST', body: form });
      notify(`Registered ${res.batch.batchCode} (${res.assessment.category} risk)`);
      navigate(`/batches/${res.batch.batchCode}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <Link to="/batches" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0, marginBottom: 4 }}>
            <ArrowLeft size={14} /> Back to batches
          </Link>
          <h1>Register New Batch</h1>
          <p>Creates the batch, logs the initial reading & journey stage, scores risk, and queues inspection if needed.</p>
        </div>
        <div className="card" style={{ padding: '10px 14px' }}>
          <div className="kpi-label">Live Risk Preview</div>
          <div style={{ marginTop: 4 }}><RiskBadge category={preview.category} score={preview.score} /></div>
        </div>
      </div>

      {error && <div className="error-box">{error}</div>}

      <form onSubmit={onSubmit} className="grid-main-side">
        <div className="card stack">
          <h2 className="card-title">Batch Details</h2>
          <div className="grid-2">
            <div className="field">
              <label>Product name *</label>
              <input className="input" value={form.productName} onChange={set('productName')} placeholder="Vannamei Shrimp" required />
            </div>
            <div className="field">
              <label>Category *</label>
              <select className="select" value={form.category} onChange={set('category')}>
                {(meta?.categories || ['Finfish']).map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Quantity (kg) *</label>
              <input className="input" type="number" step="0.1" min="0.1" value={form.quantityKg} onChange={set('quantityKg')} required />
            </div>
            <div className="field">
              <label>Market price (₹/kg, optional)</label>
              <input className="input" type="number" min="0" value={form.pricePerKg} onChange={set('pricePerKg')} placeholder="e.g. 420" />
            </div>
            <div className="field">
              <label>Supplier / Fisherman (private) *</label>
              <input className="input" value={form.supplierName} onChange={set('supplierName')} required />
            </div>
            <div className="field">
              <label>Source location *</label>
              <input className="input" value={form.sourceLocation} onChange={set('sourceLocation')} placeholder="Kakinada Harbour" required />
            </div>
            <div className="field">
              <label>Indian region *</label>
              <select className="select" value={form.region} onChange={set('region')}>
                {(meta?.regions || ['Andhra Pradesh']).map((r) => <option key={r}>{r}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Collection time *</label>
              <input className="input" type="datetime-local" value={form.collectionTime} onChange={set('collectionTime')} required />
            </div>
            <div className="field">
              <label>Storage start time *</label>
              <input className="input" type="datetime-local" value={form.storageStartTime} onChange={set('storageStartTime')} required />
            </div>
          </div>
          <div className="field">
            <label>Notes (optional)</label>
            <textarea className="textarea" value={form.notes} onChange={set('notes')} />
          </div>
        </div>

        <div className="card stack">
          <h2 className="card-title">Cold-Chain & Handling</h2>
          <div className="field">
            <label>Current temperature (°C){preview.maxTemp !== undefined ? ` — ref max ${preview.maxTemp}°C` : ''}</label>
            <input className="input" type="number" step="0.1" min="-40" max="60" value={form.currentTemperature} onChange={set('currentTemperature')} placeholder="e.g. 3.2" />
          </div>
          <div className="field">
            <label>Storage type</label>
            <select className="select" value={form.storageType} onChange={set('storageType')}>
              {(meta?.storageTypes || []).map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Transport condition</label>
            <select className="select" value={form.transportCondition} onChange={set('transportCondition')}>
              {(meta?.transportConditions || []).map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Delay (hours)</label>
              <input className="input" type="number" step="0.5" min="0" value={form.transportDelayHours} onChange={set('transportDelayHours')} />
            </div>
            <div className="field">
              <label>Handling</label>
              <select className="select" value={form.handlingCondition} onChange={set('handlingCondition')}>
                {(meta?.handlingConditions || ['Good', 'Fair', 'Poor']).map((h) => <option key={h}>{h}</option>)}
              </select>
            </div>
          </div>
          <button className="btn btn-primary" disabled={busy} style={{ marginTop: 8 }}>
            {busy ? 'Saving…' : 'Register Batch'}
          </button>
        </div>
      </form>
    </div>
  );
}
