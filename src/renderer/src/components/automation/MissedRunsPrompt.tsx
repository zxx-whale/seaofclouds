import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { apiErrorDetail, apiErrorMessage } from '../../lib/ipc';
import { Button, useToast } from '../../components/ui';
import { useAutomationStore } from '../../stores/automationStore';

export function MissedRunsPrompt() {
  const { t } = useT();
  const { toast } = useToast();
  const missed = useAutomationStore((s) => s.missed);
  const resolveMissed = useAutomationStore((s) => s.resolveMissed);
  const [busy, setBusy] = useState<'run' | 'skip' | null>(null);

  const open = missed.count > 0;

  useEffect(() => {
    if (!open) setBusy(null);
  }, [open]);

  const handleResolve = async (run: boolean) => {
    setBusy(run ? 'run' : 'skip');
    try {
      await resolveMissed(run);
      toast({
        title: run ? t('automation.missed.runToast') : t('automation.missed.skipToast'),
      });
    } catch (err) {
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <DialogPrimitive.Root open={open}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="dialog-overlay" />
        <DialogPrimitive.Content
          className="dialog-content missed-dialog"
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <div className="dialog-header">
            <DialogPrimitive.Title className="dialog-title">
              {t('automation.missed.title')}
            </DialogPrimitive.Title>
          </div>
          <DialogPrimitive.Description className="dialog-description">
            {t('automation.missedRuns', { count: missed.count })}
          </DialogPrimitive.Description>
          {missed.jobs.length > 0 ? (
            <div className="dialog-body">
              <p className="meta-label">{t('automation.missed.jobs')}</p>
              <ul className="missed-job-list">
                {missed.jobs.map((job) => (
                  <li key={job.id}>{job.name}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="dialog-footer">
            <Button
              variant="secondary"
              onClick={() => void handleResolve(false)}
              disabled={busy !== null}
            >
              {t('automation.missed.skip')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleResolve(true)}
              disabled={busy !== null}
            >
              {t('automation.missed.run')}
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
