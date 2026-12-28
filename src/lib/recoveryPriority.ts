import type { Pledge } from './types';

export function paidRatio(p: Pick<Pledge, 'amount' | 'paid_amount'>): number {
  const amt = Number(p.amount || 0);
  const paid = Number(p.paid_amount || 0);
  if (amt <= 0) return paid > 0 ? 1 : 0;
  return Math.max(0, Math.min(1, paid / amt));
}

export function paidPercent(p: Pick<Pledge, 'amount' | 'paid_amount'>): number {
  return Math.round(paidRatio(p) * 100);
}

/**
 * 0 = Rien payé du tout (priorité maximale)
 * 1 = Paiement partiel (trié ensuite du plus petit % payé au plus élevé)
 * 2 = Soldé (aucun recouvrement requis)
 */
export function recoveryTier(p: Pick<Pledge, 'amount' | 'paid_amount' | 'balance' | 'status'>): 0 | 1 | 2 {
  const amt = Number(p.amount || 0);
  if (amt <= 0) return 2;
  const balance = Number(p.balance || 0);
  const paid = Number(p.paid_amount || 0);
  if (balance <= 0 || p.status === 'solde') return 2;
  if (paid <= 0) return 0;
  return 1;
}

export function recoveryPriorityMeta(p: Pick<Pledge, 'amount' | 'paid_amount' | 'balance' | 'status'>): {
  tier: 0 | 1 | 2;
  label: string;
  className: string;
  pct: number;
} {
  if (Number(p.amount || 0) <= 0) {
    const paid = Number(p.paid_amount || 0);
    return {
      tier: 2,
      label: paid > 0 ? 'Libre · payé' : 'Montant libre',
      className: paid > 0 ? 'status-green' : 'status-grey',
      pct: paid > 0 ? 100 : 0,
    };
  }
  const tier = recoveryTier(p);
  const pct = paidPercent(p);
  if (tier === 0) {
    return {
      tier,
      label: p.status === 'en_retard' ? 'P1 · Rien payé (retard)' : 'P1 · Rien payé',
      className: 'status-red',
      pct,
    };
  }
  if (tier === 1) {
    return {
      tier,
      label: p.status === 'en_retard' ? `P2 · Partiel ${pct}% (retard)` : `P2 · Partiel ${pct}%`,
      className: pct < 50 ? 'status-orange' : 'status-blue',
      pct,
    };
  }
  return {
    tier,
    label: 'Soldé',
    className: 'status-green',
    pct: 100,
  };
}

/**
 * Comparateur automatique de recouvrement :
 * 1. Ceux qui n'ont encore rien payé (0 %) passent toujours en premier.
 * 2. Puis les paiements partiels, du plus faible pourcentage payé au plus avancé.
 * 3. À niveau égal, les dossiers en retard puis les soldes restants les plus élevés passent devant.
 * 4. Les dossiers soldés passent toujours en dernier.
 */
export function compareRecoveryPriority(a: Pledge, b: Pledge): number {
  const tierDiff = recoveryTier(a) - recoveryTier(b);
  if (tierDiff !== 0) return tierDiff;

  const tier = recoveryTier(a);
  if (tier === 1) {
    const ratioDiff = paidRatio(a) - paidRatio(b);
    if (Math.abs(ratioDiff) > 0.0001) return ratioDiff;
  }

  const overdueDiff = (a.status === 'en_retard' ? 0 : 1) - (b.status === 'en_retard' ? 0 : 1);
  if (overdueDiff !== 0) return overdueDiff;

  const balanceDiff = Number(b.balance || 0) - Number(a.balance || 0);
  if (Math.abs(balanceDiff) > 0.0001) return balanceDiff;

  const nameA = a.members?.full_name ?? '';
  const nameB = b.members?.full_name ?? '';
  return nameA.localeCompare(nameB, 'fr');
}
