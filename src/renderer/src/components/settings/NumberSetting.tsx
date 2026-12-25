import { useEffect, useState } from 'react';
import { useToast } from '../ui';

interface NumberSettingProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  invalidMessage: string;
  onCommit: (value: number) => Promise<boolean>;
}

// 数值设置行：失焦/回车提交，越界或非整数回退当前值并提示。
export function NumberSetting({
  label,
  value,
  min,
  max,
  unit,
  invalidMessage,
  onCommit,
}: NumberSettingProps) {
  const { toast } = useToast();
  const [text, setText] = useState(String(value));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setText(String(value));
  }, [value]);

  const commit = async () => {
    if (busy) return;
    const trimmed = text.trim();
    const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
      setText(String(value));
      toast({ title: invalidMessage, variant: 'error' });
      return;
    }
    if (parsed === value) {
      setText(String(value));
      return;
    }
    setBusy(true);
    const ok = await onCommit(parsed);
    setBusy(false);
    if (!ok) setText(String(value));
  };

  return (
    <span className="settings-number">
      <input
        type="text"
        inputMode="numeric"
        className="field-control settings-number-input"
        value={text}
        disabled={busy}
        aria-label={label}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void commit();
          }
        }}
      />
      {unit ? <span className="settings-unit">{unit}</span> : null}
    </span>
  );
}
