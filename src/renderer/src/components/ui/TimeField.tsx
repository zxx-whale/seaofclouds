import { useEffect, useId, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent } from 'react';
import { Clock } from 'lucide-react';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';

export interface TimeFieldProps {
  label?: string;
  id?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  disabled?: boolean;
}

const HOUR_MAX = 23;
const MINUTE_MAX = 59;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function parseTime(value: string): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(value.trim());
  if (!match) return { hour: 0, minute: 0 };
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return {
    hour: Number.isInteger(hour) && hour >= 0 && hour <= HOUR_MAX ? hour : 0,
    minute: Number.isInteger(minute) && minute >= 0 && minute <= MINUTE_MAX ? minute : 0,
  };
}

function parseUnit(text: string, max: number): number | null {
  if (!/^\d{1,2}$/.test(text)) return null;
  const value = Number(text);
  return value >= 0 && value <= max ? value : null;
}

function wrap(value: number, max: number): number {
  const size = max + 1;
  return ((value % size) + size) % size;
}

export function TimeField({
  label,
  id,
  value,
  onChange,
  error,
  hint,
  disabled,
}: TimeFieldProps) {
  const { t } = useT();
  const autoId = useId();
  const baseId = id ?? autoId;
  const hourId = `${baseId}-hour`;
  const minuteId = `${baseId}-minute`;
  const messageId = `${baseId}-message`;

  const parsed = parseTime(value);
  const [hourText, setHourText] = useState(() => pad(parsed.hour));
  const [minuteText, setMinuteText] = useState(() => pad(parsed.minute));
  const lastEmitted = useRef<string | null>(null);

  useEffect(() => {
    if (value === lastEmitted.current) return;
    const next = parseTime(value);
    setHourText(pad(next.hour));
    setMinuteText(pad(next.minute));
  }, [value]);

  const commit = (hour: number, minute: number): string => {
    const next = `${pad(hour)}:${pad(minute)}`;
    lastEmitted.current = next;
    if (next !== value) onChange(next);
    return next;
  };

  const normalize = () => {
    const current = parseTime(value);
    const hour = parseUnit(hourText, HOUR_MAX) ?? current.hour;
    const minute = parseUnit(minuteText, MINUTE_MAX) ?? current.minute;
    const next = commit(hour, minute);
    setHourText(next.slice(0, 2));
    setMinuteText(next.slice(3, 5));
  };

  const step = (unit: 'hour' | 'minute', delta: number) => {
    const current = parseTime(value);
    const hourDraft = parseUnit(hourText, HOUR_MAX) ?? current.hour;
    const minuteDraft = parseUnit(minuteText, MINUTE_MAX) ?? current.minute;
    const hour = unit === 'hour' ? wrap(hourDraft + delta, HOUR_MAX) : hourDraft;
    const minute = unit === 'minute' ? wrap(minuteDraft + delta, MINUTE_MAX) : minuteDraft;
    const next = commit(hour, minute);
    setHourText(next.slice(0, 2));
    setMinuteText(next.slice(3, 5));
  };

  const handleHourChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    setHourText(digits);
    const hour = parseUnit(digits, HOUR_MAX);
    if (hour !== null) commit(hour, parseTime(value).minute);
  };

  const handleMinuteChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    setMinuteText(digits);
    const minute = parseUnit(digits, MINUTE_MAX);
    if (minute !== null) commit(parseTime(value).hour, minute);
  };

  const handleKeyDown = (unit: 'hour' | 'minute', event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      step(unit, event.key === 'ArrowUp' ? 1 : -1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      normalize();
      return;
    }
    if (
      event.key.length === 1 &&
      !/\d/.test(event.key) &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
    }
  };

  const describedBy = error || hint ? messageId : undefined;
  const commonProps = {
    type: 'text' as const,
    className: 'time-field-input',
    inputMode: 'numeric' as const,
    maxLength: 2,
    autoComplete: 'off',
    disabled,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    onFocus: (event: FocusEvent<HTMLInputElement>) => event.currentTarget.select(),
  };

  return (
    <div className="field">
      {label ? (
        <label className="field-label" htmlFor={hourId}>
          {label}
        </label>
      ) : null}
      <div
        className={cn(
          'time-field',
          error && 'time-field--invalid',
          disabled && 'time-field--disabled',
        )}
        role="group"
        aria-label={label}
      >
        <Clock size={14} strokeWidth={1.5} className="time-field-icon" aria-hidden="true" />
        <input
          {...commonProps}
          id={hourId}
          value={hourText}
          aria-label={t('automation.form.timeHour')}
          onChange={(event) => handleHourChange(event.target.value)}
          onKeyDown={(event) => handleKeyDown('hour', event)}
          onBlur={() => normalize()}
        />
        <span className="time-field-sep" aria-hidden="true">
          :
        </span>
        <input
          {...commonProps}
          id={minuteId}
          value={minuteText}
          aria-label={t('automation.form.timeMinute')}
          onChange={(event) => handleMinuteChange(event.target.value)}
          onKeyDown={(event) => handleKeyDown('minute', event)}
          onBlur={() => normalize()}
        />
      </div>
      {error ? (
        <p id={messageId} className="field-error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="field-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
