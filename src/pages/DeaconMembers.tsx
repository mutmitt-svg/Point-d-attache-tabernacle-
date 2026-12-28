import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Check, Clock, HeartHandshake, MessageCircle, Phone, Plus, Search, Users as UsersIcon, X } from 'lucide-react';
import {
  listAttendanceRecords,
  listAttendanceSessions,
  listChurchGroups,
  listMembers,
  listNeighborhoods,
  saveMember,
  updateMemberStatus,
} from '../lib/db';
import { getDefaultDeaconNeighborhood } from '../lib/deaconPrefs';
import { buildWhatsAppUrl } from '../lib/receipt';
import { Modal } from '../components/Modal';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { PlanVisitModal } from '../components/PlanVisitModal';
import { useAuth } from '../lib/auth';
import {
  ATTENDANCE_STATUS_LABELS,
  MEMBER_STATUS_LABELS,
  type AttendanceRecord,
  type AttendanceSession,
  type ChurchGroup,
  type Member,
  type MemberStatus,
  type Neighborhood,
} from '../lib/types';

export default function DeaconMembers() {
  const { authReady, profile } = useAuth();
  const [q, setQ] = useState('');
  const [neighborhoodFilter, setNeighborhoodFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | MemberStatus>('all');

  const [members, setMembers] = useState<Member[]>([]);
  const [neighborhoods, setNeighborhoods] = useState<Neighborhood[]>([]);
  const [groups, setGroups] = useState<ChurchGroup[]>([]);
  const [editing, setEditing] = useState<Partial<Member> | null>(null);
  const [saving, setSaving] = useState(false);

  const [historyTarget, setHistoryTarget] = useState<Member | null>(null);
  const [historyRecords, setHistoryRecords] = useState<AttendanceRecord[]>([]);
  const [sessionsMap, setSessionsMap] = useState<Map<string, AttendanceSession>>(new Map());
  const [historyLoading, setHistoryLoading] = useState(false);
  const [visitMemberTarget, setVisitMemberTarget] = useState<Member | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    const saved = getDefaultDeaconNeighborhood(profile.church_id, profile.id);
    if (saved) setNeighborhoodFilter(saved);
  }, [profile]);

  async function load() {
    if (!profile) return;
    const [mList, nList, gList] = await Promise.all([
      listMembers(profile.church_id),
      listNeighborhoods(profile.church_id),
      listChurchGroups(profile.church_id),
    ]);
    setMembers(mList);
    setNeighborhoods(nList);
    setGroups(gList);
  }

  useEffect(() => {
    if (!authReady || !profile) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, profile?.church_id]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return members.filter((m) => {
      if (neighborhoodFilter && m.neighborhood_id !== neighborhoodFilter) return false;
      if (groupFilter && m.group_id !== groupFilter) return false;
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (!term) return true;
      return (
        m.full_name.toLowerCase().includes(term) ||
        m.member_no.toLowerCase().includes(term) ||
        (m.phone || '').toLowerCase().includes(term)
      );
    });
  }, [members, neighborhoodFilter, groupFilter, statusFilter, q]);

  async function save() {
    if (!editing || !profile || !editing.full_name?.trim()) return;
    setSaving(true);
    try {
      await saveMember(profile.church_id, editing);
      setEditing(null);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function openHistory(m: Member) {
    if (!profile) return;
    setHistoryTarget(m);
    setHistoryLoading(true);
    try {
      const [recs, sessList] = await Promise.all([
        listAttendanceRecords(profile.church_id, { memberId: m.id, limitCount: 100 }),
        listAttendanceSessions(profile.church_id, 60),
      ]);
      setHistoryRecords(recs);
      setSessionsMap(new Map(sessList.map((s) => [s.id, s])));
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleStatusChange(m: Member, next: MemberStatus) {
    if (!profile) return;
    await updateMemberStatus(profile.church_id, m.id, next);
    setMembers((prev) => prev.map((row) => (row.id === m.id ? { ...row, status: next } : row)));
    if (historyTarget?.id === m.id) {
      setHistoryTarget({ ...m, status: next });
    }
  }

  const historySummary = useMemo(() => {
    const present = historyRecords.filter((r) => r.status === 'present').length;
    const absent = historyRecords.filter((r) => r.status === 'absent').length;
    const excused = historyRecords.filter((r) => r.status === 'excused').length;
    const rate = historyRecords.length ? Math.round((present / historyRecords.length) * 100) : 0;
    return { present, absent, excused, rate };
  }, [historyRecords]);

  return (
    <>
      <header>
        <div>
          <h1>Annuaire des membres</h1>
          <p>Enregistrez les fidèles et nouveaux venus, mettez à jour leurs coordonnées et consultez leur assiduité.</p>
        </div>
        <button type="button" className="primary" onClick={() => setEditing({})}>
          <Plus size={16} /> Ajouter un membre
        </button>
      </header>

      {notice && <p className="form-info">{notice}</p>}

      <div className="filters">
        <div className="toolbar">
          <Search size={17} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Rechercher par nom, téléphone ou matricule…"
          />
          {q && (
            <button type="button" className="icon-btn" aria-label="Effacer" onClick={() => setQ('')}>
              <X size={15} />
            </button>
          )}
        </div>
        <select value={neighborhoodFilter} onChange={(e) => setNeighborhoodFilter(e.target.value)} aria-label="Quartier">
          <option value="">Tous les quartiers</option>
          {neighborhoods.map((n) => (
            <option key={n.id} value={n.id}>{n.name}</option>
          ))}
        </select>
        <select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} aria-label="Groupe">
          <option value="">Tous les groupes</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | MemberStatus)} aria-label="Statut">
          <option value="all">Tous les statuts</option>
          <option value="active">Actifs</option>
          <option value="absent">Absents prolongés</option>
          <option value="transferred">Transférés</option>
          <option value="suspended">Suspendus</option>
        </select>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Membres de l&apos;assemblée ({filtered.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Membre</th>
                <th>Téléphone / WhatsApp</th>
                <th>Quartier</th>
                <th>Groupe</th>
                <th>Statut</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => {
                const waTarget = m.whatsapp || m.phone;
                return (
                  <tr key={m.id}>
                    <td>
                      <div className="cell-person">
                        <Avatar name={m.full_name} size="sm" />
                        <div className="cell-person-meta">
                          <span className="cell-person-name">{m.full_name}</span>
                          <span className="cell-person-sub mono">{m.member_no}</span>
                        </div>
                      </div>
                    </td>
                    <td className="mono">
                      <div>{m.phone || '—'}</div>
                      {m.whatsapp && m.whatsapp !== m.phone && (
                        <div className="text-muted" style={{ fontSize: 11.5 }}>WA : {m.whatsapp}</div>
                      )}
                    </td>
                    <td className="text-secondary">{m.neighborhoods?.name || '—'}</td>
                    <td className="text-secondary">{m.church_groups?.name || '—'}</td>
                    <td>
                      <span
                        className={`status-label ${
                          m.status === 'active'
                            ? 'status-green'
                            : m.status === 'absent'
                              ? 'status-orange'
                              : 'status-grey'
                        }`}
                      >
                        {MEMBER_STATUS_LABELS[m.status]}
                      </span>
                    </td>
                    <td className="row-actions">
                      {m.phone && (
                        <a className="icon-btn" href={`tel:${m.phone}`} title={`Appeler ${m.full_name}`}>
                          <Phone size={14} />
                        </a>
                      )}
                      {waTarget && (
                        <a
                          className="icon-btn"
                          href={buildWhatsAppUrl(`Bonjour ${m.full_name}, que le Seigneur vous bénisse !`, waTarget)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Message WhatsApp"
                        >
                          <MessageCircle size={14} />
                        </a>
                      )}
                      <button type="button" className="btn-sm" onClick={() => setVisitMemberTarget(m)} title="Planifier une visite">
                        <HeartHandshake size={13} /> Visiter
                      </button>
                      <button type="button" className="btn-sm" onClick={() => void openHistory(m)}>
                        <CalendarCheck size={13} /> Présences
                      </button>
                      <button type="button" className="btn-sm" onClick={() => setEditing(m)}>
                        Modifier
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!filtered.length && (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    <EmptyState
                      icon={UsersIcon}
                      title="Aucun membre trouvé"
                      description="Ajoutez un nouveau membre ou ajustez vos filtres de recherche."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <Modal title={editing.id ? 'Modifier les coordonnées' : 'Ajouter un membre'} onClose={() => !saving && setEditing(null)}>
          <div className="form-grid">
            <label>
              Nom complet
              <input value={editing.full_name || ''} onChange={(e) => setEditing({ ...editing, full_name: e.target.value })} />
            </label>
            <label>
              Sexe
              <select value={editing.sex || ''} onChange={(e) => setEditing({ ...editing, sex: e.target.value })}>
                <option value="">—</option>
                <option value="M">Masculin</option>
                <option value="F">Féminin</option>
                <option value="other">Autre</option>
              </select>
            </label>
            <label>
              Téléphone
              <input value={editing.phone || ''} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} placeholder="Ex : +243 812 345 678" />
            </label>
            <label>
              WhatsApp (si différent)
              <input value={editing.whatsapp || ''} onChange={(e) => setEditing({ ...editing, whatsapp: e.target.value })} placeholder="Ex : +243 812 345 678" />
            </label>
            <label>
              Quartier
              <select value={editing.neighborhood_id || ''} onChange={(e) => setEditing({ ...editing, neighborhood_id: e.target.value })}>
                <option value="">—</option>
                {neighborhoods.map((n) => (
                  <option key={n.id} value={n.id}>{n.name}</option>
                ))}
              </select>
            </label>
            <label>
              Groupe / département
              <select value={editing.group_id || ''} onChange={(e) => setEditing({ ...editing, group_id: e.target.value })}>
                <option value="">—</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
            </label>
            <label>
              Avenue / rue
              <input value={editing.avenue || ''} onChange={(e) => setEditing({ ...editing, avenue: e.target.value })} />
            </label>
            <label>
              Adresse / repère
              <input value={editing.address || ''} onChange={(e) => setEditing({ ...editing, address: e.target.value })} />
            </label>
            <label className="span-2">
              Notes pastorales / accueil
              <textarea value={editing.notes || ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
            </label>
          </div>
          <footer className="modal-actions">
            <button type="button" onClick={() => setEditing(null)} disabled={saving}>Annuler</button>
            <button type="button" className="primary" onClick={save} disabled={saving || !editing.full_name?.trim()}>
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </footer>
        </Modal>
      )}

      {historyTarget && (
        <Modal title={`Assiduité — ${historyTarget.full_name}`} onClose={() => setHistoryTarget(null)} wide>
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <label>
                Statut du membre
                <select
                  value={historyTarget.status}
                  onChange={(e) => void handleStatusChange(historyTarget, e.target.value as MemberStatus)}
                >
                  <option value="active">Actif</option>
                  <option value="absent">Absent prolongé</option>
                  <option value="transferred">Transféré</option>
                  <option value="suspended">Suspendu</option>
                  <option value="deceased">Décédé</option>
                </select>
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 4 }}>
                <span className="text-muted" style={{ fontSize: 12 }}>Taux de présence enregistré</span>
                <strong className="mono" style={{ fontSize: 18 }}>
                  {historySummary.rate}% ({historySummary.present} prés. · {historySummary.absent} abs. · {historySummary.excused} exc.)
                </strong>
              </div>
            </div>

            {historyLoading ? (
              <p className="text-muted">Chargement de l&apos;historique…</p>
            ) : !historyRecords.length ? (
              <EmptyState
                icon={CalendarCheck}
                title="Aucun pointage enregistré"
                description="Les présences et absences de ce membre aux cultes apparaîtront ici."
              />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Culte / Rencontre</th>
                      <th>Statut</th>
                      <th>Motif / Remarque</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyRecords.map((rec) => {
                      const sess = sessionsMap.get(rec.session_id);
                      return (
                        <tr key={rec.id}>
                          <td className="mono text-secondary" style={{ fontSize: 12 }}>
                            {new Date(`${rec.service_date}T00:00:00`).toLocaleDateString('fr-CD')}
                          </td>
                          <td>{sess?.title || 'Culte'}</td>
                          <td>
                            <span
                              className={`status-label ${
                                rec.status === 'present'
                                  ? 'status-green'
                                  : rec.status === 'absent'
                                    ? 'status-red'
                                    : 'status-orange'
                              }`}
                            >
                              {rec.status === 'present' ? (
                                <Check size={13} />
                              ) : rec.status === 'excused' ? (
                                <Clock size={13} />
                              ) : (
                                <X size={13} />
                              )}
                              {ATTENDANCE_STATUS_LABELS[rec.status]}
                            </span>
                          </td>
                          <td className="text-secondary">{rec.note || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Modal>
      )}

      {visitMemberTarget && profile && (
        <PlanVisitModal
          churchId={profile.church_id}
          members={members}
          defaultVisitorName={profile.full_name}
          defaultUserId={profile.id}
          initialMemberId={visitMemberTarget.id}
          initialReason={visitMemberTarget.status === 'absent' ? 'absence' : 'encouragement'}
          onClose={() => setVisitMemberTarget(null)}
          onSaved={() => {
            setNotice(`Visite pastorale planifiée pour ${visitMemberTarget.full_name}.`);
          }}
        />
      )}
    </>
  );
}
