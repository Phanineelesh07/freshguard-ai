import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MapPin, ArrowLeft, ChevronRight, Globe } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';

export default function SelectRegion() {
  const { user, switchRegion, notify } = useAuth();
  const navigate = useNavigate();
  const [regions, setRegions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const isLoggedAdmin = user?.role === 'admin';

  useEffect(() => {
    api('/api/auth/regions', { auth: false })
      .then(setRegions)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const choose = async (regionName) => {
    if (isLoggedAdmin) {
      setBusy(regionName);
      try {
        await switchRegion(regionName);
        notify(`Switched Admin Panel to ${regionName}`);
        navigate('/');
      } catch (e) {
        notify(e.message, 'error');
      } finally {
        setBusy('');
      }
      return;
    }
    navigate(`/login?panel=admin&region=${encodeURIComponent(regionName)}`);
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', padding: '32px 20px' }}>
      <div style={{ maxWidth: 920, margin: '0 auto' }} className="stack">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <Link
              to={isLoggedAdmin ? '/' : '/login'}
              className="btn btn-ghost btn-sm"
              style={{ paddingLeft: 0, marginBottom: 6 }}
            >
              <ArrowLeft size={14} /> {isLoggedAdmin ? 'Back to dashboard' : 'Back to login'}
            </Link>
            <div className="row" style={{ gap: 10, marginBottom: 4 }}>
              <img src="/freshguard-logo.svg" alt="FreshGuard" className="brand-logo" />
              <h1 style={{ fontSize: 22, margin: 0 }}>Admin Panel — Select Indian Region</h1>
            </div>
            <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: 13.5 }}>
              {isLoggedAdmin
                ? 'Choose a region to switch your Admin view to that region’s live batches, inspections, and alerts.'
                : 'Select your region first, then sign in as Admin to access only that region’s information.'}
            </p>
          </div>
        </div>

        {error && <div className="error-box">{error}</div>}

        {loading ? (
          <div className="empty">Loading Indian regions…</div>
        ) : (
          <div className="grid-3">
            {regions.map((r) => {
              const isAll = r.name === 'All India';
              const isCurrent = isLoggedAdmin && user?.activeRegion === r.name;
              return (
                <button
                  key={r.name}
                  type="button"
                  disabled={busy === r.name}
                  onClick={() => choose(r.name)}
                  className="card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    borderColor: isCurrent ? 'var(--primary)' : isAll ? '#99f6e4' : 'var(--border)',
                    background: isCurrent || isAll ? 'var(--primary-soft)' : 'var(--surface)',
                    transition: 'border-color 0.15s ease, transform 0.12s ease',
                  }}
                >
                  <div className="row" style={{ justifyContent: 'space-between', width: '100%' }}>
                    <span className="badge badge-neutral" style={{ background: '#fff' }}>
                      {isAll ? <Globe size={12} /> : <MapPin size={12} />}
                      {r.zone}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--primary)' }}>
                      {r.batchCount} {r.batchCount === 1 ? 'batch' : 'batches'}
                    </span>
                  </div>

                  <div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>{r.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>{r.hubs}</div>
                  </div>

                  <div
                    className="row"
                    style={{
                      marginTop: 'auto',
                      justifyContent: 'space-between',
                      width: '100%',
                      paddingTop: 6,
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: 'var(--primary-hover)',
                    }}
                  >
                    <span>
                      {busy === r.name
                        ? 'Opening…'
                        : isCurrent
                        ? 'Active region'
                        : isLoggedAdmin
                        ? 'Switch to region'
                        : 'Continue to Admin Login'}
                    </span>
                    <ChevronRight size={15} />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
