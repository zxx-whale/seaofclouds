import { useEffect } from 'react';
import { BalanceAlert } from '../components/balance/BalanceAlert';
import { MissedRunsPrompt } from '../components/automation/MissedRunsPrompt';
import { PermissionDialog } from '../components/demand/PermissionDialog';
import { ToastProvider } from '../components/ui';
import { I18nProvider } from '../i18n/I18nProvider';
import { onSettingsUpdated, type ResolvedLocale } from '../lib/ipc';
import { useAutomationStore } from '../stores/automationStore';
import { useDemandStore } from '../stores/demandStore';
import { useSettingsStore } from '../stores/settingsStore';
import { AppRouter } from './router';
import { LoadErrorScreen, LoadingScreen } from './StatusScreens';

function guessLocale(): ResolvedLocale {
  if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh')) {
    return 'zh-CN';
  }
  return 'en-US';
}

export function App() {
  const snapshot = useSettingsStore((s) => s.snapshot);
  const error = useSettingsStore((s) => s.error);
  const initialize = useSettingsStore((s) => s.initialize);
  const applySnapshot = useSettingsStore((s) => s.applySnapshot);

  useEffect(() => {
    void initialize();
    const unsubscribe = onSettingsUpdated(applySnapshot);
    return unsubscribe;
  }, [initialize, applySnapshot]);

  useEffect(() => {
    const stop = useDemandStore.getState().start();
    return stop;
  }, []);

  useEffect(() => {
    const stop = useAutomationStore.getState().start();
    return stop;
  }, []);

  const locale = snapshot?.resolvedLocale ?? guessLocale();

  return (
    <I18nProvider locale={locale}>
      <ToastProvider>
        {snapshot ? (
          <AppRouter />
        ) : error ? (
          <LoadErrorScreen onRetry={() => void initialize()} />
        ) : (
          <LoadingScreen />
        )}
        <PermissionDialog />
        <MissedRunsPrompt />
        <BalanceAlert />
      </ToastProvider>
    </I18nProvider>
  );
}
