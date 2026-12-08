import { toPersianDigits } from './jalali.ts';

export type CurrencyUnit = 'IRR' | 'IRT';

const CURRENCY_LABELS: Record<CurrencyUnit, string> = {
  IRR: 'ریال',
  IRT: 'تومان',
};

export function formatMoney(minorAmount: number | bigint, unit: CurrencyUnit): string {
  const normalized = typeof minorAmount === 'bigint' ? minorAmount : Math.trunc(minorAmount);
  if (typeof minorAmount === 'number' && !Number.isSafeInteger(minorAmount)) {
    throw new RangeError('Monetary amounts must be safe integer minor units.');
  }

  const formattedNumber = new Intl.NumberFormat('en-US').format(normalized);
  return `${toPersianDigits(formattedNumber)} ${CURRENCY_LABELS[unit]}`;
}

export function getCurrencyLabel(unit: CurrencyUnit): string {
  return CURRENCY_LABELS[unit];
}
