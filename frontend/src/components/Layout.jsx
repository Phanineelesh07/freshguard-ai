import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Package,
  ClipboardCheck,
  Bell,
  SlidersHorizontal,
  Sparkles,
  Settings,
  LogOut,
  Menu,
  Plus,
  MapPin,
  Sun,
  Moon,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../api';

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/batches', label: 'Batches', icon: Package },
  { to: '/inspections', label: 'Inspections', icon: ClipboardCheck },
  { to: '/alerts', label: 'Alerts', icon: Bell, badge: true },
  { to: '/tools', label: 'Tools', icon: SlidersHorizontal },
  { to: '/assistant', label: 'Assistant', icon: Sparkles },
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/inspectors', label: 'Inspectors', icon: Users, adminOnly: true },
];

export default function Layout() {
  const { user, logout, notify } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [theme, setTheme] = useState(() => localStorage.getItem('fg_theme') || 'light');
  const lastAlertIdRef = useRef(null);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    localStorage.setItem('fg_theme', next);
    if (next === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  };

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    lastAlertIdRef.current = null;
    const fetchCount = () =>
      api('/api/alerts/count')
        .then((d) => {
          setUnread(d.unreadCount || 0);
          const latest = d.latestAlert;
          if (user?.role === 'inspector' && latest?._id) {
            // Skip toast on initial load; fire live toast when a new alert lands for this inspector
            if (lastAlertIdRef.current && lastAlertIdRef.current !== latest._id) {
              notify(`🔔 ${latest.title}`, latest.severity === 'critical' ? 'error' : 'ok');
            }
            lastAlertIdRef.current = latest._id;
          }
        })
        .catch(() => {});
    fetchCount();
    const intervalMs = user?.role === 'inspector' ? 20_000 : 60_000;
    const timer = setInterval(fetchCount, intervalMs);
    return () => clearInterval(timer);
  }, [user?.activeRegion, user?.role]);

  const initials = (user?.fullName || user?.username || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="shell">
      <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
        <div className="brand">
          <img src="/freshguard-logo.svg" alt="FreshGuard" className="brand-logo" />
          <div className="brand-text">
            <strong>FreshGuard-AI</strong>
            <small>Cold-chain workspace</small>
          </div>
        </div>

        <nav className="nav-list">
          {NAV.filter((n) => !n.adminOnly || user?.role === 'admin').map(({ to, label, icon: Icon, end, badge }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            >
              <Icon size={17} />
              <span>{to === '/inspections' && user?.role === 'inspector' ? 'Your Inspections' : label}</span>
              {badge && unread > 0 && <span className="nav-badge">{unread > 99 ? '99+' : unread}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="user-row">
            <div className="avatar">{initials}</div>
            <div className="user-meta">
              <strong>{user?.fullName}</strong>
              <span>{user?.role} panel</span>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              title="Sign out"
              onClick={() => {
                logout();
                navigate('/login');
              }}
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <div className={`backdrop ${menuOpen ? 'open' : ''}`} onClick={() => setMenuOpen(false)} />

      <div className="main-area">
        <header className="topbar">
          <button className="menu-btn" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu size={18} />
          </button>
          <span className="topbar-title">
            {NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)))?.label ||
              'Batch Workspace'}
          </span>
          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-sm"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-label="Toggle dark theme"
            >
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              <span className="d-none-sm">{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            {user?.activeRegion && (
              user.role === 'admin' ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => navigate('/admin/select-region')}
                  title="Switch Indian region"
                >
                  <MapPin size={14} color="var(--primary)" />
                  {user.activeRegion}
                </button>
              ) : (
                <span className="badge badge-neutral">
                  <MapPin size={12} /> {user.activeRegion}
                </span>
              )
            )}
            {user?.role === 'admin' && (
              <button className="btn btn-primary btn-sm" onClick={() => navigate('/batches/new')}>
                <Plus size={15} />
                New Batch
              </button>
            )}
          </div>
        </header>

        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
