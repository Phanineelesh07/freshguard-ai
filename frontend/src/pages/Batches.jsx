import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Plus } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import RiskBadge from '../components/RiskBadge';

export default function Batches() {
  const { user } = useAuth();
  const [batches, setBatches] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [risk, setRisk] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('risk');

  useEffect(() => {
    api('/api/batches/meta').then(setMeta).catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (risk) params.set('risk', risk);
    if (status) params.set('status', status);
    params.set('sort', sort);
    api(`/api/batches?${params.toString()}`)
      .then(setBatches)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [q, risk, status, sort, user?.activeRegion]);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Batches</h1>
          <p>Click any batch to manage risk, temperatures, inspections, journey, and QR passport in one place.</p>
        </div>
        {user?.role === 'admin' && (
          <Link to="/batches/new" className="btn btn-primary">
            <Plus size={15} /> Register Batch
          </Link>
        )}
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 180 }}>
            <Search size={15} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Search ID, product, location, supplier…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <select className="select" style={{ width: 140 }} value={risk} onChange={(e) => setRisk(e.target.value)}>
            <option value="">All risk levels</option>
            {['Critical', 'High', 'Medium', 'Low'].map((r) => <option key={r}>{r}</option>)}
          </select>
          <select className="select" style={{ width: 145 }} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {(meta?.statuses || []).map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className="select" style={{ width: 135 }} value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="risk">Sort: Risk</option>
            <option value="newest">Sort: Newest</option>
            <option value="oldest">Sort: Oldest</option>
            <option value="quantity">Sort: Quantity</option>
          </select>
        </div>

        {loading ? (
          <div className="empty">Loading batches…</div>
        ) : batches.length === 0 ? (
          <div className="empty">No matching batches found.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Batch ID</th>
                  <th>Product</th>
                  <th>Qty</th>
                  <th>Temp</th>
                  <th>Storage</th>
                  <th>Status</th>
                  <th>Risk</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => {
                  const hot = b.currentTemperature !== null && b.currentTemperature > b.thresholdC;
                  return (
                    <tr key={b._id}>
                      <td>
                        <div className="row" style={{ gap: 6 }}>
                          <Link to={`/batches/${b.batchCode}`} className="mono" style={{ color: 'var(--primary)', fontWeight: 600 }}>
                            {b.batchCode}
                          </Link>
                          {b.isDemo && <span className="badge badge-demo">DEMO</span>}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{b.productName}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {b.sourceLocation}{user?.activeRegion === 'All India' && b.region ? ` · ${b.region}` : ''}
                        </div>
                      </td>
                      <td>{b.quantityKg} kg</td>
                      <td style={{ color: hot ? 'var(--critical)' : undefined, fontWeight: hot ? 600 : 400 }}>
                        {b.currentTemperature !== null ? `${b.currentTemperature.toFixed(1)}°C` : '—'}
                      </td>
                      <td style={{ fontSize: 12.5 }}>{b.storageType}</td>
                      <td><span className="badge badge-neutral">{b.status}</span></td>
                      <td><RiskBadge category={b.riskCategory} score={b.riskScore} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
