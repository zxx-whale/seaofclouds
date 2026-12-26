import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useT } from '../i18n/I18nProvider';
import { apiErrorDetail } from '../lib/ipc';
import {
  ABOUT_MENU_ITEMS,
  APP_MENU_ITEMS,
  EDIT_MENU_ITEMS,
  accelLabel,
  type EditAction,
} from '../lib/menu';
import { useSettingsStore } from '../stores/settingsStore';
import { Button, useToast } from '../components/ui';
import { AboutDialog } from './AboutDialog';

type MenuId = 'app' | 'edit' | 'about';

const MENU_META: readonly { id: MenuId; labelKey: 'menu.application' | 'menu.edit' | 'menu.about' }[] = [
  { id: 'app', labelKey: 'menu.application' },
  { id: 'edit', labelKey: 'menu.edit' },
  { id: 'about', labelKey: 'menu.about' },
];

const NO_DRAG_STYLE = { WebkitAppRegion: 'no-drag' } as unknown as CSSProperties;

export function TopMenuBar() {
  const { t } = useT();
  const { toast } = useToast();
  const navigate = useNavigate();
  const collapsed = useSettingsStore((s) => s.snapshot?.settings?.sidebarCollapsed ?? false);
  const updateSettings = useSettingsStore((s) => s.update);

  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const menusRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Partial<Record<MenuId, HTMLButtonElement | null>>>({});
  // 菜单打开后编辑动作要把焦点还给正文控件（如 textarea），否则 webContents 的复制/粘贴会落在菜单上。
  const lastContentFocusRef = useRef<HTMLElement | null>(null);
  const pendingFocusEdgeRef = useRef<'first' | 'last'>('first');

  const isMac =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad|iPod/i.test(`${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`);

  // 记录最近一次位于菜单之外的焦点元素，供编辑菜单动作前恢复焦点。
  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target !== document.body &&
        !menusRef.current?.contains(target)
      ) {
        lastContentFocusRef.current = target;
      }
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);

  // 打开菜单后聚焦首项/末项；关闭时清理。
  useEffect(() => {
    if (!openMenu) return;
    const items = Array.from(
      popoverRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    const edge = pendingFocusEdgeRef.current;
    pendingFocusEdgeRef.current = 'first';
    const target = edge === 'last' ? items[items.length - 1] : items[0];
    target?.focus();
  }, [openMenu]);

  // 点击菜单外部、窗口失焦、Escape 时关闭；Escape 关闭并把焦点还给触发按钮。
  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menusRef.current?.contains(event.target as Node)) setOpenMenu(null);
    };
    const onWindowBlur = () => setOpenMenu(null);
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      const trigger = triggerRefs.current[openMenu];
      setOpenMenu(null);
      trigger?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const handleToggleSidebar = async () => {
    try {
      await updateSettings({ sidebarCollapsed: !collapsed });
    } catch (err) {
      toast({
        title: t('errors.settings.updateFailed'),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    }
  };

  const withAppApi = () =>
    window.api.app as typeof window.api.app & {
      edit?: (action: EditAction) => Promise<unknown>;
      quit?: () => Promise<unknown>;
    };

  const restoreContentFocus = () => {
    const target = lastContentFocusRef.current;
    if (target && document.contains(target)) target.focus();
  };

  const runEditAction = (action: EditAction) => {
    setOpenMenu(null);
    restoreContentFocus();
    const api = withAppApi();
    if (typeof api.edit === 'function') {
      void Promise.resolve(api.edit(action)).catch(() => {});
    }
  };

  const handleAppAction = (id: 'settings') => {
    setOpenMenu(null);
    if (id === 'settings') navigate('/settings');
  };

  const handleAboutAction = (id: 'about' | 'checkUpdate' | 'quit') => {
    setOpenMenu(null);
    if (id === 'about') {
      setAboutOpen(true);
      return;
    }
    if (id === 'checkUpdate') {
      const check = window.api?.updates?.check;
      if (typeof check === 'function') {
        void Promise.resolve(check()).catch(() => {});
      }
      navigate('/settings');
      return;
    }
    const api = withAppApi();
    if (typeof api.quit === 'function') {
      void Promise.resolve(api.quit()).catch(() => {});
    }
  };

  const handleTriggerClick = (id: MenuId) => {
    setOpenMenu((current) => (current === id ? null : id));
  };

  const handleTriggerKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    id: MenuId,
  ) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    pendingFocusEdgeRef.current = event.key === 'ArrowUp' ? 'last' : 'first';
    setOpenMenu(id);
  };

  const handleItemKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const items = Array.from(
      popoverRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    const index = items.indexOf(event.currentTarget);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(index + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === 'Tab') {
      // Tab 离开菜单：关闭下拉，保持原生 Tab 焦点移动。
      setOpenMenu(null);
    }
  };

  const rawAboutLabel = t('menu.about');
  const aboutMenuLabel = rawAboutLabel.toLowerCase().includes('seaofclouds')
    ? rawAboutLabel.replace(/\s*seaofclouds.*$/i, '').trim() || rawAboutLabel
    : rawAboutLabel;
  const aboutItemLabel = rawAboutLabel.toLowerCase().includes('seaofclouds')
    ? rawAboutLabel
    : `${rawAboutLabel} seaofclouds`;

  const renderPopover = (id: MenuId) => {
    if (openMenu !== id) return null;
    const popoverId = `top-menu-popover-${id}`;
    return (
      <div
        id={popoverId}
        ref={popoverRef}
        className="menu-popover"
        role="menu"
        aria-labelledby={`top-menu-trigger-${id}`}
      >
        {id === 'app'
          ? APP_MENU_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                className="menu-item"
                tabIndex={-1}
                onClick={() => handleAppAction(item.id)}
                onKeyDown={handleItemKeyDown}
              >
                {t(item.key)}
              </button>
            ))
          : null}
        {id === 'edit'
          ? EDIT_MENU_ITEMS.map((item) => (
              <button
                key={item.action}
                type="button"
                role="menuitem"
                className="menu-item"
                tabIndex={-1}
                onClick={() => runEditAction(item.action)}
                onKeyDown={handleItemKeyDown}
              >
                <span>{t(item.key)}</span>
                <span className="menu-shortcut" aria-hidden="true">
                  {accelLabel(item, isMac)}
                </span>
              </button>
            ))
          : null}
        {id === 'about'
          ? ABOUT_MENU_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                className="menu-item"
                tabIndex={-1}
                onClick={() => handleAboutAction(item.id)}
                onKeyDown={handleItemKeyDown}
              >
                <span>{item.id === 'about' ? aboutItemLabel : t(item.key)}</span>
                {item.shortcut ? (
                  <span className="menu-shortcut" aria-hidden="true">
                    {item.shortcut}
                  </span>
                ) : null}
              </button>
            ))
          : null}
      </div>
    );
  };

  return (
    <>
      <div
        className="titlebar-menus"
        ref={menusRef}
        style={NO_DRAG_STYLE}
        onMouseDown={(_event: MouseEvent<HTMLDivElement>) => {
          // 点击菜单按钮前先记住原焦点元素（例如需求输入框）。
          const active = document.activeElement;
          if (
            active instanceof HTMLElement &&
            active !== document.body &&
            !menusRef.current?.contains(active)
          ) {
            lastContentFocusRef.current = active;
          }
        }}
      >
        <Button
          variant="ghost"
          size="sm"
          className="btn--icon titlebar-sidebar-toggle"
          aria-label={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          title={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          onClick={() => void handleToggleSidebar()}
        >
          {collapsed ? (
            <PanelLeftOpen size={16} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <PanelLeftClose size={16} strokeWidth={1.5} aria-hidden="true" />
          )}
        </Button>

        {MENU_META.map((menu) => {
          const open = openMenu === menu.id;
          return (
            <div
              key={menu.id}
              className="menu-anchor"
              style={{ position: 'relative', display: 'inline-flex' }}
            >
              <button
                id={`top-menu-trigger-${menu.id}`}
                ref={(element) => {
                  triggerRefs.current[menu.id] = element;
                }}
                type="button"
                className="menu-btn"
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? `top-menu-popover-${menu.id}` : undefined}
                onClick={() => handleTriggerClick(menu.id)}
                onKeyDown={(event) => handleTriggerKeyDown(event, menu.id)}
              >
                {menu.id === 'about' ? aboutMenuLabel : t(menu.labelKey)}
              </button>
              {renderPopover(menu.id)}
            </div>
          );
        })}
      </div>
      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
    </>
  );
}
