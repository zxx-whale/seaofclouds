import { SegmentedControl, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import type { AppLanguage, AppSettings, FontSize, Theme } from '../../lib/ipc';
import { useSettingsStore } from '../../stores/settingsStore';

const THEME_OPTIONS: readonly { value: Theme; labelKey: 'theme.light' | 'theme.dark' | 'theme.system' }[] = [
  { value: 'light', labelKey: 'theme.light' },
  { value: 'dark', labelKey: 'theme.dark' },
  { value: 'system', labelKey: 'theme.system' },
];

const FONT_SIZE_OPTIONS: readonly {
  value: FontSize;
  labelKey:
    | 'settings.appearance.fontSize.small'
    | 'settings.appearance.fontSize.standard'
    | 'settings.appearance.fontSize.large';
}[] = [
  { value: 'small', labelKey: 'settings.appearance.fontSize.small' },
  { value: 'standard', labelKey: 'settings.appearance.fontSize.standard' },
  { value: 'large', labelKey: 'settings.appearance.fontSize.large' },
];

const LANGUAGE_OPTIONS: readonly {
  value: AppLanguage;
  labelKey:
    | 'settings.appearance.language.system'
    | 'settings.appearance.language.zhCN'
    | 'settings.appearance.language.enUS';
}[] = [
  { value: 'system', labelKey: 'settings.appearance.language.system' },
  { value: 'zh-CN', labelKey: 'settings.appearance.language.zhCN' },
  { value: 'en-US', labelKey: 'settings.appearance.language.enUS' },
];

export function SettingsPage() {
  const { t, locale } = useT();
  const snapshot = useSettingsStore((s) => s.snapshot);
  const update = useSettingsStore((s) => s.update);
  const { toast } = useToast();

  if (!snapshot) return null;

  const { settings } = snapshot;

  const save = (patch: Partial<AppSettings>) => {
    void update(patch).catch(() => {
      toast({ title: t('errors.settings.updateFailed'), variant: 'error' });
    });
  };

  const resolvedLocaleName =
    locale === 'zh-CN'
      ? t('settings.appearance.language.zhCN')
      : t('settings.appearance.language.enUS');

  return (
    <section className="settings-card" aria-labelledby="settings-appearance-title">
      <h2 id="settings-appearance-title" className="section-title">
        {t('settings.appearance.title')}
      </h2>
      <div className="settings-rows">
        <div className="settings-row">
          <div className="settings-row-label">
            <span className="settings-label">{t('settings.appearance.language')}</span>
            <span className="settings-hint">
              {t('settings.appearance.language.current', { locale: resolvedLocaleName })}
            </span>
          </div>
          <SegmentedControl
            label={t('settings.appearance.language')}
            value={settings.language}
            options={LANGUAGE_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
            onChange={(language) => save({ language })}
          />
        </div>

        <div className="settings-row">
          <div className="settings-row-label">
            <span className="settings-label">{t('settings.appearance.theme')}</span>
          </div>
          <SegmentedControl
            label={t('settings.appearance.theme')}
            value={settings.theme}
            options={THEME_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
            onChange={(theme) => save({ theme })}
          />
        </div>

        <div className="settings-row">
          <div className="settings-row-label">
            <span className="settings-label">{t('settings.appearance.fontSize')}</span>
          </div>
          <SegmentedControl
            label={t('settings.appearance.fontSize')}
            value={settings.fontSize}
            options={FONT_SIZE_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
            onChange={(fontSize) => save({ fontSize })}
          />
        </div>
      </div>
    </section>
  );
}
