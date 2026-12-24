import type { Locale } from '../../../../shared/i18n';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';

const LOCALE_LABEL_KEY = {
  'zh-CN': 'localeBadge.zhCN',
  'en-US': 'localeBadge.enUS',
} as const;

export interface LocaleBadgeProps {
  locale: Locale;
  className?: string;
}

export function LocaleBadge({ locale, className }: LocaleBadgeProps) {
  const { t, locale: currentLocale } = useT();
  if (locale === currentLocale) return null;
  const label = t(LOCALE_LABEL_KEY[locale]);
  return (
    <span
      className={cn('locale-badge', className)}
      title={t('localeBadge.hint', { language: label })}
    >
      {label}
    </span>
  );
}
