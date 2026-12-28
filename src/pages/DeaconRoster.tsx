import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import {
  createDeaconDuty,
  deleteDeaconDuty,
  listDeaconDuties,
  listProfiles,
  updateDeaconDuty,
} from '../lib/db';
import { useAuth } from '../lib/auth';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import {
  DEACON_DUTY_ROLE_LABELS,
  DEACON_DUTY_STATUS_LABELS,
  SERVICE_TYPE_LABELS,
  type AttendanceServiceType,
  type DeaconDuty,
  type DeaconDutyRole,
  type DeaconDutyStatus,
  type Profile,
} from '../lib/types';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function nextSundayIso(): string {
  const now = new Date();
  const day = now.getDay();
  const diff = day === 0 ? 0 : 7 - day;
  const target = new Date(now.getTime() + diff * 86400000);
  return target.toISOString().slice(0, 10);
}

function formatDateFr(iso: string): string {
  if (!iso) return '—';
  return new Date(`${iso}T00:00:00`).toLocaleDateString('fr-CD', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export default function DeaconRoster() {
  const { authReady, profile } = useAuth();
  const [duties, setDuties] = useState<DeaconDuty[]>([]);
  const [staffProfiles, setStaffProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<'upcoming' | 'mine' | 'completed' | 'all'>('upcoming');
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState<'' | DeaconDutyRole>('');
  const [notice, setNotice] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DeaconDuty | null>(null);
  const [serviceDate, setServiceDate] = useState(nextSundayIso());
  const [serviceType, setServiceType] = useState<AttendanceServiceType>('sunday_service');
  const [serviceTitle, setServiceTitle] = useState('');
  const [dutyRole, setDutyRole] = useState<DeaconDutyRole>('accueil');
  const [assignedTo, setAssignedTo] = useState('');
  const [deaconName, setDeaconName] = useState('');
  const [dutyStatus, setDutyStatus] = useState<DeaconDutyStatus>('scheduled');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  async function load() {
    if (!profile) return;
    setLoading(true);
    try {
      const [dList, pList] = await Promise.all([
        listDeaconDuties(profile.church_id, 200),
        listProfiles(profile.church_id).catch(() => [] as Profile[]),
      ]);
      setDuties(dList);
      setStaffProfiles(pList.filter((p) => p.active && p.role !== 'member'));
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

  const today = todayIso();

  function isMyDuty(d: DeaconDuty): boolean {
    if (!profile) return false;
    if (d.assigned_to && d.assigned_to === profile.id) return true;
    const myName = profile.full_name.trim().toLowerCase();
    return !!myName && d.deacon_name.toLowerCase().includes(myName);
  }

  const stats = useMemo(() => {
    const upcoming = duties.filter((d) => d.service_date >= today && d.status !== 'completed');
    const mine = upcoming.filter((d) => isMyDuty(d));
    const confirmed = upcoming.filter((d) => d.status === 'confirmed');
    const completed = duties.filter((d) => d.status === 'completed');
    return {
      upcoming: upcoming.length,
      mine: mine.length,
      confirmed: confirmed.length,
      completed: completed.length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duties, today, profile?.id, profile?.full_name]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return duties.filter((d) => {
      if (tab === 'upcoming' && (d.service_date < today || d.status === 'completed')) return false;
      if (tab === 'mine' && !isMyDuty(d)) return false;
      if (tab === 'completed' && d.status !== 'completed') return false;
      if (roleFilter && d.duty_role !== roleFilter) return false;
      if (!term) return true;
      return (
        d.deacon_name.toLowerCase().includes(term) ||
        (d.service_title || '').toLowerCase().includes(term) ||
        (d.notes || '').toLowerCase().includes(term) ||
        DEACON_DUTY_ROLE_LABELS[d.duty_role].toLowerCase().includes(term)
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duties, tab, roleFilter, q, today, profile?.id, profile?.full_name]);

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, DeaconDuty[]>();
    const ordered = tab === 'completed' || tab === 'all'
      ? [...filtered].sort((a, b) => b.service_date.localeCompare(a.service_date))
      : filtered;
    for (const d of ordered) {
      const list = groups.get(d.service_date) ?? [];
      list.push(d);
      groups.set(d.service_date, list);
    }
    return Array.from(groups.entries());
  }, [filtered, tab]);

  function openNewModal() {
    setEditing(null);
    setServiceDate(nextSundayIso());
    setServiceType('sunday_service');
    setServiceTitle('');
    setDutyRole('accueil');
    setAssignedTo(profile?.id ?? '');
    setDeaconName(profile?.full_name ?? '');
    setDutyStatus('scheduled');
    setNotes('');
    setModalOpen(true);
  }

  function openEditModal(d: DeaconDuty) {
    setEditing(d);
    setServiceDate(d.service_date);
    setServiceType(d.service_type);
    setServiceTitle(d.service_title || '');
    setDutyRole(d.duty_role);
    setAssignedTo(d.assigned_to || '');
    setDeaconName(d.deacon_name);
    setDutyStatus(d.status);
    setNotes(d.notes || '');
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!profile || !deaconName.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await updateDeaconDuty(profile.church_id, editing.id, {
          service_date: serviceDate,
          service_type: serviceType,
          service_title: serviceTitle || null,
          duty_role: dutyRole,
          deacon_name: deaconName,
          assigned_to: assignedTo || null,
          status: dutyStatus,
          notes: notes || null,
        });
        setNotice('Affectation mise à jour.');
      } else {
        await createDeaconDuty(profile.church_id, {
          service_date: serviceDate,
          service_type: serviceType,
          service_title: serviceTitle || null,
          duty_role: dutyRole,
          deacon_name: deaconName,
          assigned_to: assignedTo || null,
          status: dutyStatus,
          notes: notes || null,
        });
        setNotice(`Affectation enregistrée pour ${deaconName.trim()}.`);
      }
      setModalOpen(false);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickStatus(duty: DeaconDuty, nextStatus: DeaconDutyStatus) {
    if (!profile) return;
    await updateDeaconDuty(profile.church_id, duty.id, { status: nextStatus });
    setDuties((prev) => prev.map((d) => (d.id === duty.id ? { ...d, status: nextStatus } : d)));
    setNotice(`${duty.deacon_name} — statut mis à jour : ${DEACON_DUTY_STATUS_LABELS[nextStatus]}.`);
  }

  async function handleDelete(duty: DeaconDuty) {
    if (!profile) return;
    await deleteDeaconDuty(profile.church_id, duty.id);
    setDuties((prev) => prev.filter((d) => d.id !== duty.id));
    setNotice('Affectation supprimée.');
  }

  return (
    <>
      <header>
        <div>
          <h1>Tour de service des diacres</h1>
          <p>Planifiez les équipes d&apos;accueil, de placement, de Sainte Cène et de visites pour chaque culte.</p>
        </div>
        <button type="button" className="primary" onClick={openNewModal}>
          <Plus size={16} /> Nouvelle affectation
        </button>
      </header>

      {notice && <p className="form-info">{notice}</p>}

      <section className="cards">
        <div className="card card-accent">
          <div className="card-head">
            <p>Affectations à venir</p>
            <span className="card-icon" aria-hidden="true"><Calendar size={15} /></span>
          </div>
          <strong>{stats.upcoming}</strong>
          <p className="card-sub">Services planifiés à partir d&apos;aujourd&apos;hui</p>
        </div>
        <div className="card">
          <div className="card-head">
            <p>Mes affectations</p>
            <span className="card-icon" aria-hidden="true"><UserCheck size={15} /></span>
          </div>
          <strong style={{ color: 'var(--accent)' }}>{stats.mine}</strong>
          <p className="card-sub">À venir sur votre nom</p>
        </div>
        <div className="card">
          <div className="card-head">
            <p>Confirmées</p>
            <span className="card-icon" aria-hidden="true"><CheckCircle2 size={15} /></span>
          </div>
          <strong style={{ color: 'var(--ok)' }}>{stats.confirmed}</strong>
          <p className="card-sub">Disponibilités validées</p>
        </div>
        <div className="card">
          <div className="card-head">
            <p>Services effectués</p>
            <span className="card-icon" aria-hidden="true"><CalendarCheck size={15} /></span>
          </div>
          <strong>{stats.completed}</strong>
          <p className="card-sub">Historique clôturé</p>
        </div>
      </section>

      <div className="filters">
        <div className="toolbar">
          <Search size={17} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Rechercher un diacre, un poste ou une remarque…"
          />
          {q && (
            <button type="button" className="icon-btn" aria-label="Effacer" onClick={() => setQ('')}>
              <X size={15} />
            </button>
          )}
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as '' | DeaconDutyRole)}
          aria-label="Filtrer par poste"
        >
          <option value="">Tous les postes</option>
          {Object.entries(DEACON_DUTY_ROLE_LABELS).map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
          ))}
        </select>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div className="segmented" role="tablist" aria-label="Filtrer le planning">
            <button type="button" className={tab === 'upcoming' ? 'is-active' : ''} onClick={() => setTab('upcoming')}>
              À venir ({stats.upcoming})
            </button>
            <button type="button" className={tab === 'mine' ? 'is-active' : ''} onClick={() => setTab('mine')}>
              Mes affectations ({stats.mine})
            </button>
            <button type="button" className={tab === 'completed' ? 'is-active' : ''} onClick={() => setTab('completed')}>
              Effectués ({stats.completed})
            </button>
            <button type="button" className={tab === 'all' ? 'is-active' : ''} onClick={() => setTab('all')}>
              Tous ({duties.length})
            </button>
          </div>
        </div>

        <div className="roster-groups">
          {groupedByDate.map(([dateKey, items]) => {
            const first = items[0];
            return (
              <div key={dateKey} className="tour-group">
                <div className="tour-group-head">
                  <h3>
                    <Calendar size={15} /> {formatDateFr(dateKey)}
                  </h3>
                  <span className="text-muted" style={{ fontSize: 12.5 }}>
                    {first.service_title || SERVICE_TYPE_LABELS[first.service_type]} · {items.length} affectation(s)
                  </span>
                </div>
                <div className="tour-cards">
                  {items.map((d) => {
                    const canDelete = profile && (profile.role === 'super_admin' || d.created_by === profile.id);
                    return (
                      <article key={d.id} className="tour-card">
                        <div className="tour-card-top">
                          <div className="cell-person">
                            <Avatar name={d.deacon_name} size="sm" />
                            <div className="cell-person-meta">
                              <span className="cell-person-name">{d.deacon_name}</span>
                              <span className="cell-person-sub">
                                {DEACON_DUTY_ROLE_LABELS[d.duty_role]} · {SERVICE_TYPE_LABELS[d.service_type]}
                              </span>
                            </div>
                          </div>
                          <span
                            className={`status-label ${
                              d.status === 'confirmed' || d.status === 'completed'
                                ? 'status-green'
                                : d.status === 'excused'
                                  ? 'status-orange'
                                  : 'status-blue'
                            }`}
                          >
                            {d.status === 'confirmed' || d.status === 'completed' ? (
                              <CheckCircle2 size={13} />
                            ) : d.status === 'excused' ? (
                              <UserX size={13} />
                            ) : (
                              <Clock size={13} />
                            )}
                            {DEACON_DUTY_STATUS_LABELS[d.status]}
                          </span>
                        </div>
                        {d.notes && (
                          <p className="text-secondary" style={{ margin: 0, fontSize: 12.5 }}>
                            {d.notes}
                          </p>
                        )}
                        <div className="tour-card-actions">
                          {(d.status === 'scheduled' || d.status === 'excused') && (
                            <button
                              type="button"
                              className="btn-sm"
                              onClick={() => void handleQuickStatus(d, 'confirmed')}
                            >
                              <CheckCircle2 size={13} /> Confirmer
                            </button>
                          )}
                          {(d.status === 'scheduled' || d.status === 'confirmed') && (
                            <>
                              <button
                                type="button"
                                className="btn-sm primary"
                                onClick={() => void handleQuickStatus(d, 'completed')}
                              >
                                <UserCheck size={13} /> Effectué
                              </button>
                              <button
                                type="button"
                                className="btn-sm"
                                onClick={() => void handleQuickStatus(d, 'excused')}
                              >
                                <UserX size={13} /> Empêché
                              </button>
                            </>
                          )}
                          <div style={{ display: 'flex', gap: 4, marginLeft: 'auto' }}>
                            <button
                              type="button"
                              className="icon-btn"
                              onClick={() => openEditModal(d)}
                              title="Modifier cette affectation"
                            >
                              <Pencil size={14} />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                className="icon-btn"
                                onClick={() => void handleDelete(d)}
                                title="Supprimer cette affectation"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {!groupedByDate.length && !loading && (
            <EmptyState
              icon={ClipboardList}
              title="Aucune affectation dans ce planning"
              description="Planifiez les diacres et huissiers de service pour les prochains cultes afin que chacun connaisse son poste."
              action={
                <button type="button" className="primary btn-sm" onClick={openNewModal}>
                  <Plus size={14} /> Planifier un tour de service
                </button>
              }
            />
          )}
        </div>
      </section>

      {modalOpen && (
        <Modal
          title={editing ? "Modifier l'affectation" : 'Nouvelle affectation de service'}
          onClose={() => !saving && setModalOpen(false)}
        >
          <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 14 }}>
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <label>
                Date du culte / service
                <input
                  type="date"
                  required
                  value={serviceDate}
                  onChange={(e) => setServiceDate(e.target.value)}
                />
              </label>
              <label>
                Type de rencontre
                <select
                  value={serviceType}
                  onChange={(e) => setServiceType(e.target.value as AttendanceServiceType)}
                >
                  {Object.entries(SERVICE_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </label>
              <label>
                Poste / rôle
                <select value={dutyRole} onChange={(e) => setDutyRole(e.target.value as DeaconDutyRole)}>
                  {Object.entries(DEACON_DUTY_ROLE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </label>
              <label>
                Statut
                <select value={dutyStatus} onChange={(e) => setDutyStatus(e.target.value as DeaconDutyStatus)}>
                  {Object.entries(DEACON_DUTY_STATUS_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </label>
              {staffProfiles.length > 0 && (
                <label className="span-2">
                  Compte diacre / responsable (facultatif)
                  <select
                    value={assignedTo}
                    onChange={(e) => {
                      const id = e.target.value;
                      setAssignedTo(id);
                      const found = staffProfiles.find((p) => p.id === id);
                      if (found) setDeaconName(found.full_name);
                    }}
                  >
                    <option value="">Saisie libre (sans compte lié)</option>
                    {staffProfiles.map((p) => (
                      <option key={p.id} value={p.id}>{p.full_name}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="span-2">
                Nom du diacre / huissier
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={deaconName}
                  onChange={(e) => setDeaconName(e.target.value)}
                  placeholder="Ex : Diacre Patrick Kabongo"
                />
              </label>
              <label className="span-2">
                Intitulé du culte (facultatif)
                <input
                  type="text"
                  maxLength={120}
                  value={serviceTitle}
                  onChange={(e) => setServiceTitle(e.target.value)}
                  placeholder="Ex : 1er culte — Accueil porte principale"
                />
              </label>
              <label className="span-2">
                Consignes / remarques (facultatif)
                <textarea
                  rows={2}
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Heure d'arrivée, rangées attribuées, binôme…"
                />
              </label>
            </div>
            <footer className="modal-actions">
              <button type="button" onClick={() => setModalOpen(false)} disabled={saving}>
                Annuler
              </button>
              <button type="submit" className="primary" disabled={saving || !deaconName.trim()}>
                <CalendarCheck size={15} /> {saving ? 'Enregistrement…' : editing ? 'Enregistrer' : 'Ajouter au planning'}
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </>
  );
}
