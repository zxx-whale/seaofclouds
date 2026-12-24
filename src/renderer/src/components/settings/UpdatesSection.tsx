import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, Input, Switch, useToast } from '../ui';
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
import { useSettingsStore } from '../../stores/settingsStore';

function isValidFeedUrl(value: string): boolean {
  if (value === '') return true;
  if (value.length > 500 || /\s/.test(value)) return false;
  if (value.includes('?') || value.includes('#')) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (!url.hostname) return false;
    if (url.username || url.password) return false;
    if (url.search || url.hash) return false;
    if (value.endsWith('?') || value.endsWith('#')) return false;
    return true;
  } catch {
    return false;
  }
}

const DISABLED_REASON_KEYS: Record<string, MessageKey> = {
  dev: 'settings.updates.disabled.dev',
  'no-feed': 'settings.updates.disabled.noFeed',
  'invalid-feed': 'settings.updates.disabled.invalidFeed',
};

export function UpdatesSection() {
  const { t } = useT();
  const { toast } = useToast();
  const snapshot = useSettingsStore((s) => s.snapshot);
  const update = useSettingsStore((s) => s.update);
  const updates = updatesSettingsOf(snapshot);

  const [feedText, setFeedText] = useState(updates.feedUrl);
  const [feedError, setFeedError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [updateState, setUpdateState] = useState<UpdateStateDto | null>(null);
  const [checkBusy, setCheckBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [installBusy, setInstallBusy] = useState(false);

  useEffect(() => {
    setFeedText(updates.feedUrl);
  }, [updates.feedUrl]);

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
        // The update bridge may be unavailable while main/preload land in parallel.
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

  const handleAutoCheck = async (checked: boolean) => {
    if (saving) return;
    await saveUpdates({ ...updates, autoCheck: checked });
  };

  const commitFeed = async () => {
    if (saving) return;
    const trimmed = feedText.trim();
    if (!isValidFeedUrl(trimmed)) {
      setFeedError(true);
      return;
    }
    setFeedError(false);
    if (trimmed === updates.feedUrl) {
      setFeedText(updates.feedUrl);
      return;
    }
    const ok = await saveUpdates({ ...updates, feedUrl: trimmed });
    setFeedText(ok ? trimmed : updates.feedUrl);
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
  const checking = checkBusy || status === 'checking';
  const percent = Math.max(0, Math.min(100, Math.round(updateState?.percent ?? 0)));

  let statusNode: ReactNode = null;
  if (updateState) {
    switch (updateState.status) {
      case 'disabled': {
        const key = updateState.reason
          ? DISABLED_REASON_KEYS[updateState.reason] ?? 'settings.updates.disabled.dev'
          : 'settings.updates.disabled.dev';
        statusNode = <p className="settings-update-muted">{t(key)}</p>;
        break;
      }
      case 'checking':
        statusNode = <p className="settings-update-muted">{t('settings.updates.status.checking')}</p>;
        break;
      case 'not-available':
        statusNode = <p className="settings-update-ok">{t('settings.updates.upToDate')}</p>;
        break;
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
          <p className="settings-update-error">
            {t('settings.updates.error', {
              message: updateState.error || t('errors.unknown'),
            })}
          </p>
        );
        break;
      case 'idle':
      default:
        statusNode = null;
        break;
    }
  }

  return (
    <section className="settings-card" aria-labelledby="settings-updates-title">
      <h2 id="settings-updates-title" className="section-title">
        {t('settings.sections.updates')}
      </h2>
      <div className="settings-rows">
        <div className="settings-row">
          <div className="settings-row-label">
            <span className="settings-label">
              {t('settings.updates.currentVersion', {
                version: snapshot?.appVersion ?? '',
              })}
            </span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleCheck()}
            disabled={checking}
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

        <div className="settings-row">
          <div className="settings-row-label">
            <span className="settings-label">{t('settings.updates.autoCheck')}</span>
            <span className="settings-hint">{t('settings.updates.autoCheck.desc')}</span>
          </div>
          <Switch
            checked={updates.autoCheck}
            onCheckedChange={(checked) => void handleAutoCheck(checked)}
            aria-label={t('settings.updates.autoCheck')}
            disabled={saving}
          />
        </div>

        <div className="settings-row settings-row--stack">
          <Input
            label={t('settings.updates.feedUrl')}
            value={feedText}
            placeholder="https://updates.example.com/seaofclouds"
            autoComplete="off"
            spellCheck={false}
            disabled={saving}
            hint={feedError ? undefined : t('settings.updates.feedUrl.desc')}
            error={feedError ? t('settings.updates.feedUrl.invalid') : undefined}
            onChange={(event) => {
              setFeedText(event.target.value);
              if (feedError) setFeedError(false);
            }}
            onBlur={() => void commitFeed()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void commitFeed();
              }
            }}
          />
        </div>

        <div className="settings-row settings-row--stack">
          <div className="settings-update-status" aria-live="polite" aria-atomic="true">
            {statusNode}
          </div>
        </div>
      </div>
    </section>
  );
}
