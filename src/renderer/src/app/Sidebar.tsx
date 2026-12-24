import {
  Bot,
  ClipboardList,
  Clock,
  FolderOpen,
  LineChart,
  Settings,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { MessageKey } from '../../../shared/i18n/types';
import { useT } from '../i18n/I18nProvider';
import { formatBalance, isBalanceLow } from '../lib/billing';
import { useBillingStore } from '../stores/billingStore';
import { useSettingsStore } from '../stores/settingsStore';
import { cn } from '../lib/cn';

interface NavItem {
  to: string;
  labelKey: MessageKey;
  icon: LucideIcon;
}

interface NavGroup {
  labelKey: MessageKey;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    labelKey: 'nav.workflow',
    items: [
      { to: '/workflow', labelKey: 'nav.requirements', icon: ClipboardList },
      { to: '/automation', labelKey: 'nav.automation', icon: Clock },
    ],
  },
  {
    labelKey: 'nav.groupManage',
    items: [
      { to: '/projects', labelKey: 'nav.projects', icon: FolderOpen },
      { to: '/agents', labelKey: 'nav.agents', icon: Bot },
    ],
  },
  {
    labelKey: 'nav.groupUsage',
    items: [
      { to: '/usage', labelKey: 'nav.usage', icon: LineChart },
      { to: '/balance', labelKey: 'nav.balance', icon: Wallet },
    ],
  },
];

const SETTINGS_ITEM: NavItem = { to: '/settings', labelKey: 'nav.settings', icon: Settings };

function SidebarLink({
  item,
  alert = false,
  alertTitle,
}: {
  item: NavItem;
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
      className={({ isActive }) =>
        cn('nav-item', isActive && 'nav-item--active', alert && 'nav-item--alert')
      }
    >
      <Icon size={16} strokeWidth={1.5} className="nav-icon" aria-hidden="true" />
      <span className="nav-label">{label}</span>
    </NavLink>
  );
}

export function Sidebar() {
  const { t } = useT();
  const brand = t('app.name');
  const balance = useBillingStore((s) => s.balance);
  const threshold = useSettingsStore((s) => s.snapshot?.balance?.warnThreshold ?? 0);
  const lowItem = balance?.items.find((item) => isBalanceLow(item, threshold));
  const balanceAlert = Boolean(lowItem);
  const alertTitle = lowItem
    ? t('balance.low', { threshold: formatBalance(threshold, lowItem.currency) })
    : undefined;

  return (
    <aside className="sidebar">
      <div className="sidebar-brand" title={brand}>
        {brand}
      </div>
      <nav className="sidebar-nav">
        {NAV_GROUPS.map((group) => (
          <div className="nav-group" key={group.labelKey}>
            <div className="nav-group-label">{t(group.labelKey)}</div>
            <div className="nav-group-items">
              {group.items.map((item) => (
                <SidebarLink
                  key={item.to}
                  item={item}
                  alert={item.to === '/balance' && balanceAlert}
                  alertTitle={item.to === '/balance' ? alertTitle : undefined}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="sidebar-footer">
        <SidebarLink item={SETTINGS_ITEM} />
      </div>
    </aside>
  );
}
