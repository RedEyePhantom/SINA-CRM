import { hasPermission } from '../auth/roles.ts';
import type { LocaleMode } from '../localization/locale.ts';
import { getMatterStatusLabel, type MatterStatus } from './matterTypes.ts';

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
  locale?: LocaleMode;
}): MatterTransitionValidationResult {
  const { currentStatus, nextStatus, reason, actorRoles, locale = 'fa' } = params;
  const isEn = locale === 'en';

  if (!hasPermission(actorRoles, 'matter.transition')) {
    return {
      valid: false,
      error: isEn
        ? 'Your role is not permitted to transition matter status.'
        : 'نقش کاربری شما مجاز به تغییر وضعیت حقوقی پرونده نیست.',
    };
  }

  if (currentStatus === nextStatus) {
    return {
      valid: false,
      error: isEn
        ? `Matter is already in "${getMatterStatusLabel(currentStatus, 'en')}" status.`
        : `پرونده هم‌اکنون در وضعیت «${getMatterStatusLabel(currentStatus, 'fa')}» قرار دارد.`,
    };
  }

  const allowedTargets = ALLOWED_MATTER_TRANSITIONS[currentStatus] ?? [];
  if (!allowedTargets.includes(nextStatus)) {
    return {
      valid: false,
      error: isEn
        ? `Direct transition from "${getMatterStatusLabel(currentStatus, 'en')}" to "${getMatterStatusLabel(nextStatus, 'en')}" is not allowed.`
        : `انتقال مستقیم از «${getMatterStatusLabel(currentStatus, 'fa')}» به «${getMatterStatusLabel(nextStatus, 'fa')}» در ماشین وضعیت مجاز نیست.`,
    };
  }

  if (requiresTransitionReason(currentStatus, nextStatus)) {
    const cleanReason = (reason ?? '').trim();
    if (cleanReason.length < 5) {
      return {
        valid: false,
        error: isReopenTransition(currentStatus, nextStatus)
          ? isEn
            ? 'A documented reason (at least 5 characters) is required to reopen a closed or archived matter.'
            : 'برای بازگشایی مجدد پرونده مختومه یا بایگانی‌شده، ثبت دلیل مستند (حداقل ۵ کاراکتر) الزامی است.'
          : isEn
            ? 'A documented reason (at least 5 characters) is required to suspend, close, or archive a matter.'
            : 'برای تعلیق، مختومه‌کردن یا بایگانی پرونده، ثبت دلیل مستند (حداقل ۵ کاراکتر) الزامی است.',
      };
    }
  }

  return { valid: true };
}
