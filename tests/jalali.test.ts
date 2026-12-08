import { describe, expect, it } from 'vitest';
import {
  formatJalaliDate,
  formatJalaliDateTime,
  toLatinDigits,
  toPersianDigits,
} from '../src/shared/localization/jalali.ts';

describe('Jalali & Persian digit utilities', () => {
  it('converts ASCII digits to Persian digits and back', () => {
    expect(toPersianDigits('1405/09/14 - 09:30')).toBe('۱۴۰۵/۰۹/۱۴ - ۰۹:۳۰');
    expect(toLatinDigits('۰۰۷۹۴۲۱۷۹۱')).toBe('0079421791');
    expect(toLatinDigits('٠٩١٢٣٤٥٦٧٨٩')).toBe('09123456789');
  });

  it('formats UTC timestamps to Asia/Tehran Jalali dates', () => {
    const sampleDate = new Date('2026-03-21T10:00:00Z'); // 1 Farvardin 1405
    const formatted = formatJalaliDate(sampleDate);
    expect(formatted).toContain('۱۴۰۵');
    expect(formatted).toContain('فروردین');

    const dateTime = formatJalaliDateTime(sampleDate);
    expect(dateTime).toContain('۱۴۰۵');
  });

  it('handles invalid dates safely', () => {
    expect(formatJalaliDate('not-a-date')).toBe('تاریخ نامعتبر');
  });
});
