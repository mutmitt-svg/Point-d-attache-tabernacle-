import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPinned, MessageCircle, Phone, Search } from 'lucide-react';
import {
  createCollectionVisits,
  getChurchName,
  listCampaigns,
  listChurchGroups,
  listCollectionVisits,
  listNeighborhoods,
  listPledges,
  listProfiles,
  updateCollectionVisitStatus,
  type CollectionVisit,
} from '../lib/db';
import { compareRecoveryPriority, recoveryPriorityMeta, recoveryTier } from '../lib/recoveryPriority';
import { formatSurplusTotals, isOptionalPledge, pledgeSurplus } from '../lib/surplus';
import { formatCurrencyBuckets, money, sumByCurrency } from '../lib/money';
import { buildWhatsAppUrl } from '../lib/receipt';
import { StatusBadge } from '../components/StatusBadge';
import { Modal } from '../components/Modal';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { useAuth, useHasRole } from '../lib/auth';
import type { Campaign, ChurchGroup, Neighborhood, Pledge, PledgeStatus, Profile, VisitStatus } from '../lib/types';

type GroupMode = 'priority' | 'neighborhood' | 'group';
type RecoveryStatusFilter = PledgeStatus | '' | 'overpaid' | 'optional';

const VISIT_LABELS: Record<VisitStatus, string> = {
  a_faire: 'À faire',
  visite: 'Visité',
  absent: 'Absent',
  promesse: 'Promesse de paiement',
  paye_partiel: 'Payé partiellement',
  refus: 'Refus',
  a_reprogrammer: 'À reprogrammer',
};

export default function Recovery() {
  const { authReady, profile } = useAuth();
  const [neighborhoods, setNeighborhoods] = useState<Neighborhood[]>([]);
  const [groups, setGroups] = useState<ChurchGroup[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [allPledges, setAllPledges] = useState<Pledge[]>([]);
  const [collectors, setCollectors] = useState<Profile[]>([]);
  const [churchName, setChurchName] = useState('Église');

  const [neighborhood, setNeighborhood] = useState('');
  const [group, setGroup] = useState('');
  const [campaign, setCampaign] = useState('');
  const [status, setStatus] = useState<RecoveryStatusFilter>('');
  const [groupMode, setGroupMode] = useState<GroupMode>('priority');

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [missionOpen, setMissionOpen] = useState(false);
  const [collectorId, setCollectorId] = useState('');
  const [plannedOn, setPlannedOn] = useState('');
  const [loading, setLoading] = useState(true);
  const canPlan = useHasRole('super_admin', 'admin', 'treasurer', 'neighborhood_manager');

  async function loadAll() {
    if (!profile) return;
    setLoading(true);
    try {
      const [nList, gList, cList, pList, profList, cName] = await Promise.all([
        listNeighborhoods(profile.church_id),
        listChurchGroups(profile.church_id),
        listCampaigns(profile.church_id, true),
        listPledges(profile.church_id, { limitCount: 1000 }),
        listProfiles(profile.church_id).catch(() => [] as Profile[]),
        getChurchName(profile.church_id).catch(() => 'Église'),
      ]);
      setNeighborhoods(nList);
      setGroups(gList);
      setCampaigns(cList);
      setAllPledges(pList);
      setCollectors(
        profList.filter(
          (u) =>
            u.active &&
            ['super_admin', 'admin', 'treasurer', 'collector', 'neighborhood_manager'].includes(u.role),
        ),
      );
      setChurchName(cName);
      setSelected(new Set());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!authReady || !profile) return;
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, profile?.church_id]);

  // Base scope matching quartier, bloc/groupe, and campagne (before status filter)
  const scopedPledges = useMemo(() => {
    return allPledges.filter((r) => {
      if (campaign && r.campaign_id !== campaign) return false;
      if (neighborhood && r.members?.neighborhood_id !== neighborhood) return false;
      if (group && r.members?.group_id !== group) return false;
      return true;
    });
  }, [allPledges, campaign, neighborhood, group]);

  const counts = useMemo(() => {
    let unpaid = 0;
    let partial = 0;
    let settled = 0;
    let overpaid = 0;
    let optional = 0;
    for (const p of scopedPledges) {
      if (isOptionalPledge(p)) {
        optional += 1;
        continue;
      }
      const t = recoveryTier(p);
      if (t === 0) unpaid += 1;
      else if (t === 1) partial += 1;
      else settled += 1;
      if (pledgeSurplus(p) > 0) overpaid += 1;
    }
    return { unpaid, partial, settled, overpaid, optional, surplusLabel: formatSurplusTotals(scopedPledges) };
  }, [scopedPledges]);

  // Automatically exclude settled and optional (free-amount) pledges unless explicitly filtered,
  // and always sort unpaid (0%) first, then lowest % paid, then overdue & highest balance.
  const rows = useMemo(() => {
    const filtered = scopedPledges.filter((r) => {
      if (status === 'optional') return isOptionalPledge(r);
      if (status === 'overpaid') return pledgeSurplus(r) > 0;
      if (status) return !isOptionalPledge(r) && r.status === status;
      return !isOptionalPledge(r) && recoveryTier(r) !== 2;
    });
    if (status === 'overpaid') {
      return filtered.sort((a, b) => pledgeSurplus(b) - pledgeSurplus(a));
    }
    return filtered.sort(compareRecoveryPriority);
  }, [scopedPledges, status]);

  const groupedSections = useMemo(() => {
    if (groupMode === 'priority') return null;
    const map = new Map<string, { label: string; unpaidCount: number; items: Pledge[] }>();
    for (const p of rows) {
      const label =
        groupMode === 'neighborhood'
          ? p.members?.neighborhoods?.name || 'Sans quartier'
          : p.members?.church_groups?.name || 'Sans bloc / groupe';
      const bucket = map.get(label) ?? { label, unpaidCount: 0, items: [] };
      bucket.items.push(p);
      if (recoveryTier(p) === 0) bucket.unpaidCount += 1;
      map.set(label, bucket);
    }
    return Array.from(map.values())
      .map((sec) => ({
        ...sec,
        items: sec.items.sort(compareRecoveryPriority),
      }))
      .sort((a, b) => b.unpaidCount - a.unpaidCount || b.items.length - a.items.length || a.label.localeCompare(b.label, 'fr'));
  }, [rows, groupMode]);

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  }

  function openMissionModal() {
    if (!profile) return;
    setCollectorId(profile.id);
    setPlannedOn('');
    setMissionOpen(true);
  }

  async function confirmMission() {
    if (!profile || !collectorId.trim()) return;
    const rowsToVisit = rows.filter((r) => selected.has(r.id) && r.members?.id);
    const inserts = rowsToVisit.map((r) => ({
      member_id: r.members!.id!,
      campaign_id: r.campaign_id,
      collector_id: collectorId.trim(),
      planned_on: plannedOn || null,
    }));
    if (!inserts.length) return;
    await createCollectionVisits(profile.church_id, inserts);
    setSelected(new Set());
    setMissionOpen(false);
  }

  function renderRows(list: Pledge[]) {
    return list.map((r) => {
      const meta = recoveryPriorityMeta(r);
      const optional = isOptionalPledge(r);
      const surplus = pledgeSurplus(r);
      const memberName = r.members?.full_name ?? '—';
      const locationParts = [r.members?.neighborhoods?.name, r.members?.church_groups?.name].filter(Boolean);
      const contactNumber = r.members?.whatsapp || r.members?.phone || null;
      const callNumber = r.members?.phone || r.members?.whatsapp || null;
      const reminderText = [
        `Bonjour ${memberName},`,
        `Sauf erreur de notre part, votre engagement pour la campagne « ${r.campaigns?.name || 'Église'} » (${churchName}) présente un solde restant de ${money(r.balance, r.currency)} (payé : ${money(r.paid_amount, r.currency)} / ${money(r.amount, r.currency)}).`,
        'Que Dieu vous bénisse abondamment.',
      ].join('\n');

      return (
        <tr key={r.id}>
          {canPlan && (
            <td>
              <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
            </td>
          )}
          <td>
            <span className={`status-label ${meta.className}`}>
              {surplus > 0 ? 'Soldé + surplus' : meta.label}
            </span>
          </td>
          <td>
            <div className="cell-person">
              <Avatar name={memberName} size="xs" />
              <div className="cell-person-meta">
                <Link to={`/members/${r.member_id}`} className="cell-person-name">
                  {memberName}
                </Link>
                <span className="cell-person-sub">
                  {[locationParts.join(' · '), r.members?.phone].filter(Boolean).join(' · ') || '—'}
                </span>
              </div>
            </div>
          </td>
          <td className="text-secondary">{r.campaigns?.name ?? '—'}</td>
          <td>
            <div style={{ display: 'grid', gap: 4, minWidth: 112 }}>
              <span className="mono text-secondary" style={{ fontSize: 12 }}>
                {optional
                  ? `${money(r.paid_amount, r.currency)} (libre)`
                  : `${money(r.paid_amount, r.currency)} / ${money(r.amount, r.currency)}`}
              </span>
              {surplus > 0 && (
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--ok)', fontWeight: 600 }}>
                  +{money(surplus, r.currency)} surplus
                </span>
              )}
              {!optional && (
                <div className="progress-track progress-track-sm">
                  <div
                    className={`progress-fill${meta.tier === 2 ? ' progress-fill-ok' : meta.tier === 0 ? ' progress-fill-danger' : ''}`}
                    style={{ width: `${meta.pct}%` }}
                  />
                </div>
              )}
            </div>
          </td>
          <td className="text-right num font-semibold">{optional ? '—' : money(r.balance, r.currency)}</td>
          <td>
            <StatusBadge status={r.status} surplus={surplus} optional={optional} />
          </td>
          <td className="row-actions">
            {callNumber && (
              <a
                href={`tel:${callNumber.replace(/\s+/g, '')}`}
                className="btn btn-sm"
                title={`Appeler ${callNumber}`}
              >
                <Phone size={13} />
              </a>
            )}
            {contactNumber && !optional && r.balance > 0 && (
              <a
                href={buildWhatsAppUrl(reminderText, contactNumber)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
                title="Envoyer un rappel WhatsApp"
              >
                <MessageCircle size={13} /> WhatsApp
              </a>
            )}
          </td>
        </tr>
      );
    });
  }

  function renderTable(list: Pledge[], emptyTitle = 'Aucun dossier à recouvrer') {
    return (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {canPlan && <th style={{ width: 36 }} />}
              <th>Priorité</th>
              <th>Membre &amp; zone</th>
              <th>Campagne</th>
              <th>Payé / Souscrit</th>
              <th className="text-right">Solde</th>
              <th>Statut</th>
              <th className="text-right">Relance</th>
            </tr>
          </thead>
          <tbody>
            {!loading && renderRows(list)}
            {loading &&
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i}>
                  {canPlan && <td />}
                  <td><div className="skeleton-line" style={{ width: 88 }} /></td>
                  <td><div className="skeleton-line" style={{ width: '75%' }} /></td>
                  <td><div className="skeleton-line" style={{ width: '65%' }} /></td>
                  <td><div className="skeleton-line" style={{ width: 100 }} /></td>
                  <td><div className="skeleton-line" style={{ width: 64, marginLeft: 'auto' }} /></td>
                  <td><div className="skeleton-line" style={{ width: 70 }} /></td>
                  <td><div className="skeleton-line" style={{ width: 80, marginLeft: 'auto' }} /></td>
                </tr>
              ))}
            {!loading && !list.length && (
              <tr>
                <td colSpan={canPlan ? 8 : 7} className="empty-cell">
                  <EmptyState
                    icon={Search}
                    title={emptyTitle}
                    description="Les engagements soldés sont automatiquement exclus du recouvrement. Élargissez vos filtres pour voir d'autres dossiers."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <>
      <header>
        <div>
          <h1>Recouvrement</h1>
          <p>
            Priorité automatique à ceux qui n&apos;ont encore rien versé (0 %), puis aux paiements partiels les plus
            faibles selon leur quartier ou bloc.
          </p>
        </div>
      </header>

      <section className="metrics-strip" aria-label="Résumé des priorités de recouvrement">
        <div className="metric-item">
          <span>P1 · Rien payé (prioritaire)</span>
          <strong style={{ color: counts.unpaid > 0 ? 'var(--danger)' : undefined }}>{counts.unpaid}</strong>
        </div>
        <div className="metric-item">
          <span>P2 · Paiements partiels</span>
          <strong style={{ color: counts.partial > 0 ? 'var(--warn)' : undefined }}>{counts.partial}</strong>
        </div>
        <div className="metric-item">
          <span>Soldés (exclus par défaut)</span>
          <strong style={{ color: 'var(--ok)' }}>{counts.settled}</strong>
        </div>
        <div
          className="metric-item"
          role="button"
          tabIndex={0}
          style={{ cursor: 'pointer' }}
          onClick={() => setStatus(status === 'overpaid' ? '' : 'overpaid')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setStatus(status === 'overpaid' ? '' : 'overpaid');
            }
          }}
        >
          <span>Soldés + surplus ({counts.overpaid})</span>
          <strong style={{ color: counts.overpaid > 0 ? 'var(--ok)' : undefined }}>{counts.surplusLabel}</strong>
        </div>
        <div className="metric-item">
          <span>Reste à recouvrer</span>
          <strong>{formatCurrencyBuckets(sumByCurrency(rows, (r) => Number(r.balance || 0), (r) => r.currency))}</strong>
        </div>
      </section>

      <div className="filters">
        <select value={neighborhood} onChange={(e) => setNeighborhood(e.target.value)} aria-label="Filtrer par quartier">
          <option value="">Tous les quartiers</option>
          {neighborhoods.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Filtrer par bloc ou groupe">
          <option value="">Tous les blocs / groupes</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        <select value={campaign} onChange={(e) => setCampaign(e.target.value)} aria-label="Filtrer par campagne">
          <option value="">Toutes les campagnes</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as RecoveryStatusFilter)} aria-label="Filtrer par statut">
          <option value="">À recouvrer (non soldés)</option>
          <option value="non_commence">Rien payé</option>
          <option value="en_retard">En retard</option>
          <option value="paiement_faible">Paiement faible</option>
          <option value="a_moitie">À moitié</option>
          <option value="paiement_avance">Paiement avancé</option>
          <option value="solde">Soldés (tous)</option>
          <option value="overpaid">Soldés avec surplus ({counts.overpaid})</option>
          <option value="optional">Montant libre / facultatif ({counts.optional})</option>
        </select>
        <button type="button" onClick={loadAll}>
          Actualiser
        </button>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div className="panel-head-title">
            <h2>Liste de priorité ({rows.length})</h2>
            <p className="panel-head-sub">
              Ordre automatique : 0 % payé en premier, puis paiement partiel du plus faible % au plus avancé.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div className="segmented" role="tablist" aria-label="Mode de regroupement">
              <button
                type="button"
                role="tab"
                aria-selected={groupMode === 'priority'}
                className={groupMode === 'priority' ? 'is-active' : ''}
                onClick={() => setGroupMode('priority')}
              >
                Par priorité
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={groupMode === 'neighborhood'}
                className={groupMode === 'neighborhood' ? 'is-active' : ''}
                onClick={() => setGroupMode('neighborhood')}
              >
                Par quartier
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={groupMode === 'group'}
                className={groupMode === 'group' ? 'is-active' : ''}
                onClick={() => setGroupMode('group')}
              >
                Par bloc / groupe
              </button>
            </div>
            {canPlan && (
              <button className="btn-sm primary" onClick={openMissionModal} disabled={!selected.size}>
                Créer une mission ({selected.size})
              </button>
            )}
          </div>
        </div>

        {groupMode === 'priority' ? (
          renderTable(rows)
        ) : groupedSections && groupedSections.length > 0 ? (
          <div style={{ display: 'grid', gap: 22 }}>
            {groupedSections.map((sec) => (
              <div key={sec.label} style={{ display: 'grid', gap: 10 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                    padding: '6px 2px 0',
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: 14.5 }}>{sec.label}</h3>
                  <span className="text-muted" style={{ fontSize: 12.5 }}>
                    {sec.unpaidCount} rien payé · {sec.items.length} dossier(s)
                  </span>
                </div>
                {renderTable(sec.items)}
              </div>
            ))}
          </div>
        ) : (
          renderTable([])
        )}
      </section>

      {profile && <VisitsPanel churchId={profile.church_id} labels={VISIT_LABELS} />}

      {missionOpen && (
        <Modal title={`Créer une mission de visite (${selected.size})`} onClose={() => setMissionOpen(false)}>
          <div className="form-grid">
            <label className="span-2">
              Agent / percepteur affecté
              <select value={collectorId} onChange={(e) => setCollectorId(e.target.value)}>
                <option value="">Choisir un percepteur…</option>
                {collectors.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name} {u.username ? `(${u.username})` : ''}
                  </option>
                ))}
                {!collectors.some((u) => u.id === collectorId) && collectorId && (
                  <option value={collectorId}>{profile?.full_name || collectorId}</option>
                )}
              </select>
            </label>
            <label className="span-2">
              Date prévue (facultatif)
              <input type="date" value={plannedOn} onChange={(e) => setPlannedOn(e.target.value)} />
            </label>
          </div>
          <footer className="modal-actions">
            <button onClick={() => setMissionOpen(false)}>Annuler</button>
            <button className="primary" onClick={confirmMission} disabled={!collectorId.trim()}>
              Créer la mission
            </button>
          </footer>
        </Modal>
      )}
    </>
  );
}

function VisitsPanel({ churchId, labels }: { churchId: string; labels: Record<VisitStatus, string> }) {
  const [visits, setVisits] = useState<CollectionVisit[]>([]);

  async function load() {
    setVisits(await listCollectionVisits(churchId));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [churchId]);

  async function updateStatus(id: string, status: VisitStatus) {
    await updateCollectionVisitStatus(churchId, id, status);
    load();
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Mes visites planifiées ({visits.length})</h2>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Membre</th>
              <th>Date prévue</th>
              <th>Statut</th>
            </tr>
          </thead>
          <tbody>
            {visits.map((v) => (
              <tr key={v.id}>
                <td>{v.members?.full_name}</td>
                <td className="mono text-secondary">{v.planned_on || '—'}</td>
                <td>
                  <select value={v.status} onChange={(e) => updateStatus(v.id, e.target.value as VisitStatus)}>
                    {Object.entries(labels).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
            {!visits.length && (
              <tr>
                <td colSpan={3} className="empty-cell">
                  <EmptyState
                    icon={MapPinned}
                    title="Aucune visite planifiée"
                    description="Sélectionnez des dossiers ci-dessus pour créer une mission de visite."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
