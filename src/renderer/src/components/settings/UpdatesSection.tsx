import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, Switch, useToast } from '../ui';
import { Tooltip } from '../ui/Tooltip';
import { useT } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../../../shared/i18n';
import {
  apiErrorDetail,
  apiErrorMessage,
  checkUpdate,
  downloadUpdate,
  getUpdateState,
  installUpdate,
  onUpdateState,
  updatesSettingsOf,
  type UpdateStateDto,
} from '../../lib/ipc';
import { deriveUpdateView } from '../../lib/updatesView';
import { useSettingsStore } from '../../stores/settingsStore';

const DISABLED_REASON_KEYS: Record<string, MessageKey> = {
  dev: 'settings.updates.disabled.dev',
  'invalid-feed': 'settings.updates.disabled.invalidFeed',
};

export function UpdatesSection() {
  const { t } = useT();
  const { toast } = useToast();
  const snapshot = useSettingsStore((s) => s.snapshot);
  const update = useSettingsStore((s) => s.update);
  const updates = updatesSettingsOf(snapshot);
  const appVersion = snapshot?.appVersion ?? '';

  const [saving, setSaving] = useState(false);
  const [updateState, setUpdateState] = useState<UpdateStateDto | null>(null);
  const [checkBusy, setCheckBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [installBusy, setInstallBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const unsubscribe = onUpdateState((next) => {
      if (alive) setUpdateState(next);
    });
    getUpdateState()
      .then((next) => {
        if (alive) setUpdateState(next);
      })
      .catch(() => {
        // 更新桥在开发/测试环境可能不可用，保持静默。
      });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  const saveUpdates = async (next: { autoCheck: boolean; feedUrl: string }): Promise<boolean> => {
    setSaving(true);
    try {
      await update({ updates: next });
      return true;
    } catch (err) {
      toast({
        title: t('errors.settings.updateFailed'),
        description: apiErrorDetail(err),
        variant: 'error',
      });
      return false;
    } finally {
      setSaving(false);
    }
  };

  // feedUrl 界面已隐藏，保存开关时必须回带当前值，避免把它覆盖为空。
  const handleAutoCheck = async (checked: boolean) => {
    if (saving) return;
    await saveUpdates({ autoCheck: checked, feedUrl: updates.feedUrl });
  };

  const handleCheck = async () => {
    if (checkBusy) return;
    setCheckBusy(true);
    try {
      const next = await checkUpdate();
      setUpdateState(next);
    } catch (err) {
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setCheckBusy(false);
    }
  };

  const handleDownload = async () => {
    if (downloadBusy) return;
    setDownloadBusy(true);
    try {
      const next = await downloadUpdate();
      setUpdateState(next);
    } catch (err) {
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setDownloadBusy(false);
    }
  };

  const handleInstall = async () => {
    if (installBusy) return;
    setInstallBusy(true);
    try {
      await installUpdate();
    } catch (err) {
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setInstallBusy(false);
    }
  };

  const status = updateState?.status ?? 'idle';
  const view = deriveUpdateView(status);
  const checking = checkBusy || status === 'checking';
  const percent = Math.max(0, Math.min(100, Math.round(updateState?.percent ?? 0)));
  const disabledReasonKey =
    updateState?.status === 'disabled'
      ? DISABLED_REASON_KEYS[updateState.reason ?? 'dev'] ?? 'settings.updates.disabled.dev'
      : null;

  let statusNode: ReactNode = null;
  if (view.showStateRow && updateState) {
    switch (updateState.status) {
      case 'available':
        statusNode = (
          <div className="settings-update-block">
            <p className="settings-update-title">
              {t('settings.updates.available', { version: updateState.version ?? '' })}
            </p>
            {updateState.releaseNotes ? (
              <p className="settings-update-notes">{updateState.releaseNotes}</p>
            ) : null}
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleDownload()}
              disabled={downloadBusy}
            >
              {t('settings.updates.download')}
            </Button>
          </div>
        );
        break;
      case 'downloading':
        statusNode = (
          <div className="settings-update-block">
            <p className="settings-update-title">
              {t('settings.updates.downloading', { percent })}
            </p>
            <div
              className="settings-update-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              aria-label={t('settings.updates.downloading', { percent })}
            >
              <div
                className="settings-update-progress-fill"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        );
        break;
      case 'downloaded':
        statusNode = (
          <div className="settings-update-block">
            <p className="settings-update-title">{t('settings.updates.downloaded')}</p>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleInstall()}
              disabled={installBusy}
            >
              {t('settings.updates.install')}
            </Button>
          </div>
        );
        break;
      case 'error':
        statusNode = (
          <div className="settings-update-block">
            <p className="settings-update-error">
              {t('settings.updates.error', {
                message: updateState.error || t('errors.unknown'),
              })}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleCheck()}
              disabled={checking}
            >
              {t('common.retry')}
            </Button>
          </div>
        );
        break;
      default:
        statusNode = null;
    }
  }

  return (
    <section className="settings-card" aria-labelledby="settings-updates-title">
      <div className="settings-rows">
        <div className="updates-head">
          <div className="updates-heading">
            <h2 id="settings-updates-title" className="section-title">
              {t('settings.sections.updates')}
            </h2>
            <span className="updates-version">v{appVersion}</span>
            {view.showLatestTag ? (
              <span className="updates-badge">{t('settings.updates.latestTag')}</span>
            ) : null}
          </div>
          <div className="updates-actions">
            <span className="updates-autocheck">
              <span className="settings-label">{t('settings.updates.autoCheck')}</span>
              <Tooltip content={t('settings.updates.autoCheck.hint')}>
                <Switch
                  checked={updates.autoCheck}
                  onCheckedChange={(checked) => void handleAutoCheck(checked)}
                  aria-label={t('settings.updates.autoCheck')}
                  disabled={saving}
                />
              </Tooltip>
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleCheck()}
              disabled={checking || disabledReasonKey !== null}
              title={disabledReasonKey ? t(disabledReasonKey) : undefined}
              aria-label={checking ? t('settings.updates.checking') : t('settings.updates.check')}
            >
              <RefreshCw
                size={14}
                strokeWidth={1.5}
                className={checking ? 'is-spinning' : undefined}
                aria-hidden="true"
              />
              {checking ? t('settings.updates.checking') : t('settings.updates.check')}
            </Button>
          </div>
        </div>

        {view.showStateRow ? (
          <div className="settings-row settings-row--stack">
            <div className="settings-update-status" aria-live="polite" aria-atomic="true">
              {statusNode}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
