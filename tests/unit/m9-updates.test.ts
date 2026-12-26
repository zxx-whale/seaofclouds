import { describe, expect, it } from 'vitest';
import { deriveUpdateView } from '../../src/renderer/src/lib/updatesView';

describe('deriveUpdateView（7.9 版本更新视图规则）', () => {
  it('not-available 只显示「最新」标签，不显示状态行', () => {
    expect(deriveUpdateView('not-available')).toEqual({
      showLatestTag: true,
      showStateRow: false,
    });
  });

  it('available / downloading / downloaded / error 只显示状态行', () => {
    for (const status of ['available', 'downloading', 'downloaded', 'error']) {
      expect(deriveUpdateView(status)).toEqual({
        showLatestTag: false,
        showStateRow: true,
      });
    }
  });

  it('idle / checking / disabled 都不显示', () => {
    for (const status of ['idle', 'checking', 'disabled', 'unknown']) {
      expect(deriveUpdateView(status)).toEqual({
        showLatestTag: false,
        showStateRow: false,
      });
    }
  });
});
