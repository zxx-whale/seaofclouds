import { useState } from 'react';
import { SegmentedControl } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { LocalAgentsPanel } from './LocalAgentsPanel';
import { ProvidersPanel } from './ProvidersPanel';

type AgentsTab = 'local' | 'providers';

export function AgentsPage() {
  const { t } = useT();
  const [tab, setTab] = useState<AgentsTab>('local');

  return (
    <section aria-label={t('nav.agents')}>
      <div className="tabs-row">
        <SegmentedControl<AgentsTab>
          label={t('agents.tabs.label')}
          value={tab}
          options={[
            { value: 'local', label: t('agents.tabs.local') },
            { value: 'providers', label: t('agents.tabs.providers') },
          ]}
          onChange={setTab}
        />
      </div>
      {tab === 'local' ? <LocalAgentsPanel /> : <ProvidersPanel />}
    </section>
  );
}
