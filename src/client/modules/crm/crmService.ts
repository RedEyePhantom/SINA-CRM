import type { Timestamp } from 'firebase/firestore';
import { hasPermission, isStaffRoleList } from '../../../shared/auth/roles.ts';
import {
  evaluateConflictCandidates,
  type ConflictCandidateRecord,
  type ConflictMatchResult,
} from '../../../shared/crm/conflictMatcher.ts';
import type {
  ClientLifecycleStage,
  ConflictReviewStatus,
  ConsultationStage,
  ConsultationStatus,
  ConsultationType,
  InquiryStatus,
  WeekdayCode,
} from '../../../shared/crm/crmTypes.ts';
import type { CurrencyUnit } from '../../../shared/localization/currency.ts';
import type { LocaleMode } from '../../../shared/localization/locale.ts';
import {
  EARLY_CONFLICT_ADVANCE_STAGES,
  isConflictReviewRecordComplete,
  matchesConflictSubjectIdentity,
  PRE_ENGAGEMENT_CLIENT_STAGES,
  verifyConflictEntityBinding,
  type ConflictBindingExpectation,
} from '../../../shared/workflow/workflowTypes.ts';
import {
  assertFirmScopeContext,
  assertValidResourceId,
  ClientRepositoryError,
  defaultFirmRepository,
  type FirmRepository,
  type FirmScopeContext,
  type FirmTxHelper,
} from '../../lib/firestoreRepository.ts';
import type { FirmDoc, FirmMembershipDoc } from '../identity/identityService.ts';

export interface FirmPracticeConfigDoc {
  firmId: string;
  firmOwnerUid: string;
  specialties: string[];
  startHour: string;
  endHour: string;
  workingDays: WeekdayCode[];
  defaultConsultationFee: number;
  conflictMatchThreshold: number;
  onboardingCompleted: boolean;
  staffAccessUids: string[];
  updatedAt?: Timestamp;
}

export interface FirmDepartmentDoc {
  departmentId: string;
  firmId: string;
  firmOwnerUid: string;
  name: string;
  code: string;
  status: 'ACTIVE' | 'ARCHIVED';
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FirmHolidayDoc {
  holidayId: string;
  firmId: string;
  firmOwnerUid: string;
  title: string;
  jalaliDate: string;
  gregorianDate: string;
  isRecurringAnnual: boolean;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
}

export interface ClientRecordDoc {
  clientId: string;
  firmId: string;
  firmOwnerUid: string;
  fullName: string;
  clientType: 'NATURAL_PERSON' | 'LEGAL_ENTITY';
  nationalId?: string;
  mobile?: string;
  email?: string;
  organizationName?: string;
  address?: string;
  category: string;
  lifecycleStage: ClientLifecycleStage;
  assignedLawyerUid?: string;
  assignedLawyerName?: string;
  internalNotes?: string;
  followUpDateJalali?: string;
  conflictCheckId?: string;
  conflictCheckStatus: 'NOT_RUN' | ConflictReviewStatus;
  onboardingIdentityVerified: boolean;
  onboardingConflictCleared: boolean;
  onboardingContactConfirmed: boolean;
  onboardingEngagementSigned: boolean;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ClientInquiryDoc {
  inquiryId: string;
  firmId: string;
  firmOwnerUid: string;
  applicantName: string;
  applicantMobile: string;
  applicantEmail?: string;
  applicantNationalId?: string;
  subject: string;
  opposingPartyName?: string;
  relatedOrgName?: string;
  summary: string;
  status: InquiryStatus;
  assignedLawyerUid?: string;
  assignedLawyerName?: string;
  conflictCheckId?: string;
  convertedClientId?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OpposingPartyDoc {
  partyId: string;
  firmId: string;
  firmOwnerUid: string;
  fullName: string;
  partyRole: 'OPPOSING_PARTY' | 'RELATED_PERSON' | 'RELATED_ORGANIZATION';
  nationalId?: string;
  mobile?: string;
  relatedCaseTitle?: string;
  notes?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
}

export interface ConflictCheckDoc {
  checkId: string;
  firmId: string;
  firmOwnerUid: string;
  subjectName: string;
  subjectNationalId?: string;
  subjectMobile?: string;
  subjectEmail?: string;
  opposingPartyName?: string;
  relatedOrgName?: string;
  linkedInquiryId?: string;
  linkedClientId?: string;
  linkedConsultationId?: string;
  thresholdPercent: number;
  highestScore: number;
  matches: ConflictMatchResult[];
  reviewStatus: ConflictReviewStatus;
  reviewNotes?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedAt?: Timestamp;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ConsultationDoc {
  consultationId: string;
  firmId: string;
  firmOwnerUid: string;
  inquiryId?: string;
  clientId?: string;
  clientName: string;
  consultationType: ConsultationType;
  consultationStage: ConsultationStage;
  scheduledAtIso: string;
  durationMinutes: number;
  assignedLawyerUid: string;
  assignedLawyerName: string;
  status: ConsultationStatus;
  feeAmount: number;
  currencyUnit: CurrencyUnit;
  paymentStatus: 'UNPAID' | 'PAID' | 'WAIVED';
  notes?: string;
  postConsultationAction: 'NONE' | 'CONVERTED_TO_CLIENT' | 'MATTER_PREP_READY' | 'DECLINED';
  convertedClientId?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

const PRACTICE_CONFIG_UPDATE_KEYS = new Set<string>([
  'specialties',
  'startHour',
  'endHour',
  'workingDays',
  'defaultConsultationFee',
  'conflictMatchThreshold',
  'onboardingCompleted',
  'staffAccessUids',
]);

const DEPARTMENT_STATUS_UPDATE_KEYS = new Set<string>(['status']);

const CLIENT_FULL_UPDATE_KEYS = new Set<string>([
  'fullName',
  'clientType',
  'category',
  'lifecycleStage',
  'onboardingIdentityVerified',
  'onboardingConflictCleared',
  'onboardingContactConfirmed',
  'onboardingEngagementSigned',
  'staffAccessUids',
  'nationalId',
  'mobile',
  'email',
  'organizationName',
  'address',
  'internalNotes',
  'followUpDateJalali',
  'assignedLawyerUid',
  'assignedLawyerName',
  'conflictCheckId',
  'conflictCheckStatus',
]);

const CLIENT_LIFECYCLE_UPDATE_KEYS = new Set<string>([
  'lifecycleStage',
  'onboardingIdentityVerified',
  'onboardingConflictCleared',
  'onboardingContactConfirmed',
  'onboardingEngagementSigned',
  'internalNotes',
  'followUpDateJalali',
  'assignedLawyerUid',
  'assignedLawyerName',
  'conflictCheckId',
  'conflictCheckStatus',
]);

const INQUIRY_STATUS_UPDATE_KEYS = new Set<string>([
  'status',
  'conflictCheckId',
  'assignedLawyerUid',
  'assignedLawyerName',
  'convertedClientId',
]);

const CONFLICT_REVIEW_UPDATE_KEYS = new Set<string>([
  'reviewStatus',
  'reviewNotes',
  'reviewedByUid',
  'reviewedByName',
  'reviewedAt',
]);

const CONSULTATION_OUTCOME_UPDATE_KEYS = new Set<string>([
  'status',
  'paymentStatus',
  'notes',
  'postConsultationAction',
  'convertedClientId',
]);

function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export function buildStaffAccessUids(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
): string[] {
  const uidSet = new Set<string>([firm.ownerUid, actorUid]);
  for (const member of memberships) {
    if (member.status === 'ACTIVE' && isStaffRoleList(member.roles)) {
      uidSet.add(member.uid);
    }
  }
  return Array.from(uidSet).slice(0, 25);
}

export async function verifyConflictCheckInClientTx(
  tx: FirmTxHelper,
  firm: FirmDoc,
  conflictCheckId: string | undefined,
  binding: ConflictBindingExpectation,
  locale: LocaleMode = 'fa',
): Promise<ConflictCheckDoc> {
  const cleanCheckId = conflictCheckId?.trim();
  if (!cleanCheckId) {
    throw new ClientRepositoryError(
      'INVALID_STATE_TRANSITION',
      locale === 'en'
        ? 'An attorney-cleared conflict check document is required before proceeding.'
        : 'پیش از انجام این عملیات، وجود و تایید گزارش معتبر عدم تعارض منافع الزامی است.',
    );
  }
  assertValidResourceId(cleanCheckId, 'شناسه بررسی تعارض');

  const liveCheck = await tx.getOptionalScoped<ConflictCheckDoc>(['conflictChecks', cleanCheckId]);
  if (!liveCheck) {
    throw new ClientRepositoryError(
      'INVALID_STATE_TRANSITION',
      locale === 'en'
        ? 'The referenced conflict check document could not be found.'
        : 'گزارش بررسی تعارض منافع ارجاع‌شده یافت نشد.',
    );
  }
  if (liveCheck.firmId !== firm.firmId || liveCheck.firmOwnerUid !== firm.ownerUid) {
    throw new ClientRepositoryError(
      'INVALID_STATE_TRANSITION',
      locale === 'en'
        ? 'Conflict check firm ownership mismatch.'
        : 'ناسازگاری مالکیت موسسه در گزارش تعارض منافع شناسایی شد.',
    );
  }
  if (liveCheck.reviewStatus === 'CONFIRMED_CONFLICT') {
    throw new ClientRepositoryError(
      'INVALID_STATE_TRANSITION',
      locale === 'en'
        ? 'Operation blocked because a confirmed conflict of interest exists.'
        : 'به دلیل تایید قطعی تعارض منافع، انجام این عملیات مجاز نیست.',
    );
  }
  if (liveCheck.reviewStatus !== 'CLEARED') {
    throw new ClientRepositoryError(
      'INVALID_STATE_TRANSITION',
      locale === 'en'
        ? 'Conflict check has not been cleared by an authorized attorney yet.'
        : 'گزارش بررسی تعارض منافع هنوز توسط وکیل مجاز تایید (CLEARED) نشده است.',
    );
  }

  const bindingCheck = verifyConflictEntityBinding(liveCheck, binding);
  if (!bindingCheck.valid) {
    throw new ClientRepositoryError(
      'INVALID_STATE_TRANSITION',
      bindingCheck.reason ??
        (locale === 'en'
          ? 'Conflict check is not linked to this record.'
          : 'گزارش تعارض منافع به این رکورد متصل نیست.'),
    );
  }

  const identityCheck = matchesConflictSubjectIdentity(liveCheck, binding.expectedIdentity);
  if (!identityCheck.valid) {
    throw new ClientRepositoryError(
      'INVALID_STATE_TRANSITION',
      identityCheck.reason ??
        (locale === 'en'
          ? 'Conflict check subject identity does not match the target record.'
          : 'هویت ثبت‌شده در گزارش تعارض منافع با رکورد هدف مطابقت ندارد.'),
    );
  }

  if (!isConflictReviewRecordComplete(liveCheck) || !liveCheck.reviewedByUid) {
    throw new ClientRepositoryError(
      'INVALID_STATE_TRANSITION',
      locale === 'en'
        ? 'Conflict check human review record is incomplete (missing reviewer, timestamp, or notes).'
        : 'سابقه بررسی انسانی تعارض منافع ناقص است (شناسه بررسی‌کننده، زمان ثبت یا یادداشت تصمیم ناقص است).',
    );
  }

  const reviewerMembership = await tx.getOptionalScoped<FirmMembershipDoc>([
    'memberships',
    liveCheck.reviewedByUid,
  ]);
  if (
    !reviewerMembership ||
    reviewerMembership.firmId !== firm.firmId ||
    reviewerMembership.status !== 'ACTIVE' ||
    !hasPermission(reviewerMembership.roles, 'crm.conflicts.review')
  ) {
    throw new ClientRepositoryError(
      'INVALID_STATE_TRANSITION',
      locale === 'en'
        ? 'The reviewer recorded on this conflict check does not hold active conflict-review permission.'
        : 'تاییدکننده ثبت‌شده روی گزارش تعارض منافع دارای مجوز فعال بررسی تعارض نیست.',
    );
  }

  return liveCheck;
}

export async function saveFirmPracticeConfig(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  _existsAlready: boolean,
  input: {
    specialties: string[];
    startHour: string;
    endHour: string;
    workingDays: WeekdayCode[];
    defaultConsultationFee: number;
    conflictMatchThreshold: number;
    onboardingCompleted: boolean;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');

  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const existing = await tx.getOptionalScoped<FirmPracticeConfigDoc>(['settings', 'practice']);
      const nowServer = repo.adapter.serverTimestamp();
      if (existing) {
        tx.updateScoped(
          ['settings', 'practice'],
          {
            specialties: input.specialties,
            startHour: input.startHour,
            endHour: input.endHour,
            workingDays: input.workingDays,
            defaultConsultationFee: input.defaultConsultationFee,
            conflictMatchThreshold: input.conflictMatchThreshold,
            onboardingCompleted: input.onboardingCompleted,
            staffAccessUids,
          },
          { allowedKeys: PRACTICE_CONFIG_UPDATE_KEYS },
        );
      } else {
        tx.setScoped(['settings', 'practice'], {
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          specialties: input.specialties,
          startHour: input.startHour,
          endHour: input.endHour,
          workingDays: input.workingDays,
          defaultConsultationFee: input.defaultConsultationFee,
          conflictMatchThreshold: input.conflictMatchThreshold,
          onboardingCompleted: input.onboardingCompleted,
          staffAccessUids,
          updatedAt: nowServer,
        });
      }

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'FIRM_PRACTICE_CONFIG_SAVED',
        resourceType: 'FIRM_SETTINGS',
        resourceId: 'practice',
        outcome: 'SUCCESS',
        summary: `ذخیره پیکربندی تخصصی و ساعات کاری موسسه (حساسیت تعارض ${input.conflictMatchThreshold}٪)`,
        createdAt: nowServer,
      });
    },
    `firms/${firm.firmId}/settings/practice`,
  );
}

export async function createFirmDepartment(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  input: { name: string; code: string },
  repo: FirmRepository = defaultFirmRepository,
  locale: LocaleMode = 'fa',
): Promise<string> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');

  const cleanName = input.name.trim();
  const cleanCode = input.code.trim().toUpperCase();
  if (cleanName.length < 2 || cleanCode.length < 2) {
    throw new ClientRepositoryError(
      'VALIDATION_FAILED',
      locale === 'en'
        ? 'Department name and code must each be at least 2 characters.'
        : 'نام و کد دپارتمان باید حداقل ۲ کاراکتر باشد.',
    );
  }

  const departmentId = generateId('dept');
  const auditId = generateId('aud');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const nowServer = repo.adapter.serverTimestamp();
      tx.setScoped(['departments', departmentId], {
        departmentId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        name: cleanName,
        code: cleanCode,
        status: 'ACTIVE',
        staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
        createdByUid: actorUid,
        createdAt: nowServer,
        updatedAt: nowServer,
      });
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'DEPARTMENT_CREATED',
        resourceType: 'DEPARTMENT',
        resourceId: departmentId,
        outcome: 'SUCCESS',
        summary: `ایجاد دپارتمان تخصصی «${cleanName}»`,
        createdAt: nowServer,
      });
    },
    `firms/${firm.firmId}/departments/${departmentId}`,
  );
  return departmentId;
}

export async function toggleFirmDepartmentStatus(
  firm: FirmDoc,
  actorUid: string,
  department: FirmDepartmentDoc,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');
  assertValidResourceId(department.departmentId, 'شناسه دپارتمان');

  const auditId = generateId('aud');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveDept = await tx.getScoped<FirmDepartmentDoc>([
        'departments',
        department.departmentId,
      ]);
      const nextStatus = liveDept.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
      tx.updateScoped(
        ['departments', liveDept.departmentId],
        { status: nextStatus },
        { allowedKeys: DEPARTMENT_STATUS_UPDATE_KEYS },
      );
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'DEPARTMENT_STATUS_UPDATED',
        resourceType: 'DEPARTMENT',
        resourceId: liveDept.departmentId,
        outcome: 'SUCCESS',
        summary: `تغییر وضعیت دپارتمان «${liveDept.name}» به ${nextStatus}`,
        createdAt: repo.adapter.serverTimestamp(),
      });
    },
    `firms/${firm.firmId}/departments/${department.departmentId}`,
  );
}

export async function createFirmHoliday(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  input: {
    title: string;
    jalaliDate: string;
    gregorianDate: string;
    isRecurringAnnual: boolean;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');

  const holidayId = generateId('hol');
  const auditId = generateId('aud');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const nowServer = repo.adapter.serverTimestamp();
      tx.setScoped(['holidays', holidayId], {
        holidayId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        title: input.title.trim(),
        jalaliDate: input.jalaliDate.trim(),
        gregorianDate: input.gregorianDate.trim(),
        isRecurringAnnual: input.isRecurringAnnual,
        staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
        createdByUid: actorUid,
        createdAt: nowServer,
      });
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'HOLIDAY_ADDED',
        resourceType: 'FIRM_HOLIDAY',
        resourceId: holidayId,
        outcome: 'SUCCESS',
        summary: `ثبت تعطیل رسمی «${input.title.trim()}» (${input.jalaliDate})`,
        createdAt: nowServer,
      });
    },
    `firms/${firm.firmId}/holidays/${holidayId}`,
  );
  return holidayId;
}

export async function removeFirmHoliday(
  firm: FirmDoc,
  holidayId: string,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(holidayId, 'شناسه تعطیل رسمی');
  await repo.deleteFirmDoc(firmCtx, ['holidays', holidayId]);
}

export async function createClientRecord(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  input: {
    fullName: string;
    clientType: 'NATURAL_PERSON' | 'LEGAL_ENTITY';
    nationalId?: string;
    mobile?: string;
    email?: string;
    organizationName?: string;
    address?: string;
    category: string;
    lifecycleStage: ClientLifecycleStage;
    assignedLawyerUid?: string;
    assignedLawyerName?: string;
    internalNotes?: string;
    followUpDateJalali?: string;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');

  const cleanName = input.fullName.trim();
  if (cleanName.length < 2) {
    throw new ClientRepositoryError('VALIDATION_FAILED', 'نام موکل باید حداقل ۲ کاراکتر باشد.');
  }

  const clientId = generateId('cli');
  const auditId = generateId('aud');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const nowServer = repo.adapter.serverTimestamp();
      const isConflictClearedStage =
        input.lifecycleStage === 'ENGAGEMENT_PENDING' || input.lifecycleStage === 'ACTIVE_CLIENT';
      if (isConflictClearedStage) {
        throw new ClientRepositoryError(
          'VALIDATION_FAILED',
          'پیش از تنظیم قرارداد وکالت یا فعال‌سازی موکل، ابتدا بررسی و تایید عدم تعارض منافع توسط وکیل مجاز الزامی است.',
        );
      }

      const payload: Record<string, unknown> = {
        clientId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        fullName: cleanName,
        clientType: input.clientType,
        category: input.category.trim(),
        lifecycleStage: input.lifecycleStage,
        conflictCheckStatus: 'NOT_RUN',
        onboardingIdentityVerified: Boolean(input.nationalId?.trim()),
        onboardingConflictCleared: false,
        onboardingContactConfirmed: Boolean(input.mobile?.trim() || input.email?.trim()),
        onboardingEngagementSigned: false,
        staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
        createdByUid: actorUid,
        createdAt: nowServer,
        updatedAt: nowServer,
      };

      if (input.nationalId?.trim()) payload.nationalId = input.nationalId.trim();
      if (input.mobile?.trim()) payload.mobile = input.mobile.trim();
      if (input.email?.trim()) payload.email = input.email.trim().toLowerCase();
      if (input.organizationName?.trim()) payload.organizationName = input.organizationName.trim();
      if (input.address?.trim()) payload.address = input.address.trim();
      if (input.assignedLawyerUid?.trim()) payload.assignedLawyerUid = input.assignedLawyerUid.trim();
      if (input.assignedLawyerName?.trim()) payload.assignedLawyerName = input.assignedLawyerName.trim();
      if (input.internalNotes?.trim()) payload.internalNotes = input.internalNotes.trim();
      if (input.followUpDateJalali?.trim()) payload.followUpDateJalali = input.followUpDateJalali.trim();

      tx.setScoped(['clients', clientId], payload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'CLIENT_CREATED',
        resourceType: 'CLIENT',
        resourceId: clientId,
        outcome: 'SUCCESS',
        summary: `ثبت موکل/سرنخ «${cleanName}» در مرحله ${input.lifecycleStage}`,
        createdAt: nowServer,
      });
    },
    `firms/${firm.firmId}/clients/${clientId}`,
  );
  return clientId;
}

export async function updateClientFullRecord(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  client: ClientRecordDoc,
  patch: {
    fullName: string;
    clientType: 'NATURAL_PERSON' | 'LEGAL_ENTITY';
    nationalId?: string;
    mobile?: string;
    email?: string;
    organizationName?: string;
    address?: string;
    category: string;
    lifecycleStage: ClientLifecycleStage;
    assignedLawyerUid?: string;
    assignedLawyerName?: string;
    internalNotes?: string;
    followUpDateJalali?: string;
    onboardingIdentityVerified: boolean;
    onboardingConflictCleared: boolean;
    onboardingContactConfirmed: boolean;
    onboardingEngagementSigned: boolean;
    conflictCheckId?: string;
  },
  repo: FirmRepository = defaultFirmRepository,
  locale: LocaleMode = 'fa',
): Promise<void> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');
  assertValidResourceId(client.clientId, 'شناسه موکل');

  const cleanName = patch.fullName.trim();
  if (cleanName.length < 2) {
    throw new ClientRepositoryError('VALIDATION_FAILED', 'نام موکل باید حداقل ۲ کاراکتر باشد.');
  }

  const auditId = generateId('aud');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveClient = await tx.getScoped<ClientRecordDoc>(['clients', client.clientId]);
      const requiresClearedConflict =
        patch.lifecycleStage === 'ENGAGEMENT_PENDING' || patch.lifecycleStage === 'ACTIVE_CLIENT';

      let verifiedCheck: ConflictCheckDoc | null = null;
      if (requiresClearedConflict) {
        const requestedCheckId = patch.conflictCheckId?.trim();
        if (liveClient.conflictCheckId && requestedCheckId && liveClient.conflictCheckId !== requestedCheckId) {
          throw new ClientRepositoryError(
            'INVALID_STATE_TRANSITION',
            locale === 'en'
              ? 'Provided conflict check ID does not match the latest check linked to this client.'
              : 'شناسه گزارش تعارض منافع ارسالی با آخرین گزارش متصل به این موکل مغایرت دارد.',
          );
        }
        verifiedCheck = await verifyConflictCheckInClientTx(
          tx,
          firm,
          requestedCheckId ?? liveClient.conflictCheckId,
          {
            expectedClientId: liveClient.clientId,
            expectedIdentity: {
              fullName: liveClient.fullName,
              nationalId: liveClient.nationalId,
              mobile: liveClient.mobile,
              email: liveClient.email,
            },
          },
          locale,
        );
      }

      const updatePayload: Record<string, unknown> = {
        fullName: cleanName,
        clientType: patch.clientType,
        category: patch.category.trim(),
        lifecycleStage: patch.lifecycleStage,
        onboardingIdentityVerified: patch.onboardingIdentityVerified,
        onboardingConflictCleared: verifiedCheck
          ? true
          : liveClient.conflictCheckStatus === 'CLEARED'
            ? patch.onboardingConflictCleared
            : false,
        onboardingContactConfirmed: patch.onboardingContactConfirmed,
        onboardingEngagementSigned: patch.onboardingEngagementSigned,
        staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
      };
      if (verifiedCheck) {
        updatePayload.conflictCheckId = verifiedCheck.checkId;
        updatePayload.conflictCheckStatus = 'CLEARED';
      }

      if (patch.nationalId !== undefined) updatePayload.nationalId = patch.nationalId.trim();
      if (patch.mobile !== undefined) updatePayload.mobile = patch.mobile.trim();
      if (patch.email !== undefined) updatePayload.email = patch.email.trim().toLowerCase();
      if (patch.organizationName !== undefined) {
        updatePayload.organizationName = patch.organizationName.trim();
      }
      if (patch.address !== undefined) updatePayload.address = patch.address.trim();
      if (patch.internalNotes !== undefined) updatePayload.internalNotes = patch.internalNotes.trim();
      if (patch.followUpDateJalali !== undefined) {
        updatePayload.followUpDateJalali = patch.followUpDateJalali.trim();
      }
      if (patch.assignedLawyerUid !== undefined) {
        updatePayload.assignedLawyerUid = patch.assignedLawyerUid;
      }
      if (patch.assignedLawyerName !== undefined) {
        updatePayload.assignedLawyerName = patch.assignedLawyerName;
      }

      tx.updateScoped(['clients', liveClient.clientId], updatePayload, {
        allowedKeys: CLIENT_FULL_UPDATE_KEYS,
      });
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'CLIENT_PROFILE_UPDATED',
        resourceType: 'CLIENT',
        resourceId: liveClient.clientId,
        outcome: 'SUCCESS',
        summary: `ویرایش مشخصات و وضعیت موکل «${cleanName}» (${patch.lifecycleStage})`,
        createdAt: repo.adapter.serverTimestamp(),
      });
    },
    `firms/${firm.firmId}/clients/${client.clientId}`,
  );
}

export async function updateClientLifecycleAndChecklist(
  firm: FirmDoc,
  actorUid: string,
  client: ClientRecordDoc,
  patch: {
    lifecycleStage: ClientLifecycleStage;
    internalNotes?: string;
    followUpDateJalali?: string;
    assignedLawyerUid?: string;
    assignedLawyerName?: string;
    onboardingIdentityVerified: boolean;
    onboardingConflictCleared: boolean;
    onboardingContactConfirmed: boolean;
    onboardingEngagementSigned: boolean;
    conflictCheckId?: string;
  },
  repo: FirmRepository = defaultFirmRepository,
  locale: LocaleMode = 'fa',
): Promise<void> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');
  assertValidResourceId(client.clientId, 'شناسه موکل');

  const auditId = generateId('aud');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveClient = await tx.getScoped<ClientRecordDoc>(['clients', client.clientId]);
      const requiresClearedConflict =
        patch.lifecycleStage === 'ENGAGEMENT_PENDING' || patch.lifecycleStage === 'ACTIVE_CLIENT';

      let verifiedCheck: ConflictCheckDoc | null = null;
      if (requiresClearedConflict) {
        const requestedCheckId = patch.conflictCheckId?.trim();
        if (liveClient.conflictCheckId && requestedCheckId && liveClient.conflictCheckId !== requestedCheckId) {
          throw new ClientRepositoryError(
            'INVALID_STATE_TRANSITION',
            locale === 'en'
              ? 'Provided conflict check ID does not match the latest check linked to this client.'
              : 'شناسه گزارش تعارض منافع ارسالی با آخرین گزارش متصل به این موکل مغایرت دارد.',
          );
        }
        verifiedCheck = await verifyConflictCheckInClientTx(
          tx,
          firm,
          requestedCheckId ?? liveClient.conflictCheckId,
          {
            expectedClientId: liveClient.clientId,
            expectedIdentity: {
              fullName: liveClient.fullName,
              nationalId: liveClient.nationalId,
              mobile: liveClient.mobile,
              email: liveClient.email,
            },
          },
          locale,
        );
      }

      const updatePayload: Record<string, unknown> = {
        lifecycleStage: patch.lifecycleStage,
        onboardingIdentityVerified: patch.onboardingIdentityVerified,
        onboardingConflictCleared: verifiedCheck
          ? true
          : liveClient.conflictCheckStatus === 'CLEARED'
            ? patch.onboardingConflictCleared
            : false,
        onboardingContactConfirmed: patch.onboardingContactConfirmed,
        onboardingEngagementSigned: patch.onboardingEngagementSigned,
      };
      if (verifiedCheck) {
        updatePayload.conflictCheckId = verifiedCheck.checkId;
        updatePayload.conflictCheckStatus = 'CLEARED';
      }

      if (patch.internalNotes !== undefined && patch.internalNotes.trim()) {
        updatePayload.internalNotes = patch.internalNotes.trim();
      }
      if (patch.followUpDateJalali !== undefined && patch.followUpDateJalali.trim()) {
        updatePayload.followUpDateJalali = patch.followUpDateJalali.trim();
      }
      if (patch.assignedLawyerUid) {
        updatePayload.assignedLawyerUid = patch.assignedLawyerUid;
      }
      if (patch.assignedLawyerName) {
        updatePayload.assignedLawyerName = patch.assignedLawyerName;
      }

      tx.updateScoped(['clients', liveClient.clientId], updatePayload, {
        allowedKeys: CLIENT_LIFECYCLE_UPDATE_KEYS,
      });
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'CLIENT_LIFECYCLE_UPDATED',
        resourceType: 'CLIENT',
        resourceId: liveClient.clientId,
        outcome: 'SUCCESS',
        summary: `تغییر مرحله موکل «${liveClient.fullName}» به ${patch.lifecycleStage}`,
        createdAt: repo.adapter.serverTimestamp(),
      });
    },
    `firms/${firm.firmId}/clients/${client.clientId}`,
  );
}

export async function createClientInquiry(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  input: {
    applicantName: string;
    applicantMobile: string;
    applicantEmail?: string;
    applicantNationalId?: string;
    subject: string;
    opposingPartyName?: string;
    relatedOrgName?: string;
    summary: string;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');

  const inquiryId = generateId('inq');
  const auditId = generateId('aud');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const nowServer = repo.adapter.serverTimestamp();
      const payload: Record<string, unknown> = {
        inquiryId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        applicantName: input.applicantName.trim(),
        applicantMobile: input.applicantMobile.trim(),
        subject: input.subject.trim(),
        summary: input.summary.trim(),
        status: 'NEW',
        staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
        createdByUid: actorUid,
        createdAt: nowServer,
        updatedAt: nowServer,
      };

      if (input.applicantEmail?.trim()) payload.applicantEmail = input.applicantEmail.trim().toLowerCase();
      if (input.applicantNationalId?.trim()) payload.applicantNationalId = input.applicantNationalId.trim();
      if (input.opposingPartyName?.trim()) payload.opposingPartyName = input.opposingPartyName.trim();
      if (input.relatedOrgName?.trim()) payload.relatedOrgName = input.relatedOrgName.trim();

      tx.setScoped(['inquiries', inquiryId], payload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'INQUIRY_CREATED',
        resourceType: 'INQUIRY',
        resourceId: inquiryId,
        outcome: 'SUCCESS',
        summary: `ثبت تقاضای مشاوره جدید از «${input.applicantName.trim()}»`,
        createdAt: nowServer,
      });
    },
    `firms/${firm.firmId}/inquiries/${inquiryId}`,
  );
  return inquiryId;
}

export async function createOpposingParty(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  input: {
    fullName: string;
    partyRole: 'OPPOSING_PARTY' | 'RELATED_PERSON' | 'RELATED_ORGANIZATION';
    nationalId?: string;
    mobile?: string;
    relatedCaseTitle?: string;
    notes?: string;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');

  const partyId = generateId('pty');
  const auditId = generateId('aud');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const nowServer = repo.adapter.serverTimestamp();
      const payload: Record<string, unknown> = {
        partyId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        fullName: input.fullName.trim(),
        partyRole: input.partyRole,
        staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
        createdByUid: actorUid,
        createdAt: nowServer,
      };

      if (input.nationalId?.trim()) payload.nationalId = input.nationalId.trim();
      if (input.mobile?.trim()) payload.mobile = input.mobile.trim();
      if (input.relatedCaseTitle?.trim()) payload.relatedCaseTitle = input.relatedCaseTitle.trim();
      if (input.notes?.trim()) payload.notes = input.notes.trim();

      tx.setScoped(['opposingParties', partyId], payload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'OPPOSING_PARTY_INDEXED',
        resourceType: 'OPPOSING_PARTY',
        resourceId: partyId,
        outcome: 'SUCCESS',
        summary: `ثبت طرف مقابل/شخص مرتبط «${input.fullName.trim()}» برای پایش تعارض منافع`,
        createdAt: nowServer,
      });
    },
    `firms/${firm.firmId}/opposingParties/${partyId}`,
  );
  return partyId;
}

export async function runFirmConflictCheck(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  existingClients: readonly ClientRecordDoc[],
  existingParties: readonly OpposingPartyDoc[],
  existingInquiries: readonly ClientInquiryDoc[],
  input: {
    subjectName: string;
    subjectNationalId?: string;
    subjectMobile?: string;
    subjectEmail?: string;
    opposingPartyName?: string;
    relatedOrgName?: string;
    linkedInquiryId?: string;
    linkedClientId?: string;
    thresholdPercent: number;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<{ checkId: string; matchCount: number; highestScore: number }> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');
  if (input.linkedInquiryId) assertValidResourceId(input.linkedInquiryId, 'شناسه تقاضا');
  if (input.linkedClientId) assertValidResourceId(input.linkedClientId, 'شناسه موکل');

  const candidates: ConflictCandidateRecord[] = [
    ...existingClients
      .filter((c) => c.clientId !== input.linkedClientId)
      .map((c) => ({
        targetType: 'CLIENT' as const,
        targetId: c.clientId,
        targetName: c.fullName,
        nationalId: c.nationalId,
        mobile: c.mobile,
        email: c.email,
        organizationName: c.organizationName,
      })),
    ...existingParties.map((p) => ({
      targetType: (p.partyRole === 'RELATED_ORGANIZATION' ? 'ORGANIZATION' : 'OPPOSING_PARTY') as
        | 'ORGANIZATION'
        | 'OPPOSING_PARTY',
      targetId: p.partyId,
      targetName: p.fullName,
      nationalId: p.nationalId,
      mobile: p.mobile,
    })),
    ...existingInquiries
      .filter((i) => i.inquiryId !== input.linkedInquiryId)
      .map((i) => ({
        targetType: 'INQUIRY' as const,
        targetId: i.inquiryId,
        targetName: i.applicantName,
        nationalId: i.applicantNationalId,
        mobile: i.applicantMobile,
        email: i.applicantEmail,
        organizationName: i.relatedOrgName,
      })),
  ];

  const evaluation = evaluateConflictCandidates(
    {
      subjectName: input.subjectName,
      subjectNationalId: input.subjectNationalId,
      subjectMobile: input.subjectMobile,
      subjectEmail: input.subjectEmail,
      opposingPartyName: input.opposingPartyName,
      relatedOrgName: input.relatedOrgName,
      thresholdPercent: input.thresholdPercent,
    },
    candidates,
  );

  const checkId = generateId('chk');
  const auditId = generateId('aud');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      if (input.linkedInquiryId) {
        await tx.getScoped<ClientInquiryDoc>(['inquiries', input.linkedInquiryId]);
      }
      if (input.linkedClientId) {
        await tx.getScoped<ClientRecordDoc>(['clients', input.linkedClientId]);
      }

      const nowServer = repo.adapter.serverTimestamp();
      const checkPayload: Record<string, unknown> = {
        checkId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        subjectName: input.subjectName.trim(),
        thresholdPercent: input.thresholdPercent,
        highestScore: evaluation.highestScore,
        matches: evaluation.matches,
        reviewStatus: 'PENDING_HUMAN_REVIEW',
        staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
        createdByUid: actorUid,
        createdAt: nowServer,
        updatedAt: nowServer,
      };

      if (input.subjectNationalId?.trim()) checkPayload.subjectNationalId = input.subjectNationalId.trim();
      if (input.subjectMobile?.trim()) checkPayload.subjectMobile = input.subjectMobile.trim();
      if (input.subjectEmail?.trim()) checkPayload.subjectEmail = input.subjectEmail.trim().toLowerCase();
      if (input.opposingPartyName?.trim()) checkPayload.opposingPartyName = input.opposingPartyName.trim();
      if (input.relatedOrgName?.trim()) checkPayload.relatedOrgName = input.relatedOrgName.trim();
      if (input.linkedInquiryId) checkPayload.linkedInquiryId = input.linkedInquiryId;
      if (input.linkedClientId) checkPayload.linkedClientId = input.linkedClientId;

      tx.setScoped(['conflictChecks', checkId], checkPayload);

      if (input.linkedInquiryId) {
        tx.updateScoped(
          ['inquiries', input.linkedInquiryId],
          {
            status: 'CONFLICT_REVIEW',
            conflictCheckId: checkId,
          },
          { allowedKeys: INQUIRY_STATUS_UPDATE_KEYS },
        );
      }

      if (input.linkedClientId) {
        const liveClient = await tx.getScoped<ClientRecordDoc>(['clients', input.linkedClientId]);
        const nextStage = EARLY_CONFLICT_ADVANCE_STAGES.has(liveClient.lifecycleStage)
          ? 'CONFLICT_CHECK'
          : liveClient.lifecycleStage;
        tx.updateScoped(
          ['clients', input.linkedClientId],
          {
            conflictCheckId: checkId,
            conflictCheckStatus: 'PENDING_HUMAN_REVIEW',
            onboardingConflictCleared: false,
            lifecycleStage: nextStage,
          },
          { allowedKeys: CLIENT_LIFECYCLE_UPDATE_KEYS },
        );
      }

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'CONFLICT_CHECK_EXECUTED',
        resourceType: 'CONFLICT_CHECK',
        resourceId: checkId,
        outcome: 'SUCCESS',
        summary: `اجرای پایش تعارض منافع برای «${input.subjectName.trim()}» (${evaluation.matches.length} مورد تشابه، در انتظار بررسی انسانی)`,
        createdAt: nowServer,
      });
    },
    `firms/${firm.firmId}/conflictChecks/${checkId}`,
  );

  return {
    checkId,
    matchCount: evaluation.matches.length,
    highestScore: evaluation.highestScore,
  };
}

export async function reviewConflictCheckDecision(
  firm: FirmDoc,
  reviewerUid: string,
  reviewerName: string,
  check: ConflictCheckDoc,
  decision: 'CLEARED' | 'CONFIRMED_CONFLICT',
  reviewNotes: string,
  repo: FirmRepository = defaultFirmRepository,
  options: { overrideExisting?: boolean; locale?: LocaleMode } = {},
): Promise<void> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid: reviewerUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(reviewerUid, 'شناسه بررسی‌کننده');
  assertValidResourceId(check.checkId, 'شناسه گزارش تعارض');

  const locale = options.locale ?? 'fa';
  const cleanNotes = reviewNotes.trim();
  if (cleanNotes.length < 3) {
    throw new ClientRepositoryError(
      'VALIDATION_FAILED',
      locale === 'en'
        ? 'Review notes of at least 3 characters are required for conflict decisions.'
        : 'ثبت دلیل و یادداشت بررسی انسانی (حداقل ۳ کاراکتر) برای تصمیم تعارض منافع الزامی است.',
    );
  }

  const auditId = generateId('aud');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const reviewerMembership = await tx.getOptionalScoped<FirmMembershipDoc>([
        'memberships',
        reviewerUid,
      ]);
      if (
        !reviewerMembership ||
        reviewerMembership.firmId !== firm.firmId ||
        reviewerMembership.status !== 'ACTIVE' ||
        !hasPermission(reviewerMembership.roles, 'crm.conflicts.review')
      ) {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          locale === 'en'
            ? 'You do not have active permission to review conflict checks.'
            : 'شما مجوز فعال بررسی و تصمیم‌گیری درباره تعارض منافع را ندارید.',
        );
      }

      const liveCheck = await tx.getScoped<ConflictCheckDoc>(['conflictChecks', check.checkId]);
      const isOverride = liveCheck.reviewStatus !== 'PENDING_HUMAN_REVIEW';
      const isAdmin =
        reviewerMembership.roles.includes('FIRM_OWNER') ||
        reviewerMembership.roles.includes('FIRM_ADMIN');
      if (isOverride && !(options.overrideExisting === true && isAdmin)) {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          locale === 'en'
            ? 'This conflict check has already been decided. Only a firm owner/admin can explicitly override it.'
            : 'این بررسی تعارض قبلاً تصمیم‌گیری شده است. تغییر مجدد تنها با مجوز صریح مدیر/مالک موسسه مجاز است.',
        );
      }

      const nowServer = repo.adapter.serverTimestamp();

      tx.updateScoped(
        ['conflictChecks', liveCheck.checkId],
        {
          reviewStatus: decision,
          reviewNotes: cleanNotes,
          reviewedByUid: reviewerUid,
          reviewedByName: reviewerName.trim(),
          reviewedAt: nowServer,
        },
        { allowedKeys: CONFLICT_REVIEW_UPDATE_KEYS },
      );

      if (liveCheck.linkedClientId) {
        const liveClient = await tx.getOptionalScoped<ClientRecordDoc>([
          'clients',
          liveCheck.linkedClientId,
        ]);
        if (liveClient) {
          const nextStage =
            decision === 'CLEARED'
              ? EARLY_CONFLICT_ADVANCE_STAGES.has(liveClient.lifecycleStage)
                ? 'CONSULTATION_PENDING'
                : liveClient.lifecycleStage
              : PRE_ENGAGEMENT_CLIENT_STAGES.has(liveClient.lifecycleStage)
                ? 'DECLINED'
                : liveClient.lifecycleStage;
          tx.updateScoped(
            ['clients', liveCheck.linkedClientId],
            {
              conflictCheckId: liveCheck.checkId,
              conflictCheckStatus: decision,
              onboardingConflictCleared: decision === 'CLEARED',
              lifecycleStage: nextStage,
            },
            { allowedKeys: CLIENT_LIFECYCLE_UPDATE_KEYS },
          );
        }
      }

      if (liveCheck.linkedInquiryId && decision === 'CONFIRMED_CONFLICT') {
        tx.updateScoped(
          ['inquiries', liveCheck.linkedInquiryId],
          { status: 'DECLINED' },
          { allowedKeys: INQUIRY_STATUS_UPDATE_KEYS },
        );
      }

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid: reviewerUid,
        action: isOverride
          ? 'CONFLICT_CHECK_OVERRIDDEN'
          : decision === 'CLEARED'
            ? 'CONFLICT_CHECK_CLEARED'
            : 'CONFLICT_CHECK_CONFIRMED',
        resourceType: 'CONFLICT_CHECK',
        resourceId: liveCheck.checkId,
        outcome: 'SUCCESS',
        summary: isOverride
          ? `تغییر تصمیم تعارض منافع برای «${liveCheck.subjectName}» از ${liveCheck.reviewStatus} به ${decision}`
          : `تصمیم انسانی تعارض منافع برای «${liveCheck.subjectName}»: ${decision}`,
        createdAt: nowServer,
      });
    },
    `firms/${firm.firmId}/conflictChecks/${check.checkId}`,
  );
}

export async function scheduleConsultation(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  input: {
    inquiryId?: string;
    clientId?: string;
    clientName: string;
    consultationType: ConsultationType;
    consultationStage: ConsultationStage;
    scheduledAtIso: string;
    durationMinutes: number;
    assignedLawyerUid: string;
    assignedLawyerName: string;
    feeAmount: number;
    paymentStatus: 'UNPAID' | 'PAID' | 'WAIVED';
    notes?: string;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');
  assertValidResourceId(input.assignedLawyerUid, 'شناسه وکیل مسئول');
  if (input.inquiryId) assertValidResourceId(input.inquiryId, 'شناسه تقاضا');
  if (input.clientId) assertValidResourceId(input.clientId, 'شناسه موکل');

  const consultationId = generateId('con');
  const auditId = generateId('aud');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      if (input.inquiryId) {
        await tx.getScoped<ClientInquiryDoc>(['inquiries', input.inquiryId]);
      }
      if (input.clientId) {
        await tx.getScoped<ClientRecordDoc>(['clients', input.clientId]);
      }

      const nowServer = repo.adapter.serverTimestamp();
      const payload: Record<string, unknown> = {
        consultationId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        clientName: input.clientName.trim(),
        consultationType: input.consultationType,
        consultationStage: input.consultationStage,
        scheduledAtIso: input.scheduledAtIso,
        durationMinutes: input.durationMinutes,
        assignedLawyerUid: input.assignedLawyerUid,
        assignedLawyerName: input.assignedLawyerName.trim(),
        status: 'SCHEDULED',
        feeAmount: input.feeAmount,
        currencyUnit: firm.currencyUnit,
        paymentStatus: input.paymentStatus,
        postConsultationAction: 'NONE',
        staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
        createdByUid: actorUid,
        createdAt: nowServer,
        updatedAt: nowServer,
      };

      if (input.inquiryId) payload.inquiryId = input.inquiryId;
      if (input.clientId) payload.clientId = input.clientId;
      if (input.notes?.trim()) payload.notes = input.notes.trim();

      tx.setScoped(['consultations', consultationId], payload);

      if (input.inquiryId) {
        tx.updateScoped(
          ['inquiries', input.inquiryId],
          {
            status: 'CONSULTATION_SCHEDULED',
            assignedLawyerUid: input.assignedLawyerUid,
            assignedLawyerName: input.assignedLawyerName.trim(),
          },
          { allowedKeys: INQUIRY_STATUS_UPDATE_KEYS },
        );
      }

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'CONSULTATION_SCHEDULED',
        resourceType: 'CONSULTATION',
        resourceId: consultationId,
        outcome: 'SUCCESS',
        summary: `ثبت وقت مشاوره برای «${input.clientName.trim()}» با وکیل ${input.assignedLawyerName.trim()}`,
        createdAt: nowServer,
      });
    },
    `firms/${firm.firmId}/consultations/${consultationId}`,
  );
  return consultationId;
}

export async function updateConsultationOutcome(
  firm: FirmDoc,
  actorUid: string,
  consultation: ConsultationDoc,
  patch: {
    status: ConsultationStatus;
    paymentStatus: 'UNPAID' | 'PAID' | 'WAIVED';
    notes?: string;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');
  assertValidResourceId(consultation.consultationId, 'شناسه مشاوره');

  const auditId = generateId('aud');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveConsultation = await tx.getScoped<ConsultationDoc>([
        'consultations',
        consultation.consultationId,
      ]);

      const payload: Record<string, unknown> = {
        status: patch.status,
        paymentStatus: patch.paymentStatus,
      };
      if (patch.notes !== undefined && patch.notes.trim()) {
        payload.notes = patch.notes.trim();
      }

      tx.updateScoped(['consultations', liveConsultation.consultationId], payload, {
        allowedKeys: CONSULTATION_OUTCOME_UPDATE_KEYS,
      });
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'CONSULTATION_UPDATED',
        resourceType: 'CONSULTATION',
        resourceId: liveConsultation.consultationId,
        outcome: 'SUCCESS',
        summary: `به‌روزرسانی وضعیت مشاوره «${liveConsultation.clientName}» به ${patch.status}`,
        createdAt: repo.adapter.serverTimestamp(),
      });
    },
    `firms/${firm.firmId}/consultations/${consultation.consultationId}`,
  );
}

export async function convertConsultationToClient(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  consultation: ConsultationDoc,
  linkedInquiry: ClientInquiryDoc | undefined,
  action: 'CONVERTED_TO_CLIENT' | 'MATTER_PREP_READY',
  repo: FirmRepository = defaultFirmRepository,
  locale: LocaleMode = 'fa',
): Promise<string> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');
  assertValidResourceId(consultation.consultationId, 'شناسه مشاوره');

  const fallbackClientId = generateId('cli');
  const auditId = generateId('aud');

  return repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveConsult = await tx.getScoped<ConsultationDoc>([
        'consultations',
        consultation.consultationId,
      ]);
      if (liveConsult.convertedClientId && liveConsult.postConsultationAction !== 'NONE') {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          locale === 'en'
            ? 'This consultation session has already been converted to a client record.'
            : 'این جلسه مشاوره قبلاً به پرونده موکل تبدیل شده است.',
        );
      }

      const targetClientId = liveConsult.clientId ?? fallbackClientId;
      const liveInquiry = liveConsult.inquiryId
        ? await tx.getOptionalScoped<ClientInquiryDoc>(['inquiries', liveConsult.inquiryId])
        : linkedInquiry ?? null;

      let existingClientDoc: ClientRecordDoc | null = null;
      if (liveConsult.clientId) {
        existingClientDoc = await tx.getScoped<ClientRecordDoc>(['clients', liveConsult.clientId]);
      }

      const linkedInqCheckId = liveInquiry?.conflictCheckId;
      const linkedClientCheckId = existingClientDoc?.conflictCheckId;
      if (linkedInqCheckId && linkedClientCheckId && linkedInqCheckId !== linkedClientCheckId) {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          locale === 'en'
            ? 'Conflict check references on the linked inquiry and client do not match.'
            : 'گزارش‌های تعارض منافع متصل به تقاضا و موکل با هم مغایرت دارند.',
        );
      }

      // Fail closed: Never trust existingClientDoc.conflictCheckStatus alone; verify the actual
      // bound, identity-matched, complete, authorized conflictChecks document.
      const effectiveCheckId = linkedInqCheckId ?? linkedClientCheckId;
      const verifiedCheck = await verifyConflictCheckInClientTx(
        tx,
        firm,
        effectiveCheckId,
        {
          expectedClientId: liveConsult.clientId,
          expectedInquiryId: liveConsult.inquiryId,
          expectedConsultationId: liveConsult.consultationId,
          expectedIdentity: {
            fullName: liveConsult.clientName,
            nationalId: liveInquiry?.applicantNationalId ?? existingClientDoc?.nationalId,
            mobile: liveInquiry?.applicantMobile ?? existingClientDoc?.mobile,
            email: liveInquiry?.applicantEmail ?? existingClientDoc?.email,
          },
        },
        locale,
      );

      const nowServer = repo.adapter.serverTimestamp();
      if (!liveConsult.clientId) {
        const newClient: Record<string, unknown> = {
          clientId: targetClientId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          fullName: liveConsult.clientName,
          clientType: 'NATURAL_PERSON',
          category: locale === 'en' ? 'Converted Consultation Client' : 'موکل تبدیل‌شده از مشاوره',
          lifecycleStage: action === 'MATTER_PREP_READY' ? 'ACTIVE_CLIENT' : 'ENGAGEMENT_PENDING',
          assignedLawyerUid: liveConsult.assignedLawyerUid,
          assignedLawyerName: liveConsult.assignedLawyerName,
          conflictCheckId: verifiedCheck.checkId,
          conflictCheckStatus: 'CLEARED',
          onboardingIdentityVerified: Boolean(liveInquiry?.applicantNationalId),
          onboardingConflictCleared: true,
          onboardingContactConfirmed: Boolean(liveInquiry?.applicantMobile),
          onboardingEngagementSigned: action === 'MATTER_PREP_READY',
          staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
          createdByUid: actorUid,
          createdAt: nowServer,
          updatedAt: nowServer,
        };
        if (liveInquiry?.applicantMobile) newClient.mobile = liveInquiry.applicantMobile;
        if (liveInquiry?.applicantEmail) newClient.email = liveInquiry.applicantEmail;
        if (liveInquiry?.applicantNationalId) newClient.nationalId = liveInquiry.applicantNationalId;
        if (liveInquiry?.relatedOrgName) newClient.organizationName = liveInquiry.relatedOrgName;
        if (liveConsult.notes) newClient.internalNotes = liveConsult.notes;

        tx.setScoped(['clients', targetClientId], newClient);
      } else {
        tx.updateScoped(
          ['clients', targetClientId],
          {
            lifecycleStage: action === 'MATTER_PREP_READY' ? 'ACTIVE_CLIENT' : 'ENGAGEMENT_PENDING',
            conflictCheckId: verifiedCheck.checkId,
            conflictCheckStatus: 'CLEARED',
            onboardingConflictCleared: true,
            onboardingEngagementSigned: action === 'MATTER_PREP_READY',
          },
          { allowedKeys: CLIENT_LIFECYCLE_UPDATE_KEYS },
        );
      }

      tx.updateScoped(
        ['consultations', liveConsult.consultationId],
        {
          status: 'COMPLETED',
          postConsultationAction: action,
          convertedClientId: targetClientId,
        },
        { allowedKeys: CONSULTATION_OUTCOME_UPDATE_KEYS },
      );

      if (liveConsult.inquiryId) {
        tx.updateScoped(
          ['inquiries', liveConsult.inquiryId],
          {
            status: 'CONVERTED',
            convertedClientId: targetClientId,
          },
          { allowedKeys: INQUIRY_STATUS_UPDATE_KEYS },
        );
      }

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'CONSULTATION_CONVERTED',
        resourceType: 'CONSULTATION',
        resourceId: liveConsult.consultationId,
        outcome: 'SUCCESS',
        summary: `تبدیل مشاوره «${liveConsult.clientName}» به موکل رسمی (${action})`,
        createdAt: nowServer,
      });

      return targetClientId;
    },
    `firms/${firm.firmId}/consultations/${consultation.consultationId}`,
  );
}

