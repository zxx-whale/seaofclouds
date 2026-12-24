import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SegmentedControl } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { LocalAgentsPanel } from './LocalAgentsPanel';
import { ProvidersPanel } from './ProvidersPanel';

type AgentsTab = 'local' | 'providers';

function parseTab(value: string | null): AgentsTab {
  return value === 'providers' ? 'providers' : 'local';
}

export function AgentsPage() {
  const { t } = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<AgentsTab>(() => parseTab(searchParams.get('tab')));

  useEffect(() => {
    setTab(parseTab(searchParams.get('tab')));
  }, [searchParams]);

  const handleTabChange = (next: AgentsTab) => {
    setTab(next);
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set('tab', next);
        return params;
      },
      { replace: true },
    );
  };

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
          onChange={handleTabChange}
        />
      </div>
      {tab === 'local' ? <LocalAgentsPanel /> : <ProvidersPanel />}
    </section>
  );
}
