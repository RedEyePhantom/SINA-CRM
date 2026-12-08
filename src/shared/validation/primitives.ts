import { z } from 'zod';
import { toLatinDigits } from '../localization/jalali.ts';

export function isValidIranianNationalId(raw: string): boolean {
  const digits = toLatinDigits(raw.trim());
  if (!/^\d{10}$/.test(digits)) {
    return false;
  }
  // Reject all identical digits (e.g. 0000000000, 1111111111)
  if (/^(\d)\1{9}$/.test(digits)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(digits[i]) * (10 - i);
  }
  const remainder = sum % 11;
  const checkDigit = Number(digits[9]);
  return remainder < 2 ? checkDigit === remainder : checkDigit === 11 - remainder;
}

export const iranianMobileSchema = z
  .string()
  .trim()
  .transform((val) => toLatinDigits(val))
  .refine((val) => /^09\d{9}$/.test(val), {
    message: 'شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود.',
  });

export const iranianNationalIdSchema = z
  .string()
  .trim()
  .transform((val) => toLatinDigits(val))
  .refine((val) => isValidIranianNationalId(val), {
    message: 'شناسه ملی ۱۰ رقمی معتبر نیست.',
  });

export const nonEmptyPersianTextSchema = (min = 2, max = 160) =>
  z
    .string()
    .trim()
    .min(min, `حداقل ${min} کاراکتر وارد کنید.`)
    .max(max, `حداکثر ${max} کاراکتر مجاز است.`);

export const safeEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('نشانی ایمیل معتبر نیست.');
