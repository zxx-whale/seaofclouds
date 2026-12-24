import { useEffect, useRef, useState } from 'react';
import { Input, SegmentedControl, useToast } from '../ui';
import { useT } from '../../i18n/I18nProvider';
import {
  apiErrorDetail,
  networkSettingsOf,
  type NetworkSettings,
  type ProxyMode,
} from '../../lib/ipc';
import { useSettingsStore } from '../../stores/settingsStore';

const HOSTNAME_RE =
  /^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;
const NUMERIC_DOTTED_RE = /^\d+(?:\.\d+)+$/;

function isValidIPv4(value: string): boolean {
  const parts = value.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

function isValidProxyHost(value: string): boolean {
  if (!value || value.length > 253) return false;
  if (NUMERIC_DOTTED_RE.test(value)) return isValidIPv4(value);
  return HOSTNAME_RE.test(value);
}

function parsePort(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return parsed >= 1 && parsed <= 65535 ? parsed : null;
}

function latestNetwork(): NetworkSettings {
  return networkSettingsOf(useSettingsStore.getState().snapshot);
}

export function NetworkSettingsSection() {
  const { t } = useT();
  const { toast } = useToast();
  const snapshot = useSettingsStore((s) => s.snapshot);
  const update = useSettingsStore((s) => s.update);
  const network = networkSettingsOf(snapshot);

  const [mode, setMode] = useState<ProxyMode>(network.mode);
  const [hostText, setHostText] = useState(network.host);
  const [portText, setPortText] = useState(String(network.port));
  const [hostError, setHostError] = useState(false);
  const [portError, setPortError] = useState(false);
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef<Promise<unknown>>(Promise.resolve());
  const pendingCountRef = useRef(0);

  useEffect(() => {
    setMode(network.mode);
  }, [network.mode]);

  useEffect(() => {
    setHostText(network.host);
  }, [network.host]);

  useEffect(() => {
    setPortText(String(network.port));
  }, [network.port]);

  const enqueueSave = (
    build: () => NetworkSettings,
    options?: {
      announce?: boolean;
      onSuccess?: () => void;
      onFailure?: () => void;
    },
  ): Promise<boolean> => {
    pendingCountRef.current += 1;
    setBusy(true);
    const task = pendingRef.current.then(async (): Promise<boolean> => {
      const next = build();
      try {
        await update({ network: next });
        if (options?.announce) toast({ title: t('settings.network.saved') });
        options?.onSuccess?.();
        return true;
      } catch (err) {
        toast({
          title: t('errors.settings.updateFailed'),
          description: apiErrorDetail(err),
          variant: 'error',
        });
        options?.onFailure?.();
        return false;
      }
    });
    pendingRef.current = task.then(
      () => undefined,
      () => undefined,
    );
    void task.finally(() => {
      pendingCountRef.current -= 1;
      if (pendingCountRef.current === 0) setBusy(false);
    });
    return task;
  };

  const handleModeChange = async (next: ProxyMode) => {
    if (next === mode) return;
    if (next === 'system') {
      const previous = mode;
      setMode('system');
      setHostError(false);
      setPortError(false);
      const ok = await enqueueSave(() => {
        const current = latestNetwork();
        setHostText(current.host);
        setPortText(String(current.port));
        return { mode: 'system', host: current.host, port: current.port };
      });
      if (!ok) setMode(previous);
      return;
    }

    setMode('custom');
    const trimmedHost = hostText.trim();
    const parsedPort = parsePort(portText);
    const hostValid = isValidProxyHost(trimmedHost);
    if (!hostValid || parsedPort === null) {
      setHostError(!hostValid);
      setPortError(parsedPort === null);
      return;
    }
    setHostError(false);
    setPortError(false);
    const ok = await enqueueSave(() => ({ mode: 'custom', host: trimmedHost, port: parsedPort }));
    if (!ok) setMode(latestNetwork().mode);
  };

  const commitHost = async () => {
    const trimmed = hostText.trim();
    if (!isValidProxyHost(trimmed)) {
      setHostError(true);
      return;
    }
    const parsedPort = parsePort(portText);
    if (parsedPort === null) {
      setPortError(true);
      return;
    }
    setHostError(false);
    setPortError(false);
    const current = latestNetwork();
    if (current.mode === 'custom' && trimmed === current.host && parsedPort === current.port) {
      setHostText(trimmed);
      return;
    }
    await enqueueSave(() => ({ mode: 'custom', host: trimmed, port: parsedPort }), {
      announce: true,
      onSuccess: () => setHostText(trimmed),
      onFailure: () => {
        const latest = latestNetwork();
        setHostText(latest.host);
        setPortText(String(latest.port));
      },
    });
  };

  const commitPort = async () => {
    const parsedPort = parsePort(portText);
    if (parsedPort === null) {
      setPortError(true);
      return;
    }
    const trimmedHost = hostText.trim();
    if (!isValidProxyHost(trimmedHost)) {
      setHostError(true);
      return;
    }
    setHostError(false);
    setPortError(false);
    const current = latestNetwork();
    if (current.mode === 'custom' && trimmedHost === current.host && parsedPort === current.port) {
      setPortText(String(parsedPort));
      return;
    }
    await enqueueSave(() => ({ mode: 'custom', host: trimmedHost, port: parsedPort }), {
      announce: true,
      onSuccess: () => setPortText(String(parsedPort)),
      onFailure: () => {
        const latest = latestNetwork();
        setHostText(latest.host);
        setPortText(String(latest.port));
      },
    });
  };

  const modeOptions: readonly { value: ProxyMode; label: string }[] = [
    { value: 'system', label: t('settings.network.system') },
    { value: 'custom', label: t('settings.network.custom') },
  ];
  const inlineError = t('settings.network.invalid');

  return (
    <section className="settings-card" aria-labelledby="settings-network-title">
      <h2 id="settings-network-title" className="section-title">
        {t('settings.sections.network')}
      </h2>
      <p className="settings-section-hint">{t('settings.network.desc')}</p>
      <div className="settings-rows">
        <div className="settings-row">
          <div className="settings-row-label">
            <span className="settings-label">{t('settings.network.mode')}</span>
          </div>
          <SegmentedControl
            label={t('settings.network.mode')}
            value={mode}
            options={modeOptions}
            onChange={(next) => void handleModeChange(next)}
          />
        </div>

        {mode === 'custom' ? (
          <div className="settings-row settings-row--stack">
            <div className="settings-network-fields">
              <Input
                label={t('settings.network.host')}
                value={hostText}
                placeholder="127.0.0.1"
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                error={hostError ? inlineError : undefined}
                onChange={(event) => {
                  setHostText(event.target.value);
                  if (hostError) setHostError(false);
                }}
                onBlur={() => void commitHost()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void commitHost();
                  }
                }}
              />
              <Input
                label={t('settings.network.port')}
                value={portText}
                inputMode="numeric"
                autoComplete="off"
                disabled={busy}
                error={portError ? inlineError : undefined}
                onChange={(event) => {
                  setPortText(event.target.value);
                  if (portError) setPortError(false);
                }}
                onBlur={() => void commitPort()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void commitPort();
                  }
                }}
              />
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
