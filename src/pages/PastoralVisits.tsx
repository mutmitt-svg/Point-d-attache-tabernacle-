import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Flame,
  HeartHandshake,
  List,
  MapPin,
  MapPinned,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import {
  createPastoralCase,
  createPastoralVisit,
  deletePastoralCase,
  deletePastoralVisit,
  getChurchName,
  listAttendanceRecords,
  listAttendanceSessions,
  listMembers,
  listNeighborhoods,
  listPastoralCases,
  listPastoralVisits,
  updatePastoralCase,
  updatePastoralVisit,
} from '../lib/db';
import { getDefaultDeaconNeighborhood } from '../lib/deaconPrefs';
import { buildWhatsAppUrl } from '../lib/receipt';
import { useAuth } from '../lib/auth';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { PlanVisitModal, formatMemberPlace } from '../components/PlanVisitModal';
import {
  PASTORAL_CASE_CATEGORY_LABELS,
  PASTORAL_CASE_STATUS_LABELS,
  PASTORAL_VISIT_PRIORITY_LABELS,
  PASTORAL_VISIT_REASON_LABELS,
  PASTORAL_VISIT_STATUS_LABELS,
  type AttendanceRecord,
  type AttendanceSession,
  type Member,
  type Neighborhood,
  type PastoralCase,
  type PastoralCaseCategory,
  type PastoralCaseUrgency,
  type PastoralVisit,
  type PastoralVisitPriority,
  type PastoralVisitReason,
  type PastoralVisitStatus,
} from '../lib/types';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatDateFr(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(`${iso}T00:00:00`).toLocaleDateString('fr-CD');
}

const PRIORITY_RANK: Record<PastoralVisitPriority, number> = {
  urgent: 0,
  normal: 1,
  low: 2,
};

const OPEN_STATUSES: PastoralVisitStatus[] = ['planned', 'reschedule', 'absent_home'];

export default function PastoralVisits() {
  const { authReady, profile } = useAuth();
  const [churchName, setChurchName] = useState('Église');
  const [visits, setVisits] = useState<PastoralVisit[]>([]);
  const [cases, setCases] = useState<PastoralCase[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [neighborhoods, setNeighborhoods] = useState<Neighborhood[]>([]);
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<'to_visit' | 'visited' | 'follow_up' | 'prayers' | 'all'>('to_visit');
  const [scopeMineOnly, setScopeMineOnly] = useState(false);
  const [dueOnly, setDueOnly] = useState(false);
  const [viewMode, setViewMode] = useState<'table' | 'tour'>('table');
  const [q, setQ] = useState('');
  const [neighborhoodFilter, setNeighborhoodFilter] = useState('');
  const [reasonFilter, setReasonFilter] = useState<'' | PastoralVisitReason>('');
  const [priorityFilter, setPriorityFilter] = useState<'' | PastoralVisitPriority>('');
  const [notice, setNotice] = useState<string | null>(null);

  const [planOpen, setPlanOpen] = useState(false);
  const [planInitialMemberId, setPlanInitialMemberId] = useState<string | undefined>(undefined);
  const [reportTarget, setReportTarget] = useState<PastoralVisit | null>(null);
  const [editTarget, setEditTarget] = useState<PastoralVisit | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PastoralVisit | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [caseMemberId, setCaseMemberId] = useState('');
  const [casePersonName, setCasePersonName] = useState('');
  const [caseCategory, setCaseCategory] = useState<PastoralCaseCategory>('prayer');
  const [caseUrgency, setCaseUrgency] = useState<PastoralCaseUrgency>('urgent');
  const [caseSummary, setCaseSummary] = useState('');
  const [savingCase, setSavingCase] = useState(false);
  const [copiedPrayerDigest, setCopiedPrayerDigest] = useState(false);

  useEffect(() => {
    if (!profile) return;
    const saved = getDefaultDeaconNeighborhood(profile.church_id, profile.id);
    if (saved) setNeighborhoodFilter(saved);
  }, [profile]);

  async function load() {
    if (!profile) return;
    setLoading(true);
    try {
      const [vList, cList, mList, nList, sList, rList, cName] = await Promise.all([
        listPastoralVisits(profile.church_id, { limitCount: 500 }),
        listPastoralCases(profile.church_id, 300),
        listMembers(profile.church_id),
        listNeighborhoods(profile.church_id),
        listAttendanceSessions(profile.church_id, 20),
        listAttendanceRecords(profile.church_id, { limitCount: 1200 }),
        getChurchName(profile.church_id).catch(() => 'Église'),
      ]);
      setVisits(vList);
      setCases(cList);
      setMembers(mList);
      setNeighborhoods(nList);
      setSessions(sList);
      setRecords(rList);
      setChurchName(cName);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!authReady || !profile) return;
    load();
    const onRefresh = () => load();
    window.addEventListener('ec:data-changed', onRefresh);
    return () => window.removeEventListener('ec:data-changed', onRefresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, profile?.church_id]);

  const unplannedAbsenteeIds = useMemo(() => {
    const bySessionMember = new Map<string, AttendanceRecord>();
    for (const r of records) {
      bySessionMember.set(`${r.session_id}::${r.member_id}`, r);
    }
    const openVisitMembers = new Set(
      visits.filter((v) => OPEN_STATUSES.includes(v.status)).map((v) => v.member_id),
    );
    const ids: string[] = [];
    for (const m of members) {
      if (openVisitMembers.has(m.id)) continue;
      let consec = 0;
      for (const s of sessions) {
        const rec = bySessionMember.get(`${s.id}::${m.id}`);
        if (!rec) continue;
        if (rec.status === 'absent') consec += 1;
        else break;
      }
      if (consec >= 2 || m.status === 'absent') {
        ids.push(m.id);
      }
    }
    return ids;
  }, [members, sessions, records, visits]);

  const today = todayIso();
  const monthPrefix = today.slice(0, 7);

  function isMyVisit(v: PastoralVisit): boolean {
    if (!profile) return false;
    if (v.assigned_to && v.assigned_to === profile.id) return true;
    const myName = profile.full_name.trim().toLowerCase();
    return !!myName && (v.visitor_name || '').toLowerCase().includes(myName);
  }

  const stats = useMemo(() => {
    const open = visits.filter((v) => OPEN_STATUSES.includes(v.status));
    const urgentOpen = open.filter((v) => v.priority === 'urgent').length;
    const dueTodayOrLate = open.filter((v) => v.planned_on <= today).length;
    const mineOpen = open.filter((v) => isMyVisit(v)).length;
    const visited = visits.filter((v) => v.status === 'visited');
    const visitedThisMonth = visited.filter((v) => (v.visited_on || v.planned_on).startsWith(monthPrefix)).length;
    const openCases = cases.filter((c) => c.prayer_status !== 'resolved');
    const urgentCases = openCases.filter((c) => c.urgency === 'urgent').length;
    return {
      toVisit: open.length,
      urgentOpen,
      dueTodayOrLate,
      mineOpen,
      visitedTotal: visited.length,
      visitedThisMonth,
      followUp: visits.filter((v) => v.follow_up_needed && v.status !== 'cancelled').length,
      openCasesCount: openCases.length,
      urgentCases,
      all: visits.length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visits, cases, today, monthPrefix, profile?.id, profile?.full_name]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = visits.filter((v) => {
      if (tab === 'to_visit' && !OPEN_STATUSES.includes(v.status)) return false;
      if (tab === 'visited' && v.status !== 'visited') return false;
      if (tab === 'follow_up' && (!v.follow_up_needed || v.status === 'cancelled')) return false;
      if (scopeMineOnly && !isMyVisit(v)) return false;
      if (dueOnly && v.planned_on > today) return false;
      if (neighborhoodFilter && v.member?.neighborhood_id !== neighborhoodFilter) return false;
      if (reasonFilter && v.reason !== reasonFilter) return false;
      if (priorityFilter && v.priority !== priorityFilter) return false;
      if (!term) return true;
      return (
        (v.member?.full_name || '').toLowerCase().includes(term) ||
        (v.visitor_name || '').toLowerCase().includes(term) ||
        (v.meeting_place || '').toLowerCase().includes(term) ||
        (v.report_notes || '').toLowerCase().includes(term) ||
        (v.prayer_request || '').toLowerCase().includes(term)
      );
    });

    if (tab === 'to_visit') {
      return list.sort(
        (a, b) =>
          PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
          a.planned_on.localeCompare(b.planned_on),
      );
    }
    return list.sort((a, b) =>
      (b.visited_on || b.planned_on).localeCompare(a.visited_on || a.planned_on),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visits, tab, scopeMineOnly, dueOnly, neighborhoodFilter, reasonFilter, priorityFilter, q, today, profile?.id]);

  // Point 3: Group filtered visits by neighborhood for field tour routing
  const groupedByNeighborhood = useMemo(() => {
    const groups = new Map<string, PastoralVisit[]>();
    for (const v of filtered) {
      const area = v.member?.neighborhoods?.name || 'Quartier non précisé';
      const arr = groups.get(area) ?? [];
      arr.push(v);
      groups.set(area, arr);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b, 'fr'));
  }, [filtered]);

  const filteredCases = useMemo(() => {
    const term = q.trim().toLowerCase();
    return cases
      .filter((c) => {
        if (!term) return true;
        return (
          c.person_name.toLowerCase().includes(term) ||
          c.summary.toLowerCase().includes(term) ||
          (c.pastor_note || '').toLowerCase().includes(term)
        );
      })
      .sort((a, b) => {
        const openA = a.prayer_status === 'resolved' ? 1 : 0;
        const openB = b.prayer_status === 'resolved' ? 1 : 0;
        if (openA !== openB) return openA - openB;
        const urgA = a.urgency === 'urgent' ? 0 : 1;
        const urgB = b.urgency === 'urgent' ? 0 : 1;
        return urgA - urgB || b.updated_at.localeCompare(a.updated_at);
      });
  }, [cases, q]);

  async function confirmDelete() {
    if (!profile || !deleteTarget) return;
    setDeleting(true);
    try {
      await deletePastoralVisit(profile.church_id, deleteTarget.id);
      setDeleteTarget(null);
      setNotice('Visite supprimée.');
      await load();
    } finally {
      setDeleting(false);
    }
  }

  async function handleCreateCase(e: FormEvent) {
    e.preventDefault();
    if (!profile || !casePersonName.trim() || !caseSummary.trim()) return;
    setSavingCase(true);
    try {
      await createPastoralCase(profile.church_id, {
        member_id: caseMemberId || null,
        person_name: casePersonName.trim(),
        category: caseCategory,
        urgency: caseUrgency,
        summary: caseSummary.trim(),
      });
      setNewCaseOpen(false);
      setCaseMemberId('');
      setCasePersonName('');
      setCaseSummary('');
      setNotice('Sujet pastoral ajouté au suivi de prière.');
      setTab('prayers');
      await load();
    } finally {
      setSavingCase(false);
    }
  }

  async function copyPrayerDigest() {
    const active = cases.filter((c) => c.prayer_status !== 'resolved');
    if (!active.length) return;
    const text = [
      `*SUJETS DE PRIÈRE & URGENCES — ${churchName.toUpperCase()}*`,
      `Date : ${formatDateFr(today)}`,
      '',
      ...active.map(
        (c) =>
          `• ${c.urgency === 'urgent' ? '[URGENT] ' : ''}${c.person_name} (${PASTORAL_CASE_CATEGORY_LABELS[c.category]}) : ${c.summary} — _${PASTORAL_CASE_STATUS_LABELS[c.prayer_status]}_`,
      ),
    ].join('\n');
    await navigator.clipboard.writeText(text);
    setCopiedPrayerDigest(true);
    setTimeout(() => setCopiedPrayerDigest(false), 2500);
  }

  return (
    <>
      <header>
        <div>
          <h1>Visites pastorales</h1>
          <p>
            Organisez les tournées par quartier, suivez vos visites et transmettez les sujets de prière urgents.
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            onClick={() => {
              setCaseMemberId('');
              setCasePersonName('');
              setCaseCategory('prayer');
              setCaseUrgency('urgent');
              setCaseSummary('');
              setNewCaseOpen(true);
            }}
          >
            <Flame size={15} /> Sujet / cas urgent
          </button>
          {unplannedAbsenteeIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setPlanInitialMemberId(undefined);
                setPlanOpen(true);
              }}
              title="Planifier des visites pour les membres absents"
            >
              <UserX size={15} /> Absents non visités ({unplannedAbsenteeIds.length})
            </button>
          )}
          <button
            type="button"
            className="primary"
            onClick={() => {
              setPlanInitialMemberId(undefined);
              setPlanOpen(true);
            }}
          >
            <Plus size={16} /> Planifier une visite
          </button>
        </div>
      </header>

      {notice && <p className="form-info">{notice}</p>}

      <section className="cards">
        <div className="card">
          <div className="card-head">
            <p>À visiter (planifiées)</p>
            <span className="card-icon" aria-hidden="true"><CalendarCheck size={15} /></span>
          </div>
          <strong style={{ color: stats.dueTodayOrLate > 0 ? 'var(--accent)' : undefined }}>{stats.toVisit}</strong>
          <p className="card-sub">
            {stats.mineOpen} pour moi · {stats.dueTodayOrLate} due(s) ce jour
          </p>
        </div>

        <div className="card">
          <div className="card-head">
            <p>Déjà visités</p>
            <span className="card-icon" aria-hidden="true"><UserCheck size={15} /></span>
          </div>
          <strong style={{ color: 'var(--ok)' }}>{stats.visitedTotal}</strong>
          <p className="card-sub">{stats.visitedThisMonth} visite(s) effectuée(s) ce mois</p>
        </div>

        <div className="card">
          <div className="card-head">
            <p>Absents sans visite</p>
            <span className="card-icon" aria-hidden="true"><AlertTriangle size={15} /></span>
          </div>
          <strong style={{ color: unplannedAbsenteeIds.length > 0 ? 'var(--danger)' : undefined }}>
            {unplannedAbsenteeIds.length}
          </strong>
          <p className="card-sub">Absences répétées à planifier</p>
        </div>

        <div className="card card-accent">
          <div className="card-head">
            <p>Prières &amp; cas pastoraux</p>
            <span className="card-icon" aria-hidden="true"><HeartHandshake size={15} /></span>
          </div>
          <strong>{stats.openCasesCount}</strong>
          <p className="card-sub">{stats.urgentCases} cas urgent(s) ouvert(s)</p>
        </div>
      </section>

      <div className="filters">
        <div className="toolbar">
          <Search size={17} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Rechercher un membre, un visiteur, un lieu ou sujet de prière…"
          />
          {q && (
            <button type="button" className="icon-btn" aria-label="Effacer" onClick={() => setQ('')}>
              <X size={15} />
            </button>
          )}
        </div>
        {tab !== 'prayers' && (
          <>
            <select value={neighborhoodFilter} onChange={(e) => setNeighborhoodFilter(e.target.value)} aria-label="Quartier">
              <option value="">Tous les quartiers</option>
              {neighborhoods.map((n) => (
                <option key={n.id} value={n.id}>{n.name}</option>
              ))}
            </select>
            <select
              value={reasonFilter}
              onChange={(e) => setReasonFilter(e.target.value as '' | PastoralVisitReason)}
              aria-label="Motif"
            >
              <option value="">Tous les motifs</option>
              {Object.entries(PASTORAL_VISIT_REASON_LABELS).map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as '' | PastoralVisitPriority)}
              aria-label="Priorité"
            >
              <option value="">Toutes priorités</option>
              {Object.entries(PASTORAL_VISIT_PRIORITY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
          </>
        )}
      </div>

      <section className="panel">
        <div className="panel-head">
          <div className="segmented" role="tablist" aria-label="Filtrer les visites">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'to_visit'}
              className={tab === 'to_visit' ? 'is-active' : ''}
              onClick={() => setTab('to_visit')}
            >
              À visiter ({stats.toVisit})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'visited'}
              className={tab === 'visited' ? 'is-active' : ''}
              onClick={() => setTab('visited')}
            >
              Déjà visités ({stats.visitedTotal})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'follow_up'}
              className={tab === 'follow_up' ? 'is-active' : ''}
              onClick={() => setTab('follow_up')}
            >
              Suivis ({stats.followUp})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'prayers'}
              className={tab === 'prayers' ? 'is-active' : ''}
              onClick={() => setTab('prayers')}
            >
              Prières &amp; urgences ({stats.openCasesCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'all'}
              className={tab === 'all' ? 'is-active' : ''}
              onClick={() => setTab('all')}
            >
              Toutes ({stats.all})
            </button>
          </div>

          {tab === 'prayers' ? (
            <div className="header-actions">
              {stats.openCasesCount > 0 && (
                <button type="button" className="btn-sm" onClick={copyPrayerDigest}>
                  <Copy size={14} /> {copiedPrayerDigest ? 'Résumé copié !' : 'Copier pour le pasteur'}
                </button>
              )}
            </div>
          ) : (
            <div className="header-actions">
              <button
                type="button"
                className={`btn-sm${scopeMineOnly ? ' primary' : ''}`}
                onClick={() => setScopeMineOnly((v) => !v)}
              >
                Mes visites ({stats.mineOpen})
              </button>
              <button
                type="button"
                className={`btn-sm${dueOnly ? ' primary' : ''}`}
                onClick={() => setDueOnly((v) => !v)}
              >
                Aujourd&apos;hui / retard
              </button>
              <div className="segmented" role="group" aria-label="Affichage">
                <button
                  type="button"
                  className={viewMode === 'table' ? 'is-active' : ''}
                  onClick={() => setViewMode('table')}
                >
                  <List size={14} /> Liste
                </button>
                <button
                  type="button"
                  className={viewMode === 'tour' ? 'is-active' : ''}
                  onClick={() => setViewMode('tour')}
                >
                  <MapPinned size={14} /> Tournée
                </button>
              </div>
            </div>
          )}
        </div>

        {tab === 'prayers' ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Personne &amp; catégorie</th>
                  <th>Urgence</th>
                  <th>Sujet de prière / situation</th>
                  <th>Suivi pastoral</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredCases.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div style={{ display: 'grid', gap: 2 }}>
                        <strong>{c.person_name}</strong>
                        <span className="text-muted" style={{ fontSize: 12 }}>
                          {PASTORAL_CASE_CATEGORY_LABELS[c.category]} · {formatDateFr(c.created_at.slice(0, 10))}
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className={`status-label ${c.urgency === 'urgent' ? 'status-red' : 'status-blue'}`}>
                        {c.urgency === 'urgent' ? 'Urgent' : 'Normal'}
                      </span>
                    </td>
                    <td style={{ minWidth: 200, maxWidth: 340 }}>
                      <div style={{ fontSize: 13 }}>{c.summary}</div>
                      {c.pastor_note && (
                        <div className="text-muted" style={{ fontSize: 12, marginTop: 2 }}>
                          Note : {c.pastor_note}
                        </div>
                      )}
                    </td>
                    <td>
                      <span
                        className={`status-label ${
                          c.prayer_status === 'resolved'
                            ? 'status-green'
                            : c.prayer_status === 'sent_to_pastor'
                              ? 'status-blue'
                              : 'status-orange'
                        }`}
                      >
                        {PASTORAL_CASE_STATUS_LABELS[c.prayer_status]}
                      </span>
                    </td>
                    <td>
                      <div className="row-actions">
                        {c.prayer_status === 'in_prayer' && (
                          <button
                            type="button"
                            className="btn-sm"
                            onClick={async () => {
                              if (!profile) return;
                              await updatePastoralCase(profile.church_id, c.id, { prayer_status: 'sent_to_pastor' });
                              await load();
                            }}
                          >
                            <Send size={13} /> Transmettre au pasteur
                          </button>
                        )}
                        {c.prayer_status !== 'resolved' && (
                          <button
                            type="button"
                            className="btn-sm primary"
                            onClick={async () => {
                              if (!profile) return;
                              await updatePastoralCase(profile.church_id, c.id, { prayer_status: 'resolved' });
                              await load();
                            }}
                          >
                            <CheckCircle2 size={13} /> Résolu
                          </button>
                        )}
                        {(profile?.role === 'super_admin' || (c.created_by === profile?.id && c.prayer_status !== 'resolved')) && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Supprimer"
                            onClick={async () => {
                              if (!profile) return;
                              await deletePastoralCase(profile.church_id, c.id);
                              await load();
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!filteredCases.length && (
                  <tr>
                    <td colSpan={5} className="empty-cell">
                      <EmptyState
                        icon={HeartHandshake}
                        title="Aucun sujet de prière ou cas urgent"
                        description="Ajoutez un cas sensible ou enregistrez une requête de prière lors d'une visite."
                        action={
                          <button type="button" className="primary btn-sm" onClick={() => setNewCaseOpen(true)}>
                            <Plus size={14} /> Ajouter un sujet
                          </button>
                        }
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : viewMode === 'tour' ? (
          <div className="tour-groups">
            {groupedByNeighborhood.map(([areaName, areaVisits]) => (
              <div key={areaName} className="tour-group">
                <div className="tour-group-head">
                  <h3>
                    <MapPin size={15} /> {areaName}
                  </h3>
                  <span className="text-muted" style={{ fontSize: 12.5 }}>
                    {areaVisits.length} visite(s)
                  </span>
                </div>
                <div className="tour-cards">
                  {areaVisits.map((v) => {
                    const memberName = v.member?.full_name || 'Membre archivé';
                    const phone = v.member?.phone || null;
                    const waTarget = v.member?.whatsapp || phone;
                    return (
                      <article key={v.id} className="tour-card">
                        <div className="tour-card-top">
                          <div className="cell-person">
                            <Avatar name={memberName} size="sm" />
                            <div className="cell-person-meta">
                              <span className="cell-person-name">{memberName}</span>
                              <span className="cell-person-sub">
                                {formatDateFr(v.planned_on)}
                                {v.planned_time ? ` · ${v.planned_time}` : ''} · {PASTORAL_VISIT_REASON_LABELS[v.reason]}
                              </span>
                            </div>
                          </div>
                          <span
                            className={`status-label ${
                              v.priority === 'urgent' ? 'status-red' : v.priority === 'normal' ? 'status-blue' : 'status-grey'
                            }`}
                          >
                            {PASTORAL_VISIT_PRIORITY_LABELS[v.priority]}
                          </span>
                        </div>
                        <div className="text-secondary" style={{ fontSize: 12.5 }}>
                          Lieu : {v.meeting_place || formatMemberPlace(v.member) || 'Non renseigné'}
                          {v.visitor_name ? ` · Visiteur : ${v.visitor_name}` : ''}
                        </div>
                        <div className="tour-card-actions">
                          {phone && (
                            <a className="btn btn-sm" href={`tel:${phone}`}>
                              <Phone size={13} /> Appeler
                            </a>
                          )}
                          {waTarget && (
                            <a
                              className="btn btn-sm"
                              href={buildWhatsAppUrl(
                                `Bonjour ${memberName}, c'est le diaconat de ${churchName}. Nous souhaitons passer vous rendre visite le ${formatDateFr(v.planned_on)}.`,
                                waTarget,
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <MessageCircle size={13} /> WhatsApp
                            </a>
                          )}
                          {v.status !== 'visited' && v.status !== 'cancelled' && (
                            <button type="button" className="btn-sm primary" onClick={() => setReportTarget(v)}>
                              <ClipboardCheck size={13} /> Visité / Rapport
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
            {!groupedByNeighborhood.length && !loading && (
              <EmptyState
                icon={MapPinned}
                title="Aucune visite dans cette tournée"
                description="Ajustez vos filtres ou planifiez une visite pour organiser votre parcours par quartier."
              />
            )}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Membre &amp; zone</th>
                  <th>Date &amp; lieu</th>
                  <th>Motif &amp; priorité</th>
                  <th>Visiteur(s)</th>
                  <th>Statut &amp; compte-rendu</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {!loading &&
                  filtered.map((v) => {
                    const memberName = v.member?.full_name || 'Membre archivé';
                    const phone = v.member?.phone || null;
                    const waTarget = v.member?.whatsapp || phone;
                    const isLate = OPEN_STATUSES.includes(v.status) && v.planned_on < today;
                    const isToday = OPEN_STATUSES.includes(v.status) && v.planned_on === today;
                    const waText =
                      v.status === 'visited'
                        ? `Bonjour ${memberName}, c'est le diaconat de ${churchName}. Suite à notre visite du ${formatDateFr(v.visited_on || v.planned_on)}, nous continuons de prier avec vous. Que le Seigneur vous bénisse.`
                        : `Bonjour ${memberName}, c'est le diaconat de ${churchName}. Nous souhaitons passer vous rendre visite le ${formatDateFr(v.planned_on)}${v.planned_time ? ` vers ${v.planned_time}` : ''}. Merci de nous confirmer votre disponibilité.`;
                    const canDelete =
                      profile && (profile.role === 'super_admin' || (v.created_by === profile.id && v.status === 'planned'));

                    return (
                      <tr key={v.id}>
                        <td>
                          <div className="cell-person">
                            <Avatar name={memberName} size="sm" />
                            <div className="cell-person-meta">
                              <span className="cell-person-name">{memberName}</span>
                              <span className="cell-person-sub">
                                {[v.member?.neighborhoods?.name, v.member?.church_groups?.name, phone]
                                  .filter(Boolean)
                                  .join(' · ') || '—'}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td>
                          <div style={{ display: 'grid', gap: 3 }}>
                            <span className="mono" style={{ fontSize: 12.5 }}>
                              {v.status === 'visited' && v.visited_on
                                ? `Visité le ${formatDateFr(v.visited_on)}`
                                : `${formatDateFr(v.planned_on)}${v.planned_time ? ` · ${v.planned_time}` : ''}`}
                            </span>
                            {isLate && (
                              <span className="status-label status-red" style={{ fontSize: 11.5 }}>
                                En retard
                              </span>
                            )}
                            {isToday && (
                              <span className="status-label status-blue" style={{ fontSize: 11.5 }}>
                                Aujourd&apos;hui
                              </span>
                            )}
                            <span className="text-muted" style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <MapPin size={12} /> {v.meeting_place || formatMemberPlace(v.member) || 'Adresse non renseignée'}
                            </span>
                          </div>
                        </td>

                        <td>
                          <div style={{ display: 'grid', gap: 3 }}>
                            <span className="font-medium">{PASTORAL_VISIT_REASON_LABELS[v.reason]}</span>
                            <span
                              className={`status-label ${
                                v.priority === 'urgent'
                                  ? 'status-red'
                                  : v.priority === 'normal'
                                    ? 'status-blue'
                                    : 'status-grey'
                              }`}
                              style={{ fontSize: 12 }}
                            >
                              Priorité {PASTORAL_VISIT_PRIORITY_LABELS[v.priority].toLowerCase()}
                            </span>
                          </div>
                        </td>

                        <td className="text-secondary">{v.visitor_name || '—'}</td>

                        <td style={{ minWidth: 185, maxWidth: 280 }}>
                          <div style={{ display: 'grid', gap: 4 }}>
                            <span
                              className={`status-label ${
                                v.status === 'visited'
                                  ? 'status-green'
                                  : v.status === 'planned'
                                    ? 'status-blue'
                                    : v.status === 'absent_home' || v.status === 'reschedule'
                                      ? 'status-orange'
                                      : 'status-grey'
                              }`}
                            >
                              {v.status === 'visited' ? (
                                <CheckCircle2 size={13} />
                              ) : v.status === 'planned' ? (
                                <Calendar size={13} />
                              ) : (
                                <Clock size={13} />
                              )}
                              {PASTORAL_VISIT_STATUS_LABELS[v.status]}
                            </span>
                            {(v.report_notes || v.prep_notes) && (
                              <span className="text-secondary" style={{ fontSize: 12 }}>
                                {v.report_notes || v.prep_notes}
                              </span>
                            )}
                            {v.prayer_request && (
                              <span className="text-muted" style={{ fontSize: 11.5 }}>
                                Prière : {v.prayer_request}
                              </span>
                            )}
                            {v.follow_up_needed && (
                              <span className="status-label status-orange" style={{ fontSize: 11.5 }}>
                                Suivi requis{v.next_visit_on ? ` · le ${formatDateFr(v.next_visit_on)}` : ''}
                              </span>
                            )}
                          </div>
                        </td>

                        <td>
                          <div className="row-actions">
                            {phone && (
                              <a className="icon-btn" href={`tel:${phone}`} title={`Appeler ${memberName}`}>
                                <Phone size={14} />
                              </a>
                            )}
                            {waTarget && (
                              <a
                                className="icon-btn"
                                href={buildWhatsAppUrl(waText, waTarget)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Message WhatsApp"
                              >
                                <MessageCircle size={14} />
                              </a>
                            )}
                            {v.status !== 'visited' && v.status !== 'cancelled' && (
                              <button
                                type="button"
                                className="btn-sm primary"
                                onClick={() => setReportTarget(v)}
                                title="Enregistrer le compte-rendu de visite"
                              >
                                <ClipboardCheck size={13} /> Visité / Rapport
                              </button>
                            )}
                            {v.status === 'visited' && (
                              <button
                                type="button"
                                className="btn-sm"
                                onClick={() => {
                                  setPlanInitialMemberId(v.member_id);
                                  setPlanOpen(true);
                                }}
                                title="Planifier une nouvelle visite pour ce membre"
                              >
                                <RefreshCw size={13} /> Revoir
                              </button>
                            )}
                            <button
                              type="button"
                              className="icon-btn"
                              onClick={() => setEditTarget(v)}
                              title="Modifier la visite"
                            >
                              <Pencil size={14} />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                className="icon-btn"
                                onClick={() => setDeleteTarget(v)}
                                title="Supprimer cette visite planifiée"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                {loading &&
                  Array.from({ length: 4 }).map((_, i) => (
                    <tr key={i}>
                      <td><div className="skeleton-line" style={{ width: '75%' }} /></td>
                      <td><div className="skeleton-line" style={{ width: '70%' }} /></td>
                      <td><div className="skeleton-line" style={{ width: 95 }} /></td>
                      <td><div className="skeleton-line" style={{ width: 90 }} /></td>
                      <td><div className="skeleton-line" style={{ width: '80%' }} /></td>
                      <td><div className="skeleton-line" style={{ width: 90, marginLeft: 'auto' }} /></td>
                    </tr>
                  ))}
                {!loading && !filtered.length && (
                  <tr>
                    <td colSpan={6} className="empty-cell">
                      <EmptyState
                        icon={HeartHandshake}
                        title={
                          tab === 'visited'
                            ? 'Aucune visite effectuée enregistrée'
                            : 'Aucune visite dans cette vue'
                        }
                        description={
                          tab === 'to_visit'
                            ? 'Planifiez une visite pour un membre absent, malade ou nouveau venu afin de coordonner le diaconat.'
                            : 'Ajustez vos filtres ou basculez vers l’onglet « À visiter ».'
                        }
                        action={
                          tab === 'to_visit' ? (
                            <button
                              type="button"
                              className="primary btn-sm"
                              onClick={() => {
                                setPlanInitialMemberId(undefined);
                                setPlanOpen(true);
                              }}
                            >
                              <Plus size={14} /> Planifier une visite
                            </button>
                          ) : undefined
                        }
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {planOpen && profile && (
        <PlanVisitModal
          churchId={profile.church_id}
          members={members}
          defaultVisitorName={profile.full_name}
          defaultUserId={profile.id}
          initialMemberId={planInitialMemberId}
          initialReason={unplannedAbsenteeIds.length > 0 && !planInitialMemberId ? 'absence' : 'encouragement'}
          suggestedMemberIds={unplannedAbsenteeIds}
          allowBulk
          onClose={() => setPlanOpen(false)}
          onSaved={async (count) => {
            setNotice(
              count > 1
                ? `${count} visites pastorales planifiées.`
                : 'Visite pastorale planifiée avec succès.',
            );
            await load();
          }}
        />
      )}

      {newCaseOpen && (
        <Modal title="Ajouter un sujet de prière / cas urgent" onClose={() => !savingCase && setNewCaseOpen(false)}>
          <form onSubmit={handleCreateCase} style={{ display: 'grid', gap: 14 }}>
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <label className="span-2">
                Membre concerné (optionnel)
                <select
                  value={caseMemberId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setCaseMemberId(id);
                    const found = members.find((m) => m.id === id);
                    if (found) setCasePersonName(found.full_name);
                  }}
                >
                  <option value="">Saisie libre (famille, visiteur, membre…)</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>{m.full_name}</option>
                  ))}
                </select>
              </label>
              <label className="span-2">
                Nom de la personne / famille
                <input
                  type="text"
                  required
                  maxLength={150}
                  value={casePersonName}
                  onChange={(e) => setCasePersonName(e.target.value)}
                  placeholder="Ex : Sœur Nadine & famille"
                />
              </label>
              <label>
                Catégorie
                <select value={caseCategory} onChange={(e) => setCaseCategory(e.target.value as PastoralCaseCategory)}>
                  {Object.entries(PASTORAL_CASE_CATEGORY_LABELS).map(([k, l]) => (
                    <option key={k} value={k}>{l}</option>
                  ))}
                </select>
              </label>
              <label>
                Urgence
                <select value={caseUrgency} onChange={(e) => setCaseUrgency(e.target.value as PastoralCaseUrgency)}>
                  <option value="urgent">Urgent (à transmettre)</option>
                  <option value="normal">Normal</option>
                </select>
              </label>
              <label className="span-2">
                Détail du sujet de prière ou de la situation
                <textarea
                  rows={3}
                  required
                  maxLength={600}
                  value={caseSummary}
                  onChange={(e) => setCaseSummary(e.target.value)}
                  placeholder="Hospitalisation, deuil, besoin spirituel ou action de grâce…"
                />
              </label>
            </div>
            <footer className="modal-actions">
              <button type="button" onClick={() => setNewCaseOpen(false)} disabled={savingCase}>Annuler</button>
              <button type="submit" className="primary" disabled={savingCase || !casePersonName.trim() || !caseSummary.trim()}>
                <CheckCircle2 size={15} /> {savingCase ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </footer>
          </form>
        </Modal>
      )}

      {reportTarget && profile && (
        <VisitReportModal
          churchId={profile.church_id}
          visit={reportTarget}
          defaultVisitorName={profile.full_name}
          defaultUserId={profile.id}
          onClose={() => setReportTarget(null)}
          onSaved={async (msg) => {
            setReportTarget(null);
            setNotice(msg);
            await load();
          }}
        />
      )}

      {editTarget && profile && (
        <EditVisitModal
          churchId={profile.church_id}
          visit={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={async () => {
            setEditTarget(null);
            setNotice('Visite mise à jour.');
            await load();
          }}
        />
      )}

      {deleteTarget && (
        <Modal title="Supprimer la visite planifiée" onClose={() => !deleting && setDeleteTarget(null)}>
          <p>
            Voulez-vous supprimer la visite prévue pour{' '}
            <strong>{deleteTarget.member?.full_name || 'ce membre'}</strong> le{' '}
            <strong>{formatDateFr(deleteTarget.planned_on)}</strong> ?
          </p>
          <footer className="modal-actions">
            <button type="button" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Annuler
            </button>
            <button type="button" className="danger-btn" onClick={confirmDelete} disabled={deleting}>
              {deleting ? 'Suppression…' : 'Supprimer'}
            </button>
          </footer>
        </Modal>
      )}
    </>
  );
}

function VisitReportModal({
  churchId,
  visit,
  defaultVisitorName,
  defaultUserId,
  onClose,
  onSaved,
}: {
  churchId: string;
  visit: PastoralVisit;
  defaultVisitorName: string;
  defaultUserId: string;
  onClose: () => void;
  onSaved: (notice: string) => Promise<void>;
}) {
  const [status, setStatus] = useState<PastoralVisitStatus>('visited');
  const [visitedOn, setVisitedOn] = useState(visit.visited_on || todayIso());
  const [visitorName, setVisitorName] = useState(visit.visitor_name || defaultVisitorName);
  const [reportNotes, setReportNotes] = useState(visit.report_notes || '');
  const [prayerRequest, setPrayerRequest] = useState(visit.prayer_request || '');
  const [escalatePrayer, setEscalatePrayer] = useState(true);
  const [followUpNeeded, setFollowUpNeeded] = useState(visit.follow_up_needed);
  const [nextVisitOn, setNextVisitOn] = useState(visit.next_visit_on || '');
  const [autoScheduleNext, setAutoScheduleNext] = useState(false);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await updatePastoralVisit(churchId, visit.id, {
        status,
        visited_on: status === 'visited' ? visitedOn : null,
        visitor_name: visitorName || null,
        report_notes: reportNotes || null,
        prayer_request: prayerRequest || null,
        follow_up_needed: followUpNeeded,
        next_visit_on: followUpNeeded && nextVisitOn ? nextVisitOn : null,
      });

      if (prayerRequest.trim() && escalatePrayer) {
        await createPastoralCase(churchId, {
          member_id: visit.member_id,
          person_name: visit.member?.full_name || 'Membre',
          category:
            visit.reason === 'illness'
              ? 'illness'
              : visit.reason === 'bereavement'
                ? 'bereavement'
                : visit.reason === 'family'
                  ? 'family'
                  : 'prayer',
          urgency: visit.priority === 'urgent' ? 'urgent' : 'normal',
          summary: prayerRequest.trim(),
          source_visit_id: visit.id,
        });
      }

      let scheduledNext = false;
      if (followUpNeeded && autoScheduleNext && nextVisitOn) {
        await createPastoralVisit(churchId, {
          member_id: visit.member_id,
          reason: visit.reason,
          priority: visit.priority,
          planned_on: nextVisitOn,
          planned_time: visit.planned_time,
          meeting_place: visit.meeting_place,
          visitor_name: visitorName || defaultVisitorName,
          assigned_to: defaultUserId,
          prep_notes: reportNotes ? `Suite visite du ${visitedOn} : ${reportNotes}`.slice(0, 500) : null,
        });
        scheduledNext = true;
      }

      const memberLabel = visit.member?.full_name || 'le membre';
      await onSaved(
        scheduledNext
          ? `Compte-rendu enregistré pour ${memberLabel} et prochaine visite planifiée le ${formatDateFr(nextVisitOn)}.`
          : `Compte-rendu enregistré pour ${memberLabel} (${PASTORAL_VISIT_STATUS_LABELS[status]}).`,
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Compte-rendu — ${visit.member?.full_name || 'Visite'}`} onClose={() => !saving && onClose()}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
        <div className="form-grid" style={{ marginBottom: 0 }}>
          <label>
            Résultat de la visite
            <select value={status} onChange={(e) => setStatus(e.target.value as PastoralVisitStatus)}>
              <option value="visited">Visite effectuée</option>
              <option value="absent_home">Absent sur place</option>
              <option value="reschedule">À reprogrammer</option>
              <option value="cancelled">Annulée</option>
            </select>
          </label>

          <label>
            Date réelle
            <input
              type="date"
              required={status === 'visited'}
              value={visitedOn}
              onChange={(e) => setVisitedOn(e.target.value)}
            />
          </label>

          <label className="span-2">
            Visite effectuée par
            <input
              type="text"
              maxLength={120}
              value={visitorName}
              onChange={(e) => setVisitorName(e.target.value)}
            />
          </label>

          <label className="span-2">
            Compte-rendu / état constaté
            <textarea
              rows={3}
              maxLength={1000}
              value={reportNotes}
              onChange={(e) => setReportNotes(e.target.value)}
              placeholder="Accueil, nouvelles de la famille, raisons de l'absence, encouragements…"
            />
          </label>

          <label className="span-2">
            Sujet de prière / besoin pastoral (facultatif)
            <textarea
              rows={2}
              maxLength={500}
              value={prayerRequest}
              onChange={(e) => setPrayerRequest(e.target.value)}
              placeholder="Sujets à porter en prière ou à transmettre aux responsables…"
            />
          </label>

          {prayerRequest.trim() && (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={escalatePrayer}
                onChange={(e) => setEscalatePrayer(e.target.checked)}
              />
              <span>Ajouter ce sujet à l&apos;onglet « Prières &amp; urgences » pour le suivi pastoral</span>
            </label>
          )}

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={followUpNeeded}
              onChange={(e) => setFollowUpNeeded(e.target.checked)}
            />
            <span>Un suivi ou une nouvelle visite reste nécessaire</span>
          </label>

          {followUpNeeded && (
            <>
              <label>
                Date de suivi souhaitée
                <input
                  type="date"
                  value={nextVisitOn}
                  onChange={(e) => setNextVisitOn(e.target.value)}
                />
              </label>
              <label className="checkbox-row" style={{ alignSelf: 'end' }}>
                <input
                  type="checkbox"
                  checked={autoScheduleNext}
                  disabled={!nextVisitOn}
                  onChange={(e) => setAutoScheduleNext(e.target.checked)}
                />
                <span>Créer automatiquement la prochaine visite</span>
              </label>
            </>
          )}
        </div>

        <footer className="modal-actions">
          <button type="button" onClick={onClose} disabled={saving}>Annuler</button>
          <button type="submit" className="primary" disabled={saving}>
            <CheckCircle2 size={15} /> {saving ? 'Enregistrement…' : 'Enregistrer le rapport'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

function EditVisitModal({
  churchId,
  visit,
  onClose,
  onSaved,
}: {
  churchId: string;
  visit: PastoralVisit;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [reason, setReason] = useState<PastoralVisitReason>(visit.reason);
  const [priority, setPriority] = useState<PastoralVisitPriority>(visit.priority);
  const [status, setStatus] = useState<PastoralVisitStatus>(visit.status);
  const [plannedOn, setPlannedOn] = useState(visit.planned_on);
  const [plannedTime, setPlannedTime] = useState(visit.planned_time || '');
  const [meetingPlace, setMeetingPlace] = useState(visit.meeting_place || '');
  const [visitorName, setVisitorName] = useState(visit.visitor_name || '');
  const [prepNotes, setPrepNotes] = useState(visit.prep_notes || '');
  const [reportNotes, setReportNotes] = useState(visit.report_notes || '');
  const [prayerRequest, setPrayerRequest] = useState(visit.prayer_request || '');
  const [followUpNeeded, setFollowUpNeeded] = useState(visit.follow_up_needed);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await updatePastoralVisit(churchId, visit.id, {
        reason,
        priority,
        status,
        planned_on: plannedOn,
        planned_time: plannedTime || null,
        meeting_place: meetingPlace || null,
        visitor_name: visitorName || null,
        prep_notes: prepNotes || null,
        report_notes: reportNotes || null,
        prayer_request: prayerRequest || null,
        follow_up_needed: followUpNeeded,
        visited_on: status === 'visited' ? (visit.visited_on || todayIso()) : visit.visited_on,
      });
      await onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Modifier la visite — ${visit.member?.full_name || 'Membre'}`} onClose={() => !saving && onClose()}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
        <div className="form-grid" style={{ marginBottom: 0 }}>
          <label>
            Motif
            <select value={reason} onChange={(e) => setReason(e.target.value as PastoralVisitReason)}>
              {Object.entries(PASTORAL_VISIT_REASON_LABELS).map(([k, l]) => (
                <option key={k} value={k}>{l}</option>
              ))}
            </select>
          </label>
          <label>
            Priorité
            <select value={priority} onChange={(e) => setPriority(e.target.value as PastoralVisitPriority)}>
              {Object.entries(PASTORAL_VISIT_PRIORITY_LABELS).map(([k, l]) => (
                <option key={k} value={k}>{l}</option>
              ))}
            </select>
          </label>
          <label>
            Statut
            <select value={status} onChange={(e) => setStatus(e.target.value as PastoralVisitStatus)}>
              {Object.entries(PASTORAL_VISIT_STATUS_LABELS).map(([k, l]) => (
                <option key={k} value={k}>{l}</option>
              ))}
            </select>
          </label>
          <label>
            Date prévue
            <input type="date" required value={plannedOn} onChange={(e) => setPlannedOn(e.target.value)} />
          </label>
          <label>
            Heure souhaitée
            <input type="time" value={plannedTime} onChange={(e) => setPlannedTime(e.target.value)} />
          </label>
          <label>
            Visiteur(s)
            <input type="text" maxLength={120} value={visitorName} onChange={(e) => setVisitorName(e.target.value)} />
          </label>
          <label className="span-2">
            Lieu / adresse / repère
            <input type="text" maxLength={200} value={meetingPlace} onChange={(e) => setMeetingPlace(e.target.value)} />
          </label>
          <label className="span-2">
            Notes de préparation
            <textarea rows={2} maxLength={500} value={prepNotes} onChange={(e) => setPrepNotes(e.target.value)} />
          </label>
          <label className="span-2">
            Compte-rendu
            <textarea rows={2} maxLength={1000} value={reportNotes} onChange={(e) => setReportNotes(e.target.value)} />
          </label>
          <label className="span-2">
            Sujet de prière
            <textarea rows={2} maxLength={500} value={prayerRequest} onChange={(e) => setPrayerRequest(e.target.value)} />
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={followUpNeeded} onChange={(e) => setFollowUpNeeded(e.target.checked)} />
            <span>Suivi supplémentaire requis</span>
          </label>
        </div>

        <footer className="modal-actions">
          <button type="button" onClick={onClose} disabled={saving}>Annuler</button>
          <button type="submit" className="primary" disabled={saving}>
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
