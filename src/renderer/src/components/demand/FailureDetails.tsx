import { formatDateTime } from '../../../../shared/i18n/format';
import type { MessageKey } from '../../../../shared/i18n';
import { useT } from '../../i18n/I18nProvider';
import { failureMessageKey } from '../../lib/demand';
import type { DemandDto } from '../../lib/ipc';
import { cn } from '../../lib/cn';

const ROLE_LABEL_KEY: Record<string, MessageKey> = {
  decide: 'agents.role.decide',
  deploy: 'agents.role.deploy',
  execute: 'agents.role.execute',
  verify: 'agents.role.verify',
};

export interface FailureDetailsProps {
  demand: DemandDto;
  className?: string;
}

export function FailureDetails({ demand, className }: FailureDetailsProps) {
  const { t, locale } = useT();
  const reason =
    demand.failureCode === 'demand.roleMissing'
      ? t('errors.demand.roleMissing', {
          role: demand.failureDetail
            ? ROLE_LABEL_KEY[demand.failureDetail]
              ? t(ROLE_LABEL_KEY[demand.failureDetail])
              : demand.failureDetail
            : '',
        })
      : t(failureMessageKey(demand.failureCode));
  return (
    <div className={cn('failure-box', className)} role="alert">
      <p className="failure-title">{reason}</p>
      {demand.failureDetail ? (
        <p className="failure-detail">
          {t('demand.execute.errorDetail', { detail: demand.failureDetail })}
        </p>
      ) : null}
      {demand.failureStep ? (
        <p className="failure-meta">
          {t('demand.execute.failureStep', { step: demand.failureStep })}
        </p>
      ) : null}
      {demand.failedAt ? (
        <p className="failure-meta">
          {t('demand.execute.failedAt', { time: formatDateTime(locale, demand.failedAt) })}
        </p>
      ) : null}
    </div>
  );
}
