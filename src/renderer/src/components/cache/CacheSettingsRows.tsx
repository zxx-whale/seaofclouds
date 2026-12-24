import { useEffect, useRef, useState } from 'react';
import { Switch, useToast } from '../ui';
import { useT } from '../../i18n/I18nProvider';
import {
  apiErrorDetail,
  BYTES_PER_GB,
  cacheSettingsOf,
  type SettingsPatch,
} from '../../lib/ipc';
import { useSettingsStore } from '../../stores/settingsStore';

const KEEP_DAYS_MIN = 1;
const KEEP_DAYS_MAX = 3650;
const MAX_GB_MIN = 0.1;
const MAX_GB_MAX = 10240;

function formatGb(bytes: number): string {
  const gb = bytes / BYTES_PER_GB;
  return String(Math.round(gb * 1000) / 1000);
}

export function CacheSettingsRows() {
  const { t } = useT();
  const { toast } = useToast();
  const snapshot = useSettingsStore((s) => s.snapshot);
  const update = useSettingsStore((s) => s.update);
  const cfg = cacheSettingsOf(snapshot);

  const [daysText, setDaysText] = useState(String(cfg.keepDays));
  const [gbText, setGbText] = useState(formatGb(cfg.maxBytes));
  const [daysBusy, setDaysBusy] = useState(false);
  const [gbBusy, setGbBusy] = useState(false);
  const daysBusyRef = useRef(false);
  const gbBusyRef = useRef(false);

  useEffect(() => {
    setDaysText(String(cfg.keepDays));
  }, [cfg.keepDays]);

  useEffect(() => {
    setGbText(formatGb(cfg.maxBytes));
  }, [cfg.maxBytes]);

  const saveCache = async (patch: Partial<typeof cfg>): Promise<boolean> => {
    try {
      await update({ cache: patch } as unknown as SettingsPatch);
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

  const handleAutoChange = async (checked: boolean) => {
    await saveCache({ auto: checked });
  };

  const commitDays = async () => {
    if (daysBusyRef.current) return;
    const trimmed = daysText.trim();
    const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
    if (!Number.isInteger(parsed) || parsed < KEEP_DAYS_MIN || parsed > KEEP_DAYS_MAX) {
      setDaysText(String(cfg.keepDays));
      toast({ title: t('cache.invalidNumber'), variant: 'error' });
      return;
    }
    if (parsed === cfg.keepDays) {
      setDaysText(String(cfg.keepDays));
      return;
    }
    daysBusyRef.current = true;
    setDaysBusy(true);
    const ok = await saveCache({ keepDays: parsed });
    daysBusyRef.current = false;
    setDaysBusy(false);
    if (!ok) setDaysText(String(cfg.keepDays));
  };

  const commitGb = async () => {
    if (gbBusyRef.current) return;
    const trimmed = gbText.trim();
    const valid = /^(?:\d+|\d*\.\d+)$/.test(trimmed);
    const parsed = valid ? Number(trimmed) : NaN;
    if (!Number.isFinite(parsed) || parsed < MAX_GB_MIN || parsed > MAX_GB_MAX) {
      setGbText(formatGb(cfg.maxBytes));
      toast({ title: t('cache.invalidNumber'), variant: 'error' });
      return;
    }
    const nextBytes = Math.round(parsed * BYTES_PER_GB);
    if (nextBytes === cfg.maxBytes) {
      setGbText(formatGb(cfg.maxBytes));
      return;
    }
    gbBusyRef.current = true;
    setGbBusy(true);
    const ok = await saveCache({ maxBytes: nextBytes });
    gbBusyRef.current = false;
    setGbBusy(false);
    if (!ok) setGbText(formatGb(cfg.maxBytes));
  };

  return (
    <>
      <div className="settings-row">
        <div className="settings-row-label">
          <span className="settings-label">{t('cache.auto')}</span>
          <span className="settings-hint">{t('cache.auto.desc')}</span>
        </div>
        <Switch
          checked={cfg.auto}
          onCheckedChange={(checked) => void handleAutoChange(checked)}
          aria-label={t('cache.auto')}
        />
      </div>

      <div className="settings-row">
        <div className="settings-row-label">
          <span className="settings-label">{t('cache.keepDays')}</span>
          <span className="settings-hint">{t('cache.keepDays.desc')}</span>
        </div>
        <span className="settings-number">
          <input
            type="text"
            inputMode="numeric"
            className="field-control settings-number-input"
            value={daysText}
            disabled={daysBusy}
            aria-label={t('cache.keepDays')}
            onChange={(event) => setDaysText(event.target.value)}
            onBlur={() => void commitDays()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void commitDays();
              }
            }}
          />
          <span className="settings-unit">{t('cache.keepDays.unit')}</span>
        </span>
      </div>

      <div className="settings-row">
        <div className="settings-row-label">
          <span className="settings-label">{t('cache.maxGb')}</span>
          <span className="settings-hint">{t('cache.maxGb.desc')}</span>
        </div>
        <span className="settings-number">
          <input
            type="text"
            inputMode="decimal"
            className="field-control settings-number-input"
            value={gbText}
            disabled={gbBusy}
            aria-label={t('cache.maxGb')}
            onChange={(event) => setGbText(event.target.value)}
            onBlur={() => void commitGb()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void commitGb();
              }
            }}
          />
          <span className="settings-unit">{t('cache.maxGb.unit')}</span>
        </span>
      </div>
    </>
  );
}
