import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import type { BalanceCurrency } from '../../../../shared/types';
import { useT } from '../../i18n/I18nProvider';
import { CHART_COLORS, formatBalance, formatShortDate } from '../../lib/billing';
import { useSettingsStore } from '../../stores/settingsStore';
import type { RelayUsageEntry } from '../../stores/billingStore';
import { Button } from '../ui';

export interface RelayUsageChartProps {
  usage?: RelayUsageEntry;
  onRetry?: () => void;
}

interface RelayTooltipProps extends TooltipContentProps {
  currency: BalanceCurrency;
}

function RelayTooltip({ active, payload, label, currency }: RelayTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const value = Number(payload[0]?.value ?? 0);
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-title">{formatShortDate(String(label ?? ''))}</p>
      <ul className="chart-tooltip-list">
        <li className="chart-tooltip-row">
          <span
            className="chart-swatch"
            style={{ backgroundColor: CHART_COLORS[0] }}
            aria-hidden="true"
          />
          <span className="chart-tooltip-value">{formatBalance(value, currency)}</span>
        </li>
      </ul>
    </div>
  );
}

export function RelayUsageChart({ usage, onRetry }: RelayUsageChartProps) {
  const { t } = useT();
  const currency = useSettingsStore((s) => s.snapshot?.balance?.currency ?? 'cny');
  const data = usage?.data;
  const isLoading = !usage || usage.loading;
  const isFailed = !isLoading && (usage.error === true || data?.status === 'failed');
  const isUnsupported = !isLoading && !isFailed && data?.status === 'unsupported';
  const days = !isLoading && !isFailed && !isUnsupported ? data?.days ?? [] : [];
  const hasData = days.some((day) => day.used > 0);

  let content: ReactNode;
  if (isLoading) {
    content = (
      <p className="status-text" role="status">
        {t('balance.usage.loading')}
      </p>
    );
  } else if (isFailed) {
    content = (
      <div className="relay-usage-failed">
        <p className="field-hint">{t('balance.usage.failed')}</p>
        {onRetry ? (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            <RefreshCw size={12} strokeWidth={1.5} aria-hidden="true" />
            {t('balance.usage.retry')}
          </Button>
        ) : null}
      </div>
    );
  } else if (isUnsupported) {
    content = <p className="field-hint">{t('balance.usage.unsupported')}</p>;
  } else if (days.length === 0) {
    content = <p className="field-hint">{t('common.empty')}</p>;
  } else {
    content = (
      <>
        <div className="relay-usage-chart-wrap">
          <ResponsiveContainer width="100%" height={140}>
            <LineChart data={days} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={(value: string) => formatShortDate(String(value))}
                tickLine={false}
                axisLine={false}
                tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                tickMargin={6}
              />
              <YAxis
                width={62}
                tickFormatter={(value: number) => formatBalance(Number(value), currency)}
                tickLine={false}
                axisLine={false}
                tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              />
              <Tooltip
                isAnimationActive={false}
                cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1 }}
                content={(props) => <RelayTooltip {...props} currency={currency} />}
              />
              <Line
                type="monotone"
                dataKey="used"
                stroke={CHART_COLORS[0]}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 3, strokeWidth: 0 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        {!hasData ? <p className="field-hint">{t('common.empty')}</p> : null}
      </>
    );
  }

  return (
    <div className="relay-usage-chart">
      <div className="relay-usage-chart-head">
        <span className="field-label">{t('balance.usage.title')}</span>
      </div>
      {content}
    </div>
  );
}
