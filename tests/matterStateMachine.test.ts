import { describe, expect, it } from 'vitest';
import {
  ALLOWED_MATTER_TRANSITIONS,
  isReopenTransition,
  requiresTransitionReason,
  validateMatterTransition,
} from '../src/shared/matters/matterStateMachine.ts';
import { MATTER_STATUSES } from '../src/shared/matters/matterTypes.ts';

describe('Phase 4 Matter 10-State Workflow Machine', () => {
  it('defines allowed transitions for every one of the 10 matter statuses', () => {
    expect(MATTER_STATUSES).toHaveLength(10);
    for (const status of MATTER_STATUSES) {
      expect(ALLOWED_MATTER_TRANSITIONS[status]).toBeDefined();
      expect(ALLOWED_MATTER_TRANSITIONS[status].length).toBeGreaterThan(0);
    }
  });

  it('rejects direct illegal jumps such as DRAFT -> CLOSED without intermediate review', () => {
    const res = validateMatterTransition({
      currentStatus: 'DRAFT',
      nextStatus: 'CLOSED',
      reason: 'بستن مستقیم پیش‌نویس',
      actorRoles: ['LAWYER'],
    });
    expect(res.valid).toBe(false);
    expect(res.error).toContain('مجاز نیست');
  });

  it('requires mandatory reason when closing, suspending, archiving, or reopening', () => {
    expect(requiresTransitionReason('ACTIVE', 'CLOSED')).toBe(true);
    expect(requiresTransitionReason('ACTIVE', 'SUSPENDED')).toBe(true);
    expect(requiresTransitionReason('CLOSED', 'ARCHIVED')).toBe(true);
    expect(requiresTransitionReason('CLOSED', 'ACTIVE')).toBe(true);
    expect(requiresTransitionReason('ARCHIVED', 'UNDER_REVIEW')).toBe(true);
    expect(isReopenTransition('CLOSED', 'ACTIVE')).toBe(true);
    expect(isReopenTransition('ACTIVE', 'PENDING_COURT')).toBe(false);

    const missingCloseReason = validateMatterTransition({
      currentStatus: 'ACTIVE',
      nextStatus: 'CLOSED',
      reason: 'خالی',
      actorRoles: ['SENIOR_LAWYER'],
    });
    expect(missingCloseReason.valid).toBe(false);

    const validClose = validateMatterTransition({
      currentStatus: 'ACTIVE',
      nextStatus: 'CLOSED',
      reason: 'صدور حکم قطعی و اجرای کامل مفاد دادنامه',
      actorRoles: ['SENIOR_LAWYER'],
    });
    expect(validClose.valid).toBe(true);

    const missingReopenReason = validateMatterTransition({
      currentStatus: 'ARCHIVED',
      nextStatus: 'ACTIVE',
      reason: '',
      actorRoles: ['FIRM_OWNER'],
    });
    expect(missingReopenReason.valid).toBe(false);

    const validReopen = validateMatterTransition({
      currentStatus: 'CLOSED',
      nextStatus: 'UNDER_REVIEW',
      reason: 'طرح دعوای تقابل جدید از سوی خوانده و اعاده دادرسی',
      actorRoles: ['LAWYER'],
    });
    expect(validReopen.valid).toBe(true);
  });

  it('prevents unauthorized roles (JUNIOR_LAWYER, SECRETARY, INTERN, CLIENT) from transitioning matters', () => {
    for (const role of ['JUNIOR_LAWYER', 'SECRETARY', 'INTERN', 'CLIENT'] as const) {
      const res = validateMatterTransition({
        currentStatus: 'INTAKE',
        nextStatus: 'ACTIVE',
        reason: 'تایید وکیل',
        actorRoles: [role],
      });
      expect(res.valid).toBe(false);
    }

    const lawyerRes = validateMatterTransition({
      currentStatus: 'INTAKE',
      nextStatus: 'ACTIVE',
      actorRoles: ['LAWYER'],
    });
    expect(lawyerRes.valid).toBe(true);
  });
});
