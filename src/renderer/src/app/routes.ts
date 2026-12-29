import type { MessageKey } from '../../../shared/i18n/types';

interface RouteMeta {
  path: string;
  titleKey: MessageKey;
  /** 为 true 时 AppShell 不渲染 56px 的 PageHeader（如 /workflow 要直接顶格）。 */
  hideHeader?: boolean;
}

export const ROUTE_META: readonly RouteMeta[] = [
  { path: '/workflow', titleKey: 'nav.requirements', hideHeader: true },
  { path: '/automation', titleKey: 'nav.automation' },
  { path: '/projects', titleKey: 'nav.projects' },
  { path: '/knowledge', titleKey: 'nav.knowledge' },
  { path: '/agents', titleKey: 'nav.agents' },
  { path: '/cache', titleKey: 'nav.cache' },
  { path: '/settings', titleKey: 'nav.settings' },
];

export function getRouteMeta(pathname: string): RouteMeta | undefined {
  return ROUTE_META.find(
    (route) => pathname === route.path || pathname.startsWith(`${route.path}/`),
  );
}

export function getRouteTitleKey(pathname: string): MessageKey {
  return getRouteMeta(pathname)?.titleKey ?? 'nav.requirements';
}

export function shouldHidePageHeader(pathname: string): boolean {
  return getRouteMeta(pathname)?.hideHeader === true;
}
