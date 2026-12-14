import { toPersianDigits } from './jalali.ts';
import type { LocaleMode } from './locale.ts';

export type CurrencyUnit = 'IRR' | 'IRT';

const CURRENCY_LABELS_FA: Record<CurrencyUnit, string> = {
  IRR: 'ریال',
  IRT: 'تومان',
};

const CURRENCY_LABELS_EN: Record<CurrencyUnit, string> = {
  IRR: 'IRR',
  IRT: 'Toman',
};

export function formatMoney(
  minorAmount: number | bigint,
  unit: CurrencyUnit,
  locale: LocaleMode = 'fa',
): string {
  const normalized = typeof minorAmount === 'bigint' ? minorAmount : Math.trunc(minorAmount);
  if (typeof minorAmount === 'number' && !Number.isSafeInteger(minorAmount)) {
    throw new RangeError(
      locale === 'en'
        ? 'Monetary amounts must be safe integer minor units.'
        : 'مبالغ مالی باید عدد صحیح ایمن باشند.',
    );
  }

  const formattedNumber = new Intl.NumberFormat('en-US').format(normalized);
  if (locale === 'en') {
    return `${formattedNumber} ${CURRENCY_LABELS_EN[unit]}`;
  }
  return `${toPersianDigits(formattedNumber)} ${CURRENCY_LABELS_FA[unit]}`;
}

export function getCurrencyLabel(unit: CurrencyUnit, locale: LocaleMode = 'fa'): string {
  return locale === 'en' ? CURRENCY_LABELS_EN[unit] : CURRENCY_LABELS_FA[unit];
}
