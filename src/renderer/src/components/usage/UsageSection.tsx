import { useEffect, useMemo } from 'react';
import { LineChart as LineChartIcon, RefreshCw } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import type { Locale, MessageKey } from '../../../../shared/i18n';
import { formatNumber } from '../../../../shared/i18n/format';
import { ChartReveal } from '../../components/usage/ChartReveal';
import { Button, EmptyState, ErrorNotice, SegmentedControl } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import {
  chartColor,
  formatCompactTokens,
  formatShortDate,
} from '../../lib/billing';
import type { TFunction, UsageRangeDays } from '../../lib/ipc';
import { useBillingStore } from '../../stores/billingStore';

type RangeValue = '1' | '3' | '7' | '30';

const RANGE_OPTIONS: readonly { value: RangeValue; labelKey: MessageKey; days: UsageRangeDays }[] = [
  { value: '1', labelKey: 'usage.range.1', days: 1 },
  { value: '3', labelKey: 'usage.range.3', days: 3 },
  { value: '7', labelKey: 'usage.range.7', days: 7 },
  { value: '30', labelKey: 'usage.range.30', days: 30 },
];

function rangeToValue(days: UsageRangeDays): RangeValue {
  return String(days) as RangeValue;
}

function valueToRange(value: RangeValue): UsageRangeDays {
  return Number(value) as UsageRangeDays;
}

interface UsageTooltipContentProps extends TooltipContentProps {
  t: TFunction;
  locale: Locale;
}

function UsageTooltipContent({
  active,
  payload,
  label,
  t,
  locale,
}: UsageTooltipContentProps) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-title">
        {t('usage.chart.date')}: {String(label ?? '')}
      </p>
      <ul className="chart-tooltip-list">
        {payload.map((entry, index) => (
          <li
            key={`${String(entry.dataKey ?? entry.name ?? index)}`}
            className="chart-tooltip-row"
          >
            <span
              className="chart-swatch"
              style={{ backgroundColor: entry.color ?? chartColor(index) }}
              aria-hidden="true"
            />
            <span className="chart-tooltip-name">{String(entry.name ?? entry.dataKey ?? '')}</span>
            <span className="chart-tooltip-value">
              {formatNumber(locale, Number(entry.value ?? 0))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function UsageSection() {
  const { t, locale } = useT();
  const summary = useBillingStore((s) => s.summary);
  const summaryLoading = useBillingStore((s) => s.summaryLoading);
  const summaryError = useBillingStore((s) => s.summaryError);
  const days = useBillingStore((s) => s.days);
  const setDays = useBillingStore((s) => s.setDays);
  const loadSummary = useBillingStore((s) => s.loadSummary);

  useEffect(() => {
    void loadSummary(days);
  }, [days, loadSummary]);

  const series = summary?.series ?? [];

  const chartData = useMemo(() => {
    if (!summary) return [];
    return summary.dates.map((date) => {
      const row: Record<string, string | number> = { date };
      for (const item of summary.series) {
        const point = item.points.find((p) => p.date === date);
        row[item.model] = point ? point.total : 0;
      }
      return row;
    });
  }, [summary]);

  const tableRows = useMemo(() => {
    if (!summary) return [];
    return summary.dates.map((date) => {
      const cells = summary.series.map((item) => {
        const point = item.points.find((p) => p.date === date);
        return point ? point.total : 0;
      });
      const total = cells.reduce((acc, value) => acc + value, 0);
      return { date, cells, total };
    });
  }, [summary]);

  const showEmpty = Boolean(summary) && summary?.hasData === false;
  const showData = Boolean(summary) && summary?.hasData === true;
  const showInitialLoading = summaryLoading && !summary;
  // 只要存在未计价模型就提示，部分模型已配置单价时同样需要标注。
  const showUnpricedHint = showData && (summary?.unpricedModels.length ?? 0) > 0;

  return (
    <section className="section-card usage-page" aria-label={t('nav.usage')}>
      <div className="section-card-header">
        <h2 className="section-card-title">{t('nav.usage')}</h2>
        <div className="page-toolbar-actions">
          <SegmentedControl<RangeValue>
            label={t('usage.range.label')}
            value={rangeToValue(days)}
            options={RANGE_OPTIONS.map((option) => ({
              value: option.value,
              label: t(option.labelKey),
            }))}
            onChange={(value) => setDays(valueToRange(value))}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={summaryLoading}
            onClick={() => void loadSummary(days)}
          >
            <RefreshCw
              size={14}
              strokeWidth={1.5}
              className={summaryLoading ? 'is-spinning' : undefined}
              aria-hidden="true"
            />
            {t('common.refresh')}
          </Button>
        </div>
      </div>

      {summaryError ? <ErrorNotice error={summaryError} /> : null}

      {showInitialLoading ? (
        <p className="status-text page-status" role="status">
          {t('common.loading')}
        </p>
      ) : null}

      {!summaryError && showEmpty ? (
        <EmptyState icon={LineChartIcon} title={t('usage.empty')} />
      ) : null}

      {showData && summary ? (
        <div className="usage-content">
          <div className="usage-summary">
            <span className="usage-stat">{t('usage.total', { tokens: formatNumber(locale, summary.total) })}</span>
            {summary.cost !== null ? (
              <span className="usage-stat usage-stat--cost">
                {t('usage.cost', { cost: summary.cost.toFixed(2) })}
              </span>
            ) : null}
          </div>
          {showUnpricedHint ? (
            <p className="usage-unpriced-hint">
              {t('usage.unpricedHint', { models: summary.unpricedModels.join(', ') })}
            </p>
          ) : null}

          <div className="usage-chart-card">
            <ChartReveal label={t('usage.chart.label')} className="usage-chart">
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(value: string) => formatShortDate(String(value))}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
                    tickMargin={8}
                  />
                  <YAxis
                    allowDecimals={false}
                    tickFormatter={(value: number) => formatCompactTokens(Number(value))}
                    tickLine={false}
                    axisLine={false}
                    width={52}
                    tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
                  />
                  <Tooltip
                    isAnimationActive={false}
                    cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1 }}
                    content={(props) => (
                      <UsageTooltipContent {...props} t={t} locale={locale} />
                    )}
                  />
                  <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                  {series.map((item, index) => {
                    const color = chartColor(index);
                    return (
                      <Line
                        key={item.model}
                        type="monotone"
                        dataKey={item.model}
                        name={item.model}
                        stroke={color}
                        strokeWidth={2}
                        dot={false}
                        activeDot={{ r: 3, strokeWidth: 0 }}
                        isAnimationActive={false}
                      />
                    );
                  })}
                </LineChart>
              </ResponsiveContainer>
            </ChartReveal>
          </div>

          <details className="usage-table-details">
            <summary className="usage-table-toggle">{t('usage.table.toggle')}</summary>
            <div className="usage-table-wrap">
              <table className="usage-table">
                <thead>
                  <tr>
                    <th scope="col">{t('usage.chart.date')}</th>
                    {series.map((item) => (
                      <th key={item.model} scope="col">
                        {item.model}
                      </th>
                    ))}
                    <th scope="col">{t('usage.chart.tokens')}</th>
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((row) => (
                    <tr key={row.date}>
                      <th scope="row">{row.date}</th>
                      {row.cells.map((value, index) => (
                        <td key={series[index].model}>{formatNumber(locale, value)}</td>
                      ))}
                      <td className="usage-table-total">{formatNumber(locale, row.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      ) : null}
    </section>
  );
}
