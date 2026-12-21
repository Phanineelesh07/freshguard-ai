import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, AlertTriangle, Search } from 'lucide-react';
import { api, fmtDate } from '../api';
import { useAuth } from '../context/AuthContext';
import RiskBadge from '../components/RiskBadge';

function formatDueStatus(dueAt, completed) {
  if (completed) return { text: 'Completed', cls: 'badge-neutral', overdue: false };
  if (!dueAt) return { text: 'Not set', cls: 'badge-neutral', overdue: false };
  const diffMs = new Date(dueAt).getTime() - Date.now();
  const absHrs = Math.abs(diffMs) / 36e5;
  const label = absHrs < 1 ? `${Math.max(1, Math.round(absHrs * 60))}m` : `${absHrs.toFixed(1)}h`;
  if (diffMs < 0) return { text: `Overdue ${label}`, cls: 'badge-critical', overdue: true };
  if (absHrs <= 2) return { text: `Due in ${label}`, cls: 'badge-high', overdue: false };
  return { text: `Due in ${label}`, cls: 'badge-low', overdue: false };
}

export default function Inspections() {
  const { notify, user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [data, setData] = useState(null);
  const [inspectors, setInspectors] = useState([]);
  // Inspectors land directly on their assigned "Your Inspections" section
  const [status, setStatus] = useState(() => (user?.role === 'inspector' ? 'mine' : 'open'));
  const [risk, setRisk] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [deadlineRow, setDeadlineRow] = useState(null);
  const [deadlineForm, setDeadlineForm] = useState({ targetDelayHours: 2, inspectorId: '' });
  const [form, setForm] = useState({});

  const load = () => {
    const p = new URLSearchParams({ status });
    if (risk) p.set('risk', risk);
    api(`/api/inspections?${p.toString()}`)
      .then(setData)
      .catch((e) => notify(e.message, 'error'));
  };

  useEffect(load, [status, risk, user?.activeRegion]);

  useEffect(() => {
    if (isAdmin) {
      api('/api/inspections/inspectors')
        .then(setInspectors)
        .catch(() => {});
    }
  }, [isAdmin]);

  // Instant local search filtering (batch ID, product, inspector, location)
  const visibleRows = useMemo(() => {
    const rows = data?.rows || [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        (r.batchCode || '').toLowerCase().includes(q) ||
        (r.batch?.productName || '').toLowerCase().includes(q) ||
        (r.inspector || '').toLowerCase().includes(q) ||
        (r.batch?.sourceLocation || '').toLowerCase().includes(q)
    );
  }, [data, search]);

  const openEdit = (row) => {
    setEditing(row);
    setForm({
      status: row.status,
      inspector: row.inspector || (user?.role === 'inspector' ? user.fullName : ''),
      outcome: row.outcome || '',
      rejectedKg: row.rejectedKg || 0,
      notes: row.notes || '',
    });
  };

  const openDeadline = (row) => {
    setDeadlineRow(row);
    const matched = inspectors.find(
      (i) => i._id === row.inspectorId || i.fullName.toLowerCase() === (row.inspector || '').toLowerCase()
    );
    setDeadlineForm({
      targetDelayHours: row.targetDelayHours || 4,
      inspectorId: matched?._id || '',
    });
  };

  const save = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/inspections/${editing._id}`, { method: 'PUT', body: form });
      notify(`Updated inspection for ${editing.batchCode}`);
      setEditing(null);
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const saveDeadline = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/inspections/${deadlineRow._id}/deadline`, {
        method: 'PATCH',
        body: {
          targetDelayHours: Number(deadlineForm.targetDelayHours),
          inspectorId: deadlineForm.inspectorId,
        },
      });
      const chosen = inspectors.find((i) => i._id === deadlineForm.inspectorId);
      notify(
        chosen
          ? `Assigned ${deadlineRow.batchCode} to ${chosen.fullName} (${deadlineForm.targetDelayHours}h)`
          : `Updated ${deadlineForm.targetDelayHours}h deadline for ${deadlineRow.batchCode}`
      );
      setDeadlineRow(null);
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const overdueRows = (data?.rows || []).filter((r) => r.isOverdue);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>{!isAdmin && status === 'mine' ? 'Your Inspections' : 'Inspection Queue'}</h1>
          <p>
            {isAdmin
              ? 'Deadlines are auto-assigned by risk level. Click “Set Time” to select an inspector & deadline.'
              : status === 'mine'
              ? `Batches assigned directly to you (${user?.fullName}) by Admin, with exact inspection deadlines.`
              : 'Each batch shows the exact time you must inspect by. Overdue batches raise alerts automatically.'}
          </p>
        </div>
      </div>

      {/* Automatic delay alert banner */}
      {overdueRows.length > 0 && (
        <div
          className="error-box"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}
        >
          <div className="row" style={{ gap: 8 }}>
            <AlertTriangle size={16} />
            <strong>
              {overdueRows.length} {overdueRows.length === 1 ? 'inspection is' : 'inspections are'} overdue — immediate check required
            </strong>
            <span style={{ fontSize: 12.5 }}>
              ({overdueRows.slice(0, 3).map((r) => r.batchCode).join(', ')}{overdueRows.length > 3 ? '…' : ''})
            </span>
          </div>
          <Link to="/alerts" className="btn btn-sm" style={{ background: 'var(--surface)', color: 'var(--critical)', borderColor: 'rgba(239,68,68,0.45)' }}>
            View Delay Alerts
          </Link>
        </div>
      )}

      {data && (
        <div className="grid-4">
          <div className="card"><div className="kpi-label">Pending</div><div className="kpi-value">{data.counts.Pending}</div></div>
          <div className="card"><div className="kpi-label">In Progress</div><div className="kpi-value">{data.counts['In Progress']}</div></div>
          <div className="card">
            <div className="kpi-label">Overdue (Delayed)</div>
            <div className="kpi-value" style={{ color: data.counts.Overdue > 0 ? 'var(--critical)' : undefined }}>
              {data.counts.Overdue || 0}
            </div>
          </div>
          <div className="card"><div className="kpi-label">Completed</div><div className="kpi-value">{data.counts.Completed}</div></div>
        </div>
      )}

      <div className="card">
        <div className="row" style={{ marginBottom: 14, gap: 8 }}>
          {!isAdmin && (
            <button
              className={`btn btn-sm ${status === 'mine' ? 'btn-primary' : ''}`}
              onClick={() => setStatus('mine')}
            >
              Your Inspections{data?.counts?.Mine !== undefined ? ` (${data.counts.Mine})` : ''}
            </button>
          )}
          {['open', 'Pending', 'In Progress', 'Completed', 'all'].map((s) => (
            <button key={s} className={`btn btn-sm ${status === s ? 'btn-primary' : ''}`} onClick={() => setStatus(s)}>
              {s === 'open' ? 'Open Queue' : s === 'all' ? 'All' : s}
            </button>
          ))}

          {/* Search bar placed directly before "All risks" */}
          <div style={{ position: 'relative', marginLeft: 'auto', width: 220, maxWidth: '100%' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 30, paddingTop: 6, paddingBottom: 6, fontSize: 12.5 }}
              placeholder="Search batch, product, inspector…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select className="select" style={{ width: 130, paddingTop: 6, paddingBottom: 6, fontSize: 12.5 }} value={risk} onChange={(e) => setRisk(e.target.value)}>
            <option value="">All risks</option>
            {['Critical', 'High', 'Medium', 'Low'].map((r) => <option key={r}>{r}</option>)}
          </select>
        </div>

        {!data ? (
          <div className="empty">Loading queue…</div>
        ) : visibleRows.length === 0 ? (
          <div className="empty">
            {status === 'mine'
              ? 'No inspections assigned to you yet. When Admin assigns a batch to you, it will appear here.'
              : 'No inspections match your search or filter.'}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Batch</th>
                  <th>Product</th>
                  <th>Risk</th>
                  <th>Inspector</th>
                  <th>Inspect By (Deadline)</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((r) => {
                  const due = formatDueStatus(r.dueAt, r.status === 'Completed');
                  return (
                    <tr key={r._id} className={due.overdue ? 'row-overdue' : undefined}>
                      <td>
                        <Link to={`/batches/${r.batchCode}`} className="mono" style={{ color: 'var(--primary)', fontWeight: 600 }}>
                          {r.batchCode}
                        </Link>
                      </td>
                      <td>{r.batch.productName} <span style={{ color: 'var(--text-muted)' }}>({r.batch.quantityKg} kg)</span></td>
                      <td><RiskBadge category={r.batch.riskCategory} score={r.batch.riskScore} /></td>
                      <td>{r.inspector || <span style={{ color: 'var(--text-muted)' }}>Unassigned</span>}</td>
                      <td>
                        <div className="row" style={{ gap: 6 }}>
                          <span className={`badge ${due.cls}`}>
                            <Clock size={11} /> {due.text}
                          </span>
                          {r.assignedByAdmin && (
                            <span className="badge badge-demo" title="Custom deadline set by Admin">Admin</span>
                          )}
                        </div>
                        {r.dueAt && r.status !== 'Completed' && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                            By {fmtDate(r.dueAt)} ({r.targetDelayHours}h limit)
                          </div>
                        )}
                      </td>
                      <td>
                        <span className="badge badge-neutral">{r.status}</span>
                        {r.outcome && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                            {r.outcome}{r.rejectedKg ? ` (${r.rejectedKg} kg rej.)` : ''}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="row" style={{ justifyContent: 'flex-end', gap: 6, flexWrap: 'nowrap' }}>
                          {isAdmin && r.status !== 'Completed' && (
                            <button className="btn btn-sm" onClick={() => openDeadline(r)}>Set Time</button>
                          )}
                          {/* Update button hidden in Admin Panel; shown for Inspector */}
                          {!isAdmin && (
                            <button className="btn btn-primary btn-sm" onClick={() => openEdit(r)}>Update</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Admin: Assign Inspection Delay Time & Inspector */}
      {deadlineRow && (
        <div className="modal-backdrop" onClick={() => setDeadlineRow(null)}>
          <form className="modal stack" onClick={(e) => e.stopPropagation()} onSubmit={saveDeadline}>
            <div>
              <h2 className="card-title">Assign Inspection Deadline — {deadlineRow.batchCode}</h2>
              <p className="card-sub">
                Inspector will see this deadline and receive an AI Assistant delay alert if missed.
              </p>
            </div>
            <div className="field">
              <label>Quick presets (hours from now)</label>
              <div className="row">
                {[1, 2, 4, 6, 12, 24].map((h) => (
                  <button
                    key={h}
                    type="button"
                    className={`btn btn-sm ${Number(deadlineForm.targetDelayHours) === h ? 'btn-primary' : ''}`}
                    onClick={() => setDeadlineForm({ ...deadlineForm, targetDelayHours: h })}
                  >
                    {h}h
                  </button>
                ))}
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Inspect within (hours) *</label>
                <input
                  className="input"
                  type="number"
                  min="0.25"
                  max="168"
                  step="0.25"
                  value={deadlineForm.targetDelayHours}
                  onChange={(e) => setDeadlineForm({ ...deadlineForm, targetDelayHours: e.target.value })}
                  required
                />
              </div>
              <div className="field">
                <label>Assign Inspector ({deadlineRow.batch?.region || 'Regional'})</label>
                <select
                  className="select"
                  value={deadlineForm.inspectorId}
                  onChange={(e) => setDeadlineForm({ ...deadlineForm, inspectorId: e.target.value })}
                >
                  <option value="">-- Unassigned --</option>
                  {(() => {
                    const batchRegion = (deadlineRow.batch?.region || 'Andhra Pradesh').toLowerCase();
                    const same = inspectors.filter((i) => (i.region || '').toLowerCase() === batchRegion);
                    const others = inspectors.filter((i) => (i.region || '').toLowerCase() !== batchRegion);
                    return (
                      <>
                        {same.length > 0 && (
                          <optgroup label={`${deadlineRow.batch?.region || 'Andhra Pradesh'} Inspectors`}>
                            {same.map((insp) => (
                              <option key={insp._id} value={insp._id}>
                                {insp.fullName} (@{insp.username})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {others.length > 0 && (
                          <optgroup label="Other State Regions">
                            {others.map((insp) => (
                              <option key={insp._id} value={insp._id}>
                                {insp.fullName} — {insp.region} (@{insp.username})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </>
                    );
                  })()}
                </select>
              </div>
            </div>
            <div className="notice" style={{ fontSize: 12 }}>
              New deadline: <strong>{fmtDate(new Date(Date.now() + Number(deadlineForm.targetDelayHours || 0) * 36e5))}</strong>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setDeadlineRow(null)}>Cancel</button>
              <button className="btn btn-primary">Assign Deadline</button>
            </div>
          </form>
        </div>
      )}

      {/* Update Inspection Status / Outcome (Inspector) */}
      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <form className="modal stack" onClick={(e) => e.stopPropagation()} onSubmit={save}>
            <div>
              <h2 className="card-title">Update Inspection — {editing.batchCode}</h2>
              {editing.dueAt && editing.status !== 'Completed' && (
                <p className="card-sub">
                  Inspect by: <strong>{fmtDate(editing.dueAt)}</strong> ({editing.targetDelayHours}h limit
                  {editing.assignedByAdmin ? ' · set by Admin' : ' · auto-assigned'})
                </p>
              )}
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Status</label>
                <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  {(data?.statuses || []).map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Inspector</label>
                <input className="input" value={form.inspector} onChange={(e) => setForm({ ...form, inspector: e.target.value })} placeholder="Name" />
              </div>
            </div>
            {form.status === 'Completed' && (
              <div className="grid-2">
                <div className="field">
                  <label>Outcome *</label>
                  <select className="select" value={form.outcome} onChange={(e) => setForm({ ...form, outcome: e.target.value })} required>
                    <option value="">Select outcome</option>
                    {(data?.outcomes || []).map((o) => <option key={o}>{o}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>Rejected (kg, max {editing.batch.quantityKg})</label>
                  <input className="input" type="number" min="0" max={editing.batch.quantityKg} step="0.1" value={form.rejectedKg} onChange={(e) => setForm({ ...form, rejectedKg: e.target.value })} />
                </div>
              </div>
            )}
            <div className="field">
              <label>Notes</label>
              <textarea className="textarea" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setEditing(null)}>Cancel</button>
              <button className="btn btn-primary">Save</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
