import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  LayoutGrid,
  List,
  Lock,
  MessageCircle,
  Phone,
  Pin,
  PinOff,
  Plus,
  Search,
  Share2,
  Sparkles,
  Unlock,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from 'lucide-react';
import {
  bulkMarkRemainingAbsent,
  createAttendanceSession,
  createNewcomer,
  createPastoralCase,
  createPastoralVisit,
  getChurchName,
  listAttendanceRecords,
  listAttendanceSessions,
  listChurchGroups,
  listDeaconDuties,
  listMembers,
  listNeighborhoods,
  listNewcomers,
  markMemberAttendance,
  saveMember,
  setAttendanceSessionState,
  updateAttendanceSessionHeadcounts,
  updateNewcomer,
} from '../lib/db';
import { getDefaultDeaconNeighborhood, setDefaultDeaconNeighborhood } from '../lib/deaconPrefs';
import { buildWhatsAppUrl } from '../lib/receipt';
import { useAuth } from '../lib/auth';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import {
  DEACON_DUTY_ROLE_LABELS,
  MEMBER_STATUS_LABELS,
  NEWCOMER_STATUS_LABELS,
  SERVICE_TYPE_LABELS,
  type AttendanceRecord,
  type AttendanceServiceType,
  type AttendanceSession,
  type AttendanceStatus,
  type ChurchGroup,
  type DeaconDuty,
  type Member,
  type Neighborhood,
  type Newcomer,
} from '../lib/types';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function defaultTitleFor(type: AttendanceServiceType, dateIso: string): string {
  const formatted = dateIso ? new Date(`${dateIso}T00:00:00`).toLocaleDateString('fr-CD') : '';
  return `${SERVICE_TYPE_LABELS[type]} — ${formatted}`;
}

export default function Attendance() {
  const { authReady, profile } = useAuth();
  const [churchName, setChurchName] = useState('Église');
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [recentHistoryRecords, setRecentHistoryRecords] = useState<AttendanceRecord[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [neighborhoods, setNeighborhoods] = useState<Neighborhood[]>([]);
  const [groups, setGroups] = useState<ChurchGroup[]>([]);
  const [newcomers, setNewcomers] = useState<Newcomer[]>([]);
  const [duties, setDuties] = useState<DeaconDuty[]>([]);

  const [q, setQ] = useState('');
  const [neighborhoodFilter, setNeighborhoodFilter] = useState('');
  const [pinnedNeighborhood, setPinnedNeighborhood] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unmarked' | 'returning' | AttendanceStatus>('all');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>(() =>
    typeof window !== 'undefined' && window.innerWidth <= 768 ? 'cards' : 'table',
  );
  const [mainSection, setMainSection] = useState<'rollcall' | 'newcomers'>('rollcall');

  const [newOpen, setNewOpen] = useState(false);
  const [newType, setNewType] = useState<AttendanceServiceType>('sunday_service');
  const [newDate, setNewDate] = useState(todayIso());
  const [newTitle, setNewTitle] = useState(defaultTitleFor('sunday_service', todayIso()));
  const [newNotes, setNewNotes] = useState('');
  const [creating, setCreating] = useState(false);

  const [headcountMen, setHeadcountMen] = useState('');
  const [headcountWomen, setHeadcountWomen] = useState('');
  const [headcountChildren, setHeadcountChildren] = useState('');
  const [headcountVisitors, setHeadcountVisitors] = useState('');
  const [savingHeadcount, setSavingHeadcount] = useState(false);

  const [newcomerOpen, setNewcomerOpen] = useState(false);
  const [ncName, setNcName] = useState('');
  const [ncPhone, setNcPhone] = useState('');
  const [ncWhatsapp, setNcWhatsapp] = useState('');
  const [ncNeighborhood, setNcNeighborhood] = useState('');
  const [ncAddress, setNcAddress] = useState('');
  const [ncInvitedBy, setNcInvitedBy] = useState('');
  const [ncPrayer, setNcPrayer] = useState('');
  const [ncPlanVisit, setNcPlanVisit] = useState(true);
  const [savingNewcomer, setSavingNewcomer] = useState(false);

  const [noteTarget, setNoteTarget] = useState<{ member: Member; currentStatus: AttendanceStatus; note: string } | null>(null);
  const [confirmMarkAbsentOpen, setConfirmMarkAbsentOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [busyBulk, setBusyBulk] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    const saved = getDefaultDeaconNeighborhood(profile.church_id, profile.id);
    setPinnedNeighborhood(saved);
    if (saved) setNeighborhoodFilter(saved);
  }, [profile]);

  async function loadBase(preferredSessionId?: string) {
    if (!profile) return;
    const [sList, mList, nList, gList, histList, ncList, dList, cName] = await Promise.all([
      listAttendanceSessions(profile.church_id, 50),
      listMembers(profile.church_id),
      listNeighborhoods(profile.church_id),
      listChurchGroups(profile.church_id),
      listAttendanceRecords(profile.church_id, { limitCount: 1500 }),
      listNewcomers(profile.church_id, { limitCount: 300 }),
      listDeaconDuties(profile.church_id, 200),
      getChurchName(profile.church_id).catch(() => 'Église'),
    ]);
    setSessions(sList);
    setMembers(mList);
    setNeighborhoods(nList);
    setGroups(gList);
    setRecentHistoryRecords(histList);
    setNewcomers(ncList);
    setDuties(dList);
    setChurchName(cName);

    const targetId =
      preferredSessionId && sList.some((s) => s.id === preferredSessionId)
        ? preferredSessionId
        : selectedSessionId && sList.some((s) => s.id === selectedSessionId)
          ? selectedSessionId
          : (sList.find((s) => s.status === 'open')?.id ?? sList[0]?.id ?? '');
    setSelectedSessionId(targetId);
  }

  async function loadRecords(sessionId: string) {
    if (!profile || !sessionId) {
      setRecords([]);
      return;
    }
    const recs = await listAttendanceRecords(profile.church_id, { sessionId, limitCount: 1500 });
    setRecords(recs);
  }

  useEffect(() => {
    if (!authReady || !profile) return;
    loadBase();
    const onRefresh = () => loadBase();
    window.addEventListener('ec:data-changed', onRefresh);
    return () => window.removeEventListener('ec:data-changed', onRefresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, profile?.church_id]);

  useEffect(() => {
    if (!authReady || !profile || !selectedSessionId) {
      setRecords([]);
      return;
    }
    loadRecords(selectedSessionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, profile?.church_id, selectedSessionId]);

  const currentSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId],
  );

  useEffect(() => {
    if (!currentSession) return;
    setHeadcountMen(currentSession.headcount_men != null ? String(currentSession.headcount_men) : '');
    setHeadcountWomen(currentSession.headcount_women != null ? String(currentSession.headcount_women) : '');
    setHeadcountChildren(currentSession.headcount_children != null ? String(currentSession.headcount_children) : '');
    setHeadcountVisitors(currentSession.headcount_visitors != null ? String(currentSession.headcount_visitors) : '');
  }, [currentSession]);

  const recordMap = useMemo(() => new Map(records.map((r) => [r.member_id, r])), [records]);

  // Point 7: Detect members who had 2+ consecutive absences in sessions prior to currentSession
  const priorAbsenceStreak = useMemo(() => {
    const map = new Map<string, number>();
    if (!currentSession) return map;
    const priorSessions = sessions.filter((s) => s.id !== currentSession.id && s.service_date <= currentSession.service_date);
    if (!priorSessions.length) return map;

    const bySessionMember = new Map<string, AttendanceRecord>();
    for (const r of recentHistoryRecords) {
      bySessionMember.set(`${r.session_id}::${r.member_id}`, r);
    }

    for (const m of members) {
      let streak = 0;
      for (const s of priorSessions) {
        const rec = bySessionMember.get(`${s.id}::${m.id}`);
        if (!rec) continue;
        if (rec.status === 'absent') streak += 1;
        else break;
      }
      if (streak >= 2 || m.status === 'absent') {
        map.set(m.id, Math.max(streak, m.status === 'absent' ? 2 : 0));
      }
    }
    return map;
  }, [currentSession, sessions, recentHistoryRecords, members]);

  const returningMembers = useMemo(
    () =>
      members.filter((m) => {
        const streak = priorAbsenceStreak.get(m.id) ?? 0;
        const rec = recordMap.get(m.id);
        return streak >= 2 && rec?.status === 'present';
      }),
    [members, priorAbsenceStreak, recordMap],
  );

  const stats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let excused = 0;
    for (const r of records) {
      if (r.status === 'present') present += 1;
      else if (r.status === 'absent') absent += 1;
      else if (r.status === 'excused') excused += 1;
    }
    const totalMembers = members.length;
    const marked = present + absent + excused;
    const unmarked = Math.max(0, totalMembers - marked);
    const rate = totalMembers > 0 ? Math.round((present / totalMembers) * 100) : 0;
    return { present, absent, excused, totalMembers, unmarked, rate };
  }, [records, members.length]);

  const filteredMembers = useMemo(() => {
    const term = q.trim().toLowerCase();
    return members.filter((m) => {
      if (neighborhoodFilter && m.neighborhood_id !== neighborhoodFilter) return false;
      if (groupFilter && m.group_id !== groupFilter) return false;
      const rec = recordMap.get(m.id);
      if (statusFilter === 'unmarked' && rec) return false;
      if (statusFilter === 'returning' && !(rec?.status === 'present' && (priorAbsenceStreak.get(m.id) ?? 0) >= 2)) {
        return false;
      }
      if (statusFilter !== 'all' && statusFilter !== 'unmarked' && statusFilter !== 'returning' && rec?.status !== statusFilter) {
        return false;
      }
      if (!term) return true;
      return (
        m.full_name.toLowerCase().includes(term) ||
        m.member_no.toLowerCase().includes(term) ||
        (m.phone || '').toLowerCase().includes(term)
      );
    });
  }, [members, neighborhoodFilter, groupFilter, statusFilter, q, recordMap, priorAbsenceStreak]);

  const sessionNewcomers = useMemo(() => {
    const term = q.trim().toLowerCase();
    return newcomers.filter((n) => {
      if (currentSession && n.session_id !== currentSession.id && n.visit_date !== currentSession.service_date) {
        return false;
      }
      if (neighborhoodFilter && n.neighborhood_id !== neighborhoodFilter) return false;
      if (!term) return true;
      return (
        n.full_name.toLowerCase().includes(term) ||
        (n.phone || '').toLowerCase().includes(term) ||
        (n.invited_by || '').toLowerCase().includes(term)
      );
    });
  }, [newcomers, currentSession, neighborhoodFilter, q]);

  const pending48hCount = useMemo(
    () => newcomers.filter((n) => n.follow_up_status === 'pending').length,
    [newcomers],
  );

  const sessionDuties = useMemo(() => {
    if (!currentSession) return [];
    return duties.filter((d) => d.service_date === currentSession.service_date);
  }, [duties, currentSession]);

  const roomHeadcountTotal = useMemo(() => {
    const vals = [headcountMen, headcountWomen, headcountChildren, headcountVisitors];
    if (vals.every((v) => v.trim() === '')) return null;
    return vals.reduce((acc, v) => acc + Math.max(0, Number(v || 0)), 0);
  }, [headcountMen, headcountWomen, headcountChildren, headcountVisitors]);

  function computeNextCounts(memberId: string, nextStatus: AttendanceStatus | null) {
    let present = 0;
    let absent = 0;
    let excused = 0;
    for (const r of records) {
      if (r.member_id === memberId) continue;
      if (r.status === 'present') present += 1;
      else if (r.status === 'absent') absent += 1;
      else if (r.status === 'excused') excused += 1;
    }
    if (nextStatus === 'present') present += 1;
    else if (nextStatus === 'absent') absent += 1;
    else if (nextStatus === 'excused') excused += 1;
    return { present_count: present, absent_count: absent, excused_count: excused };
  }

  async function handleMark(member: Member, clickedStatus: AttendanceStatus, customNote?: string | null) {
    if (!profile || !currentSession || currentSession.status === 'closed') return;
    const existing = recordMap.get(member.id);
    const nextStatus: AttendanceStatus | null =
      customNote !== undefined
        ? clickedStatus
        : existing?.status === clickedStatus
          ? null
          : clickedStatus;
    const noteToSave = customNote !== undefined ? customNote : (existing?.note ?? null);
    const counts = computeNextCounts(member.id, nextStatus);

    setRecords((prev) => {
      const rest = prev.filter((r) => r.member_id !== member.id);
      if (nextStatus === null) return rest;
      const nowIso = new Date().toISOString();
      return [
        {
          id: `${currentSession.id}_${member.id}`,
          session_id: currentSession.id,
          member_id: member.id,
          service_date: currentSession.service_date,
          status: nextStatus,
          note: noteToSave,
          recorded_by: profile.id,
          recorded_at: existing?.recorded_at ?? nowIso,
          updated_at: nowIso,
        },
        ...rest,
      ];
    });
    setSessions((prev) => prev.map((s) => (s.id === currentSession.id ? { ...s, ...counts } : s)));

    await markMemberAttendance(profile.church_id, {
      sessionId: currentSession.id,
      memberId: member.id,
      serviceDate: currentSession.service_date,
      status: nextStatus,
      note: noteToSave,
      counts,
    });
  }

  async function handleCreateSession(e: FormEvent) {
    e.preventDefault();
    if (!profile || !newTitle.trim()) return;
    setCreating(true);
    setNotice(null);
    try {
      const createdId = await createAttendanceSession(profile.church_id, {
        title: newTitle.trim(),
        service_date: newDate,
        service_type: newType,
        notes: newNotes || null,
      });
      setNewOpen(false);
      setNewNotes('');
      setNotice('Nouvelle feuille de présence ouverte.');
      await loadBase(createdId);
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleSessionStatus() {
    if (!profile || !currentSession) return;
    const nextState = currentSession.status === 'open' ? 'closed' : 'open';
    const counts = {
      present_count: stats.present,
      absent_count: stats.absent,
      excused_count: stats.excused,
    };
    await setAttendanceSessionState(profile.church_id, currentSession.id, nextState, counts);
    setSessions((prev) =>
      prev.map((s) => (s.id === currentSession.id ? { ...s, status: nextState, ...counts } : s)),
    );
    if (nextState === 'closed') {
      setNotice('Appel clôturé avec succès. Vous pouvez partager le bilan au collège / pasteur.');
      setSummaryOpen(true);
    } else {
      setNotice('Appel réouvert pour modification.');
    }
  }

  async function handleSaveHeadcounts(e: FormEvent) {
    e.preventDefault();
    if (!profile || !currentSession) return;
    setSavingHeadcount(true);
    try {
      const payload = {
        headcount_men: headcountMen.trim() === '' ? null : Number(headcountMen),
        headcount_women: headcountWomen.trim() === '' ? null : Number(headcountWomen),
        headcount_children: headcountChildren.trim() === '' ? null : Number(headcountChildren),
        headcount_visitors: headcountVisitors.trim() === '' ? null : Number(headcountVisitors),
      };
      await updateAttendanceSessionHeadcounts(profile.church_id, currentSession.id, payload);
      setSessions((prev) => prev.map((s) => (s.id === currentSession.id ? { ...s, ...payload } : s)));
      setNotice('Effectif global de la salle enregistré.');
    } finally {
      setSavingHeadcount(false);
    }
  }

  async function handleCreateNewcomer(e: FormEvent) {
    e.preventDefault();
    if (!profile || !ncName.trim()) return;
    setSavingNewcomer(true);
    try {
      const visitDate = currentSession?.service_date || todayIso();
      await createNewcomer(profile.church_id, {
        session_id: currentSession?.id ?? null,
        visit_date: visitDate,
        full_name: ncName,
        phone: ncPhone || null,
        whatsapp: ncWhatsapp || ncPhone || null,
        neighborhood_id: ncNeighborhood || neighborhoodFilter || null,
        address: ncAddress || null,
        invited_by: ncInvitedBy || null,
        prayer_request: ncPrayer || null,
      });

      if (ncPrayer.trim()) {
        await createPastoralCase(profile.church_id, {
          person_name: ncName.trim(),
          category: 'prayer',
          urgency: 'normal',
          summary: `Nouveau venu (${new Date(`${visitDate}T00:00:00`).toLocaleDateString('fr-CD')}) : ${ncPrayer.trim()}`,
        });
      }

      if (ncPlanVisit) {
        const memberId = await saveMember(profile.church_id, {
          full_name: ncName.trim(),
          phone: ncPhone || null,
          whatsapp: ncWhatsapp || ncPhone || null,
          neighborhood_id: ncNeighborhood || neighborhoodFilter || null,
          address: ncAddress || null,
          notes: ncInvitedBy ? `Nouveau venu invité par ${ncInvitedBy}` : 'Nouveau venu enregistré au culte',
        });
        const inTwoDays = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
        await createPastoralVisit(profile.church_id, {
          member_id: memberId,
          reason: 'new_member',
          priority: 'normal',
          planned_on: inTwoDays,
          meeting_place: ncAddress || null,
          visitor_name: profile.full_name,
          assigned_to: profile.id,
          prep_notes: `Accueil nouveau venu (${ncInvitedBy ? `invité par ${ncInvitedBy}` : 'visiteur du culte'})`,
          prayer_request: ncPrayer || null,
        });
      }

      setNewcomerOpen(false);
      setNcName('');
      setNcPhone('');
      setNcWhatsapp('');
      setNcAddress('');
      setNcInvitedBy('');
      setNcPrayer('');
      setNotice(
        ncPlanVisit
          ? `Nouveau venu enregistré avec visite d'accueil planifiée sous 48 h.`
          : `Nouveau venu enregistré pour suivi d'accueil.`,
      );
      setMainSection('newcomers');
      await loadBase(currentSession?.id);
    } finally {
      setSavingNewcomer(false);
    }
  }

  async function handleIntegrateNewcomer(nc: Newcomer) {
    if (!profile || nc.converted_member_id) return;
    const memberId = await saveMember(profile.church_id, {
      full_name: nc.full_name,
      phone: nc.phone,
      whatsapp: nc.whatsapp || nc.phone,
      neighborhood_id: nc.neighborhood_id,
      address: nc.address,
      notes: nc.invited_by ? `Nouveau venu invité par ${nc.invited_by}` : 'Nouveau venu intégré à l’assemblée',
    });
    const inTwoDays = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    await createPastoralVisit(profile.church_id, {
      member_id: memberId,
      reason: 'new_member',
      priority: 'normal',
      planned_on: inTwoDays,
      meeting_place: nc.address || nc.neighborhoods?.name || null,
      visitor_name: profile.full_name,
      assigned_to: profile.id,
      prep_notes: 'Visite de bienvenue / intégration',
      prayer_request: nc.prayer_request,
    });
    await updateNewcomer(profile.church_id, nc.id, {
      follow_up_status: 'visit_planned',
      converted_member_id: memberId,
    });
    setNotice(`${nc.full_name} ajouté à l'annuaire et visite de bienvenue planifiée.`);
    await loadBase(currentSession?.id);
  }

  async function handleMarkRemainingAbsent() {
    if (!profile || !currentSession) return;
    const unmarkedIds = members.filter((m) => !recordMap.has(m.id)).map((m) => m.id);
    if (!unmarkedIds.length) {
      setConfirmMarkAbsentOpen(false);
      return;
    }
    setBusyBulk(true);
    try {
      const counts = {
        present_count: stats.present,
        absent_count: stats.absent + unmarkedIds.length,
        excused_count: stats.excused,
      };
      await bulkMarkRemainingAbsent(profile.church_id, {
        sessionId: currentSession.id,
        serviceDate: currentSession.service_date,
        memberIds: unmarkedIds,
        counts,
      });
      setConfirmMarkAbsentOpen(false);
      setNotice(`${unmarkedIds.length} membre(s) non pointé(s) marqué(s) absent(s).`);
      await loadRecords(currentSession.id);
      await loadBase(currentSession.id);
    } finally {
      setBusyBulk(false);
    }
  }

  function togglePinNeighborhood() {
    if (!profile) return;
    if (pinnedNeighborhood && pinnedNeighborhood === neighborhoodFilter) {
      setDefaultDeaconNeighborhood(profile.church_id, profile.id, '');
      setPinnedNeighborhood('');
      setNotice('Quartier par défaut retiré.');
    } else if (neighborhoodFilter) {
      setDefaultDeaconNeighborhood(profile.church_id, profile.id, neighborhoodFilter);
      setPinnedNeighborhood(neighborhoodFilter);
      const label = neighborhoods.find((n) => n.id === neighborhoodFilter)?.name || 'ce quartier';
      setNotice(`« ${label} » défini comme votre quartier par défaut.`);
    }
  }

  // Point 4: WhatsApp closing report text
  const whatsappReportText = useMemo(() => {
    if (!currentSession) return '';
    const dateStr = new Date(`${currentSession.service_date}T00:00:00`).toLocaleDateString('fr-CD');
    const lines = [
      `*BILAN DU CULTE — ${churchName.toUpperCase()}*`,
      `${currentSession.title} (${dateStr})`,
      '',
      `*Pointage des membres :*`,
      `- Présents : ${stats.present} / ${stats.totalMembers} (${stats.rate} %)`,
      `- Absents : ${stats.absent}`,
      `- Excusés : ${stats.excused}`,
    ];
    if (roomHeadcountTotal !== null) {
      lines.push(
        '',
        `*Effectif global de la salle : ${roomHeadcountTotal}*`,
        `- Hommes : ${headcountMen || 0} | Femmes : ${headcountWomen || 0} | Enfants : ${headcountChildren || 0} | Visiteurs : ${headcountVisitors || 0}`,
      );
    }
    if (sessionNewcomers.length > 0) {
      lines.push(
        '',
        `*Nouveaux venus accueillis (${sessionNewcomers.length}) :*`,
        ...sessionNewcomers.slice(0, 8).map((n) => `• ${n.full_name}${n.phone ? ` (${n.phone})` : ''}`),
      );
    }
    if (returningMembers.length > 0) {
      lines.push(
        '',
        `*De retour après absence (${returningMembers.length}) :*`,
        ...returningMembers.slice(0, 6).map((m) => `• ${m.full_name}`),
      );
    }
    const urgentAbsents = members
      .filter((m) => recordMap.get(m.id)?.status === 'absent' && (priorAbsenceStreak.get(m.id) ?? 0) >= 2)
      .slice(0, 8);
    if (urgentAbsents.length > 0) {
      lines.push(
        '',
        `*Absences répétées à visiter (${urgentAbsents.length}) :*`,
        ...urgentAbsents.map((m) => `• ${m.full_name} (${priorAbsenceStreak.get(m.id)} cultes)`),
      );
    }
    if (sessionDuties.length > 0) {
      lines.push(
        '',
        `*Équipe de service :* ${sessionDuties.map((d) => `${d.deacon_name} (${DEACON_DUTY_ROLE_LABELS[d.duty_role]})`).join(', ')}`,
      );
    }
    return lines.join('\n');
  }, [
    currentSession,
    churchName,
    stats,
    roomHeadcountTotal,
    headcountMen,
    headcountWomen,
    headcountChildren,
    headcountVisitors,
    sessionNewcomers,
    returningMembers,
    members,
    recordMap,
    priorAbsenceStreak,
    sessionDuties,
  ]);

  async function copySummary() {
    if (!whatsappReportText) return;
    await navigator.clipboard.writeText(whatsappReportText);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2500);
  }

  return (
    <>
      <header>
        <div>
          <h1>Contrôle des présences</h1>
          <p>Pointez les présences, enregistrez les nouveaux venus et partagez le bilan du culte.</p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            onClick={() => {
              setNcNeighborhood(neighborhoodFilter || pinnedNeighborhood || '');
              setNewcomerOpen(true);
            }}
          >
            <UserPlus size={16} /> Nouveau venu
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => {
              const d = todayIso();
              setNewType('sunday_service');
              setNewDate(d);
              setNewTitle(defaultTitleFor('sunday_service', d));
              setNewNotes('');
              setNewOpen(true);
            }}
          >
            <Plus size={16} /> Nouveau culte / appel
          </button>
        </div>
      </header>

      {notice && <p className="form-info">{notice}</p>}

      {returningMembers.length > 0 && (
        <div className="alert-banner-ok">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Sparkles size={18} />
            <div>
              <strong>
                {returningMembers.length} membre(s) de retour après absence !
              </strong>
              <p style={{ margin: '2px 0 0', fontSize: 13 }}>
                {returningMembers.slice(0, 4).map((m) => m.full_name).join(', ')}
                {returningMembers.length > 4 ? ` et ${returningMembers.length - 4} autre(s)` : ''} — pensez à leur souhaiter la bienvenue.
              </p>
            </div>
          </div>
          <button type="button" className="btn-sm" onClick={() => setStatusFilter('returning')}>
            Voir ({returningMembers.length})
          </button>
        </div>
      )}

      {!sessions.length ? (
        <section className="panel">
          <EmptyState
            icon={CalendarCheck}
            title="Aucun appel de présence enregistré"
            description="Ouvrez une première séance (culte du dimanche, culte en semaine ou réunion) pour commencer à pointer les présences et absences."
            action={
              <button type="button" className="primary btn-sm" onClick={() => setNewOpen(true)}>
                <Plus size={14} /> Ouvrir la première séance
              </button>
            }
          />
        </section>
      ) : (
        <>
          <section className="panel">
            <div className="panel-head">
              <div className="panel-head-title">
                <h2>Séance active</h2>
                <p className="panel-head-sub">
                  {currentSession
                    ? `${SERVICE_TYPE_LABELS[currentSession.service_type]} · ${new Date(`${currentSession.service_date}T00:00:00`).toLocaleDateString('fr-CD')} · ${currentSession.status === 'open' ? 'Appel en cours' : 'Appel clôturé'}`
                    : 'Sélectionnez une séance'}
                </p>
              </div>
              <div className="header-actions">
                <select
                  value={selectedSessionId}
                  onChange={(e) => setSelectedSessionId(e.target.value)}
                  aria-label="Choisir une séance de présence"
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} ({s.status === 'open' ? 'En cours' : 'Clôturé'})
                    </option>
                  ))}
                </select>
                {currentSession && (
                  <button type="button" onClick={() => setSummaryOpen(true)} title="Générer le bilan WhatsApp du culte">
                    <Share2 size={15} /> Bilan WhatsApp
                  </button>
                )}
                {currentSession && currentSession.status === 'open' && stats.unmarked > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmMarkAbsentOpen(true)}
                    title="Marquer tous les membres non encore pointés comme absents"
                  >
                    <UserX size={15} /> Absents restants ({stats.unmarked})
                  </button>
                )}
                {currentSession && (
                  <button type="button" onClick={handleToggleSessionStatus}>
                    {currentSession.status === 'open' ? (
                      <>
                        <Lock size={15} /> Clôturer l&apos;appel
                      </>
                    ) : (
                      <>
                        <Unlock size={15} /> Réouvrir
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {currentSession?.notes && (
              <p className="text-secondary" style={{ margin: '0 0 12px', fontSize: 13 }}>
                Observation : {currentSession.notes}
              </p>
            )}

            {/* Point 2: Comptage total de la salle */}
            <form onSubmit={handleSaveHeadcounts} className="headcount-bar">
              <div className="headcount-title">
                <strong>Comptage total de la salle</strong>
                <span className="text-muted">
                  Inclut les visiteurs et enfants non listés · Total :{' '}
                  <strong className="mono">{roomHeadcountTotal ?? '—'}</strong>
                </span>
              </div>
              <div className="headcount-inputs">
                <label>
                  <span>Hommes</span>
                  <input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={headcountMen}
                    onChange={(e) => setHeadcountMen(e.target.value)}
                    placeholder="0"
                  />
                </label>
                <label>
                  <span>Femmes</span>
                  <input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={headcountWomen}
                    onChange={(e) => setHeadcountWomen(e.target.value)}
                    placeholder="0"
                  />
                </label>
                <label>
                  <span>Enfants</span>
                  <input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={headcountChildren}
                    onChange={(e) => setHeadcountChildren(e.target.value)}
                    placeholder="0"
                  />
                </label>
                <label>
                  <span>Visiteurs</span>
                  <input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={headcountVisitors}
                    onChange={(e) => setHeadcountVisitors(e.target.value)}
                    placeholder="0"
                  />
                </label>
                <button type="submit" className="btn-sm" disabled={savingHeadcount} style={{ alignSelf: 'end' }}>
                  {savingHeadcount ? 'Enreg.…' : 'Enregistrer'}
                </button>
              </div>
            </form>

            {/* Point 6: De service pour ce culte */}
            <div className="duty-strip">
              <span className="text-secondary" style={{ fontSize: 12.5 }}>
                <strong>Équipe de service du jour :</strong>{' '}
                {sessionDuties.length
                  ? sessionDuties
                      .map((d) => `${d.deacon_name} (${DEACON_DUTY_ROLE_LABELS[d.duty_role]})`)
                      .join(' · ')
                  : 'Aucun diacre assigné pour cette date'}
              </span>
              <Link to="/roster" className="btn btn-sm ghost-btn">
                Gérer le tour de service
              </Link>
            </div>
          </section>

          <section className="cards">
            <div className="card">
              <div className="card-head">
                <p>Présents</p>
                <span className="card-icon" aria-hidden="true"><UserCheck size={15} /></span>
              </div>
              <strong style={{ color: 'var(--ok)' }}>{stats.present}</strong>
              <p className="card-sub">Sur {stats.totalMembers} membre(s) · {stats.rate} %</p>
            </div>
            <div className="card">
              <div className="card-head">
                <p>Absents</p>
                <span className="card-icon" aria-hidden="true"><UserX size={15} /></span>
              </div>
              <strong style={{ color: stats.absent > 0 ? 'var(--danger)' : undefined }}>{stats.absent}</strong>
              <p className="card-sub">{stats.unmarked} non encore pointé(s)</p>
            </div>
            <div className="card">
              <div className="card-head">
                <p>Excusés</p>
                <span className="card-icon" aria-hidden="true"><Clock size={15} /></span>
              </div>
              <strong style={{ color: stats.excused > 0 ? 'var(--warn)' : undefined }}>{stats.excused}</strong>
              <p className="card-sub">Absence justifiée</p>
            </div>
            <div className="card card-accent">
              <div className="card-head">
                <p>Nouveaux venus</p>
                <span className="card-icon" aria-hidden="true"><UserPlus size={15} /></span>
              </div>
              <strong>{sessionNewcomers.length}</strong>
              <p className="card-sub">{pending48hCount} suivi(s) 48 h en attente</p>
            </div>
          </section>

          <div className="filters">
            <div className="toolbar">
              <Search size={17} />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Rechercher un membre ou visiteur…"
              />
              {q && (
                <button type="button" className="icon-btn" aria-label="Effacer" onClick={() => setQ('')}>
                  <X size={15} />
                </button>
              )}
            </div>
            <select value={neighborhoodFilter} onChange={(e) => setNeighborhoodFilter(e.target.value)} aria-label="Filtrer par quartier">
              <option value="">Tous les quartiers</option>
              {neighborhoods.map((n) => (
                <option key={n.id} value={n.id}>{n.name}</option>
              ))}
            </select>
            {neighborhoodFilter && (
              <button
                type="button"
                className="btn-sm"
                onClick={togglePinNeighborhood}
                title={
                  pinnedNeighborhood === neighborhoodFilter
                    ? 'Retirer ce quartier par défaut'
                    : 'Définir comme mon quartier par défaut'
                }
              >
                {pinnedNeighborhood === neighborhoodFilter ? <PinOff size={14} /> : <Pin size={14} />}
                {pinnedNeighborhood === neighborhoodFilter ? 'Quartier épinglé' : 'Par défaut'}
              </button>
            )}
            <select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} aria-label="Filtrer par groupe">
              <option value="">Tous les groupes</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>

          <section className="panel">
            <div className="panel-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div className="segmented" role="tablist" aria-label="Section">
                  <button
                    type="button"
                    className={mainSection === 'rollcall' ? 'is-active' : ''}
                    onClick={() => setMainSection('rollcall')}
                  >
                    Feuille d&apos;appel ({filteredMembers.length})
                  </button>
                  <button
                    type="button"
                    className={mainSection === 'newcomers' ? 'is-active' : ''}
                    onClick={() => setMainSection('newcomers')}
                  >
                    Nouveaux venus ({sessionNewcomers.length})
                  </button>
                </div>
              </div>

              {mainSection === 'rollcall' && (
                <div className="header-actions">
                  <div className="segmented" role="tablist" aria-label="Filtrer par présence">
                    <button type="button" className={statusFilter === 'all' ? 'is-active' : ''} onClick={() => setStatusFilter('all')}>
                      Tous
                    </button>
                    <button type="button" className={statusFilter === 'unmarked' ? 'is-active' : ''} onClick={() => setStatusFilter('unmarked')}>
                      Non pointés ({stats.unmarked})
                    </button>
                    <button type="button" className={statusFilter === 'present' ? 'is-active' : ''} onClick={() => setStatusFilter('present')}>
                      Présents ({stats.present})
                    </button>
                    <button type="button" className={statusFilter === 'absent' ? 'is-active' : ''} onClick={() => setStatusFilter('absent')}>
                      Absents ({stats.absent})
                    </button>
                    <button type="button" className={statusFilter === 'excused' ? 'is-active' : ''} onClick={() => setStatusFilter('excused')}>
                      Excusés ({stats.excused})
                    </button>
                    {returningMembers.length > 0 && (
                      <button type="button" className={statusFilter === 'returning' ? 'is-active' : ''} onClick={() => setStatusFilter('returning')}>
                        De retour ({returningMembers.length})
                      </button>
                    )}
                  </div>
                  <div className="segmented" role="group" aria-label="Mode d'affichage">
                    <button
                      type="button"
                      className={viewMode === 'cards' ? 'is-active' : ''}
                      onClick={() => setViewMode('cards')}
                      title="Vue cartes tactiles (mobile)"
                    >
                      <LayoutGrid size={14} /> Tactile
                    </button>
                    <button
                      type="button"
                      className={viewMode === 'table' ? 'is-active' : ''}
                      onClick={() => setViewMode('table')}
                      title="Vue tableau"
                    >
                      <List size={14} /> Tableau
                    </button>
                  </div>
                </div>
              )}
            </div>

            {mainSection === 'rollcall' ? (
              viewMode === 'cards' ? (
                <div className="rollcall-cards">
                  {filteredMembers.map((m) => {
                    const rec = recordMap.get(m.id);
                    const locked = currentSession?.status === 'closed';
                    const streak = priorAbsenceStreak.get(m.id) ?? 0;
                    const isReturning = rec?.status === 'present' && streak >= 2;
                    const waTarget = m.whatsapp || m.phone;
                    return (
                      <article
                        key={m.id}
                        className={`rollcall-card${isReturning ? ' is-returning' : ''}`}
                      >
                        <div className="rollcall-card-top">
                          <div className="cell-person">
                            <Avatar name={m.full_name} size="sm" />
                            <div className="cell-person-meta">
                              <span className="cell-person-name">{m.full_name}</span>
                              <span className="cell-person-sub">
                                {[m.neighborhoods?.name, m.church_groups?.name, m.member_no].filter(Boolean).join(' · ')}
                              </span>
                            </div>
                          </div>
                          {isReturning ? (
                            <span className="status-label status-green" style={{ fontSize: 12 }}>
                              De retour ({streak} abs.)
                            </span>
                          ) : streak >= 2 ? (
                            <span className="status-label status-orange" style={{ fontSize: 12 }}>
                              Absent ({streak} cultes)
                            </span>
                          ) : null}
                        </div>

                        {rec?.note && (
                          <p className="text-secondary" style={{ margin: 0, fontSize: 12.5 }}>
                            Observation : {rec.note}
                          </p>
                        )}

                        <div className="rollcall-card-btns">
                          <button
                            type="button"
                            disabled={locked}
                            className={`att-touch-btn${rec?.status === 'present' ? ' is-present' : ''}`}
                            onClick={() => void handleMark(m, 'present')}
                          >
                            <Check size={16} /> Présent
                          </button>
                          <button
                            type="button"
                            disabled={locked}
                            className={`att-touch-btn${rec?.status === 'absent' ? ' is-absent' : ''}`}
                            onClick={() => void handleMark(m, 'absent')}
                          >
                            <X size={16} /> Absent
                          </button>
                          <button
                            type="button"
                            disabled={locked}
                            className={`att-touch-btn${rec?.status === 'excused' ? ' is-excused' : ''}`}
                            onClick={() => void handleMark(m, 'excused')}
                          >
                            <Clock size={16} /> Excusé
                          </button>
                        </div>

                        <div className="rollcall-card-foot">
                          {!locked && (
                            <button
                              type="button"
                              className="btn-sm ghost-btn"
                              onClick={() =>
                                setNoteTarget({
                                  member: m,
                                  currentStatus: rec?.status ?? 'absent',
                                  note: rec?.note || '',
                                })
                              }
                            >
                              Motif / note
                            </button>
                          )}
                          <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
                            {m.phone && (
                              <a className="icon-btn" href={`tel:${m.phone}`} title={`Appeler ${m.full_name}`}>
                                <Phone size={15} />
                              </a>
                            )}
                            {waTarget && (rec?.status === 'absent' || isReturning) && (
                              <a
                                className="btn btn-sm"
                                href={buildWhatsAppUrl(
                                  isReturning
                                    ? `Bonjour ${m.full_name}, c'est le diaconat de ${churchName}. Quelle joie de vous revoir au culte aujourd'hui ! Que le Seigneur vous bénisse.`
                                    : `Bonjour ${m.full_name}, c'est le diaconat de ${churchName}. Nous avons constaté votre absence lors du culte « ${currentSession?.title ?? ''} » et souhaitons prendre de vos nouvelles.`,
                                  waTarget,
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <MessageCircle size={14} /> {isReturning ? 'Bienvenue' : 'WhatsApp'}
                              </a>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                  {!filteredMembers.length && (
                    <EmptyState
                      icon={Users}
                      title="Aucun membre dans ce filtre"
                      description="Modifiez vos critères de recherche ou de filtre pour afficher les membres."
                    />
                  )}
                </div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Membre</th>
                        <th>Quartier &amp; groupe</th>
                        <th>Suivi / Observation</th>
                        <th className="text-right">Pointage</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMembers.map((m) => {
                        const rec = recordMap.get(m.id);
                        const locked = currentSession?.status === 'closed';
                        const streak = priorAbsenceStreak.get(m.id) ?? 0;
                        const isReturning = rec?.status === 'present' && streak >= 2;
                        const waTarget = m.whatsapp || m.phone;
                        return (
                          <tr key={m.id}>
                            <td>
                              <div className="cell-person">
                                <Avatar name={m.full_name} size="sm" />
                                <div className="cell-person-meta">
                                  <span className="cell-person-name">{m.full_name}</span>
                                  <span className="cell-person-sub">
                                    <span className="mono">{m.member_no}</span>
                                    {m.status !== 'active' && ` · ${MEMBER_STATUS_LABELS[m.status]}`}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td className="text-secondary">
                              {[m.neighborhoods?.name, m.church_groups?.name].filter(Boolean).join(' · ') || '—'}
                            </td>
                            <td>
                              <div style={{ display: 'grid', gap: 3 }}>
                                {isReturning && (
                                  <span className="status-label status-green" style={{ fontSize: 12 }}>
                                    De retour après {streak} absences
                                  </span>
                                )}
                                {!isReturning && streak >= 2 && (
                                  <span className="status-label status-orange" style={{ fontSize: 12 }}>
                                    Était absent ({streak} cultes)
                                  </span>
                                )}
                                {rec?.note ? (
                                  <span className="text-secondary" style={{ fontSize: 12.5 }}>{rec.note}</span>
                                ) : !isReturning && streak < 2 ? (
                                  <span className="text-muted" style={{ fontSize: 12 }}>—</span>
                                ) : null}
                              </div>
                            </td>
                            <td>
                              <div className="attendance-actions">
                                <button
                                  type="button"
                                  disabled={locked}
                                  className={`btn-sm att-btn${rec?.status === 'present' ? ' is-present' : ''}`}
                                  onClick={() => void handleMark(m, 'present')}
                                >
                                  <Check size={14} /> Présent
                                </button>
                                <button
                                  type="button"
                                  disabled={locked}
                                  className={`btn-sm att-btn${rec?.status === 'absent' ? ' is-absent' : ''}`}
                                  onClick={() => void handleMark(m, 'absent')}
                                >
                                  <X size={14} /> Absent
                                </button>
                                <button
                                  type="button"
                                  disabled={locked}
                                  className={`btn-sm att-btn${rec?.status === 'excused' ? ' is-excused' : ''}`}
                                  onClick={() => void handleMark(m, 'excused')}
                                >
                                  <Clock size={14} /> Excusé
                                </button>
                                {!locked && (
                                  <button
                                    type="button"
                                    className="btn-sm ghost-btn"
                                    onClick={() =>
                                      setNoteTarget({
                                        member: m,
                                        currentStatus: rec?.status ?? 'absent',
                                        note: rec?.note || '',
                                      })
                                    }
                                    title="Ajouter un motif ou une remarque"
                                  >
                                    Motif
                                  </button>
                                )}
                                {(rec?.status === 'absent' || isReturning) && m.phone && (
                                  <a className="icon-btn" href={`tel:${m.phone}`} title={`Appeler ${m.full_name}`}>
                                    <Phone size={14} />
                                  </a>
                                )}
                                {(rec?.status === 'absent' || isReturning) && waTarget && (
                                  <a
                                    className="icon-btn"
                                    href={buildWhatsAppUrl(
                                      isReturning
                                        ? `Bonjour ${m.full_name}, c'est le diaconat de ${churchName}. Quelle joie de vous revoir au culte aujourd'hui ! Que le Seigneur vous bénisse.`
                                        : `Bonjour ${m.full_name}, c'est le diaconat de ${churchName}. Nous avons constaté votre absence lors du culte « ${currentSession?.title ?? ''} » et souhaitons savoir comment vous allez.`,
                                      waTarget,
                                    )}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={isReturning ? 'Message de bon retour sur WhatsApp' : 'Prendre des nouvelles sur WhatsApp'}
                                  >
                                    <MessageCircle size={14} />
                                  </a>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {!filteredMembers.length && (
                        <tr>
                          <td colSpan={4} className="empty-cell">
                            <EmptyState
                              icon={Users}
                              title="Aucun membre dans ce filtre"
                              description="Modifiez vos critères de recherche ou de filtre pour afficher les membres."
                            />
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Visiteur / nouveau venu</th>
                      <th>Quartier &amp; repère</th>
                      <th>Invité par / Prière</th>
                      <th>Suivi 48 h</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessionNewcomers.map((nc) => {
                      const waTarget = nc.whatsapp || nc.phone;
                      return (
                        <tr key={nc.id}>
                          <td>
                            <div className="cell-person">
                              <Avatar name={nc.full_name} size="sm" />
                              <div className="cell-person-meta">
                                <span className="cell-person-name">{nc.full_name}</span>
                                <span className="cell-person-sub mono">{nc.phone || 'Sans téléphone'}</span>
                              </div>
                            </div>
                          </td>
                          <td className="text-secondary">
                            {[nc.neighborhoods?.name, nc.address].filter(Boolean).join(' · ') || '—'}
                          </td>
                          <td style={{ minWidth: 160 }}>
                            <div style={{ display: 'grid', gap: 2 }}>
                              <span className="text-secondary" style={{ fontSize: 12.5 }}>
                                {nc.invited_by ? `Invité par ${nc.invited_by}` : 'Venu seul / de passage'}
                              </span>
                              {nc.prayer_request && (
                                <span className="text-muted" style={{ fontSize: 12 }}>
                                  Prière : {nc.prayer_request}
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <span
                              className={`status-label ${
                                nc.follow_up_status === 'integrated'
                                  ? 'status-green'
                                  : nc.follow_up_status === 'visit_planned' || nc.follow_up_status === 'contacted'
                                    ? 'status-blue'
                                    : 'status-orange'
                              }`}
                            >
                              {NEWCOMER_STATUS_LABELS[nc.follow_up_status]}
                            </span>
                          </td>
                          <td>
                            <div className="row-actions">
                              {nc.phone && (
                                <a className="icon-btn" href={`tel:${nc.phone}`} title={`Appeler ${nc.full_name}`}>
                                  <Phone size={14} />
                                </a>
                              )}
                              {waTarget && (
                                <a
                                  className="icon-btn"
                                  href={buildWhatsAppUrl(
                                    `Bonjour ${nc.full_name}, c'est le service d'accueil de ${churchName}. Merci d'avoir adoré le Seigneur avec nous ! Nous serons ravis de rester en contact.`,
                                    waTarget,
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Message de bienvenue WhatsApp"
                                >
                                  <MessageCircle size={14} />
                                </a>
                              )}
                              {nc.follow_up_status === 'pending' && (
                                <button
                                  type="button"
                                  className="btn-sm"
                                  onClick={async () => {
                                    if (!profile) return;
                                    await updateNewcomer(profile.church_id, nc.id, { follow_up_status: 'contacted' });
                                    setNewcomers((prev) =>
                                      prev.map((row) => (row.id === nc.id ? { ...row, follow_up_status: 'contacted' } : row)),
                                    );
                                  }}
                                >
                                  Contacté
                                </button>
                              )}
                              {!nc.converted_member_id && (
                                <button
                                  type="button"
                                  className="btn-sm primary"
                                  onClick={() => void handleIntegrateNewcomer(nc)}
                                >
                                  <UserCheck size={13} /> Intégrer &amp; visiter
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {!sessionNewcomers.length && (
                      <tr>
                        <td colSpan={5} className="empty-cell">
                          <EmptyState
                            icon={UserPlus}
                            title="Aucun nouveau venu enregistré pour ce culte"
                            description="Cliquez sur « Nouveau venu » pour enregistrer rapidement un visiteur et lancer son suivi sous 48 h."
                            action={
                              <button type="button" className="primary btn-sm" onClick={() => setNewcomerOpen(true)}>
                                <UserPlus size={14} /> Enregistrer un visiteur
                              </button>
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
        </>
      )}

      {newOpen && (
        <Modal title="Ouvrir un nouvel appel de présence" onClose={() => !creating && setNewOpen(false)}>
          <form onSubmit={handleCreateSession} style={{ display: 'grid', gap: 14 }}>
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <label>
                Type de rencontre
                <select
                  value={newType}
                  onChange={(e) => {
                    const nextT = e.target.value as AttendanceServiceType;
                    setNewType(nextT);
                    setNewTitle(defaultTitleFor(nextT, newDate));
                  }}
                >
                  {Object.entries(SERVICE_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                Date
                <input
                  type="date"
                  required
                  value={newDate}
                  onChange={(e) => {
                    const nextD = e.target.value;
                    setNewDate(nextD);
                    setNewTitle(defaultTitleFor(newType, nextD));
                  }}
                />
              </label>
              <label className="span-2">
                Intitulé de la séance
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
              </label>
              <label className="span-2">
                Notes de service (facultatif)
                <textarea
                  rows={3}
                  maxLength={500}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Ex : Équipe d'accueil de service, culte de sainte cène…"
                />
              </label>
            </div>
            <footer className="modal-actions">
              <button type="button" onClick={() => setNewOpen(false)} disabled={creating}>
                Annuler
              </button>
              <button type="submit" className="primary" disabled={creating || !newTitle.trim()}>
                <CheckCircle2 size={15} /> {creating ? 'Ouverture…' : "Ouvrir l'appel"}
              </button>
            </footer>
          </form>
        </Modal>
      )}

      {newcomerOpen && (
        <Modal title="Accueil — Nouveau venu / visiteur" onClose={() => !savingNewcomer && setNewcomerOpen(false)}>
          <form onSubmit={handleCreateNewcomer} style={{ display: 'grid', gap: 14 }}>
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <label className="span-2">
                Nom complet du visiteur
                <input
                  type="text"
                  required
                  maxLength={150}
                  value={ncName}
                  onChange={(e) => setNcName(e.target.value)}
                  placeholder="Ex : Frère Daniel Mbuyi"
                />
              </label>
              <label>
                Téléphone
                <input
                  type="text"
                  maxLength={40}
                  value={ncPhone}
                  onChange={(e) => setNcPhone(e.target.value)}
                  placeholder="+243 …"
                />
              </label>
              <label>
                WhatsApp (si différent)
                <input
                  type="text"
                  maxLength={40}
                  value={ncWhatsapp}
                  onChange={(e) => setNcWhatsapp(e.target.value)}
                  placeholder="+243 …"
                />
              </label>
              <label>
                Quartier
                <select value={ncNeighborhood} onChange={(e) => setNcNeighborhood(e.target.value)}>
                  <option value="">Choisir…</option>
                  {neighborhoods.map((n) => (
                    <option key={n.id} value={n.id}>{n.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Invité par (facultatif)
                <input
                  type="text"
                  maxLength={120}
                  value={ncInvitedBy}
                  onChange={(e) => setNcInvitedBy(e.target.value)}
                  placeholder="Nom d'un membre ou passage libre"
                />
              </label>
              <label className="span-2">
                Adresse / repère
                <input
                  type="text"
                  maxLength={200}
                  value={ncAddress}
                  onChange={(e) => setNcAddress(e.target.value)}
                  placeholder="Avenue, numéro, référence…"
                />
              </label>
              <label className="span-2">
                Besoin de prière / remarque (facultatif)
                <textarea
                  rows={2}
                  maxLength={500}
                  value={ncPrayer}
                  onChange={(e) => setNcPrayer(e.target.value)}
                  placeholder="Sujet de prière ou information d'accueil…"
                />
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={ncPlanVisit}
                  onChange={(e) => setNcPlanVisit(e.target.checked)}
                />
                <span>Ajouter directement à l&apos;annuaire et planifier une visite d&apos;accueil dans 48 h</span>
              </label>
            </div>
            <footer className="modal-actions">
              <button type="button" onClick={() => setNewcomerOpen(false)} disabled={savingNewcomer}>
                Annuler
              </button>
              <button type="submit" className="primary" disabled={savingNewcomer || !ncName.trim()}>
                <UserPlus size={15} /> {savingNewcomer ? 'Enregistrement…' : 'Enregistrer le visiteur'}
              </button>
            </footer>
          </form>
        </Modal>
      )}

      {noteTarget && (
        <Modal title={`Observation — ${noteTarget.member.full_name}`} onClose={() => setNoteTarget(null)}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <label className="span-2">
                Statut pour ce culte
                <select
                  value={noteTarget.currentStatus}
                  onChange={(e) =>
                    setNoteTarget({ ...noteTarget, currentStatus: e.target.value as AttendanceStatus })
                  }
                >
                  <option value="present">Présent</option>
                  <option value="absent">Absent</option>
                  <option value="excused">Excusé</option>
                </select>
              </label>
              <label className="span-2">
                Motif ou remarque (ex : Voyage, Malade, Travail, Nouvelle visite)
                <textarea
                  rows={3}
                  maxLength={300}
                  value={noteTarget.note}
                  onChange={(e) => setNoteTarget({ ...noteTarget, note: e.target.value })}
                />
              </label>
            </div>
            <footer className="modal-actions">
              <button type="button" onClick={() => setNoteTarget(null)}>Annuler</button>
              <button
                type="button"
                className="primary"
                onClick={async () => {
                  await handleMark(noteTarget.member, noteTarget.currentStatus, noteTarget.note.trim() || null);
                  setNoteTarget(null);
                }}
              >
                Enregistrer
              </button>
            </footer>
          </div>
        </Modal>
      )}

      {confirmMarkAbsentOpen && (
        <Modal title="Marquer les membres restants absents" onClose={() => !busyBulk && setConfirmMarkAbsentOpen(false)}>
          <p>
            Il reste <strong>{stats.unmarked}</strong> membre(s) actif(s) sans pointage sur la séance{' '}
            <strong>{currentSession?.title}</strong>. Voulez-vous tous les marquer comme <strong>Absents</strong> ?
          </p>
          <footer className="modal-actions">
            <button type="button" onClick={() => setConfirmMarkAbsentOpen(false)} disabled={busyBulk}>
              Annuler
            </button>
            <button type="button" className="primary" onClick={handleMarkRemainingAbsent} disabled={busyBulk}>
              {busyBulk ? 'Enregistrement…' : `Marquer ${stats.unmarked} absent(s)`}
            </button>
          </footer>
        </Modal>
      )}

      {summaryOpen && currentSession && (
        <Modal title="Bilan du culte prêt pour WhatsApp" onClose={() => setSummaryOpen(false)}>
          <div style={{ display: 'grid', gap: 12 }}>
            <p className="text-muted" style={{ margin: 0, fontSize: 13 }}>
              Copiez ce message ou ouvrez WhatsApp pour le transmettre au pasteur ou au groupe du diaconat.
            </p>
            <textarea
              rows={11}
              readOnly
              value={whatsappReportText}
              style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, lineHeight: 1.5 }}
            />
            <footer className="modal-actions">
              <button type="button" onClick={() => setSummaryOpen(false)}>
                Fermer
              </button>
              <button type="button" onClick={copySummary}>
                <Copy size={15} /> {copiedSummary ? 'Copié !' : 'Copier le bilan'}
              </button>
              <a
                className="btn primary"
                href={`https://wa.me/?text=${encodeURIComponent(whatsappReportText)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={15} /> Envoyer sur WhatsApp
              </a>
            </footer>
          </div>
        </Modal>
      )}
    </>
  );
}
