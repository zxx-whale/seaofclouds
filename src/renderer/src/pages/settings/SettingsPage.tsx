import { useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { Button, Dialog, SegmentedControl, Switch, useToast } from '../../components/ui';
import { CacheSettingsRows } from '../../components/cache/CacheSettingsRows';
import { NetworkSettingsSection } from '../../components/settings/NetworkSettingsSection';
import { NumberSetting } from '../../components/settings/NumberSetting';
import { ShortcutRecorder } from '../../components/settings/ShortcutRecorder';
import { UpdatesSection } from '../../components/settings/UpdatesSection';
import { DEFAULT_SUBMIT_SHORTCUT } from '../../../../shared/shortcuts';
import { useT } from '../../i18n/I18nProvider';
import {
  apiErrorDetail,
  apiErrorMessage,
  backup,
  exportDiagnostics,
  getSettings,
  type AppLanguage,
  type SettingsPatch,
  type Theme,
} from '../../lib/ipc';
import type { MessageKey } from '../../../../shared/i18n';
import { useDemandStore } from '../../stores/demandStore';
import { useProviderStore } from '../../stores/providerStore';
import { useSettingsStore } from '../../stores/settingsStore';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';
type NotificationKey = 'onSuccess' | 'onFailure' | 'onAwaitingAcceptance';

const THEME_OPTIONS: readonly { value: Theme; labelKey: 'theme.light' | 'theme.dark' | 'theme.system' }[] = [
  { value: 'light', labelKey: 'theme.light' },
  { value: 'dark', labelKey: 'theme.dark' },
  { value: 'system', labelKey: 'theme.system' },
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

const LOG_LEVEL_OPTIONS: readonly { value: LogLevel; labelKey: MessageKey }[] = [
  { value: 'debug', labelKey: 'settings.runtime.logLevel.debug' },
  { value: 'info', labelKey: 'settings.runtime.logLevel.info' },
  { value: 'warn', labelKey: 'settings.runtime.logLevel.warn' },
  { value: 'error', labelKey: 'settings.runtime.logLevel.error' },
];

const NOTIFICATION_ROWS: readonly {
  key: NotificationKey;
  labelKey: MessageKey;
  descKey: MessageKey;
}[] = [
  {
    key: 'onSuccess',
    labelKey: 'settings.notifications.onSuccess',
    descKey: 'settings.notifications.onSuccess.desc',
  },
  {
    key: 'onFailure',
    labelKey: 'settings.notifications.onFailure',
    descKey: 'settings.notifications.onFailure.desc',
  },
  {
    key: 'onAwaitingAcceptance',
    labelKey: 'settings.notifications.onAwaitingAcceptance',
    descKey: 'settings.notifications.onAwaitingAcceptance.desc',
  },
];

const ABOUT_CHANGE_KEYS: readonly MessageKey[] = [
  'settings.about.change.logo',
  'settings.about.change.about',
  'settings.about.change.fontSize',
  'settings.about.change.timeouts',
  'settings.about.change.modelPrices',
  'settings.about.change.updates',
  'settings.about.change.cache',
  'settings.about.change.backupDiagnostics',
  'settings.about.change.version',
];

export function SettingsPage() {
  const { t, locale } = useT();
  const snapshot = useSettingsStore((s) => s.snapshot);
  const update = useSettingsStore((s) => s.update);
  const applySnapshot = useSettingsStore((s) => s.applySnapshot);
  const loadProviders = useProviderStore((s) => s.load);
  const refreshDemands = useDemandStore((s) => s.refresh);
  const { toast } = useToast();
  const [exportingDiagnostics, setExportingDiagnostics] = useState(false);
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | null>(null);
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);

  if (!snapshot) return null;

  const { settings } = snapshot;
  const notifications = snapshot.notifications ?? {
    onSuccess: true,
    onFailure: true,
    onAwaitingAcceptance: true,
  };
  const runtime = snapshot.runtime ?? {
    agentConcurrency: 1,
    closeToTray: true,
    autoStart: false,
    logLevel: 'info' as LogLevel,
  };
  const timeouts = snapshot.timeouts ?? {
    planMs: 600000,
    executeMs: 3600000,
    verifyMs: 900000,
    permissionConfirmMs: 300000,
  };
  const shortcuts = (snapshot as unknown as {
    shortcuts?: { submitDemand: string };
  }).shortcuts ?? { submitDemand: DEFAULT_SUBMIT_SHORTCUT };

  const handleShortcutCommit = async (next: string): Promise<boolean> => {
    try {
      await update({
        shortcuts: { submitDemand: next },
      } as unknown as SettingsPatch);
      toast({ title: t('settings.shortcuts.saved') });
      return true;
    } catch (err) {
      toast({
        title: t('errors.settings.updateFailed'),
        description: apiErrorDetail(err),
        variant: 'error',
      });
      return false;
    }
  };

  const applyPatch = async (patch: SettingsPatch): Promise<boolean> => {
    try {
      await update(patch);
      return true;
    } catch (err) {
      toast({
        title: t('errors.settings.updateFailed'),
        description: apiErrorDetail(err),
        variant: 'error',
      });
      return false;
    }
  };

  const handleExportDiagnostics = async () => {
    if (exportingDiagnostics) return;
    setExportingDiagnostics(true);
    try {
      const result = await exportDiagnostics();
      if (!result) return;
      toast({ title: t('settings.diagnostics.success', { path: result.path }) });
    } catch (err) {
      toast({
        title: t('settings.diagnostics.failed'),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setExportingDiagnostics(false);
    }
  };

  const handleExportBackup = async () => {
    if (backupBusy) return;
    setBackupBusy('export');
    try {
      const result = await backup.export();
      if (!result.path) return;
      toast({ title: t('settings.backup.exported', { path: result.path }) });
    } catch (err) {
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setBackupBusy(null);
    }
  };

  const handleImportBackup = async () => {
    if (backupBusy) return;
    setBackupBusy('import');
    try {
      const result = await backup.import();
      if (!result.path) {
        setImportConfirmOpen(false);
        return;
      }
      const summary = Object.entries(result.counts)
        .filter(([, count]) => count > 0)
        .map(([table, count]) => `${table}: ${count}`)
        .join(', ');
      toast({
        title: t('settings.backup.imported', { path: result.path }),
        description: summary
          ? t('settings.backup.importedSummary', { summary })
          : undefined,
      });
      setImportConfirmOpen(false);
      try {
        applySnapshot(await getSettings());
      } catch {
        // The main process also broadcasts settings.updated after a successful import.
      }
      await Promise.allSettled([loadProviders(), refreshDemands()]);
    } catch (err) {
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setBackupBusy(null);
    }
  };

  const resolvedLocaleName =
    locale === 'zh-CN'
      ? t('settings.appearance.language.zhCN')
      : t('settings.appearance.language.enUS');

  const minutesOf = (ms: number) => Math.round(ms / 60000);
  // 仅作为 JS 安全整数兜底，不再限制 1440 分钟业务上限。
  const maxTimeoutMinutes = Math.floor(Number.MAX_SAFE_INTEGER / 60000);
  const timeoutInvalid = t('settings.timeouts.invalid');
  const concurrencyInvalid = t('settings.runtime.agentConcurrency.invalid');

  return (
    <div className="settings-page">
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
              onChange={(language) => void applyPatch({ language })}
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
              onChange={(theme) => void applyPatch({ theme })}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-label">{t('settings.appearance.fontSize')}</span>
            </div>
            <NumberSetting
              label={t('settings.appearance.fontSize')}
              value={settings.fontSize}
              min={10}
              max={24}
              unit={t('settings.appearance.fontSize.unit')}
              invalidMessage={t('settings.appearance.fontSize.invalid')}
              onCommit={(fontSize) => applyPatch({ fontSize })}
            />
          </div>
        </div>
      </section>

      <section className="settings-card" aria-labelledby="settings-notifications-title">
        <h2 id="settings-notifications-title" className="section-title">
          {t('settings.sections.notifications')}
        </h2>
        <div className="settings-rows">
          {NOTIFICATION_ROWS.map((row) => (
            <div key={row.key} className="settings-row">
              <div className="settings-row-label">
                <span className="settings-label">{t(row.labelKey)}</span>
                <span className="settings-hint">{t(row.descKey)}</span>
              </div>
              <Switch
                checked={Boolean(notifications[row.key])}
                onCheckedChange={(checked) =>
                  void applyPatch({ notifications: { ...notifications, [row.key]: checked } })
                }
                aria-label={t(row.labelKey)}
              />
            </div>
          ))}
        </div>
      </section>

      <section className="settings-card" aria-labelledby="settings-shortcuts-title">
        <h2 id="settings-shortcuts-title" className="section-title">
          {t('settings.sections.shortcuts')}
        </h2>
        <div className="settings-rows">
          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-label">{t('settings.shortcuts.submitDemand')}</span>
              <span className="settings-hint">{t('settings.shortcuts.submitDemand.desc')}</span>
            </div>
            <ShortcutRecorder
              value={shortcuts.submitDemand}
              onCommit={handleShortcutCommit}
            />
          </div>
        </div>
      </section>

      <section className="settings-card" aria-labelledby="settings-runtime-title">
        <h2 id="settings-runtime-title" className="section-title">
          {t('settings.sections.runtime')}
        </h2>
        <div className="settings-rows">
          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-label">{t('settings.runtime.closeToTray')}</span>
              <span className="settings-hint">{t('settings.runtime.closeToTray.desc')}</span>
            </div>
            <Switch
              checked={Boolean(runtime.closeToTray)}
              onCheckedChange={(checked) =>
                void applyPatch({ runtime: { closeToTray: checked } })
              }
              aria-label={t('settings.runtime.closeToTray')}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-label">{t('settings.runtime.autoStart')}</span>
              <span className="settings-hint">{t('settings.runtime.autoStart.desc')}</span>
            </div>
            <Switch
              checked={Boolean(runtime.autoStart)}
              onCheckedChange={(checked) => void applyPatch({ runtime: { autoStart: checked } })}
              aria-label={t('settings.runtime.autoStart')}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-label">{t('settings.runtime.agentConcurrency')}</span>
              <span className="settings-hint">{t('settings.runtime.agentConcurrency.desc')}</span>
            </div>
            <NumberSetting
              label={t('settings.runtime.agentConcurrency')}
              value={runtime.agentConcurrency}
              min={1}
              max={10}
              invalidMessage={concurrencyInvalid}
              onCommit={(next) => applyPatch({ runtime: { agentConcurrency: next } })}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-label">{t('settings.runtime.logLevel')}</span>
              <span className="settings-hint">{t('settings.runtime.logLevel.desc')}</span>
            </div>
            <SegmentedControl
              label={t('settings.runtime.logLevel')}
              value={runtime.logLevel}
              options={LOG_LEVEL_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
              onChange={(logLevel) => void applyPatch({ runtime: { logLevel } })}
            />
          </div>
        </div>
      </section>

      <section className="settings-card" aria-labelledby="settings-timeouts-title">
        <h2 id="settings-timeouts-title" className="section-title">
          {t('settings.sections.timeouts')}
        </h2>
        <div className="settings-rows">
          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-label">{t('settings.timeouts.plan')}</span>
              <span className="settings-hint">{t('settings.timeouts.suggest.plan')}</span>
            </div>
            <NumberSetting
              label={t('settings.timeouts.plan')}
              value={minutesOf(timeouts.planMs)}
              min={1}
              max={maxTimeoutMinutes}
              unit={t('settings.timeouts.minutes')}
              invalidMessage={timeoutInvalid}
              onCommit={(minutes) => applyPatch({ timeouts: { planMs: minutes * 60000 } })}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-label">{t('settings.timeouts.execute')}</span>
              <span className="settings-hint">{t('settings.timeouts.suggest.execute')}</span>
            </div>
            <NumberSetting
              label={t('settings.timeouts.execute')}
              value={minutesOf(timeouts.executeMs)}
              min={1}
              max={maxTimeoutMinutes}
              unit={t('settings.timeouts.minutes')}
              invalidMessage={timeoutInvalid}
              onCommit={(minutes) => applyPatch({ timeouts: { executeMs: minutes * 60000 } })}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-label">{t('settings.timeouts.verify')}</span>
              <span className="settings-hint">{t('settings.timeouts.suggest.verify')}</span>
            </div>
            <NumberSetting
              label={t('settings.timeouts.verify')}
              value={minutesOf(timeouts.verifyMs)}
              min={1}
              max={maxTimeoutMinutes}
              unit={t('settings.timeouts.minutes')}
              invalidMessage={timeoutInvalid}
              onCommit={(minutes) => applyPatch({ timeouts: { verifyMs: minutes * 60000 } })}
            />
          </div>
        </div>
      </section>

      <NetworkSettingsSection />

      <section className="settings-card" aria-labelledby="settings-cache-title">
        <h2 id="settings-cache-title" className="section-title">
          {t('settings.sections.cache')}
        </h2>
        <div className="settings-rows">
          <CacheSettingsRows />
        </div>
      </section>

      <section className="settings-card" aria-labelledby="settings-backup-title">
        <h2 id="settings-backup-title" className="section-title">
          {t('settings.sections.backup')}
        </h2>
        <div className="settings-rows">
          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-hint">{t('settings.backup.desc')}</span>
            </div>
            <div className="page-toolbar-actions">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleExportBackup()}
                disabled={backupBusy !== null}
              >
                <Download size={14} strokeWidth={1.5} aria-hidden="true" />
                {backupBusy === 'export'
                  ? t('common.loading')
                  : t('settings.backup.export')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setImportConfirmOpen(true)}
                disabled={backupBusy !== null}
              >
                <Upload size={14} strokeWidth={1.5} aria-hidden="true" />
                {t('settings.backup.import')}
              </Button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-hint">{t('settings.diagnostics.description')}</span>
            </div>
            <Button
              variant="secondary"
              onClick={() => void handleExportDiagnostics()}
              disabled={exportingDiagnostics}
            >
              <Download size={14} strokeWidth={1.5} aria-hidden="true" />
              {exportingDiagnostics
                ? t('settings.diagnostics.exporting')
                : t('settings.diagnostics.export')}
            </Button>
          </div>
        </div>
        <Dialog
          open={importConfirmOpen}
          onOpenChange={(open) => {
            if (!open && backupBusy === null) setImportConfirmOpen(false);
          }}
          title={t('settings.backup.importConfirm.title')}
          description={t('settings.backup.importConfirm.body')}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => setImportConfirmOpen(false)}
                disabled={backupBusy !== null}
              >
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                onClick={() => void handleImportBackup()}
                disabled={backupBusy !== null}
              >
                {backupBusy === 'import'
                  ? t('common.loading')
                  : t('settings.backup.import')}
              </Button>
            </>
          }
        />
      </section>

      <section className="settings-card" aria-labelledby="settings-about-title">
        <h2 id="settings-about-title" className="section-title">
          {t('settings.sections.about')}
        </h2>
        <div className="settings-rows">
          <div className="settings-row">
            <div className="settings-row-label">
              <span className="settings-label">
                {t('settings.updates.currentVersion', { version: snapshot.appVersion ?? '' })}
              </span>
            </div>
          </div>
        </div>
        <p className="settings-section-hint">{t('settings.about.changesTitle')}</p>
        <ul>
          {ABOUT_CHANGE_KEYS.map((key) => (
            <li key={key} className="form-note">
              {t(key)}
            </li>
          ))}
        </ul>
      </section>

      <UpdatesSection />
    </div>
  );
}
