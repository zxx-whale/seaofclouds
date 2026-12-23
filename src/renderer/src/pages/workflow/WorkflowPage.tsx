import { ClipboardList } from 'lucide-react';
import { EmptyState } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';

export function WorkflowPage() {
  const { t } = useT();
  return (
    <EmptyState
      icon={ClipboardList}
      title={t('placeholder.workflow.title')}
      description={t('placeholder.workflow.description')}
    />
  );
}
