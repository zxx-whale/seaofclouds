import { useId } from 'react';
import { cn } from '../../lib/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
}

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedControlProps<T>) {
  const name = useId();
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <label
            key={option.value}
            className={cn('segmented-option', active && 'segmented-option--active')}
          >
            <input
              type="radio"
              className="segmented-input"
              name={name}
              value={option.value}
              checked={active}
              onChange={() => onChange(option.value)}
            />
            <span className="segmented-option-text">{option.label}</span>
          </label>
        );
      })}
    </div>
  );
}
