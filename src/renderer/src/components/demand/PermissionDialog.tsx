import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { RISK_TYPE_KEY } from '../../lib/demand';
import { usePermissionStore } from '../../stores/permissionStore';
import { Button, Dialog, ErrorNotice } from '../ui';

function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function PermissionDialog() {
  const { t } = useT();
  const queue = usePermissionStore((s) => s.queue);
  const busy = usePermissionStore((s) => s.busy);
  const respondError = usePermissionStore((s) => s.error);
  const respond = usePermissionStore((s) => s.respond);

  const [now, setNow] = useState(() => Date.now());
  const denyRef = useRef<HTMLButtonElement>(null);
  const autoDeniedIdRef = useRef<string | null>(null);

  const current = queue.length > 0 ? queue[0] : null;
  const currentId = current?.id ?? null;

  useEffect(() => {
    if (!currentId) return;
    setNow(Date.now());
    denyRef.current?.focus();
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [currentId]);

  const expiresMs = current ? new Date(current.expiresAt).getTime() : 0;
  const remainingMs = current && Number.isFinite(expiresMs) ? Math.max(0, expiresMs - now) : 0;

  useEffect(() => {
    if (!current || busy) return;
    if (remainingMs <= 0 && autoDeniedIdRef.current !== current.id) {
      autoDeniedIdRef.current = current.id;
      void respond(false);
    }
  }, [current, busy, remainingMs, respond]);

  const open = current !== null;
  const expired = remainingMs <= 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) void respond(false);
      }}
      title={t('permission.title')}
      description={current ? t('permission.description') : undefined}
      contentClassName="permission-dialog"
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        denyRef.current?.focus();
      }}
      footer={
        <>
          <Button
            ref={denyRef}
            variant="secondary"
            onClick={() => void respond(false)}
            disabled={busy}
          >
            {t('permission.deny')}
          </Button>
          <Button variant="primary" onClick={() => void respond(true)} disabled={busy}>
            {t('permission.allow')}
          </Button>
        </>
      }
    >
      {current ? (
        <div className="permission-body">
          <div className="permission-risk">
            <span className="permission-risk-dot" aria-hidden="true" />
            <span className="permission-risk-label">{t(RISK_TYPE_KEY[current.riskType])}</span>
          </div>
          <dl className="permission-fields">
            <div className="permission-field">
              <dt>{t('permission.operation')}</dt>
              <dd className="permission-value">{current.operation || t('permission.none')}</dd>
            </div>
            {current.command ? (
              <div className="permission-field">
                <dt>{t('permission.command')}</dt>
                <dd className="permission-value permission-code">{current.command}</dd>
              </div>
            ) : null}
            <div className="permission-field">
              <dt>{t('permission.paths')}</dt>
              <dd className="permission-value">
                {current.targetPaths.length > 0 ? (
                  <ul className="permission-paths">
                    {current.targetPaths.map((path, index) => (
                      <li key={`${path}-${index}`}>{path}</li>
                    ))}
                  </ul>
                ) : (
                  t('permission.none')
                )}
              </dd>
            </div>
            <div className="permission-field">
              <dt>{t('permission.agent')}</dt>
              <dd className="permission-value">{current.agentName}</dd>
            </div>
          </dl>
          <p className={cn('permission-countdown', expired && 'permission-countdown--expired')}>
            {expired
              ? t('permission.countdownExpired')
              : t('permission.countdown', { time: formatCountdown(remainingMs) })}
          </p>
          <ErrorNotice error={respondError} />
        </div>
      ) : null}
    </Dialog>
  );
}
