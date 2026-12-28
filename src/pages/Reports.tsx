import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { listPayments, listPledges } from '../lib/db';
import { formatCurrencyBuckets, sumByCurrency } from '../lib/money';
import { pledgeRemaining, pledgeSurplus } from '../lib/surplus';
import { useAuth } from '../lib/auth';
import type { Pledge } from '../lib/types';

function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [headers.join(','), ...rows.map((r) => headers.map((h) => escape(r[h])).join(','))].join('\n');
}

function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  const csv = toCsv(rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const REPORTS: {
  key: string;
  label: string;
  description: string;
  run: (churchId: string) => Promise<Record<string, unknown>[]>;
}[] = [
  {
    key: 'fully_paid',
    label: 'Membres ayant totalement payé',
    description: 'Liste des souscriptions soldées avec montants souscrits, versés et surplus éventuel.',
    run: async (churchId) => {
      const data = await listPledges(churchId, { limitCount: 1000 });
      return data
        .filter((r) => r.status === 'solde')
        .map((r) => ({
          membre: r.members?.full_name,
          telephone: r.members?.phone,
          campagne: r.campaigns?.name,
          souscrit: r.amount,
          paye: r.paid_amount,
          surplus: pledgeSurplus(r),
          devise: r.currency,
        }));
    },
  },
  {
    key: 'overpaid',
    label: 'Soldés avec surplus',
    description: 'Membres ayant payé au-delà de leur souscription initiale, avec le montant du surplus.',
    run: async (churchId) => {
      const data = await listPledges(churchId, { limitCount: 1000 });
      return data
        .filter((r) => pledgeSurplus(r) > 0)
        .sort((a, b) => pledgeSurplus(b) - pledgeSurplus(a))
        .map((r) => ({
          membre: r.members?.full_name,
          telephone: r.members?.phone,
          quartier: r.members?.neighborhoods?.name ?? '',
          campagne: r.campaigns?.name,
          souscrit: r.amount,
          paye: r.paid_amount,
          surplus: pledgeSurplus(r),
          devise: r.currency,
        }));
    },
  },
  {
    key: 'unpaid',
    label: "Membres n'ayant rien payé",
    description: 'Engagements actifs sans aucun versement enregistré à ce jour.',
    run: async (churchId) => {
      const data = await listPledges(churchId, { limitCount: 1000 });
      return data
        .filter((r) => r.status === 'non_commence')
        .map((r) => ({
          membre: r.members?.full_name,
          telephone: r.members?.phone,
          campagne: r.campaigns?.name,
          souscrit: r.amount,
          solde: r.balance,
          devise: r.currency,
        }));
    },
  },
  {
    key: 'overdue',
    label: 'Membres en retard',
    description: "Dossiers dont la date d'échéance est dépassée avec solde restant.",
    run: async (churchId) => {
      const data = await listPledges(churchId, { limitCount: 1000 });
      return data
        .filter((r) => r.status === 'en_retard')
        .map((r) => ({
          membre: r.members?.full_name,
          telephone: r.members?.phone,
          campagne: r.campaigns?.name,
          solde: r.balance,
          devise: r.currency,
          echeance: r.due_on,
        }));
    },
  },
  {
    key: 'by_neighborhood',
    label: 'Rapport par quartier',
    description: 'Cumul souscrit, encaissé, surplus et restant à recouvrer par secteur et par devise.',
    run: async (churchId) => {
      const data = await listPledges(churchId, { limitCount: 1000 });
      const grouped: Record<string, { quartier: string; devise: string; souscrit: number; paye: number; surplus: number; solde: number }> = {};
      for (const r of data) {
        const name = r.members?.neighborhoods?.name || 'Sans quartier';
        const cur = r.currency === 'CDF' ? 'CDF' : 'USD';
        const key = `${name}::${cur}`;
        grouped[key] ??= { quartier: name, devise: cur, souscrit: 0, paye: 0, surplus: 0, solde: 0 };
        grouped[key].souscrit += Number(r.amount);
        grouped[key].paye += Number(r.paid_amount);
        grouped[key].surplus += pledgeSurplus(r);
        grouped[key].solde += pledgeRemaining(r);
      }
      return Object.values(grouped);
    },
  },
  {
    key: 'by_group',
    label: 'Rapport par bloc / groupe',
    description: 'Cumul souscrit, encaissé, surplus et restant par cellule, chorale ou bloc.',
    run: async (churchId) => {
      const data = await listPledges(churchId, { limitCount: 1000 });
      const grouped: Record<string, { groupe: string; devise: string; souscrit: number; paye: number; surplus: number; solde: number }> = {};
      for (const r of data) {
        const name = r.members?.church_groups?.name || 'Sans groupe';
        const cur = r.currency === 'CDF' ? 'CDF' : 'USD';
        const key = `${name}::${cur}`;
        grouped[key] ??= { groupe: name, devise: cur, souscrit: 0, paye: 0, surplus: 0, solde: 0 };
        grouped[key].souscrit += Number(r.amount);
        grouped[key].paye += Number(r.paid_amount);
        grouped[key].surplus += pledgeSurplus(r);
        grouped[key].solde += pledgeRemaining(r);
      }
      return Object.values(grouped);
    },
  },
  {
    key: 'by_collector',
    label: 'Rapport par percepteur',
    description: 'Nombre et total des paiements validés enregistrés par agent et par devise.',
    run: async (churchId) => {
      const data = await listPayments(churchId, { state: 'validated', limitCount: 500 });
      const grouped: Record<string, { percepteur: string; devise: string; nombre: number; total: number }> = {};
      for (const r of data) {
        const name = r.collector_name || 'Inconnu';
        const cur = r.currency === 'CDF' ? 'CDF' : 'USD';
        const key = `${name}::${cur}`;
        grouped[key] ??= { percepteur: name, devise: cur, nombre: 0, total: 0 };
        grouped[key].nombre += 1;
        grouped[key].total += Number(r.amount);
      }
      return Object.values(grouped);
    },
  },
  {
    key: 'mobile_money',
    label: 'Paiements Mobile Money',
    description: 'Détail des transactions M-Pesa, Airtel Money et Orange Money avec références.',
    run: async (churchId) => {
      const data = await listPayments(churchId, { state: 'validated', limitCount: 500 });
      return data
        .filter((r) => ['mpesa', 'airtel_money', 'orange_money'].includes(r.method))
        .map((r) => ({
          recu: r.receipt_no,
          membre: r.pledges?.members?.full_name,
          montant: r.amount,
          devise: r.currency,
          moyen: r.method,
          reference: r.transaction_ref,
          date: r.occurred_at,
        }));
    },
  },
  {
    key: 'void_requests',
    label: 'Annulations et corrections',
    description: 'Historique des reçus annulés ou en attente de validation administrative.',
    run: async (churchId) => {
      const data = await listPayments(churchId, { limitCount: 500 });
      return data
        .filter((r) => ['void_requested', 'voided'].includes(r.state))
        .map((r) => ({
          receipt_no: r.receipt_no,
          amount: r.amount,
          currency: r.currency,
          state: r.state,
          void_reason: r.void_reason ?? '',
          voided_at: r.voided_at ?? '',
        }));
    },
  },
];

interface BreakdownRow {
  name: string;
  count: number;
  pledgedLabel: string;
  paidLabel: string;
  surplusLabel: string;
  remainingLabel: string;
  rate: number;
}

function buildBreakdown(pledges: Pledge[], getName: (p: Pledge) => string): BreakdownRow[] {
  const map = new Map<string, Pledge[]>();
  for (const p of pledges) {
    const key = getName(p);
    const list = map.get(key) ?? [];
    list.push(p);
    map.set(key, list);
  }
  return Array.from(map.entries())
    .map(([name, items]) => {
      const pledged = items.reduce((s, p) => s + Number(p.amount || 0), 0);
      const paid = items.reduce((s, p) => s + Number(p.paid_amount || 0), 0);
      const rate = pledged > 0 ? Math.min(100, Math.round((paid / pledged) * 100)) : paid > 0 ? 100 : 0;
      return {
        name,
        count: items.length,
        pledgedLabel: formatCurrencyBuckets(sumByCurrency(items, (p) => p.amount, (p) => p.currency)),
        paidLabel: formatCurrencyBuckets(sumByCurrency(items, (p) => p.paid_amount, (p) => p.currency)),
        surplusLabel: formatCurrencyBuckets(sumByCurrency(items, (p) => pledgeSurplus(p), (p) => p.currency)),
        remainingLabel: formatCurrencyBuckets(sumByCurrency(items, (p) => pledgeRemaining(p), (p) => p.currency)),
        rate,
      };
    })
    .sort((a, b) => b.rate - a.rate || b.count - a.count);
}

export default function Reports() {
  const { authReady, profile } = useAuth();
  const [pledges, setPledges] = useState<Pledge[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady || !profile) return;
    listPledges(profile.church_id, { limitCount: 1000 })
      .then(setPledges)
      .catch(() => setPledges([]));
  }, [authReady, profile?.church_id]);

  const byNeighborhood = useMemo(
    () => buildBreakdown(pledges, (p) => p.members?.neighborhoods?.name || 'Sans quartier'),
    [pledges],
  );
  const byGroup = useMemo(
    () => buildBreakdown(pledges, (p) => p.members?.church_groups?.name || 'Sans groupe'),
    [pledges],
  );

  async function run(key: string) {
    if (!profile) return;
    const report = REPORTS.find((r) => r.key === key);
    if (!report) return;
    setBusy(key);
    setNotice(null);
    try {
      const rows = await report.run(profile.church_id);
      if (!rows.length) {
        setNotice('Aucune donnée pour ce rapport.');
        return;
      }
      downloadCsv(`${key}-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <header>
        <div>
          <h1>Rapports</h1>
          <p>Analysez les performances par quartier et bloc/groupe et exportez vos états au format CSV.</p>
        </div>
      </header>

      <div className="two-col" style={{ marginBottom: 18 }}>
        <section className="panel" style={{ marginBottom: 0 }}>
          <div className="panel-head">
            <div className="panel-head-title">
              <h2>Performance par quartier</h2>
              <p className="panel-head-sub">{byNeighborhood.length} secteur(s)</p>
            </div>
          </div>
          {!byNeighborhood.length ? (
            <p className="text-muted">Aucune souscription enregistrée.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Quartier</th>
                    <th className="text-right">Souscrit</th>
                    <th className="text-right">Encaissé</th>
                    <th className="text-right">Reste</th>
                    <th>Taux</th>
                  </tr>
                </thead>
                <tbody>
                  {byNeighborhood.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <strong>{row.name}</strong>
                        <div className="text-muted" style={{ fontSize: 11.5 }}>{row.count} dossier(s)</div>
                      </td>
                      <td className="text-right num">{row.pledgedLabel}</td>
                      <td className="text-right num font-semibold">{row.paidLabel}</td>
                      <td className="text-right num">{row.remainingLabel}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <div className="progress-track progress-track-sm">
                            <div className={`progress-fill${row.rate >= 100 ? ' progress-fill-ok' : ''}`} style={{ width: `${row.rate}%` }} />
                          </div>
                          <span className="mono text-muted" style={{ fontSize: 11.5 }}>{row.rate}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="panel" style={{ marginBottom: 0 }}>
          <div className="panel-head">
            <div className="panel-head-title">
              <h2>Performance par bloc / groupe</h2>
              <p className="panel-head-sub">{byGroup.length} bloc(s) / groupe(s)</p>
            </div>
          </div>
          {!byGroup.length ? (
            <p className="text-muted">Aucune souscription enregistrée.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Bloc / Groupe</th>
                    <th className="text-right">Souscrit</th>
                    <th className="text-right">Encaissé</th>
                    <th className="text-right">Reste</th>
                    <th>Taux</th>
                  </tr>
                </thead>
                <tbody>
                  {byGroup.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <strong>{row.name}</strong>
                        <div className="text-muted" style={{ fontSize: 11.5 }}>{row.count} dossier(s)</div>
                      </td>
                      <td className="text-right num">{row.pledgedLabel}</td>
                      <td className="text-right num font-semibold">{row.paidLabel}</td>
                      <td className="text-right num">{row.remainingLabel}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <div className="progress-track progress-track-sm">
                            <div className={`progress-fill${row.rate >= 100 ? ' progress-fill-ok' : ''}`} style={{ width: `${row.rate}%` }} />
                          </div>
                          <span className="mono text-muted" style={{ fontSize: 11.5 }}>{row.rate}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {notice && <p className="form-info">{notice}</p>}
      <div className="report-grid">
        {REPORTS.map((r) => (
          <button key={r.key} type="button" className="report-card" onClick={() => run(r.key)} disabled={busy === r.key}>
            <span className="report-card-meta">
              <span className="report-card-title">{busy === r.key ? 'Préparation du fichier…' : r.label}</span>
              <span className="report-card-desc">{r.description}</span>
            </span>
            <span className="report-card-icon" aria-hidden="true">
              <Download size={16} />
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
