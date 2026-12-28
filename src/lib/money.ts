export const money = (v: number, currency = 'USD') =>
  new Intl.NumberFormat('fr-CD', { style: 'currency', currency, maximumFractionDigits: 2 }).format(v);

export type CurrencyBuckets = Record<string, number>;

export function sumByCurrency<T>(
  items: T[],
  getAmount: (item: T) => number,
  getCurrency: (item: T) => string | null | undefined,
): CurrencyBuckets {
  const buckets: CurrencyBuckets = {};
  for (const item of items) {
    const val = Number(getAmount(item) || 0);
    if (!Number.isFinite(val) || val === 0) continue;
    const cur = getCurrency(item) === 'CDF' ? 'CDF' : 'USD';
    buckets[cur] = (buckets[cur] ?? 0) + val;
  }
  return buckets;
}

export function splitCurrencyEntries(buckets: CurrencyBuckets): { currency: string; amount: number }[] {
  const order = ['USD', 'CDF'];
  return Object.entries(buckets)
    .filter(([, amount]) => Math.abs(amount) > 0.0001)
    .sort(([a], [b]) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    })
    .map(([currency, amount]) => ({ currency, amount }));
}

export function formatCurrencyBuckets(buckets: CurrencyBuckets, fallbackCurrency = 'USD'): string {
  const entries = splitCurrencyEntries(buckets);
  if (!entries.length) return money(0, fallbackCurrency);
  return entries.map((e) => money(e.amount, e.currency)).join(' · ');
}
