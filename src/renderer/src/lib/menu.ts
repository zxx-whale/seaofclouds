import type { MessageKey } from '../../../shared/i18n/types';

export type EditAction =
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'delete'
  | 'selectAll';

export interface EditMenuItem {
  action: EditAction;
  key: MessageKey;
  accel: string;
}

// 编辑菜单固定为 7 个标准编辑动作，与主进程 app:edit 白名单一一对应（D10）。
export const EDIT_MENU_ITEMS: readonly EditMenuItem[] = [
  { action: 'undo', key: 'menu.undo', accel: 'Ctrl+Z' },
  { action: 'redo', key: 'menu.redo', accel: 'Ctrl+Y' },
  { action: 'cut', key: 'menu.cut', accel: 'Ctrl+X' },
  { action: 'copy', key: 'menu.copy', accel: 'Ctrl+C' },
  { action: 'paste', key: 'menu.paste', accel: 'Ctrl+V' },
  { action: 'delete', key: 'menu.delete', accel: 'Del' },
  { action: 'selectAll', key: 'menu.selectAll', accel: 'Ctrl+A' },
] as const;

export interface AppMenuItem {
  id: 'settings';
  key: MessageKey;
  danger?: boolean;
}

/** 应用菜单（D10：仅「设置…」，导航到 /settings）。 */
export const APP_MENU_ITEMS: readonly AppMenuItem[] = [
  { id: 'settings', key: 'menu.settings' },
] as const;

export interface AboutMenuItem {
  id: 'about' | 'checkUpdate' | 'quit';
  key: MessageKey;
  shortcut?: string;
  danger?: boolean;
}

// 关于菜单按 D10 仿图 2：关于 seaofclouds / 检查更新… / 退出（Alt+F4）。
export const ABOUT_MENU_ITEMS: readonly AboutMenuItem[] = [
  { id: 'about', key: 'menu.about' },
  { id: 'checkUpdate', key: 'menu.checkUpdate' },
  { id: 'quit', key: 'menu.quit', shortcut: 'Alt+F4', danger: true },
] as const;

const MAC_ACCEL_LABELS: Record<string, string> = {
  'Ctrl+Z': '⌘Z',
  'Ctrl+Y': '⇧⌘Z',
  'Ctrl+X': '⌘X',
  'Ctrl+C': '⌘C',
  'Ctrl+V': '⌘V',
  Del: '⌫',
  'Ctrl+A': '⌘A',
};

// 菜单右侧快捷键提示：macOS 下映射为 ⌘/⇧⌘/⌫，其它平台保持 Ctrl/Del。
export function accelLabel(item: Pick<EditMenuItem, 'accel'> | string, isMac: boolean): string {
  const accel = typeof item === 'string' ? item : item.accel;
  if (!isMac) return accel;
  return MAC_ACCEL_LABELS[accel] ?? accel;
}
