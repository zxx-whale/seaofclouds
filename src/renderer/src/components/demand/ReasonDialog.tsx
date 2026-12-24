import { useEffect, useId, useState } from 'react';
import { Button, Dialog, ErrorNotice } from '../ui';
import { useT } from '../../i18n/I18nProvider';

export interface ReasonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  label: string;
  placeholder: string;
  confirmLabel: string;
  requiredMessage: string;
  busy?: boolean;
  error?: unknown;
  confirmVariant?: 'primary' | 'danger';
  onSubmit: (reason: string) => void;
}

export function ReasonDialog({
  open,
  onOpenChange,
  title,
  label,
  placeholder,
  confirmLabel,
  requiredMessage,
  busy = false,
  error,
  confirmVariant = 'primary',
  onSubmit,
}: ReasonDialogProps) {
  const { t } = useT();
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setFieldError(null);
    }
  }, [open]);

  const handleSubmit = () => {
    const trimmed = reason.trim();
    if (!trimmed) {
      setFieldError(requiredMessage);
      return;
    }
    setFieldError(null);
    onSubmit(trimmed);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={confirmVariant}
            onClick={handleSubmit}
            disabled={busy}
          >
            {busy ? t('common.loading') : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <div className="field">
          <label className="field-label" htmlFor={inputId}>
            {label}
          </label>
          <textarea
            id={inputId}
            className="field-control field-textarea"
            value={reason}
            placeholder={placeholder}
            onChange={(event) => {
              setReason(event.target.value);
              if (fieldError) setFieldError(null);
            }}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? errorId : undefined}
            autoFocus
          />
          {fieldError ? (
            <p id={errorId} className="field-error" role="alert">
              {fieldError}
            </p>
          ) : null}
        </div>
        <ErrorNotice error={error} />
      </div>
    </Dialog>
  );
}
