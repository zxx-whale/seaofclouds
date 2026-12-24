import type { ReactNode } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import type { PlanDto } from '../../lib/ipc';
import { LocaleBadge } from './LocaleBadge';

export interface PlanPanelProps {
  plan: PlanDto;
  footer?: ReactNode;
  className?: string;
}

export function PlanPanel({ plan, footer, className }: PlanPanelProps) {
  const { t } = useT();
  const contentDiffers = plan.contentMd.trim().length > 0 && plan.contentMd.trim() !== plan.summary.trim();
  return (
    <section className={cn('plan-panel', className)} aria-label={t('demand.plan.title')}>
      <div className="panel-header">
        <h3 className="panel-title">{t('demand.plan.version', { version: plan.version })}</h3>
        <LocaleBadge locale={plan.locale} />
      </div>

      {plan.rejectReason ? (
        <div className="plan-reject-reason">
          <span className="meta-label">{t('demand.plan.rejectReason')}</span>
          <p>{plan.rejectReason}</p>
        </div>
      ) : null}

      <section className="plan-section">
        <h4 className="panel-subtitle">{t('demand.plan.summary')}</h4>
        <p className="plan-summary">{plan.summary}</p>
      </section>

      {contentDiffers ? (
        <section className="plan-section">
          <h4 className="panel-subtitle">{t('demand.plan.content')}</h4>
          <p className="plan-content-text">{plan.contentMd}</p>
        </section>
      ) : null}

      {plan.steps.length > 0 ? (
        <section className="plan-section">
          <h4 className="panel-subtitle">{t('demand.plan.steps')}</h4>
          <ol className="plan-steps">
            {plan.steps.map((step, index) => (
              <li key={`${index}-${step.title}`} className="plan-step">
                <span className="plan-step-title">{step.title}</span>
                {step.detail ? <p className="plan-step-detail">{step.detail}</p> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {plan.acceptance.length > 0 ? (
        <section className="plan-section">
          <h4 className="panel-subtitle">{t('demand.plan.acceptance')}</h4>
          <ol className="plan-acceptance">
            {plan.acceptance.map((item) => (
              <li key={item.id} className="plan-acceptance-item">
                <span className="plan-acceptance-id">{item.id}</span>
                <span>{item.text}</span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {plan.risks.length > 0 ? (
        <section className="plan-section">
          <h4 className="panel-subtitle">{t('demand.plan.risks')}</h4>
          <ul className="plan-risks">
            {plan.risks.map((risk, index) => (
              <li key={`${index}-${risk}`}>{risk}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {footer ? <div className="panel-footer">{footer}</div> : null}
    </section>
  );
}
