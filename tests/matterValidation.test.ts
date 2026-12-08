import { describe, expect, it } from 'vitest';
import {
  MATTER_CATEGORIES,
  caseReferenceSchema,
  createMatterSchema,
  matterEventSchema,
  matterNoteSchema,
  matterPartySchema,
  proceedingSchema,
} from '../src/shared/matters/matterTypes.ts';

describe('Phase 4 Matter, Proceeding, CaseReference & Internal Note Validation', () => {
  it('validates distinct temporary matter creation vs formal court CaseReference schemas', () => {
    expect(MATTER_CATEGORIES).toHaveLength(10);

    const tempMatter = createMatterSchema.safeParse({
      title: 'مطالبه خسارت تاخیر تادیه قرارداد تجاری',
      category: 'COMMERCIAL',
      isTemporary: true,
      internalRef: 'tmp-1405-001',
      initialStatus: 'INTAKE',
      priority: 'HIGH',
      primaryClientName: 'شرکت بازرگانی سپهر',
      leadLawyerUid: 'uid_lawyer_1',
      leadLawyerName: 'وکیل علیرضایی',
      clientPortalVisible: false,
    });
    expect(tempMatter.success).toBe(true);
    if (tempMatter.success) {
      expect(tempMatter.data.internalRef).toBe('TMP-1405-001');
      expect(tempMatter.data.isTemporary).toBe(true);
    }

    const proceeding = proceedingSchema.safeParse({
      stage: 'FIRST_INSTANCE',
      title: 'دادرسی بدوی حقوقی',
      courtName: 'مجتمع قضایی شهید بهشتی',
      branchName: 'شعبه ۱۲',
      city: 'تهران',
      status: 'OPEN',
      clientVisible: true,
    });
    expect(proceeding.success).toBe(true);

    const caseRef = caseReferenceSchema.safeParse({
      proceedingId: 'prc_12345',
      officialCaseNumber: '۱۴۰۵۹۱۰۰۰۲۱۰۴۵۱۲',
      courtArchiveNumber: '۰۵۰۱۴۲',
      cmsTrackingCode: '۸۸۴۲۱۰۴۴',
      courtName: 'دادگاه عمومی حقوقی تهران',
      isPrimary: true,
      clientVisible: true,
    });
    expect(caseRef.success).toBe(true);
    if (caseRef.success) {
      expect(caseRef.data.officialCaseNumber).toBe('1405910002104512');
    }
  });

  it('validates matter parties, Jalali timeline events, and staff-only internal notes', () => {
    const validParty = matterPartySchema.safeParse({
      fullName: 'حسین رضایی',
      partyRole: 'OPPOSING_PARTY',
      nationalId: '۰۰۷۹۴۲۱۷۹۲',
      notes: 'خوانده اصلی دعوا',
    });
    expect(validParty.success).toBe(true);

    const badDateEvent = matterEventSchema.safeParse({
      eventType: 'FILING_SUBMITTED',
      title: 'تقدیم دادخواست',
      description: 'ثبت دادخواست از طریق دفتر خدمات الکترونیک قضایی',
      occurredDateJalali: '2026-12-04',
      clientVisible: true,
    });
    expect(badDateEvent.success).toBe(false);

    const goodEvent = matterEventSchema.safeParse({
      eventType: 'FILING_SUBMITTED',
      title: 'تقدیم دادخواست',
      description: 'ثبت دادخواست از طریق دفتر خدمات الکترونیک قضایی',
      occurredDateJalali: '۱۴۰۵/۰۹/۱۳',
      clientVisible: true,
    });
    expect(goodEvent.success).toBe(true);

    const goodNote = matterNoteSchema.safeParse({
      title: 'بررسی دفاع شکلی',
      content: 'مستند به بند ۳ ماده ۸۴ ق.آ.د.م ایراد مرور زمان بررسی شود.',
      isPinned: true,
    });
    expect(goodNote.success).toBe(true);
  });
});
