import { useRef, useState, type KeyboardEvent } from 'react';
import { DEFAULT_SUBMIT_SHORTCUT, normalizeShortcut } from '../../../../shared/shortcuts';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { Button, useToast } from '../ui';

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta']);

export interface ShortcutRecorderProps {
  value: string;
  disabled?: boolean;
  onCommit: (value: string) => Promise<boolean>;
}

export function ShortcutRecorder({ value, disabled, onCommit }: ShortcutRecorderProps) {
  const { t } = useT();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);

  const commit = async (next: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await onCommit(next);
    } finally {
      setBusy(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled || busy) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      setRecording(false);
      inputRef.current?.blur();
      return;
    }
    if (MODIFIER_KEYS.has(event.key)) return;
    const parts: string[] = [];
    if (event.ctrlKey) parts.push('Ctrl');
    if (event.altKey) parts.push('Alt');
    if (event.shiftKey) parts.push('Shift');
    if (event.metaKey) parts.push('Meta');
    parts.push(event.key);
    const normalized = normalizeShortcut(parts.join('+'));
    if (!normalized) {
      toast({ title: t('settings.shortcuts.invalid'), variant: 'error' });
      return;
    }
    setRecording(false);
    inputRef.current?.blur();
    void commit(normalized);
  };

  const locked = Boolean(disabled) || busy;

  return (
    <div className="shortcut-recorder">
      <input
        ref={inputRef}
        type="text"
        readOnly
        className={cn(
          'field-control shortcut-recorder-input',
          recording && 'shortcut-recorder-input--recording',
        )}
        value={value}
        placeholder={t('settings.shortcuts.placeholder')}
        disabled={locked}
        aria-label={t('settings.shortcuts.submitDemand')}
        onFocus={() => setRecording(true)}
        onBlur={() => setRecording(false)}
        onKeyDown={handleKeyDown}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={locked || value === ''}
        onClick={() => void commit('')}
      >
        {t('settings.shortcuts.clear')}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={locked || value === DEFAULT_SUBMIT_SHORTCUT}
        onClick={() => void commit(DEFAULT_SUBMIT_SHORTCUT)}
      >
        {t('settings.shortcuts.reset')}
      </Button>
    </div>
  );
}
