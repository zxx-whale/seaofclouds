import type { BalanceItemDto, BalanceQueryResult } from './ipc';
import type { BalanceCurrency } from '../../../shared/types';

/** 图表取当前配色的语义变量，切换配色与深浅主题后自动更新。 */
export const CHART_COLORS = [
  'var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)',
  'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)',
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

/** 只切换显示符号，不进行汇率换算，异常金额回退为零。 */
export function formatBalance(amount: number | undefined, mode: BalanceCurrency = 'cny'): string {
  const value = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  return `${mode === 'usd' ? '$' : '￥'}${value.toFixed(2)}`;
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
