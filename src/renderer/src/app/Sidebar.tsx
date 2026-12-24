import { Bot, ClipboardList, Clock, FolderOpen, History, Settings } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { MessageKey } from '../../../shared/i18n/types';
import { useT } from '../i18n/I18nProvider';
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
      { to: '/demands', labelKey: 'nav.demands', icon: History },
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
];

const SETTINGS_ITEM: NavItem = { to: '/settings', labelKey: 'nav.settings', icon: Settings };

function SidebarLink({ item }: { item: NavItem }) {
  const { t } = useT();
  const label = t(item.labelKey);
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      title={label}
      className={({ isActive }) => cn('nav-item', isActive && 'nav-item--active')}
    >
      <Icon size={16} strokeWidth={1.5} className="nav-icon" aria-hidden="true" />
      <span className="nav-label">{label}</span>
    </NavLink>
  );
}

export function Sidebar() {
  const { t } = useT();
  const brand = t('app.name');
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
                <SidebarLink key={item.to} item={item} />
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
