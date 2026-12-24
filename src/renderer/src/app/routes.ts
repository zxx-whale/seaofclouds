import type { MessageKey } from '../../../shared/i18n/types';

interface RouteMeta {
  path: string;
  titleKey: MessageKey;
}

export const ROUTE_META: readonly RouteMeta[] = [
  { path: '/workflow', titleKey: 'nav.requirements' },
  { path: '/automation', titleKey: 'nav.automation' },
  { path: '/projects', titleKey: 'nav.projects' },
  { path: '/agents', titleKey: 'nav.agents' },
  { path: '/cache', titleKey: 'placeholder.cache.title' },
  { path: '/usage', titleKey: 'nav.usage' },
  { path: '/balance', titleKey: 'nav.balance' },
  { path: '/settings', titleKey: 'nav.settings' },
];

export function getRouteTitleKey(pathname: string): MessageKey {
  const match = ROUTE_META.find((route) => pathname === route.path || pathname.startsWith(`${route.path}/`));
  return match ? match.titleKey : 'nav.requirements';
}
