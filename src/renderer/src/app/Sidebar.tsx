import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  BookOpen,
  Bot,
  ClipboardList,
  Database,
  FolderOpen,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { MessageKey } from '../../../shared/i18n/types';
import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_DEFAULT,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
} from '../../../shared/constants';
import { useT } from '../i18n/I18nProvider';
import { formatBalance, hasLowBalance, isBalanceLow } from '../lib/billing';
import { apiErrorDetail } from '../lib/ipc';
import { clampSidebarWidth, stepSidebarWidth } from '../lib/sidebar';
import { useBillingStore } from '../stores/billingStore';
import { useSettingsStore } from '../stores/settingsStore';
import { cn } from '../lib/cn';
import { useToast } from '../components/ui';

interface NavItem {
  to: string;
  labelKey: MessageKey;
  icon: LucideIcon;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/workflow', labelKey: 'nav.requirements', icon: ClipboardList },
  { to: '/projects', labelKey: 'nav.projects', icon: FolderOpen },
  { to: '/agents', labelKey: 'nav.agents', icon: Bot },
  { to: '/knowledge', labelKey: 'nav.knowledge', icon: BookOpen },
  { to: '/cache', labelKey: 'nav.cache', icon: Database },
];

function SidebarLink({
  item,
  collapsed,
  alert = false,
  alertTitle,
}: {
  item: NavItem;
  collapsed: boolean;
  alert?: boolean;
  alertTitle?: string;
}) {
  const { t } = useT();
  const label = t(item.labelKey);
  const Icon = item.icon;
  const title = alert && alertTitle ? `${label} · ${alertTitle}` : label;
  return (
    <NavLink
      to={item.to}
      title={title}
      aria-label={label}
      className={({ isActive }) =>
        cn('nav-item', isActive && 'nav-item--active', alert && 'nav-item--alert')
      }
    >
      <Icon size={16} strokeWidth={1.5} className="nav-icon" aria-hidden="true" />
      {collapsed ? null : <span className="nav-label">{label}</span>}
    </NavLink>
  );
}

export function Sidebar() {
  const { t } = useT();
  const { toast } = useToast();
  const snapshot = useSettingsStore((s) => s.snapshot);
  const updateSettings = useSettingsStore((s) => s.update);
  const balance = useBillingStore((s) => s.balance);
  const threshold = snapshot?.balance?.warnThreshold ?? 0;
  const balanceCurrency = snapshot?.balance?.currency ?? 'cny';
  const collapsed = snapshot?.settings?.sidebarCollapsed ?? false;
  const settingsWidth = snapshot?.settings?.sidebarWidth ?? SIDEBAR_DEFAULT;
  const appVersion = snapshot?.appVersion ?? '';

  const [previewWidth, setPreviewWidth] = useState<number | null>(null);
  const displayWidth = previewWidth ?? settingsWidth;

  const commitTimerRef = useRef<number | null>(null);
  const latestTargetRef = useRef<number | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
    latest: number;
  } | null>(null);

  const clearCommitTimer = () => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
  };

  // 设置快照变化（含保存成功）时同步 CSS 变量；拖动/预览期间不覆盖本地预览值。
  useEffect(() => {
    if (previewWidth === null) {
      document.documentElement.style.setProperty('--sidebar-width', `${settingsWidth}px`);
    }
  }, [settingsWidth, previewWidth]);

  useEffect(() => {
    return () => {
      if (commitTimerRef.current !== null) window.clearTimeout(commitTimerRef.current);
      document.body.classList.remove('is-resizing');
    };
  }, []);

  const applyPreviewWidth = (next: number): number => {
    const clamped = clampSidebarWidth(next);
    setPreviewWidth(clamped);
    document.documentElement.style.setProperty('--sidebar-width', `${clamped}px`);
    return clamped;
  };

  const rollbackToStore = () => {
    latestTargetRef.current = null;
    setPreviewWidth(null);
    const fallback =
      useSettingsStore.getState().snapshot?.settings.sidebarWidth ?? SIDEBAR_DEFAULT;
    document.documentElement.style.setProperty('--sidebar-width', `${fallback}px`);
  };

  const commitWidth = async (rawTarget: number) => {
    const target = clampSidebarWidth(rawTarget);
    const current =
      useSettingsStore.getState().snapshot?.settings.sidebarWidth ?? SIDEBAR_DEFAULT;
    if (target === current) {
      latestTargetRef.current = null;
      setPreviewWidth(null);
      document.documentElement.style.setProperty('--sidebar-width', `${target}px`);
      return;
    }
    try {
      await updateSettings({ sidebarWidth: target });
      if (latestTargetRef.current === target) {
        latestTargetRef.current = null;
        setPreviewWidth(null);
      }
    } catch (err) {
      if (latestTargetRef.current === target) {
        rollbackToStore();
        toast({
          title: t('errors.settings.updateFailed'),
          description: apiErrorDetail(err),
          variant: 'error',
        });
      }
    }
  };

  const scheduleCommit = (target: number) => {
    latestTargetRef.current = target;
    clearCommitTimer();
    commitTimerRef.current = window.setTimeout(() => {
      commitTimerRef.current = null;
      const next = latestTargetRef.current;
      if (next !== null) void commitWidth(next);
    }, 300);
  };

  const handleResizerPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    clearCommitTimer();
    const current = displayWidth;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: current,
      latest: current,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    document.body.classList.add('is-resizing');
    latestTargetRef.current = current;
  };

  const handleResizerPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = clampSidebarWidth(drag.startWidth + (event.clientX - drag.startX));
    drag.latest = next;
    latestTargetRef.current = next;
    setPreviewWidth(next);
    document.documentElement.style.setProperty('--sidebar-width', `${next}px`);
  };

  const finishResizerPointer = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    document.body.classList.remove('is-resizing');
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    latestTargetRef.current = drag.latest;
    void commitWidth(drag.latest);
  };

  const handleResizerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number;
    if (event.key === 'ArrowLeft') next = stepSidebarWidth(displayWidth, -1);
    else if (event.key === 'ArrowRight') next = stepSidebarWidth(displayWidth, 1);
    else if (event.key === 'Home') next = SIDEBAR_MIN;
    else if (event.key === 'End') next = SIDEBAR_MAX;
    else return;
    event.preventDefault();
    if (next === displayWidth) return;
    const clamped = applyPreviewWidth(next);
    scheduleCommit(clamped);
  };

  const handleResizerDoubleClick = () => {
    clearCommitTimer();
    const clamped = applyPreviewWidth(SIDEBAR_DEFAULT);
    latestTargetRef.current = clamped;
    void commitWidth(clamped);
  };

  const lowItem = balance?.items.find((item) => isBalanceLow(item, threshold));
  const balanceAlert = hasLowBalance(balance, threshold);
  const alertTitle = lowItem
    ? t('balance.low', { threshold: formatBalance(threshold, balanceCurrency) })
    : undefined;

  return (
    <aside
      className="sidebar"
      // 折叠态 CSS 由 ipc/appearance 的 data-sidebar 驱动；这里补一份内联宽度兜底，避免样式未就绪时文字挤压。
      style={
        collapsed
          ? { flexBasis: SIDEBAR_COLLAPSED_WIDTH, width: SIDEBAR_COLLAPSED_WIDTH }
          : undefined
      }
    >
      <div
        className="sidebar-top"
        style={collapsed ? { justifyContent: 'center' } : undefined}
      >
        {collapsed ? null : (
          <div className="sidebar-brand">
            <span className="sidebar-brand-name">seaofclouds</span>
            {appVersion ? (
              <span className="sidebar-brand-version">
                {t('sidebar.version', { version: appVersion })}
              </span>
            ) : null}
          </div>
        )}
      </div>
      <nav className="sidebar-nav">
        <div className="nav-group-items">
          {NAV_ITEMS.map((item) => (
            <SidebarLink
              key={item.to}
              item={item}
              collapsed={collapsed}
              alert={item.to === '/agents' && balanceAlert}
              alertTitle={item.to === '/agents' ? alertTitle : undefined}
            />
          ))}
        </div>
      </nav>
      {collapsed ? null : (
        <div
          className="sidebar-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label={t('sidebar.resize')}
          aria-valuemin={SIDEBAR_MIN}
          aria-valuemax={SIDEBAR_MAX}
          aria-valuenow={displayWidth}
          tabIndex={0}
          onPointerDown={handleResizerPointerDown}
          onPointerMove={handleResizerPointerMove}
          onPointerUp={finishResizerPointer}
          onPointerCancel={finishResizerPointer}
          onKeyDown={handleResizerKeyDown}
          onDoubleClick={handleResizerDoubleClick}
        />
      )}
    </aside>
  );
}
