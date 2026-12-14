// Money is stored as integer tenge. No fractions (tiyn are not used).

export function formatKzt(amount: number, locale: 'ru' | 'kk' = 'ru'): string {
  if (!Number.isInteger(amount)) throw new Error('Money must be an integer number of tenge');
  const n = new Intl.NumberFormat(locale === 'kk' ? 'kk-KZ' : 'ru-RU').format(amount);
  return `${n} ₸`;
}

export function pricePerVisit(priceKzt: number, visits: number | null): number | null {
  if (visits === null || visits <= 0) return null;
  return Math.round(priceKzt / visits);
}
