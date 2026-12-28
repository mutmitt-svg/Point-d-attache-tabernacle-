import { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Download, HandCoins, MessageCircle, ReceiptText, Sparkles, Target, TrendingUp, Wallet } from 'lucide-react';
import { getChurchName, getMemberById, listPayments, listPledges } from '../lib/db';
import { useAuth } from '../lib/auth';
import { formatCurrencyBuckets, money, sumByCurrency } from '../lib/money';
import { isOptionalPledge, pledgeRemaining, pledgeSurplus } from '../lib/surplus';
import { buildWhatsAppUrl, downloadMemberStatement } from '../lib/receipt';
import { StatusBadge } from '../components/StatusBadge';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { METHOD_LABELS, STATUS_LABELS, type Member, type Pledge, type Payment, type PaymentState } from '../lib/types';

const PAYMENT_STATE_LABELS: Record<PaymentState, { label: string; className: string }> = {
  pending: { label: 'En attente', className: 'status-orange' },
  validated: { label: 'Validé', className: 'status-green' },
  void_requested: { label: 'Annulation demandée', className: 'status-orange' },
  voided: { label: 'Annulé', className: 'status-red' },
};

export default function MemberDetail() {
  const { id } = useParams<{ id: string }>();
  const { authReady, profile } = useAuth();
  const [member, setMember] = useState<Member | null>(null);
  const [pledges, setPledges] = useState<Pledge[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [churchName, setChurchName] = useState('Eglise');

  useEffect(() => {
    if (!authReady || !profile || !id) return;
    getChurchName(profile.church_id).then(setChurchName);
    getMemberById(profile.church_id, id).then(setMember);
    listPledges(profile.church_id, { memberId: id, includeCanceled: true }).then(setPledges);
    listPayments(profile.church_id, { memberId: id }).then(setPayments);
  }, [authReady, profile?.church_id, id]);

  const summary = useMemo(() => {
    const active = pledges.filter((p) => p.status !== 'annule');
    const pledgedBuckets = sumByCurrency(active, (p) => p.amount, (p) => p.currency);
    const paidBuckets = sumByCurrency(active, (p) => p.paid_amount, (p) => p.currency);
    const balanceBuckets = sumByCurrency(active, (p) => pledgeRemaining(p), (p) => p.currency);
    const surplusBuckets = sumByCurrency(active, (p) => pledgeSurplus(p), (p) => p.currency);
    const hasSurplus = Object.values(surplusBuckets).some((v) => v > 0);
    const totalPledgedAll = active.reduce((s, p) => s + Number(p.amount), 0);
    const totalPaidAll = active.reduce((s, p) => s + Number(p.paid_amount), 0);
    const rate = totalPledgedAll > 0 ? Math.min(100, Math.round((totalPaidAll / totalPledgedAll) * 100)) : 0;
    return {
      pledgedLabel: formatCurrencyBuckets(pledgedBuckets),
      paidLabel: formatCurrencyBuckets(paidBuckets),
      balanceLabel: formatCurrencyBuckets(balanceBuckets),
      surplusLabel: formatCurrencyBuckets(surplusBuckets),
      hasSurplus,
      rate,
    };
  }, [pledges]);

  if (!member) {
    return (
      <div style={{ display: 'grid', gap: 16 }}>
        <div className="skeleton-line" style={{ width: 220, height: 28 }} />
        <div className="skeleton-line" style={{ width: '100%', height: 120 }} />
      </div>
    );
  }

  const whatsappContact = member.whatsapp || member.phone;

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
        collectorName: pay.collector_name || 'Inconnu',
        amount: pay.amount,
        currency: pay.currency,
        stateLabel: PAYMENT_STATE_LABELS[pay.state]?.label || pay.state,
      })),
    });
  }

  return (
    <>
      <Link to="/members" className="back-link">
        <ArrowLeft size={15} /> Retour aux membres
      </Link>

      <header>
        <div className="member-hero">
          <Avatar name={member.full_name} size="lg" />
          <div>
            <h1>{member.full_name}</h1>
            <div className="member-meta-line">
              <span className="mono">{member.member_no}</span>
              <span>·</span>
              <span>{member.phone || 'Sans téléphone'}</span>
              {member.whatsapp && (
                <>
                  <span>·</span>
                  <span>WhatsApp : {member.whatsapp}</span>
                </>
              )}
              <span>·</span>
              <span>{member.neighborhoods?.name || 'Sans quartier'}</span>
              {member.church_groups?.name && (
                <>
                  <span>·</span>
                  <span>{member.church_groups.name}</span>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="row-actions">
          {whatsappContact && (
            <a
              className="btn"
              href={buildWhatsAppUrl(`Bonjour ${member.full_name}, voici votre suivi sur ${churchName}.`, whatsappContact)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle size={15} /> WhatsApp
            </a>
          )}
          <button type="button" className="primary" onClick={handleDownloadStatement}>
            <Download size={15} /> Relevé PDF
          </button>
        </div>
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
            <p>Total payé</p>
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
        <div className="card card-accent">
          <div className="card-head">
            <p>Avancement global</p>
            <span className="card-icon" aria-hidden="true"><TrendingUp size={15} /></span>
          </div>
          <strong>{summary.rate} %</strong>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${summary.rate}%` }} />
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Souscriptions ({pledges.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Campagne</th>
                <th>Progression</th>
                <th className="text-right">Souscrit</th>
                <th className="text-right">Payé</th>
                <th className="text-right">Solde</th>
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
                    <td><strong>{p.campaigns?.name}</strong></td>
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
                      title="Aucune souscription"
                      description="Ce membre n'a pas encore d'engagement enregistré sur une campagne."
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
          <h2>Historique des encaissements ({payments.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Reçu</th>
                <th>Campagne</th>
                <th className="text-right">Montant</th>
                <th>Moyen</th>
                <th>Percepteur</th>
                <th>Statut</th>
                <th>Date</th>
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
                    <td className="text-secondary">{p.collector_name || 'Inconnu'}</td>
                    <td>
                      <span className={`status-label ${st.className}`}>{st.label}</span>
                    </td>
                    <td className="mono text-muted" style={{ fontSize: 12 }}>
                      {new Date(p.occurred_at).toLocaleDateString('fr-CD')}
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
                      description="Les versements effectués par ce membre apparaîtront ici avec leur numéro de reçu."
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
