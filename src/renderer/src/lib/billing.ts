import type { BalanceItemDto, BalanceQueryResult } from './ipc';

/** Fixed 8-colour palette; warm/cool alternation, readable on both light and dark surfaces. */
export const CHART_COLORS = [
  '#5e6ad2',
  '#f08c00',
  '#2f9e44',
  '#d6336c',
  '#1c7ed6',
  '#e5484d',
  '#0c8599',
  '#ae3ec9',
] as const;

export function chartColor(index: number): string {
  const size = CHART_COLORS.length;
  return CHART_COLORS[((index % size) + size) % size];
}

export function isBalanceLow(item: BalanceItemDto, threshold: number): boolean {
  return (
    item.status === 'ok' &&
    typeof item.balance === 'number' &&
    Number.isFinite(item.balance) &&
    threshold > 0 &&
    item.balance < threshold
  );
}

export function hasLowBalance(
  balance: BalanceQueryResult | readonly BalanceItemDto[] | null | undefined,
  threshold: number,
): boolean {
  if (!balance) return false;
  if (Array.isArray(balance)) {
    return (balance as readonly BalanceItemDto[]).some((item) => isBalanceLow(item, threshold));
  }
  return (balance as BalanceQueryResult).items.some((item) => isBalanceLow(item, threshold));
}

const CURRENCY_SYMBOL: Record<string, string> = {
  CNY: '¥',
  USD: '$',
  EUR: '€',
  JPY: '¥',
  GBP: '£',
  HKD: 'HK$',
};

/** Format an amount with two decimals in its native currency (no conversion). */
export function formatBalance(amount: number | undefined, currency?: string): string {
  const value = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  const fixed = value.toFixed(2);
  const code = (currency ?? '').trim().toUpperCase();
  if (!code) return fixed;
  const symbol = CURRENCY_SYMBOL[code];
  return symbol ? `${symbol} ${fixed}` : `${fixed} ${code}`;
}

function trimDecimal(value: number): string {
  return String(Math.round(value * 10) / 10);
}

export function formatCompactTokens(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${trimDecimal(value / 1_000_000)}M`;
  if (abs >= 1_000) return `${trimDecimal(value / 1_000)}k`;
  return String(Math.round(value));
}

export function formatShortDate(date: string): string {
  return date.length >= 10 ? date.slice(5, 10) : date;
}
