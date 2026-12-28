import { money } from './money';
import type { Pledge } from './types';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Une souscription avec montant = 0 représente une contribution à montant libre / facultatif
 * (sans obligation fixe imposée au membre).
 */
export function isOptionalPledge(p: Pick<Pledge, 'amount'>): boolean {
  return Number(p.amount || 0) <= 0;
}

/**
 * Montant versé au-delà d'une souscription fixe initiale.
 * Une souscription à montant libre (amount = 0) ne génère jamais de surplus.
 */
export function pledgeSurplus(p: Pick<Pledge, 'amount' | 'paid_amount' | 'status'>): number {
  if (p.status === 'annule' || isOptionalPledge(p)) return 0;
  return Math.max(0, round2(Number(p.paid_amount || 0) - Number(p.amount || 0)));
}

export function pledgeRemaining(p: Pick<Pledge, 'amount' | 'paid_amount' | 'status'>): number {
  if (p.status === 'annule' || isOptionalPledge(p)) return 0;
  return Math.max(0, round2(Number(p.amount || 0) - Number(p.paid_amount || 0)));
}

export function hasSurplus(p: Pick<Pledge, 'amount' | 'paid_amount' | 'status'>): boolean {
  return pledgeSurplus(p) > 0;
}

/** Totalise le surplus par devise pour éviter d'additionner USD et CDF. */
export function sumSurplusByCurrency(pledges: Pick<Pledge, 'amount' | 'paid_amount' | 'status' | 'currency'>[]): Array<{ currency: string; total: number }> {
  const map = new Map<string, number>();
  for (const p of pledges) {
    const s = pledgeSurplus(p);
    if (s <= 0) continue;
    const cur = p.currency || 'USD';
    map.set(cur, round2((map.get(cur) ?? 0) + s));
  }
  return Array.from(map.entries()).map(([currency, total]) => ({ currency, total }));
}

export function formatSurplusTotals(
  pledges: Pick<Pledge, 'amount' | 'paid_amount' | 'status' | 'currency'>[],
  fallbackCurrency = 'USD',
): string {
  const totals = sumSurplusByCurrency(pledges);
  if (!totals.length) return money(0, fallbackCurrency);
  return totals.map((t) => money(t.total, t.currency)).join(' · ');
}
