import { useEffect, useMemo } from 'react';
import { History } from 'lucide-react';
import { useT } from '../../i18n/I18nProvider';
import { apiErrorDetail, apiErrorMessage } from '../../lib/ipc';
import { useDemandStore } from '../../stores/demandStore';
import { DemandRow } from '../../components/demand/DemandRow';
import { Button, EmptyState, useToast } from '../../components/ui';

export function DemandsPage() {
  const { t } = useT();
  const { toast } = useToast();
  const demands = useDemandStore((s) => s.demands);
  const loading = useDemandStore((s) => s.loading);
  const refresh = useDemandStore((s) => s.refresh);

  useEffect(() => {
    void refresh().catch((err) => {
      toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  const sortedDemands = useMemo(
    () =>
      [...demands].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      ),
    [demands],
  );

  return (
    <section aria-label={t('nav.demands')}>
      <div className="page-toolbar">
        <div className="page-toolbar-actions">
          <Button variant="secondary" onClick={() => void refresh().catch((err) => {
            toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
          })} disabled={loading}>
            {loading ? t('common.loading') : t('common.refresh')}
          </Button>
        </div>
      </div>

      {sortedDemands.length === 0 ? (
        loading ? (
          <p className="status-text page-status" role="status">
            {t('common.loading')}
          </p>
        ) : (
          <EmptyState
            icon={History}
            title={t('demand.history.empty.title')}
            description={t('demand.history.empty.description')}
          />
        )
      ) : (
        <ul className="demand-list">
          {sortedDemands.map((demand) => (
            <DemandRow key={demand.id} demand={demand} />
          ))}
        </ul>
      )}
    </section>
  );
}
