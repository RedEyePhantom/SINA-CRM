import { describe, expect, it } from 'vitest';
import {
  evaluateConflictCandidates,
  normalizeIdentifier,
  normalizePersianText,
  normalizePhoneNumber,
  type ConflictCandidateRecord,
} from '../src/shared/crm/conflictMatcher.ts';
import { computeDashboardMetrics } from '../src/shared/dashboard/dashboardMetrics.ts';
import { hasPermission } from '../src/shared/auth/roles.ts';
import {
  buildDeterministicNotificationId,
  buildRecurringTaskDocId,
  buildWorkflowIdempotencyDocId,
  computeConsultationSlotIds,
  formatMatterInternalRef,
  isConflictReviewRecordComplete,
  matchesConflictSubjectIdentity,
  parseIsoToTehranDateTime,
  resolveDeadlineVerificationStatus,
  validateClientLifecycleTransition,
  validateConsultationAvailability,
  verifyConflictEntityBinding,
  workflowMatterCreateSchema,
} from '../src/shared/workflow/workflowTypes.ts';

describe('Block 08 — Workflow Automation Unit Tests', () => {
  describe('Persian/Arabic conflict normalization & screening invariants', () => {
    it('normalizes Arabic variants, Hamza, Teh Marbuta, Alef Maksura, ZWNJ, diacritics, and digits', () => {
      expect(normalizePersianText('أحمد كَريمي‌زاده')).toBe('احمد کریمی زاده');
      expect(normalizePersianText('إبراهيم مؤسسة آفاق')).toBe('ابراهیم موسسه افاق');
      expect(normalizePersianText('يحيى مؤمنی ۱۲۳٤٥')).toBe('یحیی مومنی 12345');
    });

    it('normalizes Iranian mobile numbers across +98, 0098, 10-digit, and Persian digits', () => {
      expect(normalizePhoneNumber('+۹۸ ۹۱۲ ۳۴۵ ۶۷۸۹')).toBe('09123456789');
      expect(normalizePhoneNumber('00989123456789')).toBe('09123456789');
      expect(normalizePhoneNumber('912-345-6789')).toBe('09123456789');
      expect(normalizePhoneNumber('۰۹۱۲ ۳۴۵ ۶۷۸۹')).toBe('09123456789');
    });

    it('normalizes identifiers with Persian/Arabic digits and separators', () => {
      expect(normalizeIdentifier('۰۰۱-۲۳۴۵۶۷-۸')).toBe('0012345678');
      expect(normalizeIdentifier('٠٢٩١٨٤٧٥٦٢')).toBe('0291847562');
    });

    it('matches across CLIENT, INQUIRY, OPPOSING_PARTY, and MATTER without ever auto-clearing or auto-declaring conflict', () => {
      const candidates: ConflictCandidateRecord[] = [
        {
          targetType: 'CLIENT',
          targetId: 'cli_1',
          targetName: 'علی رضایی',
          nationalId: '0012345678',
          mobile: '09123456789',
        },
        {
          targetType: 'INQUIRY',
          targetId: 'inq_1',
          targetName: 'شرکت فناوری البرز',
          organizationName: 'هلدینگ البرز',
        },
        {
          targetType: 'OPPOSING_PARTY',
          targetId: 'opp_1',
          targetName: 'مؤسسة أفق تجارت',
        },
        {
          targetType: 'MATTER',
          targetId: 'mat_1',
          targetName: 'كريمي‌زاده و شركا',
          contextLabel: 'MAT-1405-0007',
        },
      ];

      const res = evaluateConflictCandidates(
        {
          subjectName: 'علی رضائی',
          subjectNationalId: '۰۰۱-۲۳۴۵۶۷-۸',
          subjectMobile: '+98 912 345 6789',
          opposingPartyName: 'موسسه افق تجارت',
          relatedOrgName: 'هلدینگ البرز',
          thresholdPercent: 65,
        },
        candidates,
      );

      expect(res.highestScore).toBe(100);
      expect(res.matches.some((m) => m.targetType === 'CLIENT' && m.targetId === 'cli_1')).toBe(true);
      expect(res.matches.some((m) => m.targetType === 'OPPOSING_PARTY' && m.targetId === 'opp_1')).toBe(true);
      expect(res.matches.some((m) => m.targetType === 'INQUIRY' && m.targetId === 'inq_1')).toBe(true);

      const matterMatch = evaluateConflictCandidates(
        {
          subjectName: 'کریمی زاده و شرکا',
          thresholdPercent: 70,
        },
        candidates,
      );
      expect(matterMatch.matches.some((m) => m.targetType === 'MATTER' && m.targetId === 'mat_1')).toBe(true);
      expect(matterMatch.matches[0]?.targetType).toBe('MATTER');
    });
  });

  describe('Client lifecycle transition guards', () => {
    it('blocks ENGAGEMENT_PENDING and ACTIVE_CLIENT unless conflictCheckStatus is CLEARED', () => {
      for (const status of ['NOT_RUN', 'PENDING_HUMAN_REVIEW'] as const) {
        const res = validateClientLifecycleTransition({
          currentStage: 'CONSULTATION_COMPLETED',
          nextStage: 'ENGAGEMENT_PENDING',
          conflictCheckStatus: status,
          locale: 'en',
        });
        expect(res.valid).toBe(false);
        expect(res.code).toBe('CONFLICT_CHECK_REQUIRED');
      }

      const confirmed = validateClientLifecycleTransition({
        currentStage: 'CONSULTATION_COMPLETED',
        nextStage: 'ACTIVE_CLIENT',
        conflictCheckStatus: 'CONFIRMED_CONFLICT',
        locale: 'fa',
      });
      expect(confirmed.valid).toBe(false);
      expect(confirmed.code).toBe('CONFLICT_CONFIRMED');
    });

    it('allows ENGAGEMENT_PENDING and ACTIVE_CLIENT when conflictCheckStatus is CLEARED and transition is legal', () => {
      expect(
        validateClientLifecycleTransition({
          currentStage: 'CONSULTATION_COMPLETED',
          nextStage: 'ENGAGEMENT_PENDING',
          conflictCheckStatus: 'CLEARED',
        }).valid,
      ).toBe(true);

      expect(
        validateClientLifecycleTransition({
          currentStage: 'ENGAGEMENT_PENDING',
          nextStage: 'ACTIVE_CLIENT',
          conflictCheckStatus: 'CLEARED',
        }).valid,
      ).toBe(true);
    });

    it('rejects illegal jumps like LEAD -> ACTIVE_CLIENT even when conflictCheckStatus is CLEARED', () => {
      const jump = validateClientLifecycleTransition({
        currentStage: 'LEAD',
        nextStage: 'ACTIVE_CLIENT',
        conflictCheckStatus: 'CLEARED',
      });
      expect(jump.valid).toBe(false);
      expect(jump.code).toBe('INVALID_LIFECYCLE_TRANSITION');
    });

    it('rejects illegal non-conflict transitions like ARCHIVED -> ACTIVE_CLIENT', () => {
      const res = validateClientLifecycleTransition({
        currentStage: 'ARCHIVED',
        nextStage: 'ACTIVE_CLIENT',
        conflictCheckStatus: 'CLEARED',
      });
      expect(res.valid).toBe(false);
      expect(res.code).toBe('INVALID_LIFECYCLE_TRANSITION');
    });
  });

  describe('Consultation 15-min slot locks & availability rules', () => {
    it('computes overlapping 15-minute bucket lock IDs for colliding bookings', () => {
      const slotA = computeConsultationSlotIds({
        assignedLawyerUid: 'usr_lawyer_1',
        scheduledAtIso: '2026-06-21T07:00:00.000Z', // 10:30 Tehran
        durationMinutes: 45,
      });
      const slotB = computeConsultationSlotIds({
        assignedLawyerUid: 'usr_lawyer_1',
        scheduledAtIso: '2026-06-21T07:30:00.000Z', // overlaps 11:00–11:15 Tehran
        durationMinutes: 30,
      });
      const slotC = computeConsultationSlotIds({
        assignedLawyerUid: 'usr_lawyer_1',
        scheduledAtIso: '2026-06-21T07:45:00.000Z', // adjacent, no overlap
        durationMinutes: 30,
      });

      expect(slotA).toHaveLength(3);
      expect(slotB).toHaveLength(2);
      expect(slotA.some((id) => slotB.includes(id))).toBe(true);
      expect(slotA.some((id) => slotC.includes(id))).toBe(false);
    });

    it('rejects Friday (non-working day), firm holidays, outside working hours, and overlapping active bookings', () => {
      // 2026-06-19 is a Friday
      const friday = validateConsultationAvailability({
        assignedLawyerUid: 'usr_lawyer_1',
        scheduledAtIso: '2026-06-19T07:00:00.000Z',
        durationMinutes: 45,
        workingDays: ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'],
      });
      expect(friday.available).toBe(false);
      expect(friday.code).toBe('NON_WORKING_DAY');

      // 2026-06-21 is Sunday
      const holiday = validateConsultationAvailability({
        assignedLawyerUid: 'usr_lawyer_1',
        scheduledAtIso: '2026-06-21T07:00:00.000Z',
        durationMinutes: 45,
        holidays: [
          {
            title: 'تعطیل رسمی تستی',
            jalaliDate: '1405/03/31',
            gregorianDate: '2026-06-21',
            isRecurringAnnual: false,
          },
        ],
      });
      expect(holiday.available).toBe(false);
      expect(holiday.code).toBe('HOLIDAY_CONFLICT');

      // 03:00Z = 06:30 Tehran (outside 08:00–19:00)
      const early = validateConsultationAvailability({
        assignedLawyerUid: 'usr_lawyer_1',
        scheduledAtIso: '2026-06-21T03:00:00.000Z',
        durationMinutes: 45,
        startHour: '08:00',
        endHour: '19:00',
      });
      expect(early.available).toBe(false);
      expect(early.code).toBe('OUTSIDE_WORKING_HOURS');

      // Overlap with existing scheduled consultation
      const overlap = validateConsultationAvailability({
        assignedLawyerUid: 'usr_lawyer_1',
        scheduledAtIso: '2026-06-21T07:15:00.000Z',
        durationMinutes: 30,
        existingConsultations: [
          {
            consultationId: 'con_existing',
            assignedLawyerUid: 'usr_lawyer_1',
            scheduledAtIso: '2026-06-21T07:00:00.000Z',
            durationMinutes: 45,
            status: 'SCHEDULED',
          },
        ],
      });
      expect(overlap.available).toBe(false);
      expect(overlap.code).toBe('SLOT_ALREADY_BOOKED');
      expect(overlap.conflictingConsultationId).toBe('con_existing');

      // Cancelled consultation does NOT block booking
      const afterCancel = validateConsultationAvailability({
        assignedLawyerUid: 'usr_lawyer_1',
        scheduledAtIso: '2026-06-21T07:15:00.000Z',
        durationMinutes: 30,
        existingConsultations: [
          {
            consultationId: 'con_cancelled',
            assignedLawyerUid: 'usr_lawyer_1',
            scheduledAtIso: '2026-06-21T07:00:00.000Z',
            durationMinutes: 45,
            status: 'CANCELLED',
          },
        ],
      });
      expect(afterCancel.available).toBe(true);
    });

    it('parses ISO timestamps in Asia/Tehran timezone', () => {
      const parts = parseIsoToTehranDateTime('2026-06-21T07:00:00.000Z');
      expect(parts).not.toBeNull();
      expect(parts?.dateGregorian).toBe('2026-06-21');
      expect(parts?.startTime).toBe('10:30');
      expect(parts?.weekdayCode).toBe('SUN');
    });
  });

  describe('Deterministic refs, IDs & deadline verification statuses', () => {
    it('formats sequential firm-scoped matter internal references cleanly', () => {
      expect(formatMatterInternalRef('۱۴۰۵', 1, false)).toBe('MAT-1405-0001');
      expect(formatMatterInternalRef(1405, 42, true)).toBe('TMP-1405-0042');
      expect(formatMatterInternalRef(1405, 12345, false)).toBe('MAT-1405-12345');
    });

    it('resolves deadline verification status honestly', () => {
      expect(resolveDeadlineVerificationStatus({ sourceType: 'CALCULATED', isVerified: false })).toBe(
        'CALCULATED_UNVERIFIED',
      );
      expect(resolveDeadlineVerificationStatus({ sourceType: 'MANUAL', isVerified: false })).toBe(
        'MANUAL_UNVERIFIED',
      );
      expect(resolveDeadlineVerificationStatus({ sourceType: 'CALCULATED', isVerified: true })).toBe(
        'HUMAN_VERIFIED',
      );
    });

    it('produces stable deterministic IDs for idempotency keys, notifications, and recurring tasks', () => {
      expect(buildWorkflowIdempotencyDocId('INQUIRY_CREATE', 'req-001')).toBe(
        buildWorkflowIdempotencyDocId('INQUIRY_CREATE', 'req-001'),
      );
      expect(buildWorkflowIdempotencyDocId('INQUIRY_CREATE', 'req-001')).not.toBe(
        buildWorkflowIdempotencyDocId('INQUIRY_CREATE', 'req-002'),
      );
      expect(buildDeterministicNotificationId('evt_abc', 'usr_1')).toBe(
        buildDeterministicNotificationId('evt_abc', 'usr_1'),
      );
      expect(buildDeterministicNotificationId('evt_abc', 'usr_1')).not.toBe(
        buildDeterministicNotificationId('evt_abc', 'usr_2'),
      );
      expect(buildRecurringTaskDocId('tsk_1', '2026-07-01')).toMatch(/^tsk_rec_[0-9a-f]{16}$/);
    });
  });

  describe('Dashboard live work queue metrics', () => {
    it('computes accurate workQueues counts from live records', () => {
      const metrics = computeDashboardMetrics({
        todayGregorian: '2026-06-21',
        matters: [
          { matterId: 'm1', status: 'ACTIVE', priority: 'HIGH', leadLawyerUid: '', leadLawyerName: '' },
          { matterId: 'm2', status: 'ACTIVE', priority: 'NORMAL', leadLawyerUid: 'u1', leadLawyerName: 'وکیل' },
        ],
        clients: [
          { clientId: 'c1', fullName: 'الف', category: 'حقوقی', lifecycleStage: 'INITIAL_REVIEW' },
          { clientId: 'c2', fullName: 'ب', category: 'تجاری', lifecycleStage: 'ENGAGEMENT_PENDING' },
          { clientId: 'c3', fullName: 'پ', category: 'کیفری', lifecycleStage: 'ACTIVE_CLIENT' },
        ],
        tasks: [
          {
            taskId: 't1',
            title: 'وظیفه سررسیدگذشته',
            status: 'TODO',
            priority: 'HIGH',
            dueDateGregorian: '2026-06-19',
            dueDateJalali: '1405/03/29',
            assigneeUid: '',
            assigneeName: '',
          },
          {
            taskId: 't2',
            title: 'وظیفه باز',
            status: 'IN_PROGRESS',
            priority: 'NORMAL',
            dueDateGregorian: '2026-06-25',
            dueDateJalali: '1405/04/04',
            assigneeUid: 'u1',
            assigneeName: 'وکیل',
          },
        ],
        deadlines: [
          {
            deadlineId: 'd1',
            title: 'مهلت تجدیدنظر',
            status: 'OPEN',
            isVerified: false,
            dueDateGregorian: '2026-06-23',
            dueDateJalali: '1405/04/02',
            matterInternalRef: 'MAT-1405-0001',
            sourceType: 'CALCULATED',
          },
        ],
        calendarEvents: [],
        invoices: [],
        expenses: [],
        memberships: [{ uid: 'u1', memberDisplayName: 'وکیل', roles: ['LAWYER'], status: 'ACTIVE' }],
        conflictChecks: [
          { checkId: 'cf1', reviewStatus: 'PENDING_HUMAN_REVIEW' },
          { checkId: 'cf2', reviewStatus: 'CLEARED' },
        ],
        aiDrafts: [{ draftId: 'dr1', status: 'PENDING_LAWYER_REVIEW' }],
        inquiries: [
          { inquiryId: 'inq1', status: 'NEW' },
          { inquiryId: 'inq2', status: 'CONFLICT_REVIEW' },
        ],
        consultations: [
          { consultationId: 'co1', status: 'SCHEDULED', scheduledAtIso: '2026-06-22T07:00:00.000Z' },
          { consultationId: 'co2', status: 'CANCELLED', scheduledAtIso: '2026-06-22T09:00:00.000Z' },
          { consultationId: 'co3', status: 'SCHEDULED', scheduledAtIso: '2026-06-18T07:00:00.000Z' },
        ],
      });

      expect(metrics.workQueues.newInquiriesCount).toBe(1);
      expect(metrics.workQueues.pendingConflictsCount).toBe(1);
      expect(metrics.workQueues.upcomingConsultationsCount).toBe(1);
      expect(metrics.workQueues.unassignedMattersCount).toBe(1);
      expect(metrics.workQueues.unassignedTasksCount).toBe(1);
      expect(metrics.workQueues.overdueTasksCount).toBe(1);
      expect(metrics.workQueues.upcomingDeadlinesCount).toBe(1);
      expect(metrics.workQueues.pendingApprovalsCount).toBe(3);
      expect(metrics.workQueues.onboardingInProgressCount).toBe(2);
    });
  });

  describe('Block 08 Remediation 01 — conflict binding, identity, completeness & matter schema guards', () => {
    it('enforces normalized subject identity matching and rejects mismatched identifiers', () => {
      const checkDoc = {
        subjectName: 'أحمد كَريمي‌زاده',
        subjectNationalId: '۰۰۱-۲۳۴۵۶۷-۸',
        subjectMobile: '+98 912 345 6789',
        subjectEmail: 'Ahmad@Example.IR',
      };
      expect(
        matchesConflictSubjectIdentity(checkDoc, {
          fullName: 'احمد کریمی زاده',
          nationalId: '0012345678',
          mobile: '09123456789',
          email: 'ahmad@example.ir',
        }).valid,
      ).toBe(true);

      expect(
        matchesConflictSubjectIdentity(checkDoc, {
          fullName: 'رضا کریمی',
        }).code,
      ).toBe('CONFLICT_CHECK_IDENTITY_MISMATCH');

      expect(
        matchesConflictSubjectIdentity(checkDoc, {
          fullName: 'احمد کریمی زاده',
          nationalId: '9999999999',
        }).code,
      ).toBe('CONFLICT_CHECK_IDENTITY_MISMATCH');

      expect(
        matchesConflictSubjectIdentity(checkDoc, {
          fullName: 'احمد کریمی زاده',
          mobile: '09199999999',
        }).code,
      ).toBe('CONFLICT_CHECK_IDENTITY_MISMATCH');

      expect(
        matchesConflictSubjectIdentity(checkDoc, {
          fullName: 'احمد کریمی زاده',
          email: 'other@example.ir',
        }).code,
      ).toBe('CONFLICT_CHECK_IDENTITY_MISMATCH');
    });

    it('rejects unbound or cross-entity conflict check links', () => {
      expect(
        verifyConflictEntityBinding(
          {},
          { expectedClientId: 'cli_a', expectedIdentity: { fullName: 'الف' } },
        ).code,
      ).toBe('CONFLICT_CHECK_UNBOUND');

      expect(
        verifyConflictEntityBinding(
          { linkedClientId: 'cli_a' },
          { expectedClientId: 'cli_b', expectedIdentity: { fullName: 'ب' } },
        ).code,
      ).toBe('CONFLICT_CHECK_ENTITY_MISMATCH');

      expect(
        verifyConflictEntityBinding(
          { linkedInquiryId: 'inq_a' },
          { expectedInquiryId: 'inq_b', expectedIdentity: { fullName: 'ب' } },
        ).code,
      ).toBe('CONFLICT_CHECK_ENTITY_MISMATCH');

      expect(
        verifyConflictEntityBinding(
          { linkedConsultationId: 'con_a' },
          { expectedConsultationId: 'con_b', expectedIdentity: { fullName: 'ب' } },
        ).code,
      ).toBe('CONFLICT_CHECK_ENTITY_MISMATCH');

      expect(
        verifyConflictEntityBinding(
          { linkedClientId: 'cli_a' },
          { expectedClientId: 'cli_a', expectedIdentity: { fullName: 'الف' } },
        ).valid,
      ).toBe(true);
    });

    it('requires complete human review record metadata on CLEARED checks', () => {
      expect(
        isConflictReviewRecordComplete({
          reviewStatus: 'CLEARED',
          reviewedByUid: 'usr_lawyer',
          reviewedAt: '2026-06-21T08:00:00.000Z',
          reviewNotes: 'تعارض منافعی احراز نشد.',
        }),
      ).toBe(true);

      expect(
        isConflictReviewRecordComplete({
          reviewStatus: 'CLEARED',
          reviewedByUid: '',
          reviewedAt: '2026-06-21T08:00:00.000Z',
          reviewNotes: 'تایید شد',
        }),
      ).toBe(false);

      expect(
        isConflictReviewRecordComplete({
          reviewStatus: 'CLEARED',
          reviewedByUid: 'usr_lawyer',
          reviewedAt: undefined,
          reviewNotes: 'تایید شد',
        }),
      ).toBe(false);

      expect(
        isConflictReviewRecordComplete({
          reviewStatus: 'CLEARED',
          reviewedByUid: 'usr_lawyer',
          reviewedAt: '2026-06-21T08:00:00.000Z',
          reviewNotes: 'ok',
        }),
      ).toBe(false);
    });

    it('hardens workflowMatterCreateSchema and restricts matter.temporary.create to authorized senior roles', () => {
      const base = {
        firmId: 'firm_1',
        title: 'پرونده مطالبه خسارت',
        category: 'CIVIL' as const,
        primaryClientName: 'موکل آزمایشی',
        leadLawyerUid: 'usr_lawyer',
        leadLawyerName: 'وکیل پرونده',
      };

      expect(workflowMatterCreateSchema.safeParse({ ...base, isTemporary: false }).success).toBe(false);
      expect(workflowMatterCreateSchema.safeParse({ ...base, isTemporary: true }).success).toBe(false);
      expect(
        workflowMatterCreateSchema.safeParse({
          ...base,
          isTemporary: true,
          internalMatterReason: 'بررسی اولیه اسناد داخلی موسسه',
          clientPortalVisible: true,
        }).success,
      ).toBe(false);
      expect(
        workflowMatterCreateSchema.safeParse({
          ...base,
          isTemporary: true,
          internalMatterReason: 'بررسی اولیه اسناد داخلی موسسه',
          clientPortalVisible: false,
        }).success,
      ).toBe(true);

      expect(hasPermission(['FIRM_OWNER'], 'matter.temporary.create')).toBe(true);
      expect(hasPermission(['FIRM_ADMIN'], 'matter.temporary.create')).toBe(true);
      expect(hasPermission(['SENIOR_LAWYER'], 'matter.temporary.create')).toBe(true);
      expect(hasPermission(['LAWYER'], 'matter.temporary.create')).toBe(false);
      expect(hasPermission(['SECRETARY'], 'matter.temporary.create')).toBe(false);
      expect(hasPermission(['CLIENT'], 'matter.temporary.create')).toBe(false);
      expect(hasPermission(['FINANCE_OFFICER'], 'matter.temporary.create')).toBe(false);
    });
  });
});
