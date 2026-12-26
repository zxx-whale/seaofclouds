import { describe, expect, it } from 'vitest';
import { clampSidebarWidth, stepSidebarWidth } from '../../src/renderer/src/lib/sidebar';

describe('侧栏宽度纯函数（1.1）', () => {
  it('clampSidebarWidth 将宽度夹在 200–320 并四舍五入', () => {
    expect(clampSidebarWidth(199)).toBe(200);
    expect(clampSidebarWidth(200)).toBe(200);
    expect(clampSidebarWidth(320)).toBe(320);
    expect(clampSidebarWidth(321)).toBe(320);
    expect(clampSidebarWidth(260.6)).toBe(261);
    expect(clampSidebarWidth(0)).toBe(200);
  });

  it('clampSidebarWidth 对非有限数回退默认值 240', () => {
    expect(clampSidebarWidth(Number.NaN)).toBe(240);
    expect(clampSidebarWidth(Number.POSITIVE_INFINITY)).toBe(240);
    expect(clampSidebarWidth(Number.NEGATIVE_INFINITY)).toBe(240);
  });

  it('stepSidebarWidth 步长 8 且边界不越界', () => {
    expect(stepSidebarWidth(240, 1)).toBe(248);
    expect(stepSidebarWidth(240, -1)).toBe(232);
    expect(stepSidebarWidth(200, -1)).toBe(200);
    expect(stepSidebarWidth(320, 1)).toBe(320);
    expect(stepSidebarWidth(316, 1)).toBe(320);
    expect(stepSidebarWidth(204, -1)).toBe(200);
  });
});
