import { describe, expect, it } from 'vitest';
import {
  iranianMobileSchema,
  iranianNationalIdSchema,
  isValidIranianNationalId,
  safeEmailSchema,
} from '../src/shared/validation/primitives.ts';

describe('Validation primitives', () => {
  it('validates Iranian national ID check digits and rejects repeated digits', () => {
    expect(isValidIranianNationalId('0079421792')).toBe(true);
    expect(isValidIranianNationalId('۰۰۷۹۴۲۱۷۹۲')).toBe(true);
    expect(isValidIranianNationalId('1111111111')).toBe(false);
    expect(isValidIranianNationalId('0079421791')).toBe(false);
    expect(isValidIranianNationalId('12345')).toBe(false);
  });

  it('normalizes Persian mobile numbers into Latin 11-digit format', () => {
    const parsed = iranianMobileSchema.parse('۰۹۱۲۳۴۵۶۷۸۹');
    expect(parsed).toBe('09123456789');
    expect(() => iranianMobileSchema.parse('08123456789')).toThrow();
  });

  it('validates national ID schema and email normalization', () => {
    expect(iranianNationalIdSchema.parse('۰۰۷۹۴۲۱۷۹۲')).toBe('0079421792');
    expect(safeEmailSchema.parse('  Lawyer@SinaLegal.IR ')).toBe('lawyer@sinalegal.ir');
  });
});
