import { Database } from 'lucide-react';
import { EmptyState } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';

export function CachePage() {
  const { t } = useT();
  return (
    <EmptyState
      icon={Database}
      title={t('placeholder.cache.title')}
      description={t('placeholder.cache.description')}
    />
  );
}
