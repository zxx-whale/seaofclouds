import type { MessageKey } from '../../../shared/i18n/types';
import { ROUTE_META } from '../app/routes';

export interface CommandItem {
  id: string;
  path: string;
  labelKey: MessageKey;
}

export function buildCommands(): CommandItem[] {
  return ROUTE_META.map((route) => ({ id: route.path, path: route.path, labelKey: route.titleKey }));
}

export function filterCommands(
  query: string,
  items: readonly CommandItem[],
  labelOf: (item: CommandItem) => string,
): CommandItem[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return items.slice(0, 8);
  return items.filter((item) => {
    const label = labelOf(item).toLowerCase();
    return tokens.every((token) => label.includes(token));
  });
}
