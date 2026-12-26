import { describe, expect, it } from 'vitest';
import {
  ABOUT_MENU_ITEMS,
  APP_MENU_ITEMS,
  EDIT_MENU_ITEMS,
  accelLabel,
} from '../../src/renderer/src/lib/menu';
import { editActionSchema } from '../../src/shared/schemas';

describe('顶栏菜单数据契约（7.4 / D10）', () => {
  it('编辑菜单 7 项与动作、快捷键一一对应', () => {
    expect(EDIT_MENU_ITEMS.map((item) => item.action)).toEqual([
      'undo',
      'redo',
      'cut',
      'copy',
      'paste',
      'delete',
      'selectAll',
    ]);
    expect(EDIT_MENU_ITEMS.map((item) => item.accel)).toEqual([
      'Ctrl+Z',
      'Ctrl+Y',
      'Ctrl+X',
      'Ctrl+C',
      'Ctrl+V',
      'Del',
      'Ctrl+A',
    ]);
    expect(EDIT_MENU_ITEMS.map((item) => item.key)).toEqual([
      'menu.undo',
      'menu.redo',
      'menu.cut',
      'menu.copy',
      'menu.paste',
      'menu.delete',
      'menu.selectAll',
    ]);
  });

  it('accelLabel 在 Windows/Linux 与 macOS 下映射正确', () => {
    expect(EDIT_MENU_ITEMS.map((item) => accelLabel(item, false))).toEqual([
      'Ctrl+Z',
      'Ctrl+Y',
      'Ctrl+X',
      'Ctrl+C',
      'Ctrl+V',
      'Del',
      'Ctrl+A',
    ]);
    expect(EDIT_MENU_ITEMS.map((item) => accelLabel(item, true))).toEqual([
      '⌘Z',
      '⇧⌘Z',
      '⌘X',
      '⌘C',
      '⌘V',
      '⌫',
      '⌘A',
    ]);
  });

  it('应用菜单只有设置项；关于菜单含关于/检查更新/退出（Alt+F4）', () => {
    expect(APP_MENU_ITEMS.map((item) => item.id)).toEqual(['settings']);
    expect(APP_MENU_ITEMS[0]?.key).toBe('menu.settings');
    expect(ABOUT_MENU_ITEMS.map((item) => item.id)).toEqual([
      'about',
      'checkUpdate',
      'quit',
    ]);
    expect(ABOUT_MENU_ITEMS.map((item) => item.key)).toEqual([
      'menu.about',
      'menu.checkUpdate',
      'menu.quit',
    ]);
    expect(ABOUT_MENU_ITEMS.find((item) => item.id === 'quit')?.shortcut).toBe('Alt+F4');
  });

  it('编辑菜单动作集合与共享 editActionSchema 白名单一致', () => {
    expect(new Set(EDIT_MENU_ITEMS.map((item) => item.action))).toEqual(
      new Set(editActionSchema.options),
    );
  });
});
