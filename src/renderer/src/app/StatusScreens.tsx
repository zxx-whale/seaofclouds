import { AlertCircle } from 'lucide-react';
import { Button } from '../components/ui';
import { useT } from '../i18n/I18nProvider';

export function LoadingScreen() {
  const { t } = useT();
  return (
    <div className="status-screen" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span className="status-text">{t('common.loading')}</span>
    </div>
  );
}

export function LoadErrorScreen({ onRetry }: { onRetry: () => void }) {
  const { t } = useT();
  return (
    <div className="status-screen" role="alert">
      <AlertCircle size={24} strokeWidth={1.5} className="status-icon" aria-hidden="true" />
      <p className="status-text">{t('errors.settings.loadFailed')}</p>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  );
}
