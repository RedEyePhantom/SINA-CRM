import { describe, expect, it } from 'vitest';
import {
  CLIENT_LIFECYCLE_LABELS_FA,
  CLIENT_LIFECYCLE_STAGES,
  clientInquirySchema,
  clientRecordSchema,
  consultationSchema,
  departmentSchema,
  holidaySchema,
  practiceConfigSchema,
} from '../src/shared/crm/crmTypes.ts';

describe('Phase 3 CRM, Practice Setup & Consultation Schemas', () => {
  it('defines all 11 client lifecycle stages with Persian labels', () => {
    expect(CLIENT_LIFECYCLE_STAGES).toHaveLength(11);
    for (const stage of CLIENT_LIFECYCLE_STAGES) {
      expect(CLIENT_LIFECYCLE_LABELS_FA[stage]).toBeTruthy();
    }
  });

  it('validates practiceConfigSchema bounds and fee integer constraint', () => {
    expect(
      practiceConfigSchema.safeParse({
        specialties: ['دعاوی حقوقی'],
        startHour: '09:00',
        endHour: '17:30',
        workingDays: ['SAT', 'SUN', 'MON', 'TUE', 'WED'],
        defaultConsultationFee: 2000000,
        conflictMatchThreshold: 65,
      }).success,
    ).toBe(true);

    expect(
      practiceConfigSchema.safeParse({
        specialties: ['دعاوی حقوقی'],
        startHour: '09:00',
        endHour: '17:00',
        workingDays: ['SAT'],
        defaultConsultationFee: -100,
        conflictMatchThreshold: 65,
      }).success,
    ).toBe(false);

    expect(
      practiceConfigSchema.safeParse({
        specialties: ['دعاوی حقوقی'],
        startHour: '09:00',
        endHour: '17:00',
        workingDays: ['SAT'],
        defaultConsultationFee: 0,
        conflictMatchThreshold: 25,
      }).success,
    ).toBe(false);
  });

  it('validates departmentSchema and holidaySchema with Jalali Persian digits', () => {
    const dept = departmentSchema.safeParse({ name: 'دپارتمان تجاری', code: 'corp-01' });
    expect(dept.success).toBe(true);
    if (dept.success) expect(dept.data.code).toBe('CORP-01');

    const holiday = holidaySchema.safeParse({
      title: 'عید نوروز',
      jalaliDate: '۱۴۰۵/۰۱/۰۱',
      gregorianDate: '2026-03-21',
      isRecurringAnnual: true,
    });
    expect(holiday.success).toBe(true);
    if (holiday.success) expect(holiday.data.jalaliDate).toBe('1405/01/01');
  });

  it('validates natural/legal client national identifiers and inquiry/consultation forms', () => {
    expect(
      clientRecordSchema.safeParse({
        fullName: 'شرکت توسعه فناوری سینا',
        clientType: 'LEGAL_ENTITY',
        nationalId: '10103245678',
        mobile: '۰۹۱۲۳۴۵۶۷۸۹',
        email: 'info@company.ir',
        organizationName: 'هلدینگ سینا',
        address: 'تهران، خیابان ولیعصر',
        category: 'تجاری',
        lifecycleStage: 'ACTIVE_CLIENT',
        internalNotes: 'یادداشت داخلی تیم',
        followUpDateJalali: '۱۴۰۵/۰۲/۲۰',
      }).success,
    ).toBe(true);

    expect(
      clientRecordSchema.safeParse({
        fullName: 'متقاضی نمونه',
        clientType: 'NATURAL_PERSON',
        nationalId: '0079421791',
        mobile: '',
        email: '',
        organizationName: '',
        address: '',
        category: 'حقیقی',
        lifecycleStage: 'LEAD',
        internalNotes: '',
        followUpDateJalali: '',
      }).success,
    ).toBe(false);

    expect(
      clientInquirySchema.safeParse({
        applicantName: 'مریم رضایی',
        applicantMobile: '۰۹۱۲۱۲۳۴۵۶۷',
        applicantEmail: '',
        applicantNationalId: '',
        subject: 'مشاوره مطالبه وجه',
        opposingPartyName: 'بهرام خسروی',
        relatedOrgName: '',
        summary: 'اختلاف بر سر اجرای قرارداد پیمانکاری ساختمانی',
      }).success,
    ).toBe(true);

    expect(
      consultationSchema.safeParse({
        clientName: 'مریم رضایی',
        consultationType: 'ONLINE',
        consultationStage: 'INITIAL',
        scheduledAtIso: '2026-12-10T10:30:00.000Z',
        durationMinutes: 45,
        feeAmount: 1500000,
        paymentStatus: 'UNPAID',
        notes: 'بررسی اسناد قرارداد',
      }).success,
    ).toBe(true);
  });
});
