import { useEffect, useRef } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { formatBalance } from '../../lib/billing';
import { useToast } from '../ui';
import { isBalanceLow, useBillingStore } from '../../stores/billingStore';
import { useSettingsStore } from '../../stores/settingsStore';

// Module-scoped so the toast fires at most once per application launch,
// regardless of re-renders or route changes.
let alertShown = false;

export function BalanceAlert() {
  const { t } = useT();
  const { toast } = useToast();
  const snapshot = useSettingsStore((s) => s.snapshot);
  const balance = useBillingStore((s) => s.balance);
  const refreshBalance = useBillingStore((s) => s.refreshBalance);
  const startedRef = useRef(false);

  const threshold = snapshot?.balance?.warnThreshold ?? 0;
  const currency = snapshot?.balance?.currency ?? 'cny';

  useEffect(() => {
    if (!snapshot || startedRef.current) return;
    startedRef.current = true;
    void refreshBalance();
  }, [snapshot, refreshBalance]);

  useEffect(() => {
    if (!snapshot || alertShown || !balance) return;
    const lowItem = balance.items.find((item) => isBalanceLow(item, threshold));
    if (!lowItem) return;
    alertShown = true;
    toast({
      title: t('balance.alert.title'),
      description: t('balance.alert.body', {
        name: lowItem.providerName,
        balance: formatBalance(lowItem.balance, currency),
        threshold: formatBalance(threshold, currency),
      }),
      variant: 'error',
    });
  }, [snapshot, balance, threshold, currency, t, toast]);

  return null;
}
