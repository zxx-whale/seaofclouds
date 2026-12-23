import { afterEach, describe, expect, it, vi } from 'vitest';
import { messages, translate, type MessageKey } from '../../src/shared/i18n';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('translate basics', () => {
  it('returns localized strings for both locales', () => {
    expect(translate('zh-CN', 'app.name')).toBe('云海');
    expect(translate('en-US', 'app.name')).toBe('Sea of Clouds');
    expect(translate('zh-CN', 'nav.demands')).toBe('历史需求');
    expect(translate('en-US', 'nav.demands')).toBe('History');
    expect(translate('zh-CN', 'tray.quit')).toBe('退出');
    expect(translate('en-US', 'tray.quit')).toBe('Quit');
  });

  it('keeps the brain-map wording verbatim in zh-CN', () => {
    expect(translate('zh-CN', 'demand.validation.denyReasonRequired')).toBe('请填写否决原因');
    expect(translate('zh-CN', 'demand.retry.limitReached')).toBe('已达重试上限，请重新描述需求');
    expect(translate('zh-CN', 'demand.plan.rejectLimitReached')).toBe('方案多次未通过，请重新描述需求');
    expect(translate('zh-CN', 'project.validation.duplicate')).toBe('该项目已在管理列表中');
    expect(translate('zh-CN', 'demand.queue.ahead', { count: 2 })).toBe('排队中，前面还有 2 条');
  });
});

describe('interpolation', () => {
  it('replaces {{name}} placeholders with string and number values', () => {
    expect(translate('zh-CN', 'demand.retry.count', { used: 2, max: 3 })).toBe('已重试 2/3');
    expect(translate('en-US', 'demand.retry.count', { used: 2, max: 3 })).toBe('Retried 2/3');
    expect(translate('zh-CN', 'settings.appearance.language.current', { locale: '简体中文' })).toBe(
      '当前生效：简体中文',
    );
    expect(translate('en-US', 'settings.appearance.language.current', { locale: 'English' })).toBe(
      'Active: English',
    );
  });

  it('keeps special replacement characters literal and does not re-interpolate values', () => {
    expect(translate('en-US', 'demand.retry.count', { used: '$&$1', max: '$$' })).toBe(
      'Retried $&$1/$$',
    );
    expect(translate('en-US', 'demand.retry.count', { used: '{{max}}', max: 3 })).toBe(
      'Retried {{max}}/3',
    );
    expect(translate('en-US', 'settings.appearance.language.current', { locale: '<b>&</b>' })).toBe(
      'Active: <b>&</b>',
    );
  });

  it('keeps the placeholder and logs an error in development when a parameter is missing', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(translate('en-US', 'demand.retry.count', { used: 1 })).toBe('Retried 1/{{max}}');
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('max'));
  });
});

describe('pluralization', () => {
  it('selects en-US .one for 1 and .other for 0, 2, and 11', () => {
    expect(translate('en-US', 'demand.queue.ahead', { count: 1 })).toBe('Queued, 1 ahead');
    expect(translate('en-US', 'demand.queue.ahead', { count: 0 })).toBe('Queued, 0 ahead');
    expect(translate('en-US', 'demand.queue.ahead', { count: 2 })).toBe('Queued, 2 ahead');
    expect(translate('en-US', 'demand.queue.ahead', { count: 11 })).toBe('Queued, 11 ahead');
  });

  it('handles zh-CN counts including 0', () => {
    expect(translate('zh-CN', 'demand.queue.ahead', { count: 0 })).toBe('排队中，前面还有 0 条');
    expect(translate('zh-CN', 'demand.queue.ahead', { count: 1 })).toBe('排队中，前面还有 1 条');
    expect(translate('zh-CN', 'demand.queue.ahead', { count: 2 })).toBe('排队中，前面还有 2 条');
  });

  it('falls back to the base key when no plural variant exists', () => {
    expect(translate('en-US', 'automation.missedRuns', { count: 3 })).toBe(
      '3 scheduled tasks were missed. Run them now?',
    );
    expect(translate('zh-CN', 'automation.missedRuns', { count: 3 })).toBe(
      '有 3 个定时任务错过执行，是否补跑',
    );
  });
});

describe('missing keys', () => {
  it('returns a visible placeholder and logs an error in development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const key = 'missing.devOnly' as MessageKey;
    expect(translate('en-US', key)).toBe('[[missing:missing.devOnly]]');
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('missing.devOnly'));
  });

  it('falls back to zh-CN in production when the locale lacks a key', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const key = 'time.justNow' as MessageKey;
    const table = messages['en-US'] as unknown as Record<string, string>;
    const saved = table[key];
    delete table[key];
    try {
      expect(translate('en-US', key)).toBe('刚刚');
    } finally {
      table[key] = saved;
    }
  });

  it('returns the key and logs once per key in production when both locales lack it', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const key = 'missing.prodOnly' as MessageKey;
    expect(translate('zh-CN', key)).toBe(key);
    expect(translate('zh-CN', key)).toBe(key);
    expect(translate('en-US', key)).toBe(key);
    expect(translate('en-US', key)).toBe(key);
    expect(errorSpy).toHaveBeenCalledTimes(2);
  });
});
