import { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { api, API_BASE, fmtINR, getToken } from '../api';
import { useAuth } from '../context/AuthContext';
import RiskBadge from '../components/RiskBadge';

export default function Tools() {
  const [tab, setTab] = useState('simulator');
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Tools</h1>
          <p>What-If simulator, economic loss calculator, and CSV/printable reports.</p>
        </div>
      </div>

      <div className="tabs">
        <button className={`tab ${tab === 'simulator' ? 'active' : ''}`} onClick={() => setTab('simulator')}>What-If Simulator</button>
        <button className={`tab ${tab === 'economics' ? 'active' : ''}`} onClick={() => setTab('economics')}>Economics</button>
        <button className={`tab ${tab === 'reports' ? 'active' : ''}`} onClick={() => setTab('reports')}>Reports</button>
      </div>

      {tab === 'simulator' && <SimulatorTab />}
      {tab === 'economics' && <EconomicsTab />}
      {tab === 'reports' && <ReportsTab />}
    </div>
  );
}

function SimulatorTab() {
  const { notify } = useAuth();
  const [batches, setBatches] = useState([]);
  const [meta, setMeta] = useState(null);
  const [batchCode, setBatchCode] = useState('');
  const [params, setParams] = useState({ hours: 12, temperature: 4, delay: 0, handling: 'Good', storageType: 'Ice (flake / slurry)', transport: 'Refrigerated truck' });
  const [result, setResult] = useState(null);

  useEffect(() => {
    Promise.all([api('/api/batches'), api('/api/batches/meta')]).then(([bList, m]) => {
      setBatches(bList);
      setMeta(m);
      if (bList.length) {
        const b = bList[0];
        setBatchCode(b.batchCode);
        setParams({
          hours: Math.round((Date.now() - new Date(b.collectionTime).getTime()) / 36e5),
          temperature: b.currentTemperature ?? 4,
          delay: b.transportDelayHours || 0,
          handling: b.handlingCondition,
          storageType: b.storageType,
          transport: b.transportCondition,
        });
      }
    });
  }, []);

  const selectBatch = (code) => {
    setBatchCode(code);
    setResult(null);
    const b = batches.find((x) => x.batchCode === code);
    if (b) {
      setParams({
        hours: Math.round((Date.now() - new Date(b.collectionTime).getTime()) / 36e5),
        temperature: b.currentTemperature ?? 4,
        delay: b.transportDelayHours || 0,
        handling: b.handlingCondition,
        storageType: b.storageType,
        transport: b.transportCondition,
      });
    }
  };

  const applyBest = () => {
    const b = batches.find((x) => x.batchCode === batchCode);
    const prof = b && meta?.profiles[b.category];
    setParams((p) => ({
      ...p,
      temperature: prof ? Math.round((prof.tempMinC + prof.tempMaxC) / 2) : 2,
      delay: 0,
      handling: 'Good',
      storageType: b?.category === 'Frozen Seafood' ? 'Freezer' : 'Ice (flake / slurry)',
      transport: 'Refrigerated truck',
    }));
  };

  const run = async () => {
    try {
      const res = await api('/api/tools/simulate', { method: 'POST', body: { batchCode, ...params } });
      setResult(res);
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  return (
    <div className="grid-main-side">
      <div className="card stack">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="card-title">Scenario Inputs</h2>
            <p className="card-sub">Nothing is ever saved to the database.</p>
          </div>
          <button type="button" className="btn btn-sm" onClick={applyBest}>Best-practice preset</button>
        </div>

        <div className="field">
          <label>Select batch</label>
          <select className="select" value={batchCode} onChange={(e) => selectBatch(e.target.value)}>
            {batches.map((b) => <option key={b.batchCode} value={b.batchCode}>{b.batchCode} — {b.productName} ({b.riskScore})</option>)}
          </select>
        </div>

        <div className="grid-3">
          <div className="field">
            <label>Hours since collection</label>
            <input className="input" type="number" min="0" value={params.hours} onChange={(e) => setParams({ ...params, hours: Number(e.target.value) })} />
          </div>
          <div className="field">
            <label>Temperature (°C)</label>
            <input className="input" type="number" step="0.5" min="-40" max="60" value={params.temperature} onChange={(e) => setParams({ ...params, temperature: Number(e.target.value) })} />
          </div>
          <div className="field">
            <label>Delay (hours)</label>
            <input className="input" type="number" min="0" step="0.5" value={params.delay} onChange={(e) => setParams({ ...params, delay: Number(e.target.value) })} />
          </div>
        </div>

        <div className="grid-3">
          <div className="field">
            <label>Storage</label>
            <select className="select" value={params.storageType} onChange={(e) => setParams({ ...params, storageType: e.target.value })}>
              {(meta?.storageTypes || []).map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Transport</label>
            <select className="select" value={params.transport} onChange={(e) => setParams({ ...params, transport: e.target.value })}>
              {(meta?.transportConditions || []).map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Handling</label>
            <select className="select" value={params.handling} onChange={(e) => setParams({ ...params, handling: e.target.value })}>
              {(meta?.handlingConditions || []).map((h) => <option key={h}>{h}</option>)}
            </select>
          </div>
        </div>

        <button className="btn btn-primary" onClick={run} disabled={!batchCode}>Run Simulation</button>
      </div>

      <div className="card stack">
        <h2 className="card-title">Comparison</h2>
        {!result ? (
          <div className="empty">Adjust conditions and click “Run Simulation”.</div>
        ) : (
          <>
            <div className="grid-2">
              <div className="notice">
                <div className="kpi-label">Current</div>
                <div style={{ marginTop: 4 }}><RiskBadge category={result.original.category} score={result.original.score} /></div>
              </div>
              <div className="notice" style={{ background: 'var(--primary-soft)' }}>
                <div className="kpi-label">Hypothetical</div>
                <div style={{ marginTop: 4 }}><RiskBadge category={result.hypothetical.category} score={result.hypothetical.score} /></div>
              </div>
            </div>
            <table>
              <thead><tr><th>Factor</th><th>Now</th><th>What-If</th></tr></thead>
              <tbody>
                {result.diffs.map((d) => (
                  <tr key={d.label}>
                    <td>{d.label}</td>
                    <td>{d.original}</td>
                    <td style={{ color: d.change < 0 ? 'var(--low)' : d.change > 0 ? 'var(--critical)' : undefined, fontWeight: d.change !== 0 ? 600 : 400 }}>
                      {d.hypothetical} {d.change !== 0 ? `(${d.change > 0 ? '+' : ''}${d.change})` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
}

function EconomicsTab() {
  const [price, setPrice] = useState('');
  const [share, setShare] = useState(50);
  const [data, setData] = useState(null);

  useEffect(() => {
    const p = new URLSearchParams({ share: String(share) });
    if (price) p.set('price', price);
    api(`/api/dashboard/economics?${p.toString()}`).then(setData).catch(() => {});
  }, [price, share]);

  if (!data) return <div className="empty">Loading economics…</div>;
  const { totals, rows } = data;

  return (
    <div className="stack">
      <div className="card row">
        <div className="field" style={{ width: 180 }}>
          <label>Override price (₹/kg)</label>
          <input className="input" type="number" min="1" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={`Default ₹${totals.defaultPrice}`} />
        </div>
        <div className="field" style={{ flex: 1, minWidth: 200 }}>
          <label>Hypothetical prevention share: {share}%</label>
          <input type="range" min="0" max="100" value={share} onChange={(e) => setShare(Number(e.target.value))} />
        </div>
      </div>

      <div className="grid-4">
        <div className="card"><div className="kpi-label">Total Batch Value</div><div className="kpi-value">{fmtINR(totals.value)}</div></div>
        <div className="card"><div className="kpi-label">Value at Risk</div><div className="kpi-value" style={{ color: 'var(--high)' }}>{fmtINR(totals.atRisk)}</div></div>
        <div className="card"><div className="kpi-label">Potential Savings</div><div className="kpi-value" style={{ color: 'var(--low)' }}>{fmtINR(totals.hypotheticalSavings)}</div></div>
        <div className="card"><div className="kpi-label">Actual Recorded Loss</div><div className="kpi-value" style={{ color: 'var(--critical)' }}>{fmtINR(totals.actualLoss)}</div><div className="kpi-note">{totals.actualLossKg} kg rejected</div></div>
      </div>

      <div className="card table-wrap">
        <table>
          <thead><tr><th>Batch</th><th>Product</th><th>Qty</th><th>Value</th><th>Risk</th><th>At Risk</th><th>Actual Loss</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.batchCode}>
                <td className="mono">{r.batchCode}</td>
                <td>{r.productName}</td>
                <td>{r.quantityKg} kg</td>
                <td>{fmtINR(r.value)}</td>
                <td><RiskBadge category={r.riskCategory} score={r.riskScore} /></td>
                <td>{fmtINR(r.atRisk)}</td>
                <td>{r.actualLoss > 0 ? fmtINR(r.actualLoss) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReportsTab() {
  const [type, setType] = useState('batches');
  const [risk, setRisk] = useState('');
  const [report, setReport] = useState(null);

  useEffect(() => {
    const p = new URLSearchParams({ type });
    if (risk) p.set('risk', risk);
    api(`/api/dashboard/reports?${p.toString()}`).then(setReport).catch(() => {});
  }, [type, risk]);

  const downloadCsv = async () => {
    const p = new URLSearchParams({ type, format: 'csv' });
    if (risk) p.set('risk', risk);
    const res = await fetch(`${API_BASE}/api/dashboard/reports?${p.toString()}`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `freshguard-${type}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="card stack">
      <div className="row no-print">
        <select className="select" style={{ width: 190 }} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="batches">Batch Report</option>
          <option value="temperatures">Temperature History</option>
          <option value="inspections">Inspection Report</option>
          <option value="economics">Economic Report</option>
        </select>
        <select className="select" style={{ width: 145 }} value={risk} onChange={(e) => setRisk(e.target.value)}>
          <option value="">All risk levels</option>
          {['Critical', 'High', 'Medium', 'Low'].map((r) => <option key={r}>{r}</option>)}
        </select>
        <div style={{ marginLeft: 'auto' }} className="row">
          <button className="btn btn-sm" onClick={downloadCsv}><Download size={14} /> Export CSV</button>
          <button className="btn btn-primary btn-sm" onClick={() => window.print()}><Printer size={14} /> Print / Save PDF</button>
        </div>
      </div>

      {!report ? (
        <div className="empty">Loading report…</div>
      ) : (
        <>
          <h2 className="card-title">{report.title} ({report.rows.length} rows)</h2>
          <div className="table-wrap">
            <table>
              <thead><tr>{report.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>
                {report.rows.slice(0, 100).map((row, idx) => (
                  <tr key={idx}>{row.map((cell, ci) => <td key={ci}>{cell}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
