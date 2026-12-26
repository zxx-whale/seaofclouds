import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import {
  PALETTE_LABEL_KEY,
  PALETTE_SWATCH,
  PALETTE_VALUES,
  type Palette,
} from '../../../../shared/palette';
import type { MessageKey } from '../../../../shared/i18n/types';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';

export interface PalettePickerProps {
  value: Palette;
  onChange: (palette: Palette) => void;
}

// 四套配色单选色卡：role=radiogroup/radio + roving tabindex，方向键即时切换并保存。
export function PalettePicker({ value, onChange }: PalettePickerProps) {
  const { t } = useT();
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(0, PALETTE_VALUES.indexOf(value));
  const [tabIndex, setTabIndex] = useState(selectedIndex);

  useEffect(() => {
    setTabIndex(selectedIndex);
  }, [selectedIndex]);

  const select = (index: number) => {
    const palette = PALETTE_VALUES[index];
    if (!palette) return;
    setTabIndex(index);
    if (palette === value) return;
    onChange(palette);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = PALETTE_VALUES.length;
    let next: number;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = (index + 1) % count;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = (index - 1 + count) % count;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = count - 1;
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      select(index);
      return;
    } else {
      return;
    }
    event.preventDefault();
    select(next);
    buttonsRef.current[next]?.focus();
  };

  return (
    <div
      className="palette-picker"
      role="radiogroup"
      aria-label={t('settings.appearance.palette')}
    >
      {PALETTE_VALUES.map((palette, index) => {
        const checked = palette === value;
        const swatch = PALETTE_SWATCH[palette];
        const label = t(PALETTE_LABEL_KEY[palette] as MessageKey);
        return (
          <button
            key={palette}
            ref={(element) => {
              buttonsRef.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={label}
            className={cn('palette-card')}
            tabIndex={index === tabIndex ? 0 : -1}
            onClick={() => select(index)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            <span className="palette-swatch" aria-hidden="true">
              <i style={{ background: swatch.dark.canvas }} />
              <i style={{ background: swatch.dark.accent }} />
              <i style={{ background: swatch.dark.accentHover }} />
              <i style={{ background: swatch.light.canvas }} />
              <i style={{ background: swatch.light.accent }} />
            </span>
            <span className="palette-name">{label}</span>
            {checked ? (
              <Check
                className="palette-check"
                size={14}
                strokeWidth={2}
                aria-hidden="true"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
