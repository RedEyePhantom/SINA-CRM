import { describe, expect, it } from 'vitest';
import { formatMoney, getCurrencyLabel } from '../src/shared/localization/currency.ts';

describe('Currency formatting (IRR vs IRT)', () => {
  it('formats Rial and Toman explicitly without mixing units', () => {
    expect(formatMoney(15000000, 'IRT')).toBe('۱۵,۰۰۰,۰۰۰ تومان');
    expect(formatMoney(25000000, 'IRR')).toBe('۲۵,۰۰۰,۰۰۰ ریال');
    expect(getCurrencyLabel('IRR')).toBe('ریال');
    expect(getCurrencyLabel('IRT')).toBe('تومان');
  });

  it('supports bigint minor units for precision', () => {
    expect(formatMoney(1000000000000n, 'IRR')).toBe('۱,۰۰۰,۰۰۰,۰۰۰,۰۰۰ ریال');
  });

  it('rejects non-integer floating-point numbers', () => {
    expect(() => formatMoney(12.5, 'IRT')).toThrow(RangeError);
  });
});
