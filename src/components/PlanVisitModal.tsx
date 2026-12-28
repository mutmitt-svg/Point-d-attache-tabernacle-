import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarCheck, Check, MapPin, Users } from 'lucide-react';
import { bulkCreatePastoralVisits, createPastoralVisit, listProfiles } from '../lib/db';
import { Modal } from './Modal';
import {
  PASTORAL_VISIT_PRIORITY_LABELS,
  PASTORAL_VISIT_REASON_LABELS,
  type Member,
  type PastoralVisitPriority,
  type PastoralVisitReason,
  type Profile,
} from '../lib/types';

export function formatMemberPlace(member?: Member | null): string {
  if (!member) return '';
  return [member.address, member.avenue, member.neighborhoods?.name].filter(Boolean).join(' · ');
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

interface PlanVisitModalProps {
  churchId: string;
  members: Member[];
  defaultVisitorName: string;
  defaultUserId: string;
  initialMemberId?: string;
  initialReason?: PastoralVisitReason;
  initialPriority?: PastoralVisitPriority;
  suggestedMemberIds?: string[];
  allowBulk?: boolean;
  onClose: () => void;
  onSaved: (count: number) => void | Promise<void>;
}

export function PlanVisitModal({
  churchId,
  members,
  defaultVisitorName,
  defaultUserId,
  initialMemberId = '',
  initialReason = 'absence',
  initialPriority = 'normal',
  suggestedMemberIds = [],
  allowBulk = false,
  onClose,
  onSaved,
}: PlanVisitModalProps) {
  const [mode, setMode] = useState<'single' | 'bulk'>(
    allowBulk && !initialMemberId && suggestedMemberIds.length > 0 ? 'bulk' : 'single',
  );
  const [memberId, setMemberId] = useState(initialMemberId || members[0]?.id || '');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(suggestedMemberIds));
  const [bulkSearch, setBulkSearch] = useState('');
  const [reason, setReason] = useState<PastoralVisitReason>(initialReason);
  const [priority, setPriority] = useState<PastoralVisitPriority>(initialPriority);
  const [plannedOn, setPlannedOn] = useState(todayIso());
  const [plannedTime, setPlannedTime] = useState('');
  const [meetingPlace, setMeetingPlace] = useState(() => {
    const m = members.find((item) => item.id === (initialMemberId || members[0]?.id));
    return formatMemberPlace(m);
  });
  const [visitorName, setVisitorName] = useState(defaultVisitorName);
  const [assignedTo, setAssignedTo] = useState(defaultUserId);
  const [assignableProfiles, setAssignableProfiles] = useState<Profile[]>([]);
  const [prepNotes, setPrepNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const selectedMember = memberMap.get(memberId) ?? null;

  useEffect(() => {
    let active = true;
    listProfiles(churchId)
      .then((list) => {
        if (!active) return;
        setAssignableProfiles(list.filter((p) => p.active && p.role !== 'member'));
      })
      .catch(() => {
        if (active) setAssignableProfiles([]);
      });
    return () => {
      active = false;
    };
  }, [churchId]);

  useEffect(() => {
    if (mode === 'single' && selectedMember) {
      setMeetingPlace(formatMemberPlace(selectedMember));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId, mode]);

  const filteredBulkMembers = useMemo(() => {
    const term = bulkSearch.trim().toLowerCase();
    const suggestedSet = new Set(suggestedMemberIds);
    return [...members]
      .filter((m) => {
        if (!term) return true;
        return (
          m.full_name.toLowerCase().includes(term) ||
          (m.neighborhoods?.name || '').toLowerCase().includes(term) ||
          (m.phone || '').toLowerCase().includes(term)
        );
      })
      .sort((a, b) => Number(suggestedSet.has(b.id)) - Number(suggestedSet.has(a.id)) || a.full_name.localeCompare(b.full_name, 'fr'));
  }, [members, bulkSearch, suggestedMemberIds]);

  function toggleBulkMember(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!plannedOn.trim()) {
      setError('Veuillez choisir la date prévue de la visite.');
      return;
    }

    setSaving(true);
    try {
      if (mode === 'single') {
        if (!memberId) {
          setError('Veuillez sélectionner un membre à visiter.');
          setSaving(false);
          return;
        }
        await createPastoralVisit(churchId, {
          member_id: memberId,
          reason,
          priority,
          planned_on: plannedOn,
          planned_time: plannedTime || null,
          meeting_place: meetingPlace || null,
          visitor_name: visitorName || null,
          assigned_to: assignedTo || defaultUserId,
          prep_notes: prepNotes || null,
        });
        await onSaved(1);
      } else {
        const ids = Array.from(selectedIds);
        if (!ids.length) {
          setError('Sélectionnez au moins un membre à visiter.');
          setSaving(false);
          return;
        }
        const count = await bulkCreatePastoralVisits(churchId, {
          member_ids: ids,
          reason,
          priority,
          planned_on: plannedOn,
          planned_time: plannedTime || null,
          visitor_name: visitorName || null,
          assigned_to: assignedTo || defaultUserId,
          prep_notes: prepNotes || null,
          membersById: memberMap,
        });
        await onSaved(count);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de planifier la visite.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Planifier une visite pastorale" onClose={() => !saving && onClose()} wide={mode === 'bulk'}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
        {allowBulk && !initialMemberId && (
          <div className="segmented" role="tablist" aria-label="Mode de planification">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'single'}
              className={mode === 'single' ? 'is-active' : ''}
              onClick={() => setMode('single')}
            >
              Un membre précis
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'bulk'}
              className={mode === 'bulk' ? 'is-active' : ''}
              onClick={() => setMode('bulk')}
            >
              <Users size={13} /> Plusieurs membres ({selectedIds.size})
            </button>
          </div>
        )}

        <div className="form-grid" style={{ marginBottom: 0 }}>
          {mode === 'single' ? (
            <label className="span-2">
              Membre à visiter
              <select
                value={memberId}
                onChange={(e) => setMemberId(e.target.value)}
                required
              >
                <option value="">Choisir un membre…</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name}
                    {m.neighborhoods?.name ? ` — ${m.neighborhoods.name}` : ''}
                    {m.phone ? ` (${m.phone})` : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="span-2" style={{ display: 'grid', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>
                  Sélectionnez les membres à visiter ({selectedIds.size} sélectionné(s))
                </span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {suggestedMemberIds.length > 0 && (
                    <button
                      type="button"
                      className="btn-sm"
                      onClick={() => setSelectedIds(new Set(suggestedMemberIds))}
                    >
                      Absents prioritaires ({suggestedMemberIds.length})
                    </button>
                  )}
                  <button type="button" className="btn-sm" onClick={() => setSelectedIds(new Set())}>
                    Tout décocher
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={bulkSearch}
                onChange={(e) => setBulkSearch(e.target.value)}
                placeholder="Filtrer par nom ou quartier…"
              />
              <div className="visit-bulk-list">
                {filteredBulkMembers.map((m) => {
                  const checked = selectedIds.has(m.id);
                  const isSuggested = suggestedMemberIds.includes(m.id);
                  return (
                    <label key={m.id} className="visit-bulk-item">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBulkMember(m.id)}
                      />
                      <span className="visit-bulk-meta">
                        <strong>{m.full_name}</strong>
                        <span className="text-muted">
                          {[m.neighborhoods?.name, m.phone, isSuggested ? 'Absences répétées' : '']
                            .filter(Boolean)
                            .join(' · ') || m.member_no}
                        </span>
                      </span>
                      {checked && <Check size={14} className="text-accent" />}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <label>
            Motif de la visite
            <select value={reason} onChange={(e) => setReason(e.target.value as PastoralVisitReason)}>
              {Object.entries(PASTORAL_VISIT_REASON_LABELS).map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
          </label>

          <label>
            Priorité
            <select value={priority} onChange={(e) => setPriority(e.target.value as PastoralVisitPriority)}>
              {Object.entries(PASTORAL_VISIT_PRIORITY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
          </label>

          <label>
            Date prévue
            <input type="date" required value={plannedOn} onChange={(e) => setPlannedOn(e.target.value)} />
          </label>

          <label>
            Heure souhaitée (facultatif)
            <input type="time" value={plannedTime} onChange={(e) => setPlannedTime(e.target.value)} />
          </label>

          {mode === 'single' && (
            <label className="span-2">
              Lieu / adresse / repère
              <div className="input-wrap">
                <input
                  type="text"
                  maxLength={200}
                  value={meetingPlace}
                  onChange={(e) => setMeetingPlace(e.target.value)}
                  placeholder="Domicile, hôpital, avenue, repère…"
                />
                <MapPin size={15} className="text-muted" style={{ position: 'absolute', right: 12, pointerEvents: 'none' }} />
              </div>
            </label>
          )}

          {assignableProfiles.length > 0 && (
            <label>
              Compte responsable (pour « Mes visites »)
              <select
                value={assignedTo}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setAssignedTo(nextId);
                  const found = assignableProfiles.find((p) => p.id === nextId);
                  if (found) setVisitorName(found.full_name);
                }}
              >
                {assignableProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className={assignableProfiles.length > 0 ? '' : 'span-2'}>
            Diacre(s) / huissier(s) en charge de la visite
            <input
              type="text"
              maxLength={120}
              value={visitorName}
              onChange={(e) => setVisitorName(e.target.value)}
              placeholder="Ex : Diacre Jean & Sœur Rachel"
            />
          </label>

          <label className="span-2">
            Notes de préparation (facultatif)
            <textarea
              rows={2}
              maxLength={500}
              value={prepNotes}
              onChange={(e) => setPrepNotes(e.target.value)}
              placeholder="Contexte, point d'attention, message à transmettre…"
            />
          </label>
        </div>

        {error && <p className="form-error">{error}</p>}

        <footer className="modal-actions">
          <button type="button" onClick={onClose} disabled={saving}>
            Annuler
          </button>
          <button type="submit" className="primary" disabled={saving}>
            <CalendarCheck size={15} />
            {saving
              ? 'Enregistrement…'
              : mode === 'bulk'
                ? `Planifier (${selectedIds.size})`
                : 'Planifier la visite'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
