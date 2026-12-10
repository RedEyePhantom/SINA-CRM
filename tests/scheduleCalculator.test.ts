import { describe, expect, it } from 'vitest';
import {
  addJalaliMonths,
  buildJalaliMonthGrid,
  calculateStatutoryDeadlinePreview,
  computeNextTaskDueGregorian,
  detectScheduleConflicts,
  getJalaliPartsFromGregorian,
  isNonWorkingOrHoliday,
  isTaskOverdue,
  stepJalaliMonthAnchor,
} from '../src/shared/schedule/deadlineCalculator.ts';
import {
  createCalendarEventSchema,
  createDeadlineSchema,
  createTaskSchema,
} from '../src/shared/schedule/scheduleTypes.ts';

describe('Jalali Calendar Grid & Date Conversion (Asia/Tehran)', () => {
  it('converts Gregorian dates to accurate Jalali dates and Sat-Fri weekday indices', () => {
    // 2026-03-21 is 1405/01/01 (Nowruz 1405, Saturday)
    const parts = getJalaliPartsFromGregorian('2026-03-21');
    expect(parts.year).toBe(1405);
    expect(parts.month).toBe(1);
    expect(parts.day).toBe(1);
    expect(parts.jalaliYmd).toBe('1405/01/01');
    expect(parts.weekdayCode).toBe('SAT');
  });

  it('builds a full 31-day Farvardin 1405 grid and steps cleanly between months', () => {
    const grid = buildJalaliMonthGrid('2026-03-25', '2026-03-21');
    expect(grid.jalaliYear).toBe(1405);
    expect(grid.jalaliMonth).toBe(1);
    expect(grid.cells).toHaveLength(31);
    expect(grid.leadingEmptyCells).toBe(0); // 1 Farvardin 1405 is Saturday
    expect(grid.cells[0]?.isToday).toBe(true);

    const nextAnchor = stepJalaliMonthAnchor('2026-03-25', 1);
    const nextParts = getJalaliPartsFromGregorian(nextAnchor);
    expect(nextParts.month).toBe(2);
    expect(nextParts.year).toBe(1405);

    const prevAnchor = stepJalaliMonthAnchor('2026-03-25', -1);
    const prevParts = getJalaliPartsFromGregorian(prevAnchor);
    expect(prevParts.month).toBe(12);
    expect(prevParts.year).toBe(1404);
  });
});

describe('Statutory Deadline Calculator & Holiday Rollover', () => {
  it('shifts deadlines landing on Friday or registered firm holidays to the next working day', () => {
    // 2026-03-21 + 6 days = 2026-03-27 (Friday -> must roll to Saturday 2026-03-28)
    const fridayPreview = calculateStatutoryDeadlinePreview({
      baseDateGregorian: '2026-03-21',
      statutoryDays: 6,
      holidays: [],
      workingDays: ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'],
    });
    expect(fridayPreview.rawDueDateGregorian).toBe('2026-03-27');
    expect(fridayPreview.dueDateGregorian).toBe('2026-03-28');
    expect(fridayPreview.holidayAdjusted).toBe(true);
    expect(fridayPreview.verificationNoticeFa).toContain('تایید نهایی وکیل');

    // Also skips a recurring annual holiday falling on the following Saturday
    const chainedPreview = calculateStatutoryDeadlinePreview({
      baseDateGregorian: '2026-03-21',
      statutoryDays: 6,
      holidays: [
        {
          title: 'تعطیلی نمونه موسسه',
          jalaliDate: '1404/01/08',
          gregorianDate: '2025-03-28',
          isRecurringAnnual: true,
        },
      ],
      workingDays: ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'],
    });
    expect(chainedPreview.dueDateGregorian).toBe('2026-03-29');
    expect(chainedPreview.holidayAdjusted).toBe(true);
  });

  it('respects firm workingDays configuration', () => {
    // 2026-03-26 is Thursday
    const check = isNonWorkingOrHoliday(
      '2026-03-26',
      [],
      ['SAT', 'SUN', 'MON', 'TUE', 'WED'],
    );
    expect(check.isHoliday).toBe(true);
  });
});

describe('Recurring Tasks, Overdue Detection & Conflict Detector', () => {
  it('computes next recurring due dates and overdue status accurately', () => {
    expect(computeNextTaskDueGregorian('2026-04-01', 'NONE')).toBeNull();
    expect(computeNextTaskDueGregorian('2026-04-01', 'WEEKLY')).toBe('2026-04-08');
    expect(computeNextTaskDueGregorian('2026-04-01', 'BIWEEKLY')).toBe('2026-04-15');
    // 2026-04-01 is 1405/01/12; +1 exact Jalali month is 1405/02/12 = 2026-05-02 (31-day Farvardin)
    expect(computeNextTaskDueGregorian('2026-04-01', 'MONTHLY')).toBe('2026-05-02');

    // Clamp 31 Shahrivar 1405 (2026-09-22) -> 30 Mehr 1405 (2026-10-22)
    const mehr30 = addJalaliMonths('2026-09-22', 1);
    expect(getJalaliPartsFromGregorian(mehr30).jalaliYmd).toBe('1405/07/30');
    // Clamp 30 Bahman 1405 (2027-02-19) -> 29 Esfand 1405 (common year)
    const esfand29 = addJalaliMonths('2027-02-19', 1);
    expect(getJalaliPartsFromGregorian(esfand29).jalaliYmd).toBe('1405/12/29');

    expect(isTaskOverdue('2026-04-01', 'TODO', '2026-04-02')).toBe(true);
    expect(isTaskOverdue('2026-04-01', 'DONE', '2026-04-02')).toBe(false);
    expect(isTaskOverdue('2026-04-02', 'IN_PROGRESS', '2026-04-02')).toBe(false);
  });

  it('detects overlapping lawyer schedule slots across hearings and consultations without false positives on touching edges', () => {
    const existingSlots = [
      {
        id: 'slot_1',
        title: 'جلسه شعبه ۱۰',
        assignedLawyerUid: 'lawyer_1',
        dateGregorian: '2026-04-05',
        startTime: '09:00',
        endTime: '10:30',
        kindLabel: 'جلسه دادگاه',
      },
    ];

    // Touching edge [10:30, 11:30] should NOT conflict
    const nonOverlapping = detectScheduleConflicts({
      assignedLawyerUid: 'lawyer_1',
      dateGregorian: '2026-04-05',
      startTime: '10:30',
      endTime: '11:30',
      existingSlots,
      holidays: [],
    });
    expect(nonOverlapping.hasConflicts).toBe(false);

    // Overlapping [10:00, 11:00] MUST conflict
    const overlapping = detectScheduleConflicts({
      assignedLawyerUid: 'lawyer_1',
      dateGregorian: '2026-04-05',
      startTime: '10:00',
      endTime: '11:00',
      existingSlots,
      holidays: [],
    });
    expect(overlapping.hasConflicts).toBe(true);
    expect(overlapping.overlappingItems).toHaveLength(1);
  });

  it('validates task, deadline, and calendar event Zod schemas with Persian digit normalization', () => {
    const taskRes = createTaskSchema.safeParse({
      title: 'تهیه لایحه دفاعیه مرحله تجدیدنظر',
      priority: 'HIGH',
      recurrence: 'WEEKLY',
      dueDateGregorian: '۲۰۲۶-۰۴-۱۲',
      dueTime: '۰۹:۳۰',
      assigneeUid: 'uid_lawyer_1',
      assigneeName: 'سارا محمدی',
    });
    expect(taskRes.success).toBe(true);
    if (taskRes.success) {
      expect(taskRes.data.dueDateGregorian).toBe('2026-04-12');
      expect(taskRes.data.dueTime).toBe('09:30');
    }

    const badCal = createCalendarEventSchema.safeParse({
      eventKind: 'COURT_HEARING',
      title: 'جلسه بدوی',
      dateGregorian: '2026-04-12',
      startTime: '11:00',
      endTime: '10:00',
      assignedLawyerUid: 'uid_lawyer_1',
      assignedLawyerName: 'سارا محمدی',
      clientVisible: false,
    });
    expect(badCal.success).toBe(false);

    const goodDl = createDeadlineSchema.safeParse({
      matterId: 'mat_123456',
      sourceType: 'CALCULATED',
      title: 'مهلت تجدیدنظرخواهی',
      baseDateGregorian: '2026-04-01',
      statutoryDays: 20,
      dueDateGregorian: '2026-04-21',
      clientVisible: true,
    });
    expect(goodDl.success).toBe(true);
  });
});
