import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarCheck, CalendarX, Clock, MessageCircle, Phone, Search, UserCheck, UserX, X } from 'lucide-react';
import {
  getChurchName,
  listAttendanceRecords,
  listAttendanceSessions,
  listChurchGroups,
  listMembers,
  listNeighborhoods,
  listPastoralVisits,
  updateMemberStatus,
} from '../lib/db';
import { getDefaultDeaconNeighborhood } from '../lib/deaconPrefs';
import { buildWhatsAppUrl } from '../lib/receipt';
import { useAuth } from '../lib/auth';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { PlanVisitModal } from '../components/PlanVisitModal';
import {
  MEMBER_STATUS_LABELS,
  type AttendanceRecord,
  type AttendanceSession,
  type ChurchGroup,
  type Member,
  type MemberStatus,
  type Neighborhood,
  type PastoralVisit,
} from '../lib/types';

interface AbsenceSummary {
  member: Member;
  consecutiveAbsences: number;
  lastStatus: AttendanceRecord['status'] | null;
  lastSessionDate: string | null;
  lastPresentDate: string | null;
  totalAbsences: number;
  totalExcused: number;
  totalPresences: number;
  latestNote: string | null;
}

export default function Absences() {
  const { authReady, profile } = useAuth();
  const [churchName, setChurchName] = useState('Église');
  const [members, setMembers] = useState<Member[]>([]);
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [visits, setVisits] = useState<PastoralVisit[]>([]);
  const [neighborhoods, setNeighborhoods] = useState<Neighborhood[]>([]);
  const [groups, setGroups] = useState<ChurchGroup[]>([]);

  const [tab, setTab] = useState<'repeated' | 'last_absent' | 'excused' | 'prolonged'>('repeated');
  const [q, setQ] = useState('');
  const [neighborhoodFilter, setNeighborhoodFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [visitMemberTarget, setVisitMemberTarget] = useState<{ member: Member; consecutive: number } | null>(null);

  useEffect(() => {
    if (!profile) return;
    const saved = getDefaultDeaconNeighborhood(profile.church_id, profile.id);
    if (saved) setNeighborhoodFilter(saved);
  }, [profile]);

  async function load() {
    if (!profile) return;
    const [mList, sList, rList, vList, nList, gList, cName] = await Promise.all([
      listMembers(profile.church_id),
      listAttendanceSessions(profile.church_id, 30),
      listAttendanceRecords(profile.church_id, { limitCount: 1500 }),
      listPastoralVisits(profile.church_id, { limitCount: 500 }),
      listNeighborhoods(profile.church_id),
      listChurchGroups(profile.church_id),
      getChurchName(profile.church_id).catch(() => 'Église'),
    ]);
    setMembers(mList);
    setSessions(sList);
    setRecords(rList);
    setVisits(vList);
    setNeighborhoods(nList);
    setGroups(gList);
    setChurchName(cName);
  }

  useEffect(() => {
    if (!authReady || !profile) return;
    load();
    const onRefresh = () => load();
    window.addEventListener('ec:data-changed', onRefresh);
    return () => window.removeEventListener('ec:data-changed', onRefresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, profile?.church_id]);

  const latestSession = sessions[0] ?? null;

  const summaries: AbsenceSummary[] = useMemo(() => {
    // Map (sessionId + memberId) -> record
    const bySessionMember = new Map<string, AttendanceRecord>();
    const byMember = new Map<string, AttendanceRecord[]>();
    for (const r of records) {
      bySessionMember.set(`${r.session_id}::${r.member_id}`, r);
      const arr = byMember.get(r.member_id) ?? [];
      arr.push(r);
      byMember.set(r.member_id, arr);
    }

    return members.map((member) => {
      const mRecs = (byMember.get(member.id) ?? []).sort((a, b) => b.service_date.localeCompare(a.service_date));
      let consecutiveAbsences = 0;
      for (const sess of sessions) {
        const rec = bySessionMember.get(`${sess.id}::${member.id}`);
        if (!rec) continue;
        if (rec.status === 'absent') {
          consecutiveAbsences += 1;
        } else {
          break;
        }
      }

      const lastRec = latestSession ? bySessionMember.get(`${latestSession.id}::${member.id}`) : mRecs[0];
      const lastPresent = mRecs.find((r) => r.status === 'present');
      const totalAbsences = mRecs.filter((r) => r.status === 'absent').length;
      const totalExcused = mRecs.filter((r) => r.status === 'excused').length;
      const totalPresences = mRecs.filter((r) => r.status === 'present').length;
      const latestNote = mRecs.find((r) => r.status !== 'present' && r.note)?.note ?? null;

      return {
        member,
        consecutiveAbsences,
        lastStatus: lastRec?.status ?? null,
        lastSessionDate: lastRec?.service_date ?? null,
        lastPresentDate: lastPresent?.service_date ?? null,
        totalAbsences,
        totalExcused,
        totalPresences,
        latestNote,
      };
    });
  }, [members, sessions, records, latestSession]);

  const counts = useMemo(() => {
    const repeated = summaries.filter((s) => s.consecutiveAbsences >= 2).length;
    const lastAbsent = summaries.filter((s) => s.lastStatus === 'absent').length;
    const excused = summaries.filter((s) => s.lastStatus === 'excused').length;
    const prolonged = summaries.filter((s) => s.member.status === 'absent').length;
    return { repeated, lastAbsent, excused, prolonged };
  }, [summaries]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return summaries
      .filter((s) => {
        if (tab === 'repeated' && s.consecutiveAbsences < 2) return false;
        if (tab === 'last_absent' && s.lastStatus !== 'absent') return false;
        if (tab === 'excused' && s.lastStatus !== 'excused') return false;
        if (tab === 'prolonged' && s.member.status !== 'absent') return false;
        if (neighborhoodFilter && s.member.neighborhood_id !== neighborhoodFilter) return false;
        if (groupFilter && s.member.group_id !== groupFilter) return false;
        if (!term) return true;
        return (
          s.member.full_name.toLowerCase().includes(term) ||
          s.member.member_no.toLowerCase().includes(term) ||
          (s.member.phone || '').toLowerCase().includes(term)
        );
      })
      .sort((a, b) => b.consecutiveAbsences - a.consecutiveAbsences || b.totalAbsences - a.totalAbsences);
  }, [summaries, tab, neighborhoodFilter, groupFilter, q]);

  const visitSummaryByMember = useMemo(() => {
    const map = new Map<string, { planned?: PastoralVisit; lastVisited?: PastoralVisit }>();
    for (const v of visits) {
      const entry = map.get(v.member_id) ?? {};
      if (['planned', 'reschedule', 'absent_home'].includes(v.status) && !entry.planned) {
        entry.planned = v;
      }
      if (v.status === 'visited' && !entry.lastVisited) {
        entry.lastVisited = v;
      }
      map.set(v.member_id, entry);
    }
    return map;
  }, [visits]);

  async function handleStatusChange(member: Member, nextStatus: MemberStatus) {
    if (!profile) return;
    await updateMemberStatus(profile.church_id, member.id, nextStatus);
    setMembers((prev) => prev.map((m) => (m.id === member.id ? { ...m, status: nextStatus } : m)));
    setNotice(`Statut de ${member.full_name} mis à jour : ${MEMBER_STATUS_LABELS[nextStatus]}.`);
  }

  return (
    <>
      <header>
        <div>
          <h1>Suivi des absences</h1>
          <p>Identifiez les membres absents ou en absence prolongée pour organiser les visites et appels pastoraux.</p>
        </div>
      </header>

      {notice && <p className="form-info">{notice}</p>}

      <section className="cards">
        <div className="card">
          <div className="card-head">
            <p>Absences répétées (2+ cultes)</p>
            <span className="card-icon" aria-hidden="true"><AlertTriangle size={15} /></span>
          </div>
          <strong style={{ color: counts.repeated > 0 ? 'var(--danger)' : undefined }}>{counts.repeated}</strong>
          <p className="card-sub">À contacter en priorité</p>
        </div>
        <div className="card">
          <div className="card-head">
            <p>Absents au dernier culte</p>
            <span className="card-icon" aria-hidden="true"><UserX size={15} /></span>
          </div>
          <strong>{counts.lastAbsent}</strong>
          <p className="card-sub">{latestSession ? latestSession.title : 'Aucune séance'}</p>
        </div>
        <div className="card">
          <div className="card-head">
            <p>Excusés (dernier culte)</p>
            <span className="card-icon" aria-hidden="true"><Clock size={15} /></span>
          </div>
          <strong>{counts.excused}</strong>
          <p className="card-sub">Motifs enregistrés</p>
        </div>
        <div className="card">
          <div className="card-head">
            <p>Statut « Absent prolongé »</p>
            <span className="card-icon" aria-hidden="true"><CalendarX size={15} /></span>
          </div>
          <strong>{counts.prolonged}</strong>
          <p className="card-sub">Membres signalés dans l&apos;annuaire</p>
        </div>
      </section>

      <div className="filters">
        <div className="toolbar">
          <Search size={17} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un membre…" />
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
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Liste de suivi ({filtered.length})</h2>
          <div className="segmented" role="tablist" aria-label="Catégorie d'absences">
            <button type="button" className={tab === 'repeated' ? 'is-active' : ''} onClick={() => setTab('repeated')}>
              Répétées 2+ ({counts.repeated})
            </button>
            <button type="button" className={tab === 'last_absent' ? 'is-active' : ''} onClick={() => setTab('last_absent')}>
              Dernier culte ({counts.lastAbsent})
            </button>
            <button type="button" className={tab === 'excused' ? 'is-active' : ''} onClick={() => setTab('excused')}>
              Excusés ({counts.excused})
            </button>
            <button type="button" className={tab === 'prolonged' ? 'is-active' : ''} onClick={() => setTab('prolonged')}>
              Absent prolongé ({counts.prolonged})
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Membre</th>
                <th>Quartier &amp; groupe</th>
                <th className="text-right">Abs. consécutives</th>
                <th>Dernière présence</th>
                <th>Dernier motif</th>
                <th>Statut membre</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => {
                const { member } = row;
                const waTarget = member.whatsapp || member.phone;
                const visitInfo = visitSummaryByMember.get(member.id);
                return (
                  <tr key={member.id}>
                    <td>
                      <div className="cell-person">
                        <Avatar name={member.full_name} size="sm" />
                        <div className="cell-person-meta">
                          <span className="cell-person-name">{member.full_name}</span>
                          <span className="cell-person-sub mono">{member.phone || member.member_no}</span>
                        </div>
                      </div>
                    </td>
                    <td className="text-secondary">
                      {[member.neighborhoods?.name, member.church_groups?.name].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="text-right num">
                      <strong style={{ color: row.consecutiveAbsences >= 2 ? 'var(--danger)' : undefined }}>
                        {row.consecutiveAbsences}
                      </strong>
                      <div className="text-muted" style={{ fontSize: 11.5 }}>
                        {row.totalPresences} prés. · {row.totalAbsences} abs.
                      </div>
                    </td>
                    <td className="mono text-secondary" style={{ fontSize: 12 }}>
                      {row.lastPresentDate
                        ? new Date(`${row.lastPresentDate}T00:00:00`).toLocaleDateString('fr-CD')
                        : 'Aucune enregistrée'}
                    </td>
                    <td className="text-secondary" style={{ fontSize: 12.5 }}>
                      <div>{row.latestNote || '—'}</div>
                      {visitInfo?.planned ? (
                        <div className="status-label status-blue" style={{ fontSize: 11.5, marginTop: 2 }}>
                          Visite prévue le {new Date(`${visitInfo.planned.planned_on}T00:00:00`).toLocaleDateString('fr-CD')}
                        </div>
                      ) : visitInfo?.lastVisited ? (
                        <div className="status-label status-green" style={{ fontSize: 11.5, marginTop: 2 }}>
                          Visité le {new Date(`${(visitInfo.lastVisited.visited_on || visitInfo.lastVisited.planned_on)}T00:00:00`).toLocaleDateString('fr-CD')}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <select
                        value={member.status}
                        onChange={(e) => void handleStatusChange(member, e.target.value as MemberStatus)}
                        aria-label={`Statut de ${member.full_name}`}
                      >
                        <option value="active">Actif</option>
                        <option value="absent">Absent prolongé</option>
                        <option value="transferred">Transféré</option>
                        <option value="suspended">Suspendu</option>
                        <option value="deceased">Décédé</option>
                      </select>
                    </td>
                    <td className="row-actions">
                      <button
                        type="button"
                        className="btn-sm"
                        onClick={() => setVisitMemberTarget({ member, consecutive: row.consecutiveAbsences })}
                        title={`Planifier une visite pour ${member.full_name}`}
                      >
                        <CalendarCheck size={13} /> Visiter
                      </button>
                      {member.phone && (
                        <a className="btn btn-sm" href={`tel:${member.phone}`} title={`Appeler ${member.full_name}`}>
                          <Phone size={13} /> Appeler
                        </a>
                      )}
                      {waTarget && (
                        <a
                          className="btn btn-sm"
                          href={buildWhatsAppUrl(
                            `Bonjour ${member.full_name}, c'est le diaconat de ${churchName}. Nous avons remarqué votre absence lors des derniers cultes et souhaitons prendre de vos nouvelles. Que le Seigneur vous fortifie.`,
                            waTarget,
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <MessageCircle size={13} /> WhatsApp
                        </a>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!filtered.length && (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    <EmptyState
                      icon={UserCheck}
                      title="Aucun membre dans cette catégorie"
                      description="Les membres absents ou excusés s'afficheront ici dès que les appels de présence auront été enregistrés."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {visitMemberTarget && profile && (
        <PlanVisitModal
          churchId={profile.church_id}
          members={members}
          defaultVisitorName={profile.full_name}
          defaultUserId={profile.id}
          initialMemberId={visitMemberTarget.member.id}
          initialReason="absence"
          initialPriority={visitMemberTarget.consecutive >= 3 ? 'urgent' : 'normal'}
          onClose={() => setVisitMemberTarget(null)}
          onSaved={async () => {
            setNotice(`Visite planifiée pour ${visitMemberTarget.member.full_name}.`);
            await load();
          }}
        />
      )}
    </>
  );
}
