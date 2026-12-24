import { translate } from './index';
import type { Locale } from './types';

type DateInput = Date | number | string;

function toDate(value: DateInput): Date {
  return value instanceof Date ? value : new Date(value);
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatDateTime(locale: Locale, date: DateInput): string {
  const d = toDate(date);
  if (Number.isNaN(d.getTime())) return '';
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  if (locale === 'zh-CN') {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${time}`;
  }
  const datePart = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(d);
  return `${datePart} ${time}`;
}

export function formatRelativeTime(
  locale: Locale,
  date: DateInput,
  now: DateInput = Date.now(),
): string {
  const target = toDate(date).getTime();
  const base = toDate(now).getTime();
  if (Number.isNaN(target) || Number.isNaN(base)) return '';

  const diff = target - base;
  const abs = Math.abs(diff);
  if (abs < 60_000) return translate(locale, 'time.justNow');

  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  let value: number;
  let unit: Intl.RelativeTimeFormatUnit;
  if (abs < hour) {
    value = Math.round(diff / minute);
    unit = 'minute';
  } else if (abs < day) {
    value = Math.round(diff / hour);
    unit = 'hour';
  } else if (abs < 30 * day) {
    value = Math.round(diff / day);
    unit = 'day';
  } else if (abs < 365 * day) {
    value = Math.round(diff / (30 * day));
    unit = 'month';
  } else {
    value = Math.round(diff / (365 * day));
    unit = 'year';
  }

  if (value === 0) return translate(locale, 'time.justNow');

  const text = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(value, unit);
  // Chinese Intl output is "3天前"; add the half-width space required by CJK/Latin mixing rules.
  if (locale === 'zh-CN') return text.replace(/(\d)(?![\d\s])/g, '$1 ');
  return text;
}

export function formatNumber(locale: Locale, value: number): string {
  return new Intl.NumberFormat(locale).format(value);
}

export function formatDuration(locale: Locale, ms: number): string {
  const safe = Number.isFinite(ms) && ms > 0 ? ms : 0;
  const zh = locale === 'zh-CN';

  if (safe > 0 && safe < 1000) {
    const rounded = Math.round(safe);
    return zh ? `${rounded} 毫秒` : `${rounded}ms`;
  }

  const totalSeconds = Math.round(safe / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const parts: string[] = [];
  if (hours > 0) parts.push(zh ? `${hours} 小时` : `${hours}h`);
  if (minutes > 0) parts.push(zh ? `${minutes} 分` : `${minutes}m`);
  if (seconds > 0 || parts.length === 0) parts.push(zh ? `${seconds} 秒` : `${seconds}s`);
  return parts.join(' ');
}

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB'] as const;

/**
 * Formats a byte count with 1024-based units (B/KB/MB/GB). Values below 10 use
 * one decimal digit; larger values are rounded to integers. Units are identical
 * in zh-CN and en-US.
 */
export function formatBytes(locale: Locale, bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? Math.floor(bytes) : 0;
  if (safe < 1024) return `${formatNumber(locale, safe)} B`;

  let value = safe;
  let index = 0;
  while (value >= 1024 && index < BYTE_UNITS.length - 1) {
    value /= 1024;
    index += 1;
  }

  if (value < 10) {
    return `${value.toFixed(1)} ${BYTE_UNITS[index]}`;
  }

  let rounded = Math.round(value);
  if (rounded >= 1024 && index < BYTE_UNITS.length - 1) {
    value = rounded / 1024;
    index += 1;
    if (value < 10) return `${value.toFixed(1)} ${BYTE_UNITS[index]}`;
    rounded = Math.round(value);
  }
  return `${formatNumber(locale, rounded)} ${BYTE_UNITS[index]}`;
}
