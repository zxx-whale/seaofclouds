import { useEffect, useState } from 'react';
import { ChartLine, ChevronDown, RefreshCw, Wallet } from 'lucide-react';
import { formatDateTime } from '../../../../shared/i18n/format';
import { Button, EmptyState, ErrorNotice } from '../ui';
import { useT } from '../../i18n/I18nProvider';
import { formatBalance, isBalanceLow } from '../../lib/billing';
import { useBillingStore } from '../../stores/billingStore';
import { RelayUsageChart } from './RelayUsageChart';
import { useSettingsStore } from '../../stores/settingsStore';

export function BalanceSection() {
  const { t, locale } = useT();
  const balance = useBillingStore((s) => s.balance);
  const balanceLoading = useBillingStore((s) => s.balanceLoading);
  const balanceError = useBillingStore((s) => s.balanceError);
  const refreshBalance = useBillingStore((s) => s.refreshBalance);
  const relayUsage = useBillingStore((s) => s.relayUsage);
  const loadRelayUsage = useBillingStore((s) => s.loadRelayUsage);
  const threshold = useSettingsStore((s) => s.snapshot?.balance?.warnThreshold ?? 0);
  const currency = useSettingsStore((s) => s.snapshot?.balance?.currency ?? 'cny');
  const [expandedUsage, setExpandedUsage] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void refreshBalance();
  }, [refreshBalance]);

  const items = balance?.items ?? [];
  const showInitialLoading = balanceLoading && !balance;

  return (
    <section className="section-card balance-page" aria-label={t('nav.balance')}>
      <div className="section-card-header">
        <h2 className="section-card-title">{t('nav.balance')}</h2>
        <div className="page-toolbar-actions">
          <Button
            variant="secondary"
            size="sm"
            disabled={balanceLoading}
            onClick={() => void refreshBalance()}
          >
            <RefreshCw
              size={14}
              strokeWidth={1.5}
              className={balanceLoading ? 'is-spinning' : undefined}
              aria-hidden="true"
            />
            {balanceLoading ? t('balance.refreshing') : t('balance.refresh')}
          </Button>
        </div>
      </div>

      {balanceError ? <ErrorNotice error={balanceError} /> : null}

      {showInitialLoading ? (
        <p className="status-text page-status" role="status">
          {t('common.loading')}
        </p>
      ) : null}

      {!balanceError && balance && items.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title={t('balance.empty.title')}
          description={t('balance.empty.description')}
        />
      ) : null}

      {items.length > 0 ? (
        <ul className="balance-list">
          {items.map((item) => {
            const low = isBalanceLow(item, threshold);
            const used = item.used;
            const usageExpanded = expandedUsage[item.providerId] === true;
            const usage = relayUsage[item.providerId];
            const toggleUsage = () => {
              const next = !usageExpanded;
              setExpandedUsage((prev) => ({ ...prev, [item.providerId]: next }));
              if (next && !relayUsage[item.providerId]) {
                void loadRelayUsage(item.providerId);
              }
            };
            return (
              <li key={item.providerId} className="balance-item">
                <div className="balance-item-head">
                  <span className="balance-provider">{item.providerName}</span>
                  {item.status === 'ok' ? (
                    <span
                      className="balance-amount-wrap"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      <span
                        className={
                          low ? 'balance-amount balance-amount--low' : 'balance-amount'
                        }
                      >
                        {formatBalance(item.balance, currency)}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="btn--icon"
                        aria-label={
                          usageExpanded
                            ? t('balance.usage.collapse')
                            : t('balance.usage.expand')
                        }
                        title={
                          usageExpanded
                            ? t('balance.usage.collapse')
                            : t('balance.usage.expand')
                        }
                        aria-expanded={usageExpanded}
                        onClick={toggleUsage}
                      >
                        {usageExpanded ? (
                          <ChevronDown size={14} strokeWidth={1.5} aria-hidden="true" />
                        ) : (
                          <ChartLine size={14} strokeWidth={1.5} aria-hidden="true" />
                        )}
                      </Button>
                    </span>
                  ) : null}
                </div>
                {item.status === 'ok' && used !== undefined && used !== null ? (
                  <span className="balance-used">
                    {t('balance.used', { amount: formatBalance(used, currency) })}
                  </span>
                ) : null}
                {item.status === 'ok' && low ? (
                  <span className="balance-low">
                    {t('balance.low', { threshold: formatBalance(threshold, currency) })}
                  </span>
                ) : null}
                {item.status === 'unsupported' ? (
                  <span className="balance-unsupported">
                    {t('provider.balance.unsupported')}
                  </span>
                ) : null}
                {item.status === 'failed' ? (
                  <span className="balance-failed">
                    <span className="balance-failed-label">{t('balance.failed')}</span>
                    {item.error ? (
                      <span className="balance-failed-reason" title={item.error}>
                        {item.error}
                      </span>
                    ) : null}
                  </span>
                ) : null}
                {item.status === 'ok' && usageExpanded ? (
                  <RelayUsageChart
                    usage={usage}
                    onRetry={() => void loadRelayUsage(item.providerId, true)}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {balance ? (
        <p className="balance-updated-at">
          {t('balance.updatedAt', { time: formatDateTime(locale, balance.fetchedAt) })}
        </p>
      ) : null}
    </section>
  );
}
