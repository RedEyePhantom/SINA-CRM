import { hasPermission } from '../auth/roles.ts';
import { MATTER_STATUS_LABELS_FA, type MatterStatus } from './matterTypes.ts';

export const ALLOWED_MATTER_TRANSITIONS: Record<MatterStatus, readonly MatterStatus[]> = {
  DRAFT: ['INTAKE', 'UNDER_REVIEW', 'ACTIVE', 'ARCHIVED'],
  INTAKE: ['UNDER_REVIEW', 'ACTIVE', 'PENDING_CLIENT', 'ARCHIVED'],
  UNDER_REVIEW: ['ACTIVE', 'PENDING_CLIENT', 'SUSPENDED', 'CLOSED', 'ARCHIVED'],
  ACTIVE: ['PENDING_CLIENT', 'PENDING_COURT', 'SUSPENDED', 'APPEAL', 'CLOSED'],
  PENDING_CLIENT: ['ACTIVE', 'UNDER_REVIEW', 'SUSPENDED', 'CLOSED'],
  PENDING_COURT: ['ACTIVE', 'APPEAL', 'SUSPENDED', 'CLOSED'],
  SUSPENDED: ['ACTIVE', 'UNDER_REVIEW', 'CLOSED', 'ARCHIVED'],
  APPEAL: ['ACTIVE', 'PENDING_COURT', 'PENDING_CLIENT', 'SUSPENDED', 'CLOSED'],
  CLOSED: ['ARCHIVED', 'ACTIVE', 'UNDER_REVIEW'],
  ARCHIVED: ['UNDER_REVIEW', 'ACTIVE'],
};

const MANDATORY_REASON_TARGET_STATUSES: ReadonlySet<MatterStatus> = new Set([
  'SUSPENDED',
  'CLOSED',
  'ARCHIVED',
]);

export function requiresTransitionReason(
  currentStatus: MatterStatus,
  nextStatus: MatterStatus,
): boolean {
  if (MANDATORY_REASON_TARGET_STATUSES.has(nextStatus)) {
    return true;
  }
  if (
    (currentStatus === 'CLOSED' || currentStatus === 'ARCHIVED') &&
    (nextStatus === 'ACTIVE' || nextStatus === 'UNDER_REVIEW')
  ) {
    return true;
  }
  return false;
}

export function isReopenTransition(
  currentStatus: MatterStatus,
  nextStatus: MatterStatus,
): boolean {
  return (
    (currentStatus === 'CLOSED' || currentStatus === 'ARCHIVED') &&
    (nextStatus === 'ACTIVE' || nextStatus === 'UNDER_REVIEW')
  );
}

export interface MatterTransitionValidationResult {
  valid: boolean;
  error?: string;
}

export function validateMatterTransition(params: {
  currentStatus: MatterStatus;
  nextStatus: MatterStatus;
  reason?: string;
  actorRoles: readonly string[];
}): MatterTransitionValidationResult {
  const { currentStatus, nextStatus, reason, actorRoles } = params;

  if (!hasPermission(actorRoles, 'matter.transition')) {
    return {
      valid: false,
      error: 'نقش کاربری شما مجاز به تغییر وضعیت حقوقی پرونده نیست.',
    };
  }

  if (currentStatus === nextStatus) {
    return {
      valid: false,
      error: `پرونده هم‌اکنون در وضعیت «${MATTER_STATUS_LABELS_FA[currentStatus]}» قرار دارد.`,
    };
  }

  const allowedTargets = ALLOWED_MATTER_TRANSITIONS[currentStatus] ?? [];
  if (!allowedTargets.includes(nextStatus)) {
    return {
      valid: false,
      error: `انتقال مستقیم از «${MATTER_STATUS_LABELS_FA[currentStatus]}» به «${MATTER_STATUS_LABELS_FA[nextStatus]}» در ماشین وضعیت مجاز نیست.`,
    };
  }

  if (requiresTransitionReason(currentStatus, nextStatus)) {
    const cleanReason = (reason ?? '').trim();
    if (cleanReason.length < 5) {
      return {
        valid: false,
        error: isReopenTransition(currentStatus, nextStatus)
          ? 'برای بازگشایی مجدد پرونده مختومه یا بایگانی‌شده، ثبت دلیل مستند (حداقل ۵ کاراکتر) الزامی است.'
          : 'برای تعلیق، مختومه‌کردن یا بایگانی پرونده، ثبت دلیل مستند (حداقل ۵ کاراکتر) الزامی است.',
      };
    }
  }

  return { valid: true };
}
