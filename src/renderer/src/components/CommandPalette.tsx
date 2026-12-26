import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog } from './ui/Dialog';
import { Input } from './ui/Input';
import { useT } from '../i18n/I18nProvider';
import { buildCommands, filterCommands, type CommandItem } from '../lib/commands';
import { cn } from '../lib/cn';

export function CommandPalette() {
  const { t } = useT();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const commands = useMemo(buildCommands, []);
  const results = useMemo(
    () => filterCommands(query, commands, (item) => t(item.labelKey)),
    [query, commands, t],
  );

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const run = (item: CommandItem) => {
    setOpen(false);
    navigate(item.path);
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (results.length ? (index + 1) % results.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (results.length ? (index - 1 + results.length) % results.length : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = results[activeIndex];
      if (item) run(item);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={t('commandPalette.title')}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        inputRef.current?.focus();
      }}
    >
      <div className="form-grid">
        <Input
          ref={inputRef}
          label={t('commandPalette.placeholder')}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onInputKeyDown}
          autoComplete="off"
        />
        <ul className="nav-group-items" role="listbox" aria-label={t('commandPalette.title')}>
          {results.length === 0 ? (
            <li className="form-note">{t('commandPalette.empty')}</li>
          ) : (
            results.map((item, index) => (
              <li key={item.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  className={cn('nav-item', index === activeIndex && 'nav-item--active')}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => run(item)}
                >
                  <span className="nav-label">{t(item.labelKey)}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </Dialog>
  );
}
