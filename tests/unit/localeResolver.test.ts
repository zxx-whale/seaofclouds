import { describe, expect, it } from 'vitest';
import { resolveLanguage, resolveLocale } from '../../src/shared/i18n';

describe('resolveLocale', () => {
  it('maps zh* to zh-CN, including traditional regions', () => {
    expect(resolveLocale(['zh-CN'])).toBe('zh-CN');
    expect(resolveLocale(['zh-TW'])).toBe('zh-CN');
    expect(resolveLocale(['zh-HK'])).toBe('zh-CN');
    expect(resolveLocale(['zh-Hans'])).toBe('zh-CN');
    expect(resolveLocale(['ZH-cn'])).toBe('zh-CN');
  });

  it('maps en* to en-US', () => {
    expect(resolveLocale(['en-US'])).toBe('en-US');
    expect(resolveLocale(['en-GB'])).toBe('en-US');
    expect(resolveLocale(['EN-au'])).toBe('en-US');
  });

  it('falls back to en-US for unsupported languages', () => {
    expect(resolveLocale(['fr-FR'])).toBe('en-US');
    expect(resolveLocale(['ja-JP'])).toBe('en-US');
    expect(resolveLocale(['fr-FR', 'ja-JP'])).toBe('en-US');
  });

  it('picks the first supported language in system order', () => {
    expect(resolveLocale(['fr-FR', 'zh-CN', 'en-US'])).toBe('zh-CN');
    expect(resolveLocale(['ja-JP', 'en-GB', 'zh-CN'])).toBe('en-US');
    expect(resolveLocale(['zh-TW', 'en-US'])).toBe('zh-CN');
    expect(resolveLocale(['fr-FR', 'en-US', 'zh-CN'])).toBe('en-US');
  });

  it('returns en-US for empty input', () => {
    expect(resolveLocale([])).toBe('en-US');
    expect(resolveLocale([''])).toBe('en-US');
  });
});

describe('resolveLanguage', () => {
  it('returns the explicit language setting regardless of system languages', () => {
    expect(resolveLanguage('zh-CN', ['en-US'])).toBe('zh-CN');
    expect(resolveLanguage('en-US', ['zh-CN'])).toBe('en-US');
  });

  it('resolves system to the system languages with en-US fallback', () => {
    expect(resolveLanguage('system', ['zh-TW'])).toBe('zh-CN');
    expect(resolveLanguage('system', ['en-GB'])).toBe('en-US');
    expect(resolveLanguage('system', ['fr-FR'])).toBe('en-US');
    expect(resolveLanguage('system', [])).toBe('en-US');
  });
});
