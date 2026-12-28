import { WEEKDAY_CODES, type WeekdayCode } from '../crm/crmTypes.ts';
import { formatDigits, toLatinDigits } from '../localization/jalali.ts';
import type { LocaleMode } from '../localization/locale.ts';
import type { TaskRecurrence } from './scheduleTypes.ts';

export interface HolidayRuleInput {
  title: string;
  jalaliDate: string;
  gregorianDate: string;
  isRecurringAnnual: boolean;
}

export interface JalaliParts {
  year: number;
  month: number;
  day: number;
  jalaliYmd: string;
  monthNameFa: string;
  monthNameEn: string;
  weekdayCode: WeekdayCode;
}

const JALALI_MONTH_NAMES_EN = [
  'Farvardin',
  'Ordibehesht',
  'Khordad',
  'Tir',
  'Mordad',
  'Shahrivar',
  'Mehr',
  'Aban',
  'Azar',
  'Dey',
  'Bahman',
  'Esfand',
] as const;

export interface JalaliCalendarCell {
  gregorianDate: string;
  jalaliDate: string;
  jalaliDay: number;
  jalaliMonth: number;
  jalaliYear: number;
  weekdayCode: WeekdayCode;
  weekdayIndex: number; // 0 = SAT .. 6 = FRI
  isToday: boolean;
}

export interface JalaliMonthGrid {
  monthTitle: string;
  monthTitleFa: string;
  jalaliYear: number;
  jalaliMonth: number;
  leadingEmptyCells: number;
  cells: JalaliCalendarCell[];
  anchorDateGregorian: string;
}

const JS_DAY_TO_WEEKDAY_CODE: Record<number, WeekdayCode> = {
  6: 'SAT',
  0: 'SUN',
  1: 'MON',
  2: 'TUE',
  3: 'WED',
  4: 'THU',
  5: 'FRI',
};

const WEEKDAY_CODE_TO_INDEX: Record<WeekdayCode, number> = {
  SAT: 0,
  SUN: 1,
  MON: 2,
  TUE: 3,
  WED: 4,
  THU: 5,
  FRI: 6,
};

export function getTodayTehranGregorianYmd(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function addGregorianDays(gregorianYmd: string, deltaDays: number): string {
  const [y, m, d] = gregorianYmd.split('-').map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays, 12, 0, 0));
  return utc.toISOString().slice(0, 10);
}

export function getJalaliPartsFromGregorian(gregorianYmd: string): JalaliParts {
  const [y, m, d] = gregorianYmd.split('-').map(Number);
  const probe = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));

  const enParts = new Intl.DateTimeFormat('en-US-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(probe);

  const faParts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    month: 'long',
  }).formatToParts(probe);

  const jYear = Number(toLatinDigits(enParts.find((p) => p.type === 'year')?.value ?? '1405').replace(/\D/g, ''));
  const jMonth = Number(toLatinDigits(enParts.find((p) => p.type === 'month')?.value ?? '1').replace(/\D/g, ''));
  const jDay = Number(toLatinDigits(enParts.find((p) => p.type === 'day')?.value ?? '1').replace(/\D/g, ''));

  const jalaliYmd = `${String(jYear).padStart(4, '0')}/${String(jMonth).padStart(2, '0')}/${String(jDay).padStart(2, '0')}`;
  const monthNameFa = faParts.find((p) => p.type === 'month')?.value ?? '';
  const monthNameEn = JALALI_MONTH_NAMES_EN[(jMonth - 1 + 12) % 12] ?? String(jMonth);
  const weekdayCode = JS_DAY_TO_WEEKDAY_CODE[probe.getUTCDay()] ?? 'SAT';

  return {
    year: jYear,
    month: jMonth,
    day: jDay,
    jalaliYmd,
    monthNameFa,
    monthNameEn,
    weekdayCode,
  };
}

export function addJalaliMonths(gregorianYmd: string, months: number): string {
  const delta = Math.trunc(months);
  if (delta === 0) {
    return gregorianYmd;
  }

  const start = getJalaliPartsFromGregorian(gregorianYmd);
  const startMonthIndex = start.year * 12 + (start.month - 1);
  const targetMonthIndex = startMonthIndex + delta;
  const targetYear = Math.floor(targetMonthIndex / 12);
  const targetMonth = (((targetMonthIndex % 12) + 12) % 12) + 1;

  // Locate a Gregorian date inside the target Jalali year/month
  let probe = addGregorianDays(gregorianYmd, Math.round(delta * 30.4375));
  for (let i = 0; i < 24; i += 1) {
    const p = getJalaliPartsFromGregorian(probe);
    const pIndex = p.year * 12 + (p.month - 1);
    if (pIndex === targetMonthIndex) {
      break;
    }
    const diffMonths = targetMonthIndex - pIndex;
    probe = addGregorianDays(probe, diffMonths * 29);
  }

  // Snap to Jalali day 1 of the target month
  let day1Gregorian = probe;
  for (let i = 0; i < 35; i += 1) {
    const p = getJalaliPartsFromGregorian(day1Gregorian);
    if (p.year === targetYear && p.month === targetMonth && p.day === 1) {
      break;
    }
    const pIndex = p.year * 12 + (p.month - 1);
    if (pIndex < targetMonthIndex) {
      day1Gregorian = addGregorianDays(day1Gregorian, 1);
    } else if (pIndex > targetMonthIndex) {
      day1Gregorian = addGregorianDays(day1Gregorian, -p.day);
    } else {
      day1Gregorian = addGregorianDays(day1Gregorian, -(p.day - 1));
    }
  }

  // Determine exact Jalali month length (29, 30, or 31 days)
  const day30Candidate = addGregorianDays(day1Gregorian, 29);
  const day30Parts = getJalaliPartsFromGregorian(day30Candidate);
  let maxDaysInTargetMonth = 29;
  if (day30Parts.year === targetYear && day30Parts.month === targetMonth) {
    const day31Candidate = addGregorianDays(day1Gregorian, 30);
    const day31Parts = getJalaliPartsFromGregorian(day31Candidate);
    maxDaysInTargetMonth =
      day31Parts.year === targetYear && day31Parts.month === targetMonth ? 31 : 30;
  }

  const clampedDay = Math.min(start.day, maxDaysInTargetMonth);
  return addGregorianDays(day1Gregorian, clampedDay - 1);
}

export function isNonWorkingOrHoliday(
  gregorianYmd: string,
  holidays: readonly HolidayRuleInput[],
  workingDays: readonly WeekdayCode[] = ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'],
  locale: LocaleMode = 'fa',
): { isHoliday: boolean; reasons: string[] } {
  const parts = getJalaliPartsFromGregorian(gregorianYmd);
  const reasons: string[] = [];

  if (parts.weekdayCode === 'FRI' || !workingDays.includes(parts.weekdayCode)) {
    if (locale === 'en') {
      reasons.push(
        parts.weekdayCode === 'FRI'
          ? 'Friday (Official Holiday)'
          : `Non-working firm day (${parts.weekdayCode})`,
      );
    } else {
      reasons.push(
        parts.weekdayCode === 'FRI' ? 'جمعه (تعطیل رسمی)' : `روز غیرکاری موسسه (${parts.weekdayCode})`,
      );
    }
  }

  const jalaliMonthDay = parts.jalaliYmd.slice(5);
  for (const h of holidays) {
    if (h.gregorianDate === gregorianYmd || (h.isRecurringAnnual && h.jalaliDate.slice(5) === jalaliMonthDay)) {
      reasons.push(locale === 'en' ? `Registered holiday: ${h.title}` : `تعطیل ثبت‌شده: ${h.title}`);
    }
  }

  return {
    isHoliday: reasons.length > 0,
    reasons,
  };
}

export interface CalculatedDeadlinePreview {
  baseDateGregorian: string;
  baseDateJalali: string;
  rawDueDateGregorian: string;
  dueDateGregorian: string;
  dueDateJalali: string;
  holidayAdjusted: boolean;
  adjustedHolidaysNote: string;
  verificationNotice: string;
  verificationNoticeFa: string;
}

export function calculateStatutoryDeadlinePreview(params: {
  baseDateGregorian: string;
  statutoryDays: number;
  holidays: readonly HolidayRuleInput[];
  workingDays?: readonly WeekdayCode[];
  locale?: LocaleMode;
}): CalculatedDeadlinePreview {
  const {
    baseDateGregorian,
    statutoryDays,
    holidays,
    workingDays = ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'],
    locale = 'fa',
  } = params;

  const baseParts = getJalaliPartsFromGregorian(baseDateGregorian);
  const rawDueDateGregorian = addGregorianDays(baseDateGregorian, statutoryDays);

  let current = rawDueDateGregorian;
  const skippedReasons: string[] = [];
  for (let i = 0; i < 14; i += 1) {
    const check = isNonWorkingOrHoliday(current, holidays, workingDays, locale);
    if (!check.isHoliday) {
      break;
    }
    const cParts = getJalaliPartsFromGregorian(current);
    const sep = locale === 'en' ? ', ' : '، ';
    skippedReasons.push(`${formatDigits(cParts.jalaliYmd, locale)} (${check.reasons.join(sep)})`);
    current = addGregorianDays(current, 1);
  }

  const finalParts = getJalaliPartsFromGregorian(current);
  const holidayAdjusted = current !== rawDueDateGregorian;

  const verificationNoticeFa =
    'این محاسبه بر اساس قاعده واردشده و تعطیلات ثبت‌شده انجام شده است و پیش از تایید نهایی وکیل مسئول، قطعی محسوب نمی‌شود.';
  const verificationNoticeEn =
    'This calculation is based on the entered statutory rule and registered holidays, and is not final until verified by responsible counsel.';

  return {
    baseDateGregorian,
    baseDateJalali: baseParts.jalaliYmd,
    rawDueDateGregorian,
    dueDateGregorian: current,
    dueDateJalali: finalParts.jalaliYmd,
    holidayAdjusted,
    adjustedHolidaysNote:
      locale === 'en'
        ? holidayAdjusted
          ? `Moved to the next business day because the due date fell on ${skippedReasons.join(' and ')}.`
          : 'Calculated due date required no holiday shift.'
        : holidayAdjusted
          ? `به دلیل مصادف شدن سررسید با ${skippedReasons.join(' و ')} به اولین روز کاری بعد منتقل شد.`
          : 'تاریخ سررسید بدون نیاز به جابه‌جایی تعطیلات محاسبه شده است.',
    verificationNotice: locale === 'en' ? verificationNoticeEn : verificationNoticeFa,
    verificationNoticeFa,
  };
}

export function computeNextTaskDueGregorian(
  currentGregorianYmd: string,
  recurrence: TaskRecurrence,
): string | null {
  if (recurrence === 'WEEKLY') return addGregorianDays(currentGregorianYmd, 7);
  if (recurrence === 'BIWEEKLY') return addGregorianDays(currentGregorianYmd, 14);
  if (recurrence === 'MONTHLY') return addJalaliMonths(currentGregorianYmd, 1);
  return null;
}

export function isTaskOverdue(
  dueDateGregorian: string,
  status: string,
  todayGregorianYmd: string = getTodayTehranGregorianYmd(),
): boolean {
  if (status === 'DONE' || status === 'CANCELLED') return false;
  return dueDateGregorian < todayGregorianYmd;
}

export interface ScheduledSlotItem {
  id: string;
  title: string;
  assignedLawyerUid: string;
  dateGregorian: string;
  startTime: string;
  endTime: string;
  kindLabel: string;
}

export interface TimeConflictCheckResult {
  hasConflicts: boolean;
  overlappingItems: ScheduledSlotItem[];
  holidayWarnings: string[];
}

export function detectScheduleConflicts(params: {
  assignedLawyerUid: string;
  dateGregorian: string;
  startTime: string;
  endTime: string;
  existingSlots: readonly ScheduledSlotItem[];
  holidays: readonly HolidayRuleInput[];
  workingDays?: readonly WeekdayCode[];
  excludeId?: string;
  locale?: LocaleMode;
}): TimeConflictCheckResult {
  const {
    assignedLawyerUid,
    dateGregorian,
    startTime,
    endTime,
    existingSlots,
    holidays,
    workingDays = ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'],
    excludeId,
    locale = 'fa',
  } = params;

  const overlappingItems = existingSlots.filter((slot) => {
    if (excludeId && slot.id === excludeId) return false;
    if (slot.assignedLawyerUid !== assignedLawyerUid) return false;
    if (slot.dateGregorian !== dateGregorian) return false;
    // Standard half-open overlap check [start, end)
    return slot.startTime < endTime && startTime < slot.endTime;
  });

  const holidayCheck = isNonWorkingOrHoliday(dateGregorian, holidays, workingDays, locale);

  return {
    hasConflicts: overlappingItems.length > 0 || holidayCheck.isHoliday,
    overlappingItems,
    holidayWarnings: holidayCheck.reasons,
  };
}

export function buildJalaliMonthGrid(
  anchorGregorianYmd: string,
  todayGregorianYmd: string = getTodayTehranGregorianYmd(),
  locale: LocaleMode = 'fa',
): JalaliMonthGrid {
  const anchorParts = getJalaliPartsFromGregorian(anchorGregorianYmd);

  // Find the first day of the target Jalali month by stepping backwards from anchor
  let startGregorian = anchorGregorianYmd;
  for (let i = 0; i < 32; i += 1) {
    const p = getJalaliPartsFromGregorian(startGregorian);
    if (p.day === 1) break;
    startGregorian = addGregorianDays(startGregorian, -1);
  }

  const cells: JalaliCalendarCell[] = [];
  for (let offset = 0; offset < 32; offset += 1) {
    const gDate = addGregorianDays(startGregorian, offset);
    const parts = getJalaliPartsFromGregorian(gDate);
    if (parts.month !== anchorParts.month || parts.year !== anchorParts.year) {
      break;
    }
    cells.push({
      gregorianDate: gDate,
      jalaliDate: parts.jalaliYmd,
      jalaliDay: parts.day,
      jalaliMonth: parts.month,
      jalaliYear: parts.year,
      weekdayCode: parts.weekdayCode,
      weekdayIndex: WEEKDAY_CODE_TO_INDEX[parts.weekdayCode] ?? 0,
      isToday: gDate === todayGregorianYmd,
    });
  }

  const monthTitleFa = `${anchorParts.monthNameFa} ${formatDigits(anchorParts.year, 'fa')}`;
  const monthTitle =
    locale === 'en'
      ? `${anchorParts.monthNameEn} ${formatDigits(anchorParts.year, 'en')}`
      : monthTitleFa;

  return {
    monthTitle,
    monthTitleFa,
    jalaliYear: anchorParts.year,
    jalaliMonth: anchorParts.month,
    leadingEmptyCells: cells[0]?.weekdayIndex ?? 0,
    cells,
    anchorDateGregorian: startGregorian,
  };
}

export function stepJalaliMonthAnchor(anchorGregorianYmd: string, direction: -1 | 1): string {
  const current = getJalaliPartsFromGregorian(anchorGregorianYmd);
  let probe = anchorGregorianYmd;
  for (let i = 1; i <= 35; i += 1) {
    probe = addGregorianDays(anchorGregorianYmd, direction * i * 2);
    const next = getJalaliPartsFromGregorian(probe);
    if (next.month !== current.month || next.year !== current.year) {
      // Snap to day 15 of target month to stay safely centered
      for (let j = -15; j <= 15; j += 1) {
        const candidate = addGregorianDays(probe, j);
        const cp = getJalaliPartsFromGregorian(candidate);
        if (cp.month === next.month && cp.year === next.year && cp.day === 15) {
          return candidate;
        }
      }
      return probe;
    }
  }
  return addGregorianDays(anchorGregorianYmd, direction * 30);
}

export const JALALI_WEEKDAY_HEADERS_FA = WEEKDAY_CODES.map((code) => {
  switch (code) {
    case 'SAT':
      return 'شنبه';
    case 'SUN':
      return 'یکشنبه';
    case 'MON':
      return 'دوشنبه';
    case 'TUE':
      return 'سه‌شنبه';
    case 'WED':
      return 'چهارشنبه';
    case 'THU':
      return 'پنج‌شنبه';
    case 'FRI':
      return 'جمعه';
  }
});

export const JALALI_WEEKDAY_HEADERS_EN = WEEKDAY_CODES.map((code) => {
  switch (code) {
    case 'SAT':
      return 'Saturday';
    case 'SUN':
      return 'Sunday';
    case 'MON':
      return 'Monday';
    case 'TUE':
      return 'Tuesday';
    case 'WED':
      return 'Wednesday';
    case 'THU':
      return 'Thursday';
    case 'FRI':
      return 'Friday';
  }
});

export function getJalaliWeekdayHeaders(locale: LocaleMode = 'fa'): readonly string[] {
  return locale === 'en' ? JALALI_WEEKDAY_HEADERS_EN : JALALI_WEEKDAY_HEADERS_FA;
}
