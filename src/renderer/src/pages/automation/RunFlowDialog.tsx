import { useEffect, useState } from 'react';
import { Button, Dialog, ErrorNotice, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import {
  apiErrorDetail,
  apiErrorMessage,
  pickFolder,
  type FlowRunDto,
  type FlowTemplateDto,
} from '../../lib/ipc';
import type { MessageKey } from '../../../../shared/i18n';
import { useAutomationStore } from '../../stores/automationStore';

export interface RunFlowDialogProps {
  template: FlowTemplateDto | null;
  onStarted: (run: FlowRunDto) => void;
  onClose: () => void;
}

export function RunFlowDialog({ template, onStarted, onClose }: RunFlowDialogProps) {
  const { t } = useT();
  const { toast } = useToast();
  const runFlow = useAutomationStore((s) => s.runFlow);

  const [instruction, setInstruction] = useState('');
  const [outputDir, setOutputDir] = useState('');
  const [outputDirError, setOutputDirError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [starting, setStarting] = useState(false);
  const [picking, setPicking] = useState(false);

  const templateId = template?.id ?? null;

  useEffect(() => {
    if (!templateId || !template) return;
    setInstruction('');
    setOutputDir(template.outputDir ?? '');
    setOutputDirError(null);
    setSubmitError(null);
    setStarting(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId]);

  const chooseFolder = async () => {
    setPicking(true);
    try {
      const path = await pickFolder();
      if (path) {
        setOutputDir(path);
        setOutputDirError(null);
      }
    } catch (err) {
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setPicking(false);
    }
  };

  const handleStart = async () => {
    if (!template) return;
    if (!outputDir.trim()) {
      setOutputDirError('automation.validation.outputDirRequired');
      return;
    }
    setStarting(true);
    setSubmitError(null);
    try {
      const run = await runFlow({
        templateId: template.id,
        instruction: instruction.trim(),
        outputDir: outputDir.trim(),
      });
      toast({ title: t('automation.runFlow.started') });
      onStarted(run);
    } catch (err) {
      setSubmitError(err);
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setStarting(false);
    }
  };

  const localeLabel = template
    ? t(template.outputLocale === 'zh-CN' ? 'localeBadge.zhCN' : 'localeBadge.enUS')
    : '';

  return (
    <Dialog
      open={template !== null}
      onOpenChange={(next) => {
        if (!next && !starting) onClose();
      }}
      title={t('automation.runFlow.title')}
      contentClassName="dialog-content--wide"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={starting}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={() => void handleStart()} disabled={starting}>
            {starting ? t('common.loading') : t('automation.runFlow.start')}
          </Button>
        </>
      }
    >
      {template ? (
        <div className="form-grid">
          <div className="runflow-summary">
            <p className="runflow-summary-line">
              {t('automation.runFlow.template', { name: template.name })}
            </p>
            <p className="runflow-summary-line">
              {t('automation.runFlow.steps', { count: template.steps.length })}
            </p>
            <p className="runflow-summary-line">
              {t('automation.runFlow.locale', { language: localeLabel })}
            </p>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="runflow-instruction">
              {t('automation.runFlow.instruction')}
            </label>
            <textarea
              id="runflow-instruction"
              className="field-control field-textarea"
              placeholder={t('automation.runFlow.instructionPlaceholder')}
              value={instruction}
              onChange={(event) => setInstruction(event.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="runflow-output-dir">
              {t('automation.runFlow.outputDir')}
            </label>
            <div className="path-picker-row">
              <input
                id="runflow-output-dir"
                className={cn(
                  'field-control',
                  outputDirError && 'field-control--invalid',
                )}
                value={outputDir}
                readOnly
                placeholder={t('automation.form.outputDirPlaceholder')}
                aria-invalid={outputDirError ? true : undefined}
              />
              <Button
                variant="secondary"
                onClick={() => void chooseFolder()}
                disabled={picking || starting}
              >
                {t('automation.runFlow.pickFolder')}
              </Button>
            </div>
            {outputDirError ? (
              <p className="field-error" role="alert">
                {t(outputDirError)}
              </p>
            ) : null}
          </div>

          <ErrorNotice error={submitError} />
        </div>
      ) : null}
    </Dialog>
  );
}
