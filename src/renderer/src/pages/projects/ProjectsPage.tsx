import { FolderOpen } from 'lucide-react';
import { EmptyState } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';

export function ProjectsPage() {
  const { t } = useT();
  return (
    <EmptyState
      icon={FolderOpen}
      title={t('placeholder.projects.title')}
      description={t('placeholder.projects.description')}
    />
  );
}
