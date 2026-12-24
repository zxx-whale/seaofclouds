import { Check, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import type { AcceptanceReportDto, PlanDto } from '../../lib/ipc';
import { LocaleBadge } from './LocaleBadge';

export interface ReportPanelProps {
  report: AcceptanceReportDto;
  plan?: PlanDto | null;
  footer?: ReactNode;
  className?: string;
}

export function ReportPanel({ report, plan, footer, className }: ReportPanelProps) {
  const { t } = useT();
  const criteria = new Map((plan?.acceptance ?? []).map((item) => [item.id, item.text]));
  const overallPass = report.overall === 'PASS';
  return (
    <div className={cn('report-panel', className)}>
      <div className="panel-header">
        <div className="panel-header-main">
          <h3 className="panel-title">{t('demand.acceptance.title')}</h3>
          <LocaleBadge locale={report.locale} />
        </div>
        <span className={cn('report-overall', overallPass ? 'report-overall--pass' : 'report-overall--fail')}>
          {overallPass
            ? t('demand.acceptance.overall.pass')
            : t('demand.acceptance.overall.fail')}
        </span>
      </div>

      {report.items.length > 0 ? (
        <ul className="report-items">
          {report.items.map((item, index) => {
            const passed = item.result === 'PASS';
            return (
              <li
                key={`${item.criterionId}-${index}`}
                className={cn('report-item', !passed && 'report-item--fail')}
              >
                <div className="report-item-head">
                  <span className="report-result">
                    {passed ? (
                      <Check size={14} strokeWidth={1.5} className="report-icon report-icon--pass" aria-hidden="true" />
                    ) : (
                      <X size={14} strokeWidth={1.5} className="report-icon report-icon--fail" aria-hidden="true" />
                    )}
                    {passed
                      ? t('demand.acceptance.item.pass')
                      : t('demand.acceptance.item.fail')}
                  </span>
                  <span className="report-item-text">
                    {criteria.get(item.criterionId) ?? item.criterionId}
                  </span>
                </div>
                {item.evidence ? (
                  <p className="report-evidence">
                    <span className="meta-label">{t('demand.acceptance.evidenceLabel')}</span>{' '}
                    {item.evidence}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="form-note">{t('demand.acceptance.empty')}</p>
      )}

      {footer ? <div className="panel-footer">{footer}</div> : null}
    </div>
  );
}
