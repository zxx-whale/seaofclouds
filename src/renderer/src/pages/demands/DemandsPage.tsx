import { History } from 'lucide-react';
import { EmptyState } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';

export function DemandsPage() {
  const { t } = useT();
  return (
    <EmptyState
      icon={History}
      title={t('placeholder.demands.title')}
      description={t('placeholder.demands.description')}
    />
  );
}
