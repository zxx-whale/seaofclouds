import {
  SIDEBAR_DEFAULT,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  SIDEBAR_STEP,
} from '../../../shared/constants';

// 侧栏宽度纯函数：所有入口（拖动/键盘/双击恢复）先过这里，保证持久化值永远落在 200–320。
export function clampSidebarWidth(px: number): number {
  if (!Number.isFinite(px)) return SIDEBAR_DEFAULT;
  const rounded = Math.round(px);
  return Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, rounded));
}

// 键盘左右键按固定步长（8px）调整；边界仍然夹回合法范围。
export function stepSidebarWidth(current: number, delta: -1 | 1): number {
  return clampSidebarWidth(current + delta * SIDEBAR_STEP);
}
