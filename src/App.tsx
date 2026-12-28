import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Routes, Route, NavLink, Navigate, Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  HandCoins,
  ReceiptText,
  LogOut,
  Target,
  MapPinned,
  Search,
  FileBarChart2,
  UserCog,
  UserCheck,
  UserX,
  CalendarCheck,
  ShieldCheck,
  Settings as SettingsIcon,
  Building2,
  KeyRound,
  Menu,
  X,
  Plus,
  ChevronRight,
  Bell,
  RefreshCw,
  Sun,
  Moon,
  HeartHandshake,
  ClipboardList,
} from 'lucide-react';
import { AuthProvider, useAuth, RequireAuth, RequireRole, changeOwnPassword, signOutUser } from './lib/auth';
import { getChurchName, listPasswordResetRequests } from './lib/db';
import { notifyDataChanged } from './lib/demoData';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoadingScreen } from './components/LoadingScreen';
import { Modal } from './components/Modal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { useTheme } from './lib/theme';
import { ROLE_LABELS, type AppRole } from './lib/types';

import Login from './pages/Login';
import VerifyReceipt from './pages/VerifyReceipt';
import Dashboard from './pages/Dashboard';
import MemberPortal from './pages/MemberPortal';
import Attendance from './pages/Attendance';
import Absences from './pages/Absences';
import PastoralVisits from './pages/PastoralVisits';
import DeaconMembers from './pages/DeaconMembers';
import DeaconRoster from './pages/DeaconRoster';
import Members from './pages/Members';
import MemberDetail from './pages/MemberDetail';
import Neighborhoods from './pages/Neighborhoods';
import Campaigns from './pages/Campaigns';
import Payments from './pages/Payments';
import Receipts from './pages/Receipts';
import Recovery from './pages/Recovery';
import Reports from './pages/Reports';
import UsersPage from './pages/Users';
import Audit from './pages/Audit';
import SettingsPage from './pages/Settings';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: AppRole[];
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const STAFF_ROLES: AppRole[] = ['super_admin', 'admin', 'treasurer', 'collector', 'neighborhood_manager', 'auditor'];
const COLLECTOR_ROLES: AppRole[] = ['super_admin', 'admin', 'treasurer', 'collector'];
const REPORT_ROLES: AppRole[] = ['super_admin', 'admin', 'treasurer', 'auditor'];
const ATTENDANCE_SUPERVISOR_ROLES: AppRole[] = ['super_admin', 'admin', 'neighborhood_manager'];

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Espace membre',
    items: [{ to: '/', label: 'Mon espace', icon: UserCheck, roles: ['member'] }],
  },
  {
    label: 'Diaconat & accueil',
    items: [
      { to: '/', label: 'Présences aux cultes', icon: CalendarCheck, roles: ['deacon'] },
      { to: '/absences', label: 'Suivi des absences', icon: UserX, roles: ['deacon'] },
      { to: '/visits', label: 'Visites pastorales', icon: HeartHandshake, roles: ['deacon'] },
      { to: '/roster', label: 'Tour de service', icon: ClipboardList, roles: ['deacon'] },
      { to: '/directory', label: 'Annuaire des membres', icon: Users, roles: ['deacon'] },
    ],
  },
  {
    label: "Vue d'ensemble",
    items: [{ to: '/', label: 'Tableau de bord', icon: LayoutDashboard, roles: STAFF_ROLES }],
  },
  {
    label: 'Opérations',
    items: [
      { to: '/payments', label: 'Encaissements', icon: HandCoins, roles: COLLECTOR_ROLES },
      { to: '/receipts', label: 'Reçus', icon: ReceiptText, roles: STAFF_ROLES },
    ],
  },
  {
    label: 'Communauté & suivi',
    items: [
      { to: '/members', label: 'Membres', icon: Users, roles: STAFF_ROLES },
      { to: '/attendance', label: 'Présences aux cultes', icon: CalendarCheck, roles: ATTENDANCE_SUPERVISOR_ROLES },
      { to: '/absences', label: 'Suivi des absences', icon: UserX, roles: ATTENDANCE_SUPERVISOR_ROLES },
      { to: '/visits', label: 'Visites pastorales', icon: HeartHandshake, roles: ATTENDANCE_SUPERVISOR_ROLES },
      { to: '/roster', label: 'Tour de service', icon: ClipboardList, roles: ATTENDANCE_SUPERVISOR_ROLES },
      { to: '/campaigns', label: 'Campagnes', icon: Target, roles: STAFF_ROLES },
      { to: '/recovery', label: 'Recouvrement', icon: Search, roles: STAFF_ROLES },
      { to: '/neighborhoods', label: 'Quartiers & groupes', icon: MapPinned, roles: ['super_admin', 'admin', 'treasurer'] },
    ],
  },
  {
    label: 'Administration',
    items: [
      { to: '/reports', label: 'Rapports', icon: FileBarChart2, roles: REPORT_ROLES },
      { to: '/audit', label: "Journal d'audit", icon: ShieldCheck, roles: REPORT_ROLES },
      { to: '/users', label: 'Utilisateurs', icon: UserCog, roles: ['super_admin'] },
      { to: '/settings', label: 'Paramètres', icon: SettingsIcon, roles: ['super_admin', 'admin'] },
    ],
  },
];

function getBreadcrumb(pathname: string, role?: AppRole): { group: string; page: string } {
  if (role === 'member') {
    return { group: 'Espace membre', page: 'Mon espace' };
  }
  if (role === 'deacon') {
    if (pathname.startsWith('/absences')) return { group: 'Diaconat & accueil', page: 'Suivi des absences' };
    if (pathname.startsWith('/visits')) return { group: 'Diaconat & accueil', page: 'Visites pastorales' };
    if (pathname.startsWith('/roster')) return { group: 'Diaconat & accueil', page: 'Tour de service' };
    if (pathname.startsWith('/directory')) return { group: 'Diaconat & accueil', page: 'Annuaire des membres' };
    return { group: 'Diaconat & accueil', page: 'Présences aux cultes' };
  }
  if (pathname.startsWith('/members/')) {
    return { group: 'Communauté & suivi', page: 'Fiche membre' };
  }
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (item.roles.includes('member') && !item.roles.includes('super_admin')) continue;
      if (item.roles.includes('deacon') && !item.roles.includes('super_admin')) continue;
      if (item.to === '/' ? pathname === '/' : pathname.startsWith(item.to)) {
        return { group: group.label, page: item.label };
      }
    }
  }
  return { group: "Vue d'ensemble", page: 'Tableau de bord' };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'EC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatToday(): string {
  const label = new Date().toLocaleDateString('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (next !== confirm) {
      setError('Les deux nouveaux mots de passe ne correspondent pas.');
      return;
    }
    setBusy(true);
    try {
      await changeOwnPassword(current, next);
      setInfo('Votre mot de passe a été mis à jour.');
      setCurrent('');
      setNext('');
      setConfirm('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('invalid-credential') || msg.includes('wrong-password')) {
        setError('Le mot de passe actuel est incorrect.');
      } else {
        setError(msg || 'Impossible de modifier le mot de passe.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Changer mon mot de passe" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
        <div className="form-grid">
          <label className="span-2">
            Mot de passe actuel
            <input type="password" required value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
          </label>
          <label>
            Nouveau mot de passe (min. 6)
            <input type="password" required minLength={6} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
          </label>
          <label>
            Confirmer le nouveau mot de passe
            <input type="password" required minLength={6} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
          </label>
        </div>
        {error && <p className="form-error">{error}</p>}
        {info && <p className="form-info">{info}</p>}
        <footer className="modal-actions">
          <button type="button" onClick={onClose}>
            Fermer
          </button>
          <button className="primary" type="submit" disabled={busy}>
            {busy ? 'Mise à jour…' : 'Enregistrer'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { authReady, profile, email, isPasswordUser } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [pendingResets, setPendingResets] = useState(0);
  const [churchName, setChurchName] = useState<string>('');
  const accountRef = useRef<HTMLDivElement | null>(null);
  const location = useLocation();

  const isSuperAdmin = profile?.role === 'super_admin';
  const isMember = profile?.role === 'member';
  const isDeacon = profile?.role === 'deacon';

  useEffect(() => {
    setDrawerOpen(false);
    setAccountOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!authReady || !profile?.church_id) return;
    const churchId = profile.church_id;
    const onOnline = () => {
      void import('./lib/offlineQueue').then((m) => m.syncQueuedPayments(churchId));
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [authReady, profile?.church_id]);

  useEffect(() => {
    if (!authReady || !profile?.church_id) {
      setChurchName('');
      return;
    }
    let active = true;
    const loadChurch = () => {
      getChurchName(profile.church_id)
        .then((name) => {
          if (active) setChurchName(name);
        })
        .catch(() => {
          if (active) setChurchName('');
        });
    };
    loadChurch();
    window.addEventListener('ec:data-changed', loadChurch);
    return () => {
      active = false;
      window.removeEventListener('ec:data-changed', loadChurch);
    };
  }, [authReady, profile?.church_id]);

  useEffect(() => {
    if (!accountOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountOpen]);

  useEffect(() => {
    if (!authReady || !isSuperAdmin || !profile?.church_id) {
      setPendingResets(0);
      return;
    }
    let active = true;
    const loadResets = () => {
      listPasswordResetRequests(profile.church_id)
        .then((rows) => {
          if (active) setPendingResets(rows.length);
        })
        .catch(() => {
          if (active) setPendingResets(0);
        });
    };
    loadResets();
    window.addEventListener('ec:data-changed', loadResets);
    return () => {
      active = false;
      window.removeEventListener('ec:data-changed', loadResets);
    };
  }, [authReady, isSuperAdmin, profile?.church_id, location.pathname]);

  const displayName = profile?.full_name || profile?.username || email || 'Session';
  const roleLabel = profile?.role ? ROLE_LABELS[profile.role] : 'Utilisateur';
  const initials = getInitials(displayName);
  const canCollect = !!profile && COLLECTOR_ROLES.includes(profile.role);
  const canReadReports = !!profile && REPORT_ROLES.includes(profile.role);
  const isDark = theme === 'dark';
  const breadcrumb = getBreadcrumb(location.pathname, profile?.role);

  function handleRefresh() {
    notifyDataChanged();
    setAccountOpen(false);
  }

  return (
    <div className="shell">
      <div
        className={`sidebar-backdrop${drawerOpen ? ' is-open' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />
      <aside className={`sidebar${drawerOpen ? ' is-open' : ''}`}>
        <div className="sidebar-brand">
          <Link to="/" className="brand" style={{ textDecoration: 'none' }}>
            <span className="brand-mark">
              <Building2 size={16} />
            </span>
            <span>
              Eglise<span>Collecte</span>
            </span>
          </Link>
          <button
            type="button"
            className="mobile-close-btn"
            onClick={() => setDrawerOpen(false)}
            aria-label="Fermer le menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-scroll" aria-label="Navigation principale">
          {NAV_GROUPS.map((group) => {
            const visibleItems = group.items.filter(
              (item) => !!profile && item.roles.includes(profile.role),
            );
            if (!visibleItems.length) return null;
            return (
              <div key={group.label} className="nav-group">
                <div className="nav-group-label">{group.label}</div>
                {visibleItems.map(({ to, label, icon: Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={to === '/'}
                    className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
                  >
                    <Icon size={17} strokeWidth={1.8} />
                    <span>{label}</span>
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <div className="avatar-initials" aria-hidden="true">
              {initials}
            </div>
            <div className="sidebar-user-meta">
              <div className="sidebar-user-name">{displayName}</div>
              <div className="sidebar-user-role">
                {roleLabel}
                {churchName ? ` · ${churchName}` : ''}
              </div>
            </div>
          </div>
          <div className="sidebar-actions">
            <PWAInstallButton />
            {isPasswordUser && (
              <button type="button" className="sidebar-action-btn" onClick={() => setShowPwdModal(true)}>
                <KeyRound size={15} />
                <span>Changer mon mot de passe</span>
              </button>
            )}
            <button type="button" className="sidebar-action-btn" onClick={() => signOutUser()}>
              <LogOut size={15} />
              <span>Déconnexion</span>
            </button>
          </div>
        </div>
      </aside>

      <div className="workspace">
        <div className="topbar">
          <div className="topbar-left">
            <Link to="/" className="topbar-brand-mobile">
              <span className="brand-mark" style={{ width: 28, height: 28 }}>
                <Building2 size={15} />
              </span>
              <span>
                Eglise<span>Collecte</span>
              </span>
            </Link>
            <div className="breadcrumb" aria-label="Fil d'Ariane">
              <span>{breadcrumb.group}</span>
              <span className="breadcrumb-sep" aria-hidden="true">
                <ChevronRight size={14} />
              </span>
              <span className="breadcrumb-current">{breadcrumb.page}</span>
            </div>
          </div>

          <div className="topbar-right">
            <span className="topbar-date">{formatToday()}</span>
            {canCollect && !location.pathname.startsWith('/payments') && (
              <Link to="/payments" className="btn primary btn-sm topbar-new-cta">
                <Plus size={15} />
                <span>Nouvel encaissement</span>
              </Link>
            )}
            {isDeacon && location.pathname !== '/' && (
              <Link to="/" className="btn primary btn-sm topbar-new-cta">
                <CalendarCheck size={15} />
                <span>Appel de présence</span>
              </Link>
            )}
            {isSuperAdmin && pendingResets > 0 && (
              <Link
                to="/users"
                className="notif-btn"
                aria-label={`${pendingResets} demande(s) de mot de passe en attente`}
                title={`${pendingResets} demande(s) de mot de passe en attente`}
              >
                <Bell size={16} />
                <span className="notif-badge">{pendingResets > 9 ? '9+' : pendingResets}</span>
              </Link>
            )}

            <div className="account-menu" ref={accountRef}>
              <button
                type="button"
                className="account-avatar-btn"
                onClick={() => setAccountOpen((open) => !open)}
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                aria-label="Menu du compte"
                title={displayName}
              >
                {initials}
              </button>

              {accountOpen && (
                <div className="account-popover" role="menu">
                  <div className="account-popover-head">
                    <div className="account-popover-avatar" aria-hidden="true">
                      {initials}
                    </div>
                    <div className="account-popover-meta">
                      <div className="account-popover-name">{displayName}</div>
                      <div className="account-popover-role">
                        {roleLabel}
                        {churchName ? ` · ${churchName}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="account-popover-list">
                    <button type="button" className="account-popover-item" role="menuitem" onClick={handleRefresh}>
                      <RefreshCw size={16} className="account-icon-cyan" />
                      <span>Actualiser les données</span>
                    </button>
                    {isDeacon && (
                      <>
                        <Link to="/" className="account-popover-item" role="menuitem">
                          <CalendarCheck size={16} className="account-icon-cyan" />
                          <span>Présences aux cultes</span>
                        </Link>
                        <Link to="/absences" className="account-popover-item" role="menuitem">
                          <UserX size={16} className="account-icon-amber" />
                          <span>Suivi des absences</span>
                        </Link>
                        <Link to="/visits" className="account-popover-item" role="menuitem">
                          <HeartHandshake size={16} className="account-icon-green" />
                          <span>Visites pastorales</span>
                        </Link>
                        <Link to="/roster" className="account-popover-item" role="menuitem">
                          <ClipboardList size={16} className="account-icon-cyan" />
                          <span>Tour de service</span>
                        </Link>
                      </>
                    )}
                    {!isMember && !isDeacon && (
                      <Link to="/receipts" className="account-popover-item" role="menuitem">
                        <ReceiptText size={16} className="account-icon-green" />
                        <span>Reçus &amp; vérifications</span>
                      </Link>
                    )}
                    {canReadReports && (
                      <Link to="/reports" className="account-popover-item" role="menuitem">
                        <FileBarChart2 size={16} className="account-icon-cyan" />
                        <span>Rapports &amp; exports</span>
                      </Link>
                    )}
                    {isSuperAdmin && (
                      <Link to="/users" className="account-popover-item" role="menuitem">
                        <UserCog size={16} className="account-icon-cyan" />
                        <span>Utilisateurs</span>
                        {pendingResets > 0 && <span className="account-popover-item-meta">{pendingResets}</span>}
                      </Link>
                    )}
                    <PWAInstallButton compact />
                  </div>

                  <div className="account-popover-sep" />

                  <div className="account-popover-list">
                    <button
                      type="button"
                      className="account-popover-item"
                      role="menuitem"
                      onClick={() => {
                        toggleTheme();
                        setAccountOpen(false);
                      }}
                    >
                      {isDark ? (
                        <Sun size={16} className="account-icon-amber" />
                      ) : (
                        <Moon size={16} className="account-icon-muted" />
                      )}
                      <span>{isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}</span>
                    </button>
                    {isPasswordUser && (
                      <button
                        type="button"
                        className="account-popover-item"
                        role="menuitem"
                        onClick={() => {
                          setAccountOpen(false);
                          setShowPwdModal(true);
                        }}
                      >
                        <KeyRound size={16} className="account-icon-muted" />
                        <span>Changer mon mot de passe</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="account-popover-item account-popover-danger"
                      role="menuitem"
                      onClick={() => {
                        setAccountOpen(false);
                        signOutUser();
                      }}
                    >
                      <LogOut size={16} />
                      <span>Déconnexion</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <main key={location.pathname} className="main-content">{children}</main>
      </div>

      {isMember ? (
        <nav className="bottom-nav bottom-nav-member" aria-label="Navigation mobile">
          <NavLink to="/" end className={({ isActive }) => `bottom-nav-item${isActive ? ' active' : ''}`}>
            <UserCheck size={19} />
            <span>Mon espace</span>
          </NavLink>
          <button type="button" className="bottom-nav-item" onClick={() => setDrawerOpen(true)}>
            <Menu size={19} />
            <span>Menu</span>
          </button>
        </nav>
      ) : isDeacon ? (
        <nav className="bottom-nav bottom-nav-deacon" aria-label="Navigation mobile">
          <NavLink to="/" end className={({ isActive }) => `bottom-nav-item${isActive ? ' active' : ''}`}>
            <CalendarCheck size={19} />
            <span>Présences</span>
          </NavLink>
          <NavLink to="/absences" className={({ isActive }) => `bottom-nav-item${isActive ? ' active' : ''}`}>
            <UserX size={19} />
            <span>Absences</span>
          </NavLink>
          <NavLink to="/visits" className={({ isActive }) => `bottom-nav-item${isActive ? ' active' : ''}`}>
            <HeartHandshake size={19} />
            <span>Visites</span>
          </NavLink>
          <NavLink to="/directory" className={({ isActive }) => `bottom-nav-item${isActive ? ' active' : ''}`}>
            <Users size={19} />
            <span>Membres</span>
          </NavLink>
          <button type="button" className="bottom-nav-item" onClick={() => setDrawerOpen(true)}>
            <Menu size={19} />
            <span>Menu</span>
          </button>
        </nav>
      ) : (
        <nav className="bottom-nav" aria-label="Navigation mobile">
          <NavLink to="/" end className={({ isActive }) => `bottom-nav-item${isActive ? ' active' : ''}`}>
            <LayoutDashboard size={19} />
            <span>Accueil</span>
          </NavLink>
          <NavLink to="/members" className={({ isActive }) => `bottom-nav-item${isActive ? ' active' : ''}`}>
            <Users size={19} />
            <span>Membres</span>
          </NavLink>
          <Link to={canCollect ? '/payments' : '/receipts'} className="bottom-nav-fab">
            <span className="bottom-nav-fab-pill">
              {canCollect ? <Plus size={20} strokeWidth={2.4} /> : <ReceiptText size={19} />}
            </span>
            <span>{canCollect ? 'Encaisser' : 'Reçus'}</span>
          </Link>
          <NavLink to="/campaigns" className={({ isActive }) => `bottom-nav-item${isActive ? ' active' : ''}`}>
            <Target size={19} />
            <span>Campagnes</span>
          </NavLink>
          <button type="button" className="bottom-nav-item" onClick={() => setDrawerOpen(true)}>
            <Menu size={19} />
            <span>Menu</span>
          </button>
        </nav>
      )}

      <OfflineIndicator />
      {showPwdModal && <ChangePasswordModal onClose={() => setShowPwdModal(false)} />}
    </div>
  );
}

function AuthedApp() {
  const { profile } = useAuth();
  const isMember = profile?.role === 'member';
  const isDeacon = profile?.role === 'deacon';

  return (
    <RequireAuth>
      <Shell>
        {isMember ? (
          <Routes>
            <Route path="/" element={<MemberPortal />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        ) : isDeacon ? (
          <Routes>
            <Route path="/" element={<Attendance />} />
            <Route path="/absences" element={<Absences />} />
            <Route path="/visits" element={<PastoralVisits />} />
            <Route path="/roster" element={<DeaconRoster />} />
            <Route path="/directory" element={<DeaconMembers />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        ) : (
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route
              path="/members"
              element={
                <RequireRole roles={STAFF_ROLES}>
                  <Members />
                </RequireRole>
              }
            />
            <Route
              path="/members/:id"
              element={
                <RequireRole roles={STAFF_ROLES}>
                  <MemberDetail />
                </RequireRole>
              }
            />
            <Route
              path="/attendance"
              element={
                <RequireRole roles={ATTENDANCE_SUPERVISOR_ROLES}>
                  <Attendance />
                </RequireRole>
              }
            />
            <Route
              path="/absences"
              element={
                <RequireRole roles={ATTENDANCE_SUPERVISOR_ROLES}>
                  <Absences />
                </RequireRole>
              }
            />
            <Route
              path="/visits"
              element={
                <RequireRole roles={ATTENDANCE_SUPERVISOR_ROLES}>
                  <PastoralVisits />
                </RequireRole>
              }
            />
            <Route
              path="/roster"
              element={
                <RequireRole roles={ATTENDANCE_SUPERVISOR_ROLES}>
                  <DeaconRoster />
                </RequireRole>
              }
            />
            <Route
              path="/campaigns"
              element={
                <RequireRole roles={STAFF_ROLES}>
                  <Campaigns />
                </RequireRole>
              }
            />
            <Route
              path="/payments"
              element={
                <RequireRole roles={COLLECTOR_ROLES}>
                  <Payments />
                </RequireRole>
              }
            />
            <Route
              path="/recovery"
              element={
                <RequireRole roles={STAFF_ROLES}>
                  <Recovery />
                </RequireRole>
              }
            />
            <Route
              path="/neighborhoods"
              element={
                <RequireRole roles={['super_admin', 'admin', 'treasurer']}>
                  <Neighborhoods />
                </RequireRole>
              }
            />
            <Route
              path="/receipts"
              element={
                <RequireRole roles={STAFF_ROLES}>
                  <Receipts />
                </RequireRole>
              }
            />
            <Route
              path="/reports"
              element={
                <RequireRole roles={REPORT_ROLES}>
                  <Reports />
                </RequireRole>
              }
            />
            <Route
              path="/users"
              element={
                <RequireRole roles={['super_admin']}>
                  <UsersPage />
                </RequireRole>
              }
            />
            <Route
              path="/audit"
              element={
                <RequireRole roles={REPORT_ROLES}>
                  <Audit />
                </RequireRole>
              }
            />
            <Route
              path="/settings"
              element={
                <RequireRole roles={['super_admin', 'admin']}>
                  <SettingsPage />
                </RequireRole>
              }
            />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        )}
      </Shell>
    </RequireAuth>
  );
}

function App() {
  const [introDone, setIntroDone] = useState(() => {
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/verify/')) {
      return true;
    }
    try {
      return sessionStorage.getItem('ec:intro-shown') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (introDone) return;
    const timer = window.setTimeout(() => {
      try {
        sessionStorage.setItem('ec:intro-shown', '1');
      } catch {
        // ignore storage restrictions
      }
      setIntroDone(true);
    }, 1250);
    return () => window.clearTimeout(timer);
  }, [introDone]);

  return (
    <ErrorBoundary>
      <AuthProvider>
        {!introDone ? (
          <LoadingScreen
            onContinue={() => {
              try {
                sessionStorage.setItem('ec:intro-shown', '1');
              } catch {
                // ignore
              }
              setIntroDone(true);
            }}
          />
        ) : (
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/verify/:token" element={<VerifyReceipt />} />
            <Route path="/*" element={<AuthedApp />} />
          </Routes>
        )}
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
