import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../lib/cn';

export interface ContextMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  onSelect: () => void;
}

export interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  label: string;
  items: ContextMenuItem[];
  onClose: () => void;
}

const VIEWPORT_MARGIN = 8;

export function ContextMenu({ open, x, y, label, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const wasOpenRef = useRef(false);
  const [position, setPosition] = useState({ x, y });

  onCloseRef.current = onClose;

  const close = useCallback((restoreFocus: boolean) => {
    onCloseRef.current();
    if (restoreFocus) {
      const trigger = triggerRef.current;
      if (trigger && document.contains(trigger)) trigger.focus();
    }
  }, []);

  // 打开时记住触发元素（用于 Escape 关闭后回焦），并聚焦首个可用项。
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const active = document.activeElement;
      triggerRef.current = active instanceof HTMLElement ? active : null;
    }
    wasOpenRef.current = open;
    if (!open) return;

    const first = menuRef.current?.querySelector<HTMLButtonElement>(
      '[role="menuitem"]:not(:disabled)',
    );
    first?.focus();
  }, [open]);

  // 打开后测量菜单尺寸并按视口 clamp，避免溢出屏幕。
  useLayoutEffect(() => {
    if (!open) {
      setPosition({ x, y });
      return;
    }
    const rect = menuRef.current?.getBoundingClientRect();
    const width = rect?.width ?? 0;
    const height = rect?.height ?? 0;
    const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
    const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
    setPosition({
      x: Math.min(Math.max(x, VIEWPORT_MARGIN), maxX),
      y: Math.min(Math.max(y, VIEWPORT_MARGIN), maxY),
    });
  }, [open, x, y, items.length]);

  useEffect(() => {
    if (!open) return;

    const moveFocus = (delta: 1 | -1) => {
      const list = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ??
          [],
      );
      if (list.length === 0) return;
      const index = list.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        index < 0
          ? delta > 0
            ? 0
            : list.length - 1
          : (index + delta + list.length) % list.length;
      list[next]?.focus();
    };

    const focusEdge = (edge: 'first' | 'last') => {
      const list = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ??
          [],
      );
      if (list.length === 0) return;
      (edge === 'first' ? list[0] : list[list.length - 1])?.focus();
    };

    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveFocus(1);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveFocus(-1);
        return;
      }
      if (event.key === 'Home') {
        event.preventDefault();
        focusEdge('first');
        return;
      }
      if (event.key === 'End') {
        event.preventDefault();
        focusEdge('last');
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        const target = event.target;
        if (target instanceof HTMLButtonElement && target.getAttribute('role') === 'menuitem') {
          event.preventDefault();
          target.click();
        }
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) close(false);
    };
    const onScroll = () => close(false);
    const onResize = () => close(false);
    const onBlur = () => close(false);

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onBlur);
    };
  }, [open, close]);

  if (!open) return null;

  return createPortal(
    <div
      ref={menuRef}
      className={cn('menu-popover', 'context-menu')}
      role="menu"
      aria-label={label}
      style={{ position: 'fixed', left: position.x, top: position.y }}
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="menuitem"
          className="menu-item"
          tabIndex={-1}
          disabled={item.disabled}
          aria-disabled={item.disabled ? true : undefined}
          onClick={() => {
            if (item.disabled) return;
            close(false);
            item.onSelect();
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            {item.icon}
            <span>{item.label}</span>
          </span>
        </button>
      ))}
    </div>,
    document.body,
  );
}
