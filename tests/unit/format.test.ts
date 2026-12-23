import { describe, expect, it } from 'vitest';
import {
  formatDateTime,
  formatDuration,
  formatNumber,
  formatRelativeTime,
} from '../../src/shared/i18n/format';

describe('formatDateTime', () => {
  it('formats zh-CN as YYYY-MM-DD HH:mm:ss in 24-hour time', () => {
    expect(formatDateTime('zh-CN', new Date(2026, 11, 24, 14, 5, 32))).toBe('2026-12-24 14:05:32');
    expect(formatDateTime('zh-CN', new Date(2026, 0, 2, 0, 5, 7))).toBe('2026-01-02 00:05:07');
  });

  it('formats en-US with short month and 24-hour time', () => {
    expect(formatDateTime('en-US', new Date(2026, 11, 24, 14, 5, 32))).toBe('Dec 24, 2026 14:05:32');
    expect(formatDateTime('en-US', new Date(2026, 0, 2, 23, 59, 59))).toBe('Jan 2, 2026 23:59:59');
  });

  it('returns an empty string for invalid dates', () => {
    expect(formatDateTime('zh-CN', new Date('invalid'))).toBe('');
  });
});

describe('formatRelativeTime', () => {
  const now = new Date(2026, 11, 24, 12, 0, 0);

  it('uses the localized just-now label under one minute', () => {
    expect(formatRelativeTime('zh-CN', new Date(now.getTime() - 30_000), now)).toBe('刚刚');
    expect(formatRelativeTime('en-US', new Date(now.getTime() - 30_000), now)).toBe('Just now');
  });

  it('formats past and future times with a space between number and Chinese unit', () => {
    const threeDaysAgo = new Date(now.getTime() - 3 * 86_400_000);
    expect(formatRelativeTime('zh-CN', threeDaysAgo, now)).toBe('3 天前');
    expect(formatRelativeTime('en-US', threeDaysAgo, now)).toBe('3 days ago');

    const threeDaysLater = new Date(now.getTime() + 3 * 86_400_000);
    expect(formatRelativeTime('zh-CN', threeDaysLater, now)).toBe('3 天后');
    expect(formatRelativeTime('en-US', threeDaysLater, now)).toBe('in 3 days');
  });

  it('formats minutes and hours', () => {
    const fiveMinutesAgo = new Date(now.getTime() - 5 * 60_000);
    expect(formatRelativeTime('zh-CN', fiveMinutesAgo, now)).toBe('5 分钟前');
    expect(formatRelativeTime('en-US', fiveMinutesAgo, now)).toBe('5 minutes ago');

    const twoHoursAgo = new Date(now.getTime() - 2 * 3_600_000);
    expect(formatRelativeTime('zh-CN', twoHoursAgo, now)).toBe('2 小时前');
    expect(formatRelativeTime('en-US', twoHoursAgo, now)).toBe('2 hours ago');
  });
});

describe('formatNumber', () => {
  it('groups digits with thousands separators', () => {
    expect(formatNumber('zh-CN', 12480)).toBe('12,480');
    expect(formatNumber('en-US', 12480)).toBe('12,480');
    expect(formatNumber('zh-CN', 1234567.89)).toBe('1,234,567.89');
    expect(formatNumber('en-US', 1234567.89)).toBe('1,234,567.89');
  });

  it('handles zero and negative numbers', () => {
    expect(formatNumber('zh-CN', 0)).toBe('0');
    expect(formatNumber('en-US', -42)).toBe('-42');
  });
});

describe('formatDuration', () => {
  it('formats Chinese durations with CJK/Latin spacing', () => {
    expect(formatDuration('zh-CN', 83_000)).toBe('1 分 23 秒');
    expect(formatDuration('zh-CN', 3_661_000)).toBe('1 小时 1 分 1 秒');
    expect(formatDuration('zh-CN', 45_000)).toBe('45 秒');
    expect(formatDuration('zh-CN', 60_000)).toBe('1 分');
    expect(formatDuration('zh-CN', 3_600_000)).toBe('1 小时');
    expect(formatDuration('zh-CN', 500)).toBe('500 毫秒');
    expect(formatDuration('zh-CN', 0)).toBe('0 秒');
  });

  it('formats English durations compactly', () => {
    expect(formatDuration('en-US', 83_000)).toBe('1m 23s');
    expect(formatDuration('en-US', 3_661_000)).toBe('1h 1m 1s');
    expect(formatDuration('en-US', 45_000)).toBe('45s');
    expect(formatDuration('en-US', 60_000)).toBe('1m');
    expect(formatDuration('en-US', 3_600_000)).toBe('1h');
    expect(formatDuration('en-US', 500)).toBe('500ms');
    expect(formatDuration('en-US', 0)).toBe('0s');
  });
});
