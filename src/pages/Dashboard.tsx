import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Database,
  Download,
  FileText,
  HandCoins,
  Plus,
  ReceiptText,
  Target,
  Trash2,
  Wallet,
} from 'lucide-react';
import { getChurchName, listPayments, listPledges } from '../lib/db';
import { compareRecoveryPriority } from '../lib/recoveryPriority';
import { formatSurplusTotals, hasSurplus, pledgeRemaining, pledgeSurplus } from '../lib/surplus';
import { DEMO_CHANGED_EVENT, hasDemoData, purgeDemoData, seedDemoData } from '../lib/demoData';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';
import { formatCurrencyBuckets, money, sumByCurrency } from '../lib/money';
import { StatusBadge } from '../components/StatusBadge';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { METHOD_LABELS, ROLE_LABELS, type AppRole, type Payment, type Pledge } from '../lib/types';

type PeriodKey = 'today' | '7d' | 'month' | '6m' | 'all';

const PERIOD_OPTIONS: Array<{ key: PeriodKey; label: string; short: string }> = [
  { key: 'today', label: "Aujourd'hui", short: "Aujourd'hui" },
  { key: '7d', label: '7 jours', short: '7 jours' },
  { key: 'month', label: 'Ce mois', short: 'Ce mois' },
  { key: '6m', label: '6 mois', short: '6 mois' },
  { key: 'all', label: 'Tout', short: 'Global' },
];

const COLLECTOR_ROLES: AppRole[] = ['super_admin', 'admin', 'treasurer', 'collector'];

const STATUS_DONUT_META = [
  { key: 'solde_surplus', label: 'Soldés + surplus', color: '#2dd4bf' },
  { key: 'solde', label: 'Soldés', color: '#34d399' },
  { key: 'paiement_avance', label: 'Avancés', color: '#22b8cf' },
  { key: 'a_moitie', label: 'À moitié', color: '#f59e0b' },
  { key: 'paiement_faible', label: 'Faibles', color: '#eab308' },
  { key: 'en_retard', label: 'En retard', color: '#f87171' },
  { key: 'non_commence', label: 'Non commencés', color: '#64748b' },
  { key: 'libre', label: 'Montant libre', color: '#94a3b8' },
] as const;

function periodStartDate(period: PeriodKey): Date | null {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  if (period === 'today') return now;
  if (period === '7d') {
    const d = new Date(now);
    d.setDate(now.getDate() - 6);
    return d;
  }
  if (period === 'month') {
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }
  if (period === '6m') {
    return new Date(now.getFullYear(), now.getMonth() - 5, 1);
  }
  return null;
}

function formatPeriodSummary(period: PeriodKey): string {
  const today = new Date();
  const fmtDay = (d: Date) =>
    d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  const fmtMonth = (d: Date) => {
    const label = d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    return label.charAt(0).toUpperCase() + label.slice(1);
  };

  if (period === 'today') return `Aujourd'hui · ${fmtDay(today)}`;
  if (period === '7d') {
    const start = periodStartDate('7d')!;
    return `${start.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} – ${fmtDay(today)}`;
  }
  if (period === 'month') return fmtMonth(today);
  if (period === '6m') {
    const start = periodStartDate('6m')!;
    return `${fmtMonth(start)} – ${fmtMonth(today)}`;
  }
  return 'Historique complet';
}

function buildSeries(payments: Payment[], period: PeriodKey) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  if (period === '6m' || period === 'all') {
    const buckets: { key: string; label: string; total: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '');
      buckets.push({ key, label: label.charAt(0).toUpperCase() + label.slice(1), total: 0 });
    }
    const map = new Map(buckets.map((b) => [b.key, b]));
    for (const p of payments) {
      const d = new Date(p.occurred_at);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const target = map.get(key);
      if (target) target.total += Number(p.amount);
    }
    return buckets;
  }

  const days = period === 'today' ? 7 : period === '7d' ? 7 : 30;
  const buckets: { key: string; label: string; total: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }).replace('.', '');
    buckets.push({ key, label, total: 0 });
  }
  const map = new Map(buckets.map((b) => [b.key, b]));
  for (const p of payments) {
    const key = p.occurred_at.slice(0, 10);
    const target = map.get(key);
    if (target) target.total += Number(p.amount);
  }
  return buckets;
}

function downloadPledgesCsv(pledges: Pledge[]) {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = ['Membre', 'Campagne', 'Montant souscrit', 'Payé', 'Solde', 'Surplus', 'Devise', 'Statut'];
  const rows = pledges.map((p) => [
    p.members?.full_name ?? '',
    p.campaigns?.name ?? '',
    p.amount,
    p.paid_amount,
    p.balance,
    pledgeSurplus(p),
    p.currency,
    p.status,
  ]);
  const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(esc).join(';')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `engagements-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Dashboard() {
  const { authReady, profile } = useAuth();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const chartColors = {
    grid: isDark ? '#1b343e' : '#d8e0e5',
    tick: isDark ? '#7f9ba4' : '#5d6d78',
    axis: isDark ? '#274855' : '#cfd8de',
    stroke: isDark ? '#22b8cf' : '#0f8ea3',
    dotRing: isDark ? '#0f1d23' : '#f5f7f8',
    gradOpacity: isDark ? 0.3 : 0.22,
  };

  const [allPledges, setAllPledges] = useState<Pledge[]>([]);
  const [allPayments, setAllPayments] = useState<Payment[]>([]);
  const [churchName, setChurchName] = useState('Église');
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [loading, setLoading] = useState(true);
  const [hasDemo, setHasDemo] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [showPurgeModal, setShowPurgeModal] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);

  const isSuperAdmin = profile?.role === 'super_admin';
  const canCollect = !!profile && COLLECTOR_ROLES.includes(profile.role);
  const roleLabel = profile?.role ? ROLE_LABELS[profile.role] : 'Utilisateur';

  const loadDashboard = useCallback(async () => {
    if (!authReady || !profile) return;
    setLoading(true);
    try {
      const [pledgeRows, paymentRows, name, demoActive] = await Promise.all([
        listPledges(profile.church_id, { limitCount: 1000 }),
        listPayments(profile.church_id, { state: 'validated', limitCount: 500 }),
        getChurchName(profile.church_id).catch(() => 'Église'),
        isSuperAdmin ? hasDemoData(profile.church_id) : Promise.resolve(false),
      ]);
      setAllPledges(pledgeRows);
      setAllPayments(paymentRows);
      setChurchName(name);
      setHasDemo(demoActive);
    } finally {
      setLoading(false);
    }
  }, [authReady, profile, isSuperAdmin]);

  useEffect(() => {
    loadDashboard();
    const onDataChanged = () => loadDashboard();
    window.addEventListener(DEMO_CHANGED_EVENT, onDataChanged);
    return () => window.removeEventListener(DEMO_CHANGED_EVENT, onDataChanged);
  }, [loadDashboard]);

  async function handleSeedDemo() {
    if (!profile) return;
    setDemoBusy(true);
    setDemoError(null);
    setNotice(null);
    try {
      const res = await seedDemoData(profile.church_id);
      if (res.alreadySeeded) {
        setNotice('Des données de démonstration sont déjà présentes.');
      } else {
        setNotice(
          `Données fictives chargées : ${res.members} membres, ${res.campaigns} campagnes, ${res.pledges} souscriptions et ${res.payments} paiements.`,
        );
      }
      await loadDashboard();
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Impossible de charger les données fictives.');
    } finally {
      setDemoBusy(false);
    }
  }

  async function handlePurgeDemo() {
    if (!profile) return;
    setDemoBusy(true);
    setDemoError(null);
    setNotice(null);
    try {
      const res = await purgeDemoData(profile.church_id);
      setShowPurgeModal(false);
      setNotice(`Purge terminée : ${res.deleted} enregistrement(s) fictif(s) supprimé(s).`);
      await loadDashboard();
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Impossible de purger les données fictives.');
    } finally {
      setDemoBusy(false);
    }
  }

  const periodPayments = useMemo(() => {
    const start = periodStartDate(period);
    if (!start) return allPayments;
    const startIso = start.toISOString();
    return allPayments.filter((p) => p.occurred_at >= startIso);
  }, [allPayments, period]);

  const kpis = useMemo(() => {
    const totalPledged = allPledges.reduce((s, r) => s + Number(r.amount), 0);
    const totalPaid = allPledges.reduce((s, r) => s + Number(r.paid_amount), 0);
    const remaining = allPledges.reduce((s, r) => s + pledgeRemaining(r), 0);
    const totalSurplus = allPledges.reduce((s, r) => s + pledgeSurplus(r), 0);
    const overpaidCount = allPledges.filter(hasSurplus).length;

    const pledgedByCurrency = sumByCurrency(allPledges, (r) => Number(r.amount), (r) => r.currency);
    const paidByCurrency = sumByCurrency(allPledges, (r) => Number(r.paid_amount), (r) => r.currency);
    const periodPaidByCurrency = sumByCurrency(periodPayments, (r) => Number(r.amount), (r) => r.currency);
    const remainingByCurrency = sumByCurrency(allPledges, (r) => pledgeRemaining(r), (r) => r.currency);

    return {
      totalPledged,
      totalPaid,
      remaining,
      totalSurplus,
      pledgedLabel: formatCurrencyBuckets(pledgedByCurrency),
      totalPaidLabel: formatCurrencyBuckets(paidByCurrency),
      periodPaidLabel: formatCurrencyBuckets(periodPaidByCurrency),
      remainingLabel: formatCurrencyBuckets(remainingByCurrency),
      surplusLabel: formatSurplusTotals(allPledges),
      overpaidCount,
      rate: totalPledged > 0 ? Math.min(100, Math.round(((totalPledged - remaining) / totalPledged) * 100)) : 0,
      pledgeCount: allPledges.length,
      fullyPaid: allPledges.filter((r) => r.status === 'solde').length,
      partial: allPledges.filter((r) => ['paiement_faible', 'a_moitie', 'paiement_avance'].includes(r.status)).length,
      notStarted: allPledges.filter((r) => r.status === 'non_commence').length,
      overdue: allPledges.filter((r) => r.status === 'en_retard').length,
    };
  }, [allPledges, periodPayments]);

  const activePeriodMeta = PERIOD_OPTIONS.find((o) => o.key === period) ?? PERIOD_OPTIONS[2];
  const trendData = useMemo(() => buildSeries(allPayments, period), [allPayments, period]);
  const trendHasData = trendData.some((d) => d.total > 0);

  const statusBreakdown = useMemo(() => {
    return STATUS_DONUT_META.map((item) => {
      let value = 0;
      if (item.key === 'libre') {
        value = allPledges.filter((p) => Number(p.amount || 0) <= 0).length;
      } else if (item.key === 'solde_surplus') {
        value = allPledges.filter((p) => Number(p.amount || 0) > 0 && p.status === 'solde' && hasSurplus(p)).length;
      } else if (item.key === 'solde') {
        value = allPledges.filter((p) => Number(p.amount || 0) > 0 && p.status === 'solde' && !hasSurplus(p)).length;
      } else {
        value = allPledges.filter((p) => Number(p.amount || 0) > 0 && p.status === item.key).length;
      }
      return { ...item, value };
    }).filter((item) => item.value > 0);
  }, [allPledges]);

  const campaignProgress = useMemo(() => {
    const map = new Map<string, { name: string; pledged: number; paid: number; surplus: number; currency: string }>();
    for (const p of allPledges) {
      const name = p.campaigns?.name || 'Sans campagne';
      const existing = map.get(p.campaign_id) ?? { name, pledged: 0, paid: 0, surplus: 0, currency: p.currency };
      existing.pledged += Number(p.amount);
      existing.paid += Number(p.paid_amount);
      existing.surplus += pledgeSurplus(p);
      map.set(p.campaign_id, existing);
    }
    return Array.from(map.values())
      .map((c) => ({
        ...c,
        pct: c.pledged > 0 ? Math.min(100, Math.round((c.paid / c.pledged) * 100)) : c.paid > 0 ? 100 : 0,
      }))
      .sort((a, b) => b.pledged - a.pledged || b.paid - a.paid)
      .slice(0, 5);
  }, [allPledges]);

  const neighborhoodProgress = useMemo(() => {
    const map = new Map<string, { name: string; pledges: Pledge[]; pledged: number; remaining: number }>();
    for (const p of allPledges) {
      const name = p.members?.neighborhoods?.name || 'Sans quartier';
      const entry = map.get(name) ?? { name, pledges: [], pledged: 0, remaining: 0 };
      entry.pledges.push(p);
      entry.pledged += Number(p.amount || 0);
      entry.remaining += pledgeRemaining(p);
      map.set(name, entry);
    }
    return Array.from(map.values())
      .map((n) => ({
        name: n.name,
        paidLabel: formatCurrencyBuckets(sumByCurrency(n.pledges, (p) => Number(p.paid_amount || 0), (p) => p.currency)),
        pledgedLabel: formatCurrencyBuckets(sumByCurrency(n.pledges, (p) => Number(p.amount || 0), (p) => p.currency)),
        pct: n.pledged > 0 ? Math.min(100, Math.round(((n.pledged - n.remaining) / n.pledged) * 100)) : 0,
        count: n.pledges.length,
      }))
      .sort((a, b) => b.pct - a.pct || b.count - a.count)
      .slice(0, 5);
  }, [allPledges]);

  const priorityPledges = useMemo(
    () => allPledges.filter((p) => p.balance > 0).sort(compareRecoveryPriority).slice(0, 6),
    [allPledges],
  );
  const recentPayments = useMemo(() => periodPayments.slice(0, 6), [periodPayments]);

  return (
    <>
      <section className="dash-hero">
        <div className="dash-hero-top">
          <div>
            <h1>Tableau de bord</h1>
            <p className="dash-subtitle">
              {roleLabel} · {churchName} · Taux de recouvrement{' '}
              <span className="dash-rate-highlight">{loading ? '—' : `${kpis.rate}%`}</span>
            </p>
          </div>
        </div>

        <div className="hero-ctas">
          <Link to={canCollect ? '/payments' : '/receipts'} className="hero-cta-primary">
            {canCollect ? <Plus size={18} strokeWidth={2.4} /> : <ReceiptText size={18} />}
            <span>{canCollect ? 'Encaisser' : 'Voir les reçus'}</span>
          </Link>
          <Link to="/campaigns" className="hero-cta-outline">
            <Target size={18} />
            <span>Campagnes</span>
          </Link>
        </div>

        <div className="hero-sub-links">
          <button
            type="button"
            className="hero-sub-link"
            disabled={loading || !allPledges.length}
            onClick={() => downloadPledgesCsv(allPledges)}
          >
            <FileText size={15} />
            <span>Export CSV</span>
          </button>
          <Link to="/receipts" className="hero-sub-link">
            <Download size={15} />
            <span>Voir les reçus</span>
          </Link>
        </div>
      </section>

      {notice && <p className="form-info">{notice}</p>}
      {demoError && <p className="form-error">{demoError}</p>}

      {isSuperAdmin && !loading && (hasDemo || (allPledges.length === 0 && allPayments.length === 0)) && (
        <section className="demo-banner" aria-label="Données de démonstration">
          <div className="demo-banner-copy">
            <Database size={16} className="account-icon-cyan" />
            {hasDemo ? (
              <span>
                <strong>Données fictives actives</strong> — Purgez-les en un clic avant votre utilisation définitive.
              </span>
            ) : (
              <span>
                <strong>Base vierge</strong> — Chargez des données fictives réalistes pour tester les écrans et graphiques.
              </span>
            )}
          </div>
          <div className="demo-banner-actions">
            {hasDemo ? (
              <button
                type="button"
                className="danger-btn btn-sm"
                disabled={demoBusy}
                onClick={() => setShowPurgeModal(true)}
              >
                <Trash2 size={14} />
                <span>Purger les données fictives</span>
              </button>
            ) : (
              <button type="button" className="primary btn-sm" disabled={demoBusy} onClick={handleSeedDemo}>
                <Database size={14} />
                <span>{demoBusy ? 'Chargement…' : 'Charger des données fictives'}</span>
              </button>
            )}
          </div>
        </section>
      )}

      <section className="period-card" aria-label="Sélecteur de période">
        <div className="period-tabs" role="tablist" aria-label="Période d'analyse">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              role="tab"
              aria-selected={period === opt.key}
              className={`period-tab${period === opt.key ? ' is-active' : ''}`}
              onClick={() => setPeriod(opt.key)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className="period-footer">
          <Calendar size={15} />
          <span>{formatPeriodSummary(period)}</span>
          <span className="period-footer-count">
            · {loading ? '—' : `${periodPayments.length} paiement(s) validé(s)`}
          </span>
        </div>
      </section>

      <section className="kpi-grid" aria-label="Indicateurs clés">
        <Link to="/receipts" className="kpi-tile kpi-tone-cyan">
          <div className="kpi-tile-top">
            <span className="kpi-tile-icon" aria-hidden="true">
              <HandCoins size={19} />
            </span>
            <ArrowRight size={16} className="kpi-tile-arrow" aria-hidden="true" />
          </div>
          <div className="kpi-tile-label">Encaissé ({activePeriodMeta.short})</div>
          <div className="kpi-tile-val kpi-tile-val-accent">{loading ? '—' : kpis.periodPaidLabel}</div>
          <div className="kpi-tile-sub">
            {loading
              ? 'Chargement…'
              : kpis.totalSurplus > 0
                ? `${kpis.totalPaidLabel} cumulé · +${kpis.surplusLabel} surplus`
                : `${kpis.totalPaidLabel} cumulé au total`}
          </div>
        </Link>

        <Link to="/campaigns" className="kpi-tile kpi-tone-green">
          <div className="kpi-tile-top">
            <span className="kpi-tile-icon" aria-hidden="true">
              <Target size={19} />
            </span>
            <ArrowRight size={16} className="kpi-tile-arrow" aria-hidden="true" />
          </div>
          <div className="kpi-tile-label">Total souscrit</div>
          <div className="kpi-tile-val">{loading ? '—' : kpis.pledgedLabel}</div>
          <div className="kpi-tile-sub">
            {loading
              ? 'Chargement…'
              : kpis.overpaidCount > 0
                ? `${kpis.fullyPaid} soldé(s) · ${kpis.overpaidCount} avec surplus`
                : `${kpis.pledgeCount} engagement(s) · ${kpis.fullyPaid} soldé(s)`}
          </div>
        </Link>

        <Link to="/recovery" className="kpi-tile kpi-tone-amber">
          <div className="kpi-tile-top">
            <span className="kpi-tile-icon" aria-hidden="true">
              <Wallet size={19} />
            </span>
            <ArrowRight size={16} className="kpi-tile-arrow" aria-hidden="true" />
          </div>
          <div className="kpi-tile-label">Solde restant</div>
          <div className="kpi-tile-val">{loading ? '—' : kpis.remainingLabel}</div>
          <div className="kpi-tile-sub">
            {loading ? 'Chargement…' : `${kpis.partial + kpis.notStarted} dossier(s) en cours`}
          </div>
        </Link>

        <Link to="/recovery" className="kpi-tile kpi-tone-red">
          <div className="kpi-tile-top">
            <span className="kpi-tile-icon" aria-hidden="true">
              <AlertCircle size={19} />
            </span>
            <ArrowRight size={16} className="kpi-tile-arrow" aria-hidden="true" />
          </div>
          <div className="kpi-tile-label">En retard</div>
          <div className={`kpi-tile-val${kpis.overdue > 0 ? ' kpi-tile-val-accent' : ''}`}>
            {loading ? '—' : kpis.overdue}
          </div>
          <div className="kpi-tile-sub">
            {loading ? 'Chargement…' : `${kpis.rate}% du montant recouvré`}
          </div>
        </Link>
      </section>

      <section className="analytics-grid">
        <div className="panel">
          <div className="panel-head">
            <div className="panel-head-title">
              <h2>Évolution des encaissements</h2>
              <p className="panel-head-sub">Cumul des paiements validés sur la période affichée.</p>
            </div>
          </div>

          {!loading && trendHasData ? (
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="ecAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={chartColors.stroke} stopOpacity={chartColors.gradOpacity} />
                      <stop offset="95%" stopColor={chartColors.stroke} stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartColors.grid} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: chartColors.tick, fontSize: 11.5 }}
                    axisLine={{ stroke: chartColors.axis }}
                    tickLine={false}
                    minTickGap={18}
                  />
                  <YAxis
                    tick={{ fill: chartColors.tick, fontSize: 11.5 }}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                    tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v))}
                  />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null;
                      return (
                        <div className="chart-tooltip">
                          <div className="chart-tooltip-label">{label}</div>
                          <div className="chart-tooltip-value">{money(Number(payload[0].value ?? 0))}</div>
                        </div>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="total"
                    stroke={chartColors.stroke}
                    strokeWidth={2.4}
                    fillOpacity={1}
                    fill="url(#ecAreaGrad)"
                    activeDot={{ r: 5, fill: chartColors.stroke, stroke: chartColors.dotRing, strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : loading ? (
            <div style={{ display: 'grid', gap: 14, padding: '24px 0' }}>
              <div className="skeleton-line" style={{ width: '100%', height: 140 }} />
            </div>
          ) : (
            <EmptyState
              icon={HandCoins}
              title="Aucun encaissement sur cette période"
              description="Les paiements validés apparaîtront automatiquement ici sous forme de courbe."
              action={
                canCollect ? (
                  <Link to="/payments" className="btn primary btn-sm">
                    <Plus size={14} /> Nouvel encaissement
                  </Link>
                ) : undefined
              }
            />
          )}
        </div>

        <div className="panel">
          <div className="panel-head">
            <div className="panel-head-title">
              <h2>Répartition des souscriptions</h2>
              <p className="panel-head-sub">État d'avancement des engagements.</p>
            </div>
          </div>

          {!loading && statusBreakdown.length > 0 ? (
            <div className="donut-wrap">
              <div className="donut-canvas">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusBreakdown}
                      dataKey="value"
                      nameKey="label"
                      innerRadius={52}
                      outerRadius={76}
                      paddingAngle={2}
                      strokeWidth={0}
                    >
                      {statusBreakdown.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const item = payload[0].payload as { label: string; value: number };
                        return (
                          <div className="chart-tooltip">
                            <div className="chart-tooltip-label">{item.label}</div>
                            <div className="chart-tooltip-value">{item.value} dossier(s)</div>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="donut-center">
                  <strong>{kpis.pledgeCount}</strong>
                  <span>dossiers</span>
                </div>
              </div>

              <ul className="donut-legend">
                {statusBreakdown.map((item) => {
                  const pct = kpis.pledgeCount > 0 ? Math.round((item.value / kpis.pledgeCount) * 100) : 0;
                  return (
                    <li key={item.key}>
                      <span className="donut-legend-name">
                        <span className="legend-swatch" style={{ backgroundColor: item.color }} aria-hidden="true" />
                        <span>{item.label}</span>
                      </span>
                      <span className="donut-legend-val">
                        {item.value} · {pct}%
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : loading ? (
            <div style={{ display: 'grid', gap: 14, padding: '24px 0' }}>
              <div className="skeleton-line" style={{ width: '100%', height: 140 }} />
            </div>
          ) : (
            <EmptyState
              icon={Target}
              title="Aucune souscription enregistrée"
              description="Créez une campagne puis enregistrez des souscriptions pour suivre leur répartition."
              action={
                <Link to="/campaigns" className="btn primary btn-sm">
                  <Plus size={14} /> Voir les campagnes
                </Link>
              }
            />
          )}
        </div>
      </section>

      {(campaignProgress.length > 0 || neighborhoodProgress.length > 0) && (
        <div className="two-col">
          {campaignProgress.length > 0 && (
            <section className="panel">
              <div className="panel-head">
                <div className="panel-head-title">
                  <h2>Progression par campagne</h2>
                  <p className="panel-head-sub">Comparaison des montants encaissés par rapport aux engagements.</p>
                </div>
                <Link to="/campaigns" className="btn ghost-btn btn-sm">
                  Gérer <ArrowRight size={14} />
                </Link>
              </div>
              <div className="campaign-bars">
                {campaignProgress.map((c) => (
                  <div key={c.name} className="campaign-bar-item">
                    <div className="campaign-bar-meta">
                      <span className="campaign-bar-name">{c.name}</span>
                      <span className="campaign-bar-figures">
                        {c.pledged > 0
                          ? `${money(c.paid, c.currency)} / ${money(c.pledged, c.currency)} · ${c.pct}%${c.surplus > 0 ? ` (+${money(c.surplus, c.currency)} surplus)` : ''}`
                          : `${money(c.paid, c.currency)} encaissé (montant libre)`}
                      </span>
                    </div>
                    <div className="progress-track">
                      <div
                        className={`progress-fill${c.pct >= 100 ? ' progress-fill-ok' : ''}`}
                        style={{ width: `${c.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {neighborhoodProgress.length > 0 && (
            <section className="panel">
              <div className="panel-head">
                <div className="panel-head-title">
                  <h2>Performance par quartier</h2>
                  <p className="panel-head-sub">Taux de recouvrement des principaux quartiers.</p>
                </div>
                <Link to="/reports" className="btn ghost-btn btn-sm">
                  Rapports <ArrowRight size={14} />
                </Link>
              </div>
              <div className="campaign-bars">
                {neighborhoodProgress.map((n) => (
                  <div key={n.name} className="campaign-bar-item">
                    <div className="campaign-bar-meta">
                      <span className="campaign-bar-name">
                        {n.name} <span className="text-muted" style={{ fontWeight: 400, fontSize: 12 }}>({n.count})</span>
                      </span>
                      <span className="campaign-bar-figures">
                        {n.paidLabel} / {n.pledgedLabel} · {n.pct}%
                      </span>
                    </div>
                    <div className="progress-track">
                      <div
                        className={`progress-fill${n.pct >= 100 ? ' progress-fill-ok' : ''}`}
                        style={{ width: `${n.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <h2>Soldes prioritaires</h2>
            <Link to="/recovery" className="btn ghost-btn btn-sm">
              Recouvrement <ArrowRight size={14} />
            </Link>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Membre</th>
                  <th>Progression</th>
                  <th className="text-right">Solde</th>
                  <th>Statut</th>
                </tr>
              </thead>
              <tbody>
                {loading &&
                  Array.from({ length: 4 }).map((_, i) => (
                    <tr key={i}>
                      <td><div className="skeleton-line" style={{ width: '75%' }} /></td>
                      <td><div className="skeleton-line" style={{ width: '70%' }} /></td>
                      <td><div className="skeleton-line" style={{ width: '60%', marginLeft: 'auto' }} /></td>
                      <td><div className="skeleton-line" style={{ width: '65%' }} /></td>
                    </tr>
                  ))}
                {!loading &&
                  priorityPledges.map((p) => {
                    const pct = p.amount > 0 ? Math.min(100, Math.round((p.paid_amount / p.amount) * 100)) : 0;
                    const memberName = p.members?.full_name ?? '—';
                    return (
                      <tr key={p.id}>
                        <td>
                          <div className="cell-person">
                            <Avatar name={memberName} size="sm" />
                            <div className="cell-person-meta">
                              <Link to={`/members/${p.member_id}`} className="cell-person-name">
                                {memberName}
                              </Link>
                              <span className="cell-person-sub">{p.campaigns?.name ?? '—'}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="progress-track progress-track-sm">
                            <div className="progress-fill" style={{ width: `${pct}%` }} />
                          </div>
                        </td>
                        <td className="text-right num font-semibold">{money(p.balance, p.currency)}</td>
                        <td>
                          <StatusBadge status={p.status} />
                        </td>
                      </tr>
                    );
                  })}
                {!loading && !priorityPledges.length && (
                  <tr>
                    <td colSpan={4} className="empty-cell">
                      <EmptyState
                        icon={AlertCircle}
                        title="Aucun solde en attente"
                        description="Tous les engagements actifs sont soldés ou aucune souscription n'existe encore."
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Encaissements ({activePeriodMeta.short})</h2>
            <Link to="/receipts" className="btn ghost-btn btn-sm">
              Tous les reçus <ArrowRight size={14} />
            </Link>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Membre</th>
                  <th>Moyen</th>
                  <th className="text-right">Montant</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {loading &&
                  Array.from({ length: 4 }).map((_, i) => (
                    <tr key={i}>
                      <td><div className="skeleton-line" style={{ width: '75%' }} /></td>
                      <td><div className="skeleton-line" style={{ width: '55%' }} /></td>
                      <td><div className="skeleton-line" style={{ width: '60%', marginLeft: 'auto' }} /></td>
                      <td><div className="skeleton-line" style={{ width: '80%' }} /></td>
                    </tr>
                  ))}
                {!loading &&
                  recentPayments.map((p) => {
                    const memberName = p.pledges?.members?.full_name ?? '—';
                    return (
                      <tr key={p.id}>
                        <td>
                          <div className="cell-person">
                            <Avatar name={memberName} size="sm" />
                            <div className="cell-person-meta">
                              <span className="cell-person-name">{memberName}</span>
                              <span className="cell-person-sub mono">{p.receipt_no}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="cell-person-meta">
                            <span className="text-secondary">{METHOD_LABELS[p.method]}</span>
                            <span className="cell-person-sub">{p.collector_name || 'Inconnu'}</span>
                          </div>
                        </td>
                        <td className="text-right num font-semibold">{money(p.amount, p.currency)}</td>
                        <td className="mono text-muted" style={{ fontSize: 12 }}>
                          {new Date(p.occurred_at).toLocaleDateString('fr-CD')}
                        </td>
                      </tr>
                    );
                  })}
                {!loading && !recentPayments.length && (
                  <tr>
                    <td colSpan={4} className="empty-cell">
                      <EmptyState
                        icon={ReceiptText}
                        title="Aucun encaissement sur cette période"
                        description="Essayez une période plus large ou enregistrez un premier paiement."
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {showPurgeModal && (
        <Modal title="Purger les données fictives" onClose={() => !demoBusy && setShowPurgeModal(false)}>
          <div style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0 }}>
              Cette action supprime uniquement les enregistrements marqués comme données de démonstration
              (quartiers, groupes, membres, campagnes, souscriptions, paiements, visites et reçus de test).
            </p>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
              Vos comptes utilisateurs, vos paramètres et les éventuelles données réelles déjà saisies ne seront pas
              supprimés.
            </p>
            {demoError && <p className="form-error">{demoError}</p>}
            <footer className="modal-actions">
              <button type="button" disabled={demoBusy} onClick={() => setShowPurgeModal(false)}>
                Annuler
              </button>
              <button type="button" className="danger-btn" disabled={demoBusy} onClick={handlePurgeDemo}>
                <Trash2 size={15} />
                <span>{demoBusy ? 'Suppression…' : 'Confirmer la purge'}</span>
              </button>
            </footer>
          </div>
        </Modal>
      )}
    </>
  );
}
