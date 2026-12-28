import { useEffect, useMemo, useState } from 'react';
import { Download, HandCoins, ReceiptText, Sparkles, Target, UserCheck, Wallet } from 'lucide-react';
import { getMemberPortalSnapshot } from '../lib/db';
import { useAuth } from '../lib/auth';
import { formatCurrencyBuckets, money, sumByCurrency } from '../lib/money';
import { isOptionalPledge, pledgeRemaining, pledgeSurplus } from '../lib/surplus';
import { downloadMemberStatement, downloadReceipt } from '../lib/receipt';
import { StatusBadge } from '../components/StatusBadge';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { METHOD_LABELS, STATUS_LABELS, type Member, type Payment, type PaymentState, type Pledge } from '../lib/types';

const PAYMENT_STATE_LABELS: Record<PaymentState, { label: string; className: string }> = {
  pending: { label: 'En attente', className: 'status-orange' },
  validated: { label: 'Validé', className: 'status-green' },
  void_requested: { label: 'Annulation demandée', className: 'status-orange' },
  voided: { label: 'Annulé', className: 'status-red' },
};

export default function MemberPortal() {
  const { authReady, profile } = useAuth();
  const [churchName, setChurchName] = useState('Eglise');
  const [member, setMember] = useState<Member | null>(null);
  const [pledges, setPledges] = useState<Pledge[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authReady || !profile) return;
    if (!profile.member_id) {
      setLoading(false);
      return;
    }
    let active = true;
    const load = () => {
      setLoading(true);
      getMemberPortalSnapshot(profile.church_id, profile.member_id!)
        .then((snap) => {
          if (!active) return;
          setChurchName(snap.churchName);
          setMember(snap.member);
          setPledges(snap.pledges);
          setPayments(snap.payments);
        })
        .catch(() => {
          if (!active) return;
          setMember(null);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };
    load();
    window.addEventListener('ec:data-changed', load);
    return () => {
      active = false;
      window.removeEventListener('ec:data-changed', load);
    };
  }, [authReady, profile?.church_id, profile?.member_id]);

  const summary = useMemo(() => {
    const pledgedLabel = formatCurrencyBuckets(sumByCurrency(pledges, (p) => p.amount, (p) => p.currency));
    const paidLabel = formatCurrencyBuckets(sumByCurrency(pledges, (p) => p.paid_amount, (p) => p.currency));
    const balanceLabel = formatCurrencyBuckets(sumByCurrency(pledges, (p) => pledgeRemaining(p), (p) => p.currency));
    const surplusBuckets = sumByCurrency(pledges, (p) => pledgeSurplus(p), (p) => p.currency);
    const hasSurplus = Object.values(surplusBuckets).some((v) => v > 0);
    return {
      pledgedLabel,
      paidLabel,
      balanceLabel,
      surplusLabel: formatCurrencyBuckets(surplusBuckets),
      hasSurplus,
    };
  }, [pledges]);

  if (!profile?.member_id) {
    return (
      <section className="panel">
        <EmptyState
          icon={UserCheck}
          title="Compte non encore rattaché à une fiche membre"
          description="Votre accès membre est actif, mais l'administrateur n'a pas encore associé votre compte à votre fiche personnelle de l'église."
        />
      </section>
    );
  }

  if (loading) {
    return (
      <div style={{ display: 'grid', gap: 16 }}>
        <div className="skeleton-line" style={{ width: 240, height: 28 }} />
        <div className="skeleton-line" style={{ width: '100%', height: 140 }} />
      </div>
    );
  }

  if (!member) {
    return (
      <section className="panel">
        <EmptyState
          icon={UserCheck}
          title="Fiche membre introuvable"
          description="Impossible de charger votre fiche membre associée. Veuillez contacter le secrétariat de l'église."
        />
      </section>
    );
  }

  function handleDownloadStatement() {
    if (!member) return;
    downloadMemberStatement({
      churchName,
      memberName: member.full_name,
      memberNo: member.member_no,
      phone: member.phone || member.whatsapp,
      neighborhood: member.neighborhoods?.name,
      group: member.church_groups?.name,
      pledges: pledges.map((p) => ({
        campaignName: p.campaigns?.name || 'Campagne',
        amount: p.amount,
        paidAmount: p.paid_amount,
        balance: p.balance,
        currency: p.currency,
        statusLabel: STATUS_LABELS[p.status] || p.status,
      })),
      payments: payments.map((pay) => ({
        receiptNo: pay.receipt_no,
        occurredAt: pay.occurred_at,
        campaignName: pay.pledges?.campaigns?.name || '—',
        methodLabel: METHOD_LABELS[pay.method] || pay.method,
        collectorName: pay.collector_name || 'Agent église',
        amount: pay.amount,
        currency: pay.currency,
        stateLabel: PAYMENT_STATE_LABELS[pay.state]?.label || pay.state,
      })),
    });
  }

  return (
    <>
      <header>
        <div className="member-hero">
          <Avatar name={member.full_name} size="lg" />
          <div>
            <h1>Mon espace membre</h1>
            <div className="member-meta-line">
              <strong>{member.full_name}</strong>
              <span>·</span>
              <span className="mono">{member.member_no}</span>
              {member.neighborhoods?.name && (
                <>
                  <span>·</span>
                  <span>{member.neighborhoods.name}</span>
                </>
              )}
              {member.church_groups?.name && (
                <>
                  <span>·</span>
                  <span>{member.church_groups.name}</span>
                </>
              )}
            </div>
          </div>
        </div>
        <button type="button" className="primary" onClick={handleDownloadStatement}>
          <Download size={15} /> Télécharger mon relevé (PDF)
        </button>
      </header>

      <section className="cards">
        <div className="card">
          <div className="card-head">
            <p>Total souscrit</p>
            <span className="card-icon" aria-hidden="true"><Target size={15} /></span>
          </div>
          <strong>{summary.pledgedLabel}</strong>
        </div>
        <div className="card">
          <div className="card-head">
            <p>Total versé</p>
            <span className="card-icon" aria-hidden="true"><HandCoins size={15} /></span>
          </div>
          <strong>{summary.paidLabel}</strong>
        </div>
        <div className="card">
          <div className="card-head">
            <p>Solde restant</p>
            <span className="card-icon" aria-hidden="true"><Wallet size={15} /></span>
          </div>
          <strong>{summary.balanceLabel}</strong>
        </div>
        <div className="card">
          <div className="card-head">
            <p>Surplus versé</p>
            <span className="card-icon" aria-hidden="true"><Sparkles size={15} /></span>
          </div>
          <strong style={{ color: summary.hasSurplus ? 'var(--ok)' : undefined }}>
            {summary.hasSurplus ? `+${summary.surplusLabel}` : summary.surplusLabel}
          </strong>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Mes engagements ({pledges.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Campagne</th>
                <th>Progression</th>
                <th className="text-right">Souscrit</th>
                <th className="text-right">Versé</th>
                <th className="text-right">Solde dû</th>
                <th className="text-right">Surplus</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {pledges.map((p) => {
                const optional = isOptionalPledge(p);
                const pct = optional ? (p.paid_amount > 0 ? 100 : 0) : Math.min(100, Math.round((p.paid_amount / p.amount) * 100));
                const surplus = pledgeSurplus(p);
                return (
                  <tr key={p.id}>
                    <td><strong>{p.campaigns?.name || 'Campagne'}</strong></td>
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
                    <td className="text-right num font-semibold">{optional ? '—' : money(p.balance, p.currency)}</td>
                    <td className="text-right num" style={{ color: surplus > 0 ? 'var(--ok)' : 'var(--text-muted)', fontWeight: surplus > 0 ? 600 : undefined }}>
                      {surplus > 0 ? `+${money(surplus, p.currency)}` : '—'}
                    </td>
                    <td>
                      <StatusBadge status={p.status} surplus={surplus} optional={optional} />
                    </td>
                  </tr>
                );
              })}
              {!pledges.length && (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    <EmptyState
                      icon={Target}
                      title="Aucune souscription enregistrée"
                      description="Vos souscriptions aux campagnes de l'église s'afficheront ici."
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
          <h2>Historique de mes paiements ({payments.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Reçu</th>
                <th>Campagne</th>
                <th className="text-right">Montant</th>
                <th>Moyen</th>
                <th>Statut</th>
                <th>Date</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => {
                const st = PAYMENT_STATE_LABELS[p.state];
                return (
                  <tr key={p.id}>
                    <td className="mono">{p.receipt_no}</td>
                    <td>{p.pledges?.campaigns?.name ?? '—'}</td>
                    <td className="text-right num font-semibold">{money(p.amount, p.currency)}</td>
                    <td className="text-secondary">{METHOD_LABELS[p.method]}</td>
                    <td>
                      <span className={`status-label ${st.className}`}>{st.label}</span>
                    </td>
                    <td className="mono text-muted" style={{ fontSize: 12 }}>
                      {new Date(p.occurred_at).toLocaleDateString('fr-CD')}
                    </td>
                    <td className="row-actions">
                      <button
                        type="button"
                        className="btn-sm"
                        onClick={() =>
                          downloadReceipt({
                            receiptNo: p.receipt_no,
                            churchName,
                            memberName: member.full_name,
                            campaignName: p.pledges?.campaigns?.name ?? 'Campagne',
                            amount: p.amount,
                            currency: p.currency,
                            pledgeAmount: p.pledges?.amount,
                            totalPaid: p.pledges?.paid_amount ?? p.amount,
                            balance: p.pledges?.balance ?? 0,
                            method: METHOD_LABELS[p.method],
                            occurredAt: p.occurred_at,
                            collectorName: p.collector_name || 'Agent église',
                            verificationToken: p.verification_token,
                          })
                        }
                      >
                        <Download size={14} /> PDF
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!payments.length && (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    <EmptyState
                      icon={ReceiptText}
                      title="Aucun paiement enregistré"
                      description="Vos reçus officiels et l'historique de vos versements apparaîtront ici."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
