import { Bot } from 'lucide-react';
import { EmptyState } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';

export function AgentsPage() {
  const { t } = useT();
  return (
    <EmptyState
      icon={Bot}
      title={t('placeholder.agents.title')}
      description={t('placeholder.agents.description')}
    />
  );
}
