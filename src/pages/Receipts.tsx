import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Printer,
  Ban,
  ReceiptText,
  X,
  Eye,
  Check,
  MessageCircle,
  Share2,
  MapPin,
} from 'lucide-react';
import {
  approvePendingPayment,
  approveVoidPayment,
  getChurchName,
  listPayments,
  requestVoidPayment,
  writeAuditLog,
} from '../lib/db';
import { formatCurrencyBuckets, money, sumByCurrency } from '../lib/money';
import {
  buildReceiptShareText,
  buildWhatsAppUrl,
  downloadReceipt,
  shareReceiptNative,
  type ReceiptData,
} from '../lib/receipt';
import { getStorageUrl } from '../lib/storage';
import { Modal } from '../components/Modal';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { useAuth, useHasRole } from '../lib/auth';
import { METHOD_LABELS, type Payment, type PaymentState } from '../lib/types';

const PAYMENT_STATE_LABELS: Record<PaymentState, { label: string; className: string }> = {
  pending: { label: 'En attente', className: 'status-orange' },
  validated: { label: 'Validé', className: 'status-green' },
  void_requested: { label: 'Annulation demandée', className: 'status-orange' },
  voided: { label: 'Annulé', className: 'status-red' },
};

const MOBILE_METHODS = new Set(['mpesa', 'airtel_money', 'orange_money']);

export default function Receipts() {
  const { authReady, profile } = useAuth();
  const [q, setQ] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | PaymentState>('all');
  const [rows, setRows] = useState<Payment[]>([]);
  const [churchName, setChurchName] = useState('Église');
  const [reconcilePeriod, setReconcilePeriod] = useState<'today' | 'all'>('today');
  const [voidTarget, setVoidTarget] = useState<Payment | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [rejectTarget, setRejectTarget] = useState<Payment | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [detailTarget, setDetailTarget] = useState<Payment | null>(null);
  const [mediaUrls, setMediaUrls] = useState<{ proof: string | null; memberSig: string | null; collectorSig: string | null }>({
    proof: null,
    memberSig: null,
    collectorSig: null,
  });
  const [mediaLoading, setMediaLoading] = useState(false);
  const [shareNotice, setShareNotice] = useState<string | null>(null);

  const canValidate = useHasRole('super_admin', 'admin', 'treasurer');

  async function search(term = q) {
    if (!profile) return;
    const [list, cName] = await Promise.all([
      listPayments(profile.church_id, { searchReceipt: term, limitCount: 300 }),
      getChurchName(profile.church_id).catch(() => 'Église'),
    ]);
    setRows(list);
    setChurchName(cName);
  }

  useEffect(() => {
    if (!authReady || !profile) return;
    search('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, profile?.church_id]);

  useEffect(() => {
    if (!detailTarget) {
      setMediaUrls({ proof: null, memberSig: null, collectorSig: null });
      return;
    }
    let active = true;
    setMediaLoading(true);
    Promise.all([
      getStorageUrl(detailTarget.proof_path),
      getStorageUrl(detailTarget.member_signature_path),
      getStorageUrl(detailTarget.collector_signature_path),
    ])
      .then(([proof, memberSig, collectorSig]) => {
        if (active) setMediaUrls({ proof, memberSig, collectorSig });
      })
      .finally(() => {
        if (active) setMediaLoading(false);
      });
    return () => {
      active = false;
    };
  }, [detailTarget]);

  const pendingCount = useMemo(() => rows.filter((p) => p.state === 'pending').length, [rows]);
  const voidReqCount = useMemo(() => rows.filter((p) => p.state === 'void_requested').length, [rows]);

  const filtered = useMemo(() => {
    if (stateFilter === 'all') return rows;
    return rows.filter((p) => p.state === stateFilter);
  }, [rows, stateFilter]);

  const collectorSummary = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const validated = rows.filter((p) => {
      if (p.state !== 'validated') return false;
      if (reconcilePeriod === 'today') return p.occurred_at.slice(0, 10) === todayPrefix;
      return true;
    });
    const map = new Map<string, { collectorId: string; name: string; items: Payment[] }>();
    for (const p of validated) {
      const name = p.collector_name || 'Inconnu';
      const entry = map.get(p.collector_id) ?? { collectorId: p.collector_id, name, items: [] };
      entry.items.push(p);
      map.set(p.collector_id, entry);
    }
    return Array.from(map.values())
      .map((entry) => {
        const cashItems = entry.items.filter((i) => i.method === 'cash');
        const mobileItems = entry.items.filter((i) => MOBILE_METHODS.has(i.method));
        const bankOtherItems = entry.items.filter((i) => i.method === 'bank' || i.method === 'other');
        return {
          collectorId: entry.collectorId,
          name: entry.name,
          count: entry.items.length,
          cashLabel: formatCurrencyBuckets(sumByCurrency(cashItems, (i) => i.amount, (i) => i.currency)),
          mobileLabel: formatCurrencyBuckets(sumByCurrency(mobileItems, (i) => i.amount, (i) => i.currency)),
          bankLabel: formatCurrencyBuckets(sumByCurrency(bankOtherItems, (i) => i.amount, (i) => i.currency)),
          totalLabel: formatCurrencyBuckets(sumByCurrency(entry.items, (i) => i.amount, (i) => i.currency)),
        };
      })
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'fr'));
  }, [rows, reconcilePeriod]);

  function toReceiptData(p: Payment): ReceiptData {
    return {
      receiptNo: p.receipt_no,
      churchName,
      memberName: p.pledges?.members?.full_name ?? '',
      campaignName: p.pledges?.campaigns?.name ?? '',
      amount: p.amount,
      currency: p.currency,
      pledgeAmount: p.pledges?.amount,
      totalPaid: p.pledges?.paid_amount ?? p.amount,
      balance: p.pledges?.balance ?? 0,
      method: METHOD_LABELS[p.method],
      occurredAt: p.occurred_at,
      collectorName: p.collector_name || profile?.full_name || 'Percepteur',
      verificationToken: p.verification_token,
    };
  }

  async function reprint(p: Payment) {
    if (!profile) return;
    await downloadReceipt(toReceiptData(p));
    await writeAuditLog(profile.church_id, 'REPRINT_RECEIPT', 'payments', p.id, { receipt_no: p.receipt_no });
  }

  async function submitVoidRequest() {
    if (!profile || !voidTarget || !voidReason.trim()) return;
    await requestVoidPayment(profile.church_id, voidTarget, voidReason.trim());
    setVoidTarget(null);
    setVoidReason('');
    search();
  }

  async function approveVoid(p: Payment, approve: boolean) {
    if (!profile) return;
    await approveVoidPayment(profile.church_id, p, approve);
    search();
  }

  async function handlePendingDecision(p: Payment, approve: boolean, reason?: string) {
    if (!profile) return;
    await approvePendingPayment(profile.church_id, p, approve, reason);
    setRejectTarget(null);
    setRejectReason('');
    search();
  }

  return (
    <>
      <header>
        <div>
          <h1>Reçus &amp; pointage</h1>
          <p>Recherchez un reçu, consultez les justificatifs, validez les paiements et pointez chaque percepteur.</p>
        </div>
      </header>

      {shareNotice && <p className="form-info">{shareNotice}</p>}

      <section className="panel">
        <div className="panel-head">
          <div className="panel-head-title">
            <h2>Pointage par percepteur</h2>
            <p className="panel-head-sub">Cumul des paiements validés par mode de règlement et par devise.</p>
          </div>
          <div className="segmented" role="tablist" aria-label="Période du pointage">
            <button
              type="button"
              className={reconcilePeriod === 'today' ? 'is-active' : ''}
              onClick={() => setReconcilePeriod('today')}
            >
              Aujourd&apos;hui
            </button>
            <button
              type="button"
              className={reconcilePeriod === 'all' ? 'is-active' : ''}
              onClick={() => setReconcilePeriod('all')}
            >
              Tous les reçus
            </button>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Percepteur</th>
                <th className="text-right">Reçus</th>
                <th className="text-right">Espèces</th>
                <th className="text-right">Mobile Money</th>
                <th className="text-right">Banque / autre</th>
                <th className="text-right">Total encaissé</th>
              </tr>
            </thead>
            <tbody>
              {collectorSummary.map((c) => (
                <tr key={c.collectorId}>
                  <td>
                    <div className="cell-person">
                      <Avatar name={c.name} size="xs" />
                      <span className="cell-person-name">{c.name}</span>
                    </div>
                  </td>
                  <td className="text-right num">{c.count}</td>
                  <td className="text-right num">{c.cashLabel}</td>
                  <td className="text-right num text-secondary">{c.mobileLabel}</td>
                  <td className="text-right num text-secondary">{c.bankLabel}</td>
                  <td className="text-right num font-semibold">{c.totalLabel}</td>
                </tr>
              ))}
              {!collectorSummary.length && (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    <EmptyState
                      icon={ReceiptText}
                      title="Aucun encaissement validé sur cette période"
                      description="Basculez sur « Tous les reçus » pour afficher le cumul global par percepteur."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="toolbar">
        <Search size={18} />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && search()}
          placeholder="Rechercher par numéro de reçu…"
        />
        {q && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Effacer la recherche"
            onClick={() => {
              setQ('');
              search('');
            }}
          >
            <X size={15} />
          </button>
        )}
        <button className="btn-sm primary" onClick={() => search()}>
          Rechercher
        </button>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Reçus enregistrés ({filtered.length})</h2>
          <div className="segmented" role="tablist" aria-label="Filtrer par statut">
            <button type="button" className={stateFilter === 'all' ? 'is-active' : ''} onClick={() => setStateFilter('all')}>
              Tous
            </button>
            <button
              type="button"
              className={stateFilter === 'pending' ? 'is-active' : ''}
              onClick={() => setStateFilter('pending')}
            >
              En attente{pendingCount > 0 ? ` (${pendingCount})` : ''}
            </button>
            <button
              type="button"
              className={stateFilter === 'validated' ? 'is-active' : ''}
              onClick={() => setStateFilter('validated')}
            >
              Validés
            </button>
            <button
              type="button"
              className={stateFilter === 'void_requested' ? 'is-active' : ''}
              onClick={() => setStateFilter('void_requested')}
            >
              En demande{voidReqCount > 0 ? ` (${voidReqCount})` : ''}
            </button>
            <button
              type="button"
              className={stateFilter === 'voided' ? 'is-active' : ''}
              onClick={() => setStateFilter('voided')}
            >
              Annulés
            </button>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Reçu</th>
                <th>Membre</th>
                <th className="text-right">Montant</th>
                <th>Moyen</th>
                <th>Percepteur</th>
                <th>Statut</th>
                <th>Date</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const st = PAYMENT_STATE_LABELS[p.state];
                const name = p.pledges?.members?.full_name ?? '—';
                return (
                  <tr key={p.id}>
                    <td className="mono font-medium">{p.receipt_no}</td>
                    <td>
                      <div className="cell-person">
                        <Avatar name={name} size="xs" />
                        <div className="cell-person-meta">
                          <span className="cell-person-name">{name}</span>
                          <span className="cell-person-sub">{p.pledges?.campaigns?.name ?? '—'}</span>
                        </div>
                      </div>
                    </td>
                    <td className="text-right num font-semibold">{money(p.amount, p.currency)}</td>
                    <td className="text-secondary">{METHOD_LABELS[p.method]}</td>
                    <td className="text-secondary">{p.collector_name || 'Inconnu'}</td>
                    <td>
                      <span className={`status-label ${st.className}`}>{st.label}</span>
                    </td>
                    <td className="mono text-muted" style={{ fontSize: 12 }}>
                      {new Date(p.occurred_at).toLocaleDateString('fr-CD')}
                    </td>
                    <td className="row-actions">
                      <button className="btn-sm" onClick={() => setDetailTarget(p)} title="Justificatifs et détails">
                        <Eye size={13} /> Détails
                      </button>
                      <button className="btn-sm" onClick={() => reprint(p)}>
                        <Printer size={13} /> PDF
                      </button>
                      {p.state === 'pending' && canValidate && (
                        <>
                          <button className="btn-sm primary" onClick={() => void handlePendingDecision(p, true)}>
                            <Check size={13} /> Valider
                          </button>
                          <button
                            className="btn-sm danger-btn"
                            onClick={() => {
                              setRejectTarget(p);
                              setRejectReason('');
                            }}
                          >
                            Refuser
                          </button>
                        </>
                      )}
                      {p.state === 'validated' && (
                        <button
                          className="btn-sm danger-btn"
                          onClick={() => {
                            setVoidTarget(p);
                            setVoidReason('');
                          }}
                        >
                          <Ban size={13} /> Annuler
                        </button>
                      )}
                      {p.state === 'void_requested' && canValidate && (
                        <>
                          <button className="btn-sm primary" onClick={() => void approveVoid(p, true)}>
                            Valider
                          </button>
                          <button className="btn-sm" onClick={() => void approveVoid(p, false)}>
                            Rejeter
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!filtered.length && (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    <EmptyState
                      icon={ReceiptText}
                      title="Aucun reçu trouvé"
                      description="Ajustez le filtre de statut ou effectuez une nouvelle recherche."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {detailTarget && (
        <Modal title={`Détails & justificatifs — ${detailTarget.receipt_no}`} onClose={() => setDetailTarget(null)} wide>
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="verify-meta" style={{ marginTop: 0, borderTop: 0, paddingTop: 0 }}>
              <div className="verify-row">
                <span>Membre</span>
                <strong>{detailTarget.pledges?.members?.full_name ?? '—'}</strong>
              </div>
              <div className="verify-row">
                <span>Campagne</span>
                <strong>{detailTarget.pledges?.campaigns?.name ?? '—'}</strong>
              </div>
              <div className="verify-row">
                <span>Montant versé</span>
                <strong className="mono">{money(detailTarget.amount, detailTarget.currency)}</strong>
              </div>
              <div className="verify-row">
                <span>Moyen / référence</span>
                <span>
                  {METHOD_LABELS[detailTarget.method]}
                  {detailTarget.transaction_ref ? ` · ${detailTarget.transaction_ref}` : ''}
                </span>
              </div>
              <div className="verify-row">
                <span>Percepteur</span>
                <strong>{detailTarget.collector_name || 'Inconnu'}</strong>
              </div>
              <div className="verify-row">
                <span>Date d&apos;encaissement</span>
                <span className="mono">{new Date(detailTarget.occurred_at).toLocaleString('fr-CD')}</span>
              </div>
              {detailTarget.note && (
                <div className="verify-row">
                  <span>Notes</span>
                  <span>{detailTarget.note}</span>
                </div>
              )}
              {detailTarget.void_reason && (
                <div className="verify-row">
                  <span>Motif d&apos;annulation / refus</span>
                  <span style={{ color: 'var(--danger)' }}>{detailTarget.void_reason}</span>
                </div>
              )}
              {typeof detailTarget.gps_lat === 'number' && typeof detailTarget.gps_lng === 'number' && (
                <div className="verify-row">
                  <span>Localisation GPS</span>
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${detailTarget.gps_lat}&mlon=${detailTarget.gps_lng}#map=16/${detailTarget.gps_lat}/${detailTarget.gps_lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  >
                    <MapPin size={13} /> {detailTarget.gps_lat}, {detailTarget.gps_lng}
                  </a>
                </div>
              )}
            </div>

            <div>
              <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>Justificatifs et signatures</h3>
              {mediaLoading ? (
                <p className="text-muted">Chargement des pièces jointes…</p>
              ) : (
                <div className="proof-grid">
                  <div className="proof-box">
                    <span className="proof-label">Preuve photo / capture</span>
                    {mediaUrls.proof ? (
                      <a href={mediaUrls.proof} target="_blank" rel="noopener noreferrer">
                        <img src={mediaUrls.proof} alt="Preuve de paiement" className="proof-img" />
                      </a>
                    ) : (
                      <span className="text-muted" style={{ fontSize: 12.5 }}>Aucune preuve photo</span>
                    )}
                  </div>
                  <div className="proof-box">
                    <span className="proof-label">Signature du membre</span>
                    {mediaUrls.memberSig ? (
                      <img src={mediaUrls.memberSig} alt="Signature du membre" className="proof-sig" />
                    ) : (
                      <span className="text-muted" style={{ fontSize: 12.5 }}>Non signée</span>
                    )}
                  </div>
                  <div className="proof-box">
                    <span className="proof-label">Validation du percepteur</span>
                    {mediaUrls.collectorSig ? (
                      <img src={mediaUrls.collectorSig} alt="Signature du percepteur" className="proof-sig" />
                    ) : (
                      <span className="text-muted" style={{ fontSize: 12.5 }}>Non signée</span>
                    )}
                  </div>
                </div>
              )}
            </div>

            <footer className="modal-actions">
              <button
                type="button"
                onClick={async () => {
                  const res = await shareReceiptNative(toReceiptData(detailTarget));
                  if (res === 'copied') setShareNotice('Détails du reçu copiés dans le presse-papier.');
                }}
              >
                <Share2 size={14} /> Partager
              </button>
              <a
                className="btn"
                href={buildWhatsAppUrl(
                  buildReceiptShareText(toReceiptData(detailTarget)),
                  detailTarget.pledges?.members?.whatsapp || detailTarget.pledges?.members?.phone,
                )}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={14} /> Envoyer par WhatsApp
              </a>
              <button type="button" className="primary" onClick={() => void reprint(detailTarget)}>
                <Printer size={14} /> Télécharger PDF
              </button>
            </footer>
          </div>
        </Modal>
      )}

      {rejectTarget && (
        <Modal title={`Refuser le paiement — ${rejectTarget.receipt_no}`} onClose={() => setRejectTarget(null)}>
          <p>
            Le paiement en attente de <strong className="mono">{money(rejectTarget.amount, rejectTarget.currency)}</strong> sera
            marqué comme refusé/annulé et ne sera pas comptabilisé dans la souscription.
          </p>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label className="span-2">
              Motif du refus (facultatif)
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Ex : référence introuvable, justificatif illisible…"
                autoFocus
              />
            </label>
          </div>
          <footer className="modal-actions">
            <button onClick={() => setRejectTarget(null)}>Annuler</button>
            <button
              className="danger-btn"
              onClick={() => void handlePendingDecision(rejectTarget, false, rejectReason)}
            >
              Confirmer le refus
            </button>
          </footer>
        </Modal>
      )}

      {voidTarget && (
        <Modal title={`Demander l'annulation — ${voidTarget.receipt_no}`} onClose={() => setVoidTarget(null)}>
          <p>
            Cette demande sera soumise au trésorier ou à l&apos;administrateur pour validation. Montant :{' '}
            <strong className="mono">{money(voidTarget.amount, voidTarget.currency)}</strong>.
          </p>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label className="span-2">
              Motif de la demande d&apos;annulation (obligatoire)
              <textarea
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Ex : erreur de saisie du montant, doublon…"
                autoFocus
              />
            </label>
          </div>
          <footer className="modal-actions">
            <button onClick={() => setVoidTarget(null)}>Annuler</button>
            <button className="danger-btn" onClick={submitVoidRequest} disabled={!voidReason.trim()}>
              Envoyer la demande
            </button>
          </footer>
        </Modal>
      )}
    </>
  );
}
