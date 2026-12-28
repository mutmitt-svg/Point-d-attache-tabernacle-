import { useEffect, useMemo, useState } from 'react';
import { Plus, Target, Users } from 'lucide-react';
import {
  createPledge,
  createPledgesForAllMembers,
  getSettings,
  listCampaigns,
  listMembers,
  listPledges,
  saveCampaign,
} from '../lib/db';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { money } from '../lib/money';
import { isOptionalPledge, pledgeSurplus } from '../lib/surplus';
import { useAuth, useHasRole } from '../lib/auth';
import type { Campaign, CampaignState, Member, Pledge } from '../lib/types';

const STATE_LABELS: Record<CampaignState, string> = {
  draft: 'Brouillon',
  active: 'Active',
  suspended: 'Suspendue',
  closed: 'Clôturée',
  archived: 'Archivée',
};

const STATE_TONES: Record<CampaignState, string> = {
  draft: 'status-grey',
  active: 'status-green',
  suspended: 'status-orange',
  closed: 'status-blue',
  archived: 'status-grey',
};

export default function Campaigns() {
  const { authReady, profile } = useAuth();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [stateFilter, setStateFilter] = useState<'all' | 'active' | 'draft' | 'closed'>('all');
  const [editing, setEditing] = useState<Partial<Campaign> | null>(null);
  const [openCampaign, setOpenCampaign] = useState<Campaign | null>(null);
  const [activeMemberCount, setActiveMemberCount] = useState<number | null>(null);
  const [includeAllMembers, setIncludeAllMembers] = useState(false);
  const [bulkMode, setBulkMode] = useState<'fixed' | 'optional'>('fixed');
  const [defaultPledgeAmount, setDefaultPledgeAmount] = useState('');
  const [defaultPledgeNote, setDefaultPledgeNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const canWrite = useHasRole('super_admin', 'admin', 'treasurer');

  async function load() {
    if (!profile) return;
    setCampaigns(await listCampaigns(profile.church_id));
  }

  useEffect(() => {
    if (!authReady || !profile) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, profile?.church_id]);

  function openNewCampaignModal() {
    setFormError(null);
    setIncludeAllMembers(false);
    setBulkMode('fixed');
    setDefaultPledgeAmount('');
    setDefaultPledgeNote('');
    setEditing({ currency: 'USD', state: 'draft', allow_overpayment: false });
    if (profile) {
      listMembers(profile.church_id)
        .then((list) => setActiveMemberCount(list.filter((m) => m.status === 'active').length))
        .catch(() => setActiveMemberCount(null));
      getSettings(profile.church_id)
        .then((settings) => {
          setEditing((prev) => (prev && !prev.id ? { ...prev, allow_overpayment: settings.allow_overpayment_default } : prev));
        })
        .catch(() => {});
    }
  }

  const filtered = useMemo(() => {
    if (stateFilter === 'all') return campaigns;
    if (stateFilter === 'closed') return campaigns.filter((c) => c.state === 'closed' || c.state === 'archived');
    return campaigns.filter((c) => c.state === stateFilter);
  }, [campaigns, stateFilter]);

  const bulkAmountNum = bulkMode === 'optional' ? 0 : Number(defaultPledgeAmount || 0);
  const canSubmitCampaign =
    !!editing?.name &&
    (!includeAllMembers ||
      !!editing.id ||
      ((activeMemberCount ?? 0) > 0 && (bulkMode === 'optional' || bulkAmountNum > 0)));

  async function save() {
    if (!profile || !editing?.name) return;
    setSaving(true);
    setFormError(null);
    setNotice(null);
    try {
      const isCreate = !editing.id;
      const campaignId = await saveCampaign(profile.church_id, editing);
      if (isCreate && includeAllMembers) {
        const res = await createPledgesForAllMembers(profile.church_id, {
          campaign_id: campaignId,
          amount: bulkAmountNum,
          currency: editing.currency || 'USD',
          due_on: editing.due_on || null,
          note: defaultPledgeNote || null,
        });
        const label =
          bulkMode === 'optional'
            ? 'montant libre / facultatif'
            : `${money(bulkAmountNum, editing.currency || 'USD')} / membre`;
        setNotice(
          `Campagne « ${editing.name} » créée avec ${res.created} souscription(s) pour tous les membres actifs (${label}).`,
        );
      }
      setEditing(null);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Impossible d'enregistrer la campagne.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <header>
        <div>
          <h1>Campagnes &amp; souscriptions</h1>
          <p>Organisez vos projets et suivez l'avancement des engagements par campagne.</p>
        </div>
        {canWrite && (
          <button className="primary" onClick={openNewCampaignModal}>
            <Plus size={16} /> Nouvelle campagne
          </button>
        )}
      </header>

      {notice && <p className="form-info">{notice}</p>}

      <section className="panel">
        <div className="panel-head">
          <h2>Campagnes ({filtered.length})</h2>
          <div className="segmented" role="tablist" aria-label="Filtrer par état">
            <button type="button" className={stateFilter === 'all' ? 'is-active' : ''} onClick={() => setStateFilter('all')}>Toutes</button>
            <button type="button" className={stateFilter === 'active' ? 'is-active' : ''} onClick={() => setStateFilter('active')}>Actives</button>
            <button type="button" className={stateFilter === 'draft' ? 'is-active' : ''} onClick={() => setStateFilter('draft')}>Brouillons</button>
            <button type="button" className={stateFilter === 'closed' ? 'is-active' : ''} onClick={() => setStateFilter('closed')}>Clôturées</button>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Campagne</th>
                <th className="text-right">Cible</th>
                <th>Échéance</th>
                <th>État</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="cell-person-meta">
                      <span className="cell-person-name">{c.name}</span>
                      {c.description && <span className="cell-person-sub">{c.description}</span>}
                    </div>
                  </td>
                  <td className="text-right num">{c.target_amount ? money(c.target_amount, c.currency) : '—'}</td>
                  <td className="mono text-secondary">{c.due_on || '—'}</td>
                  <td>
                    <span className={`status-label ${STATE_TONES[c.state]}`}>{STATE_LABELS[c.state]}</span>
                  </td>
                  <td className="row-actions">
                    <button className="btn-sm primary" onClick={() => setOpenCampaign(c)}>Souscriptions</button>
                    {canWrite && <button className="btn-sm" onClick={() => setEditing(c)}>Modifier</button>}
                  </td>
                </tr>
              ))}
              {!filtered.length && (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    <EmptyState
                      icon={Target}
                      title="Aucune campagne"
                      description="Créez votre première campagne pour commencer à enregistrer des souscriptions."
                      action={
                        canWrite ? (
                          <button className="primary btn-sm" onClick={openNewCampaignModal}>
                            <Plus size={14} /> Nouvelle campagne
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
      </section>

      {editing && (
        <Modal title={editing.id ? 'Modifier la campagne' : 'Nouvelle campagne'} onClose={() => setEditing(null)}>
          <div className="form-grid">
            <label className="span-2">
              Nom de la campagne
              <input value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </label>
            <label className="span-2">
              Description / objectif
              <textarea value={editing.description || ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </label>
            <label>
              Montant cible (facultatif)
              <input
                type="number"
                min={0}
                value={editing.target_amount ?? ''}
                onChange={(e) => setEditing({ ...editing, target_amount: e.target.value ? Number(e.target.value) : null })}
              />
            </label>
            <label>
              Devise
              <select value={editing.currency || 'USD'} onChange={(e) => setEditing({ ...editing, currency: e.target.value })}>
                <option value="USD">USD</option>
                <option value="CDF">CDF</option>
              </select>
            </label>
            <label>
              Date de début
              <input type="date" value={editing.starts_on || ''} onChange={(e) => setEditing({ ...editing, starts_on: e.target.value })} />
            </label>
            <label>
              Date limite de paiement
              <input type="date" value={editing.due_on || ''} onChange={(e) => setEditing({ ...editing, due_on: e.target.value })} />
            </label>
            <label>
              État
              <select value={editing.state || 'draft'} onChange={(e) => setEditing({ ...editing, state: e.target.value as CampaignState })}>
                {Object.entries(STATE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="checkbox-row span-2">
              <input type="checkbox" checked={!!editing.allow_overpayment} onChange={(e) => setEditing({ ...editing, allow_overpayment: e.target.checked })} />
              Autoriser le dépassement de souscription
            </label>
            {!editing.id && (
              <>
                <label className="checkbox-row span-2">
                  <input
                    type="checkbox"
                    checked={includeAllMembers}
                    onChange={(e) => setIncludeAllMembers(e.target.checked)}
                  />
                  Inclure directement tous les membres actifs de l'église
                  {activeMemberCount !== null ? ` (${activeMemberCount})` : ''}
                </label>
                {includeAllMembers && (
                  <>
                    <div className="span-2">
                      <div className="segmented" role="tablist" aria-label="Type de montant">
                        <button
                          type="button"
                          className={bulkMode === 'fixed' ? 'is-active' : ''}
                          onClick={() => setBulkMode('fixed')}
                        >
                          Même montant (fixe)
                        </button>
                        <button
                          type="button"
                          className={bulkMode === 'optional' ? 'is-active' : ''}
                          onClick={() => setBulkMode('optional')}
                        >
                          Montant libre (facultatif)
                        </button>
                      </div>
                    </div>
                    {bulkMode === 'fixed' && (
                      <label>
                        Souscription par membre ({editing.currency || 'USD'})
                        <input
                          type="number"
                          min={0}
                          value={defaultPledgeAmount}
                          onChange={(e) => setDefaultPledgeAmount(e.target.value)}
                          placeholder="Ex : 50"
                        />
                      </label>
                    )}
                    <label className={bulkMode === 'optional' ? 'span-2' : undefined}>
                      Commentaire commun (facultatif)
                      <input
                        value={defaultPledgeNote}
                        onChange={(e) => setDefaultPledgeNote(e.target.value)}
                        placeholder={bulkMode === 'optional' ? 'Ex : Offrande libre' : 'Ex : Cotisation générale'}
                      />
                    </label>
                    <p className="form-info span-2" style={{ margin: 0 }}>
                      {activeMemberCount === null
                        ? 'Comptage des membres actifs en cours…'
                        : activeMemberCount === 0
                          ? "Aucun membre actif n'est encore enregistré dans l'église."
                          : bulkMode === 'optional'
                            ? `${activeMemberCount} membre(s) actif(s) seront inscrits sans montant imposé — chacun pourra donner librement selon ses moyens.`
                            : `${activeMemberCount} membre(s) actif(s) recevront automatiquement une souscription${bulkAmountNum > 0 ? ` de ${money(bulkAmountNum, editing.currency || 'USD')} (total : ${money(activeMemberCount * bulkAmountNum, editing.currency || 'USD')})` : ''}.`}
                    </p>
                  </>
                )}
              </>
            )}
          </div>
          {formError && <p className="form-error">{formError}</p>}
          <footer className="modal-actions">
            <button onClick={() => setEditing(null)} disabled={saving}>Annuler</button>
            <button className="primary" onClick={save} disabled={saving || !canSubmitCampaign}>
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </footer>
        </Modal>
      )}

      {openCampaign && profile && (
        <PledgesPanel churchId={profile.church_id} campaign={openCampaign} onClose={() => setOpenCampaign(null)} canWrite={canWrite} />
      )}
    </>
  );
}

function PledgesPanel({
  churchId,
  campaign,
  onClose,
  canWrite,
}: {
  churchId: string;
  campaign: Campaign;
  onClose: () => void;
  canWrite: boolean;
}) {
  const [pledges, setPledges] = useState<Pledge[]>([]);
  const [filter, setFilter] = useState<'all' | 'open' | 'overpaid'>('all');
  const [creating, setCreating] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkMode, setBulkMode] = useState<'fixed' | 'optional'>('fixed');
  const [bulkAmount, setBulkAmount] = useState('');
  const [bulkDueOn, setBulkDueOn] = useState(campaign.due_on || '');
  const [bulkNote, setBulkNote] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [activeMembersTotal, setActiveMembersTotal] = useState<number | null>(null);
  const [memberQuery, setMemberQuery] = useState('');
  const [memberOptions, setMemberOptions] = useState<Member[]>([]);
  const [formOptional, setFormOptional] = useState(false);
  const [form, setForm] = useState<{ member_id: string; amount: string; due_on: string; note: string }>({
    member_id: '',
    amount: '',
    due_on: '',
    note: '',
  });

  const stats = useMemo(() => {
    const active = pledges.filter((p) => p.status !== 'annule');
    const totalPledged = active.reduce((s, p) => s + Number(p.amount), 0);
    const totalPaid = active.reduce((s, p) => s + Number(p.paid_amount), 0);
    const totalSurplus = active.reduce((s, p) => s + pledgeSurplus(p), 0);
    const overpaidCount = active.filter((p) => pledgeSurplus(p) > 0).length;
    return { totalPledged, totalPaid, totalSurplus, overpaidCount };
  }, [pledges]);

  const visiblePledges = useMemo(() => {
    if (filter === 'overpaid') return pledges.filter((p) => pledgeSurplus(p) > 0);
    if (filter === 'open') return pledges.filter((p) => p.status !== 'annule' && !isOptionalPledge(p) && p.balance > 0);
    return pledges;
  }, [pledges, filter]);

  async function load() {
    setPledges(await listPledges(churchId, { campaignId: campaign.id, includeCanceled: true, limitCount: 1000 }));
  }

  useEffect(() => {
    load();
    listMembers(churchId)
      .then((list) => setActiveMembersTotal(list.filter((m) => m.status === 'active').length))
      .catch(() => setActiveMembersTotal(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [churchId, campaign.id]);

  async function searchMembers(term: string) {
    setMemberQuery(term);
    if (term.length < 2) return setMemberOptions([]);
    const found = await listMembers(churchId, term);
    setMemberOptions(found.filter((m) => m.status === 'active').slice(0, 8));
  }

  async function handleCreatePledge() {
    if (!form.member_id || (!formOptional && (!form.amount || Number(form.amount) <= 0))) return;
    await createPledge(churchId, {
      member_id: form.member_id,
      campaign_id: campaign.id,
      amount: formOptional ? 0 : Number(form.amount),
      currency: campaign.currency,
      due_on: form.due_on || null,
      note: form.note || null,
    });
    setCreating(false);
    setFormOptional(false);
    setForm({ member_id: '', amount: '', due_on: '', note: '' });
    setMemberQuery('');
    load();
  }

  async function handleBulkEnroll() {
    const amount = bulkMode === 'optional' ? 0 : Number(bulkAmount || 0);
    if (bulkMode === 'fixed' && amount <= 0) return;
    setBulkBusy(true);
    setBulkError(null);
    setBulkNotice(null);
    try {
      const res = await createPledgesForAllMembers(churchId, {
        campaign_id: campaign.id,
        amount,
        currency: campaign.currency,
        due_on: bulkDueOn || null,
        note: bulkNote || null,
      });
      setBulkOpen(false);
      setBulkAmount('');
      setBulkNote('');
      setBulkNotice(
        res.created > 0
          ? `${res.created} souscription(s) ajoutée(s) (${bulkMode === 'optional' ? 'montant libre' : `${money(amount, campaign.currency)} / membre`} · ${res.skipped} déjà inscrit(s) ignoré(s)).`
          : `Tous les membres actifs (${res.totalActive}) sont déjà inscrits sur cette campagne.`,
      );
      await load();
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : "Impossible d'inscrire les membres.");
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <Modal title={`Souscriptions — ${campaign.name}`} onClose={onClose} wide>
      <div className="metrics-strip" style={{ marginBottom: 14 }}>
        <div className="metric-item">
          <span>Total souscrit</span>
          <strong>{money(stats.totalPledged, campaign.currency)}</strong>
        </div>
        <div className="metric-item">
          <span>Total encaissé</span>
          <strong>{money(stats.totalPaid, campaign.currency)}</strong>
        </div>
        <div className="metric-item">
          <span>Soldés + surplus</span>
          <strong style={{ color: stats.overpaidCount > 0 ? 'var(--ok)' : undefined }}>{stats.overpaidCount}</strong>
        </div>
        <div className="metric-item">
          <span>Total surplus</span>
          <strong style={{ color: stats.totalSurplus > 0 ? 'var(--ok)' : undefined }}>
            {stats.totalSurplus > 0 ? `+${money(stats.totalSurplus, campaign.currency)}` : money(0, campaign.currency)}
          </strong>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <div className="segmented" role="tablist" aria-label="Filtrer les souscriptions">
          <button type="button" className={filter === 'all' ? 'is-active' : ''} onClick={() => setFilter('all')}>
            Toutes ({pledges.length})
          </button>
          <button type="button" className={filter === 'open' ? 'is-active' : ''} onClick={() => setFilter('open')}>
            Non soldées
          </button>
          <button type="button" className={filter === 'overpaid' ? 'is-active' : ''} onClick={() => setFilter('overpaid')}>
            Soldés + surplus ({stats.overpaidCount})
          </button>
        </div>
        {canWrite && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-sm"
              onClick={() => {
                setBulkOpen((v) => !v);
                setCreating(false);
                setBulkError(null);
              }}
            >
              <Users size={15} /> Tous les membres
            </button>
            <button
              type="button"
              className="primary btn-sm"
              onClick={() => {
                setCreating(true);
                setBulkOpen(false);
              }}
            >
              <Plus size={15} /> Nouvelle souscription
            </button>
          </div>
        )}
      </div>

      {bulkNotice && <p className="form-info" style={{ marginBottom: 12 }}>{bulkNotice}</p>}
      {bulkError && <p className="form-error" style={{ marginBottom: 12 }}>{bulkError}</p>}

      {bulkOpen && (
        <div className="inline-form" style={{ marginBottom: 14 }}>
          <p style={{ margin: '0 0 10px', fontSize: 13 }}>
            Inscrire automatiquement tous les membres actifs non encore inscrits sur cette campagne
            {activeMembersTotal !== null ? ` (${activeMembersTotal} membre(s) actif(s) dans l'église)` : ''}.
            Les membres déjà inscrits ne seront pas dupliqués.
          </p>
          <div className="segmented" role="tablist" aria-label="Type de montant" style={{ marginBottom: 12 }}>
            <button
              type="button"
              className={bulkMode === 'fixed' ? 'is-active' : ''}
              onClick={() => setBulkMode('fixed')}
            >
              Même montant (fixe)
            </button>
            <button
              type="button"
              className={bulkMode === 'optional' ? 'is-active' : ''}
              onClick={() => setBulkMode('optional')}
            >
              Montant libre (facultatif)
            </button>
          </div>
          <div className="form-grid" style={{ marginBottom: 0 }}>
            {bulkMode === 'fixed' && (
              <label>
                Montant par membre ({campaign.currency})
                <input
                  type="number"
                  min={0}
                  value={bulkAmount}
                  onChange={(e) => setBulkAmount(e.target.value)}
                  placeholder="Ex : 50"
                />
              </label>
            )}
            <label className={bulkMode === 'optional' ? 'span-2' : undefined}>
              Échéance individuelle (facultatif)
              <input type="date" value={bulkDueOn} onChange={(e) => setBulkDueOn(e.target.value)} />
            </label>
            <label className="span-2">
              Commentaire / engagement commun (facultatif)
              <input value={bulkNote} onChange={(e) => setBulkNote(e.target.value)} />
            </label>
          </div>
          <div className="modal-actions">
            <button type="button" onClick={() => setBulkOpen(false)} disabled={bulkBusy}>
              Annuler
            </button>
            <button
              type="button"
              className="primary"
              onClick={handleBulkEnroll}
              disabled={bulkBusy || (bulkMode === 'fixed' && (!bulkAmount || Number(bulkAmount) <= 0))}
            >
              {bulkBusy ? 'Inscription en cours…' : 'Inscrire tous les membres actifs'}
            </button>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Membre</th>
              <th>Progression</th>
              <th className="text-right">Souscrit</th>
              <th className="text-right">Payé</th>
              <th className="text-right">Solde</th>
              <th className="text-right">Surplus</th>
              <th>Statut</th>
            </tr>
          </thead>
          <tbody>
            {visiblePledges.map((p) => {
              const optional = isOptionalPledge(p);
              const pct = optional ? (p.paid_amount > 0 ? 100 : 0) : Math.min(100, Math.round((p.paid_amount / p.amount) * 100));
              const surplus = pledgeSurplus(p);
              const name = p.members?.full_name ?? '—';
              return (
                <tr key={p.id}>
                  <td>
                    <div className="cell-person">
                      <Avatar name={name} size="xs" />
                      <span className="cell-person-name">{name}</span>
                    </div>
                  </td>
                  <td>
                    {optional ? (
                      <span className="text-muted" style={{ fontSize: 12 }}>Libre</span>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div className="progress-track progress-track-sm">
                          <div className={`progress-fill${pct >= 100 ? ' progress-fill-ok' : ''}`} style={{ width: `${pct}%` }} />
                        </div>
                        <span className="mono text-muted" style={{ fontSize: 11.5 }}>{pct}%</span>
                      </div>
                    )}
                  </td>
                  <td className="text-right num">
                    {optional ? <span className="text-muted">Libre</span> : money(p.amount, p.currency)}
                  </td>
                  <td className="text-right num">{money(p.paid_amount, p.currency)}</td>
                  <td className="text-right num font-semibold">
                    {optional ? '—' : money(p.balance, p.currency)}
                  </td>
                  <td
                    className="text-right num"
                    style={{ color: surplus > 0 ? 'var(--ok)' : 'var(--text-muted)', fontWeight: surplus > 0 ? 600 : undefined }}
                  >
                    {surplus > 0 ? `+${money(surplus, p.currency)}` : '—'}
                  </td>
                  <td>
                    <StatusBadge status={p.status} surplus={surplus} optional={optional} />
                  </td>
                </tr>
              );
            })}
            {!visiblePledges.length && (
              <tr>
                <td colSpan={7} className="empty-cell">
                  <EmptyState
                    icon={Target}
                    title={filter === 'overpaid' ? 'Aucun surplus sur cette campagne' : 'Aucune souscription'}
                    description={
                      filter === 'overpaid'
                        ? 'Les membres ayant versé plus que leur souscription apparaîtront ici.'
                        : 'Ajoutez un premier engagement individuel pour cette campagne.'
                    }
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {creating && (
        <div className="inline-form">
          <label>
            Membre
            <input value={memberQuery} onChange={(e) => searchMembers(e.target.value)} placeholder="Rechercher un nom…" />
            {!!memberOptions.length && (
              <ul className="autocomplete">
                {memberOptions.map((m) => (
                  <li
                    key={m.id}
                    onClick={() => {
                      setForm({ ...form, member_id: m.id });
                      setMemberQuery(m.full_name);
                      setMemberOptions([]);
                    }}
                  >
                    {m.full_name} {m.phone ? `— ${m.phone}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </label>
          <label className="checkbox-row" style={{ marginBottom: 10 }}>
            <input
              type="checkbox"
              checked={formOptional}
              onChange={(e) => setFormOptional(e.target.checked)}
            />
            Montant libre / facultatif (sans engagement fixe)
          </label>
          <div className="form-grid" style={{ marginBottom: 0 }}>
            {!formOptional && (
              <label>
                Montant souscrit ({campaign.currency})
                <input type="number" min={0} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
              </label>
            )}
            <label className={formOptional ? 'span-2' : undefined}>
              Échéance individuelle
              <input type="date" value={form.due_on} onChange={(e) => setForm({ ...form, due_on: e.target.value })} />
            </label>
            <label className="span-2">
              Commentaire / engagement
              <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </label>
          </div>
          <div className="modal-actions">
            <button onClick={() => setCreating(false)}>Annuler</button>
            <button
              className="primary"
              onClick={handleCreatePledge}
              disabled={!form.member_id || (!formOptional && (!form.amount || Number(form.amount) <= 0))}
            >
              Créer la souscription
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
