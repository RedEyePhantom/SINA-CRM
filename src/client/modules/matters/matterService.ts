import { Timestamp } from 'firebase/firestore';
import { hasPermission } from '../../../shared/auth/roles.ts';
import { toLatinDigits } from '../../../shared/localization/jalali.ts';
import type { LocaleMode } from '../../../shared/localization/locale.ts';
import { validateMatterTransition } from '../../../shared/matters/matterStateMachine.ts';
import {
  getMatterStatusLabel,
  type MatterCategory,
  type MatterEventType,
  type MatterPartyRole,
  type MatterPriority,
  type MatterStatus,
  type ProceedingStage,
  type ProceedingStatus,
} from '../../../shared/matters/matterTypes.ts';
import {
  assertFirmScopeContext,
  assertValidResourceId,
  ClientRepositoryError,
  defaultFirmRepository,
  type FirmRepository,
  type FirmScopeContext,
} from '../../lib/firestoreRepository.ts';
import {
  buildStaffAccessUids,
  verifyConflictCheckInClientTx,
  type ClientRecordDoc,
} from '../crm/crmService.ts';
import type { FirmDoc, FirmMembershipDoc } from '../identity/identityService.ts';

export interface MatterDoc {
  matterId: string;
  firmId: string;
  firmOwnerUid: string;
  internalRef: string;
  isTemporary: boolean;
  title: string;
  category: MatterCategory;
  status: MatterStatus;
  priority: MatterPriority;
  jurisdiction?: string;
  departmentName?: string;
  description?: string;
  primaryClientId?: string;
  primaryClientName: string;
  conflictCheckId?: string;
  internalMatterReason?: string;
  leadLawyerUid: string;
  leadLawyerName: string;
  assignedLawyerUids: string[];
  assignedLawyerNames: string[];
  lastTransitionReason?: string;
  clientPortalVisible: boolean;
  linkedClientPortalUid?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MatterProceedingDoc {
  proceedingId: string;
  matterId: string;
  firmId: string;
  firmOwnerUid: string;
  stage: ProceedingStage;
  title: string;
  courtName: string;
  branchName?: string;
  city?: string;
  status: ProceedingStatus;
  clientVisible: boolean;
  linkedClientPortalUid?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CaseReferenceDoc {
  referenceId: string;
  matterId: string;
  proceedingId: string;
  firmId: string;
  firmOwnerUid: string;
  officialCaseNumber: string;
  courtArchiveNumber?: string;
  cmsTrackingCode?: string;
  courtName: string;
  branchName?: string;
  isPrimary: boolean;
  clientVisible: boolean;
  linkedClientPortalUid?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
}

export interface MatterPartyDoc {
  partyId: string;
  matterId: string;
  firmId: string;
  firmOwnerUid: string;
  fullName: string;
  partyRole: MatterPartyRole;
  nationalId?: string;
  clientId?: string;
  notes?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
}

export interface MatterEventDoc {
  eventId: string;
  matterId: string;
  firmId: string;
  firmOwnerUid: string;
  eventType: MatterEventType;
  title: string;
  description: string;
  fromStatus?: string;
  toStatus?: string;
  reason?: string;
  occurredDateJalali: string;
  clientVisible: boolean;
  linkedClientPortalUid?: string;
  actorUid: string;
  actorName: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
}

export interface MatterInternalNoteDoc {
  noteId: string;
  matterId: string;
  firmId: string;
  firmOwnerUid: string;
  visibility: 'INTERNAL_STAFF_ONLY';
  title: string;
  content: string;
  isPinned: boolean;
  authorUid: string;
  authorName: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export function getTodayJalaliYmd(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = toLatinDigits(parts.find((p) => p.type === 'year')?.value ?? '1405').replace(/\D/g, '').slice(0, 4);
  const month = toLatinDigits(parts.find((p) => p.type === 'month')?.value ?? '01').padStart(2, '0');
  const day = toLatinDigits(parts.find((p) => p.type === 'day')?.value ?? '01').padStart(2, '0');
  return `${year}/${month}/${day}`;
}

export function generateDefaultInternalRef(isTemporary: boolean): string {
  const jalaliYear = getTodayJalaliYmd().slice(0, 4);
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `${isTemporary ? 'TMP' : 'MAT'}-${jalaliYear}-${suffix}`;
}

const MATTER_MUTABLE_KEYS = new Set<string>([
  'status',
  'isTemporary',
  'priority',
  'leadLawyerUid',
  'leadLawyerName',
  'assignedLawyerUids',
  'assignedLawyerNames',
  'lastTransitionReason',
  'clientPortalVisible',
  'linkedClientPortalUid',
  'jurisdiction',
  'departmentName',
  'staffAccessUids',
]);

const MATTER_NOTE_MUTABLE_KEYS = new Set<string>(['isPinned']);

function buildMatterScope(firm: FirmDoc, actorUid?: string): FirmScopeContext {
  const ctx: FirmScopeContext = { firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid };
  assertFirmScopeContext(ctx);
  return ctx;
}

export async function createMatterWorkspace(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  input: {
    title: string;
    category: MatterCategory;
    isTemporary: boolean;
    internalRef: string;
    initialStatus: 'DRAFT' | 'INTAKE' | 'UNDER_REVIEW' | 'ACTIVE';
    priority: MatterPriority;
    jurisdiction?: string;
    departmentName?: string;
    description?: string;
    primaryClientId?: string;
    primaryClientName: string;
    conflictCheckId?: string;
    internalMatterReason?: string;
    leadLawyerUid: string;
    leadLawyerName: string;
    assignedLawyerUids: string[];
    assignedLawyerNames: string[];
    clientPortalVisible: boolean;
    linkedClientPortalUid?: string;
  },
  repo: FirmRepository = defaultFirmRepository,
  locale: LocaleMode = 'fa',
): Promise<string> {
  const firmCtx = buildMatterScope(firm, actorUid);
  const cleanClientId = input.primaryClientId?.trim() || undefined;
  const cleanRequestedCheckId = input.conflictCheckId?.trim() || undefined;
  if (cleanClientId) {
    assertValidResourceId(cleanClientId, 'شناسه موکل');
  }
  if (cleanRequestedCheckId) {
    assertValidResourceId(cleanRequestedCheckId, 'شناسه بررسی تعارض');
  }
  if (input.linkedClientPortalUid?.trim()) {
    assertValidResourceId(input.linkedClientPortalUid.trim(), 'شناسه پورتال موکل');
  }

  const isClientlessTemporary = Boolean(input.isTemporary && !cleanClientId);
  const cleanInternalReason = input.internalMatterReason?.trim() || undefined;
  if (!isClientlessTemporary && !cleanClientId) {
    throw new ClientRepositoryError(
      'VALIDATION_FAILED',
      locale === 'en'
        ? 'A primary client and a verified cleared conflict check are required to open a formal matter.'
        : 'برای ایجاد پرونده اصلی، انتخاب موکل و ارائه بررسی عدم تعارض تاییدشده الزامی است.',
    );
  }
  if (isClientlessTemporary && (!cleanInternalReason || cleanInternalReason.length < 5)) {
    throw new ClientRepositoryError(
      'VALIDATION_FAILED',
      locale === 'en'
        ? 'Temporary client-less matters require an explicit internal reason (at least 5 characters).'
        : 'برای ثبت پرونده موقت/داخلی بدون موکل، ذکر دلیل صریح داخلی (حداقل ۵ کاراکتر) الزامی است.',
    );
  }

  const matterId = generateId('mat');
  const eventId = generateId('evt');
  const partyId = generateId('mpy');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  const assignedUids = input.assignedLawyerUids.length > 0 ? input.assignedLawyerUids : [input.leadLawyerUid];
  const assignedNames = input.assignedLawyerNames.length === assignedUids.length
    ? input.assignedLawyerNames
    : [input.leadLawyerName];

  const effectivePortalVisible = isClientlessTemporary ? false : input.clientPortalVisible;

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      let verifiedCheckId: string | undefined;
      if (isClientlessTemporary) {
        const actorMember = await tx.getOptionalScoped<FirmMembershipDoc>(['memberships', actorUid]);
        if (
          !actorMember ||
          actorMember.firmId !== firm.firmId ||
          actorMember.status !== 'ACTIVE' ||
          !hasPermission(actorMember.roles, 'matter.temporary.create')
        ) {
          throw new ClientRepositoryError(
            'INVALID_STATE_TRANSITION',
            locale === 'en'
              ? 'You do not have permission to open a temporary internal matter without a client.'
              : 'شما مجوز ایجاد پرونده موقت داخلی بدون موکل را ندارید.',
          );
        }
      } else if (cleanClientId) {
        const liveClient = await tx.getScoped<ClientRecordDoc>(['clients', cleanClientId]);
        if (
          liveClient.conflictCheckId &&
          cleanRequestedCheckId &&
          liveClient.conflictCheckId !== cleanRequestedCheckId
        ) {
          throw new ClientRepositoryError(
            'INVALID_STATE_TRANSITION',
            locale === 'en'
              ? 'Provided conflict check ID does not match the latest check linked to this client.'
              : 'شناسه گزارش تعارض منافع ارسالی با آخرین گزارش متصل به این موکل مغایرت دارد.',
          );
        }
        const verifiedCheck = await verifyConflictCheckInClientTx(
          tx,
          firm,
          cleanRequestedCheckId ?? liveClient.conflictCheckId,
          {
            expectedClientId: cleanClientId,
            expectedIdentity: {
              fullName: liveClient.fullName,
              nationalId: liveClient.nationalId,
              mobile: liveClient.mobile,
              email: liveClient.email,
            },
          },
          locale,
        );
        verifiedCheckId = verifiedCheck.checkId;
      }

      const matterPayload: Record<string, unknown> = {
        matterId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        internalRef: input.internalRef.trim().toUpperCase(),
        isTemporary: input.isTemporary,
        title: input.title.trim(),
        category: input.category,
        status: input.initialStatus,
        priority: input.priority,
        primaryClientName: input.primaryClientName.trim(),
        leadLawyerUid: input.leadLawyerUid,
        leadLawyerName: input.leadLawyerName.trim(),
        assignedLawyerUids: assignedUids,
        assignedLawyerNames: assignedNames,
        clientPortalVisible: effectivePortalVisible,
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowTs,
        updatedAt: nowTs,
      };

      if (input.jurisdiction?.trim()) matterPayload.jurisdiction = input.jurisdiction.trim();
      if (input.departmentName?.trim()) matterPayload.departmentName = input.departmentName.trim();
      if (input.description?.trim()) matterPayload.description = input.description.trim();
      if (cleanClientId) matterPayload.primaryClientId = cleanClientId;
      if (verifiedCheckId) matterPayload.conflictCheckId = verifiedCheckId;
      if (isClientlessTemporary && cleanInternalReason) {
        matterPayload.internalMatterReason = cleanInternalReason;
      }
      if (!isClientlessTemporary && input.linkedClientPortalUid?.trim()) {
        matterPayload.linkedClientPortalUid = input.linkedClientPortalUid.trim();
      }

      const eventPayload: Record<string, unknown> = {
        eventId,
        matterId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        eventType: 'MATTER_CREATED',
        title:
          locale === 'en'
            ? input.isTemporary
              ? 'Provisional Matter Opened'
              : 'Legal Matter Opened'
            : input.isTemporary
              ? 'تشکیل پرونده موقت داخلی'
              : 'تشکیل پرونده حقوقی',
        description:
          locale === 'en'
            ? isClientlessTemporary
              ? `Internal provisional matter ${input.internalRef.trim().toUpperCase()} opened. Reason: ${cleanInternalReason}`
              : `Matter ${input.internalRef.trim().toUpperCase()} opened with status "${getMatterStatusLabel(input.initialStatus, 'en')}".`
            : isClientlessTemporary
              ? `پرونده موقت داخلی ${input.internalRef.trim().toUpperCase()} ایجاد شد. دلیل: ${cleanInternalReason}`
              : `پرونده با کد داخلی ${input.internalRef.trim().toUpperCase()} در وضعیت «${getMatterStatusLabel(input.initialStatus, 'fa')}» ایجاد شد.`,
        toStatus: input.initialStatus,
        occurredDateJalali: getTodayJalaliYmd(),
        clientVisible: effectivePortalVisible,
        actorUid,
        actorName: actorName.trim(),
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowTs,
      };
      if (!isClientlessTemporary && input.linkedClientPortalUid?.trim()) {
        eventPayload.linkedClientPortalUid = input.linkedClientPortalUid.trim();
      }

      const partyPayload: Record<string, unknown> = {
        partyId,
        matterId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        fullName: input.primaryClientName.trim(),
        partyRole: 'CLIENT_PLAINTIFF',
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowTs,
      };
      if (cleanClientId) partyPayload.clientId = cleanClientId;

      tx.setScoped(['matters', matterId], matterPayload);
      tx.setScoped(['matters', matterId, 'events', eventId], eventPayload);
      tx.setScoped(['matters', matterId, 'parties', partyId], partyPayload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: isClientlessTemporary ? 'TEMPORARY_INTERNAL_MATTER_CREATED' : 'MATTER_CREATED',
        resourceType: 'MATTER',
        resourceId: matterId,
        outcome: 'SUCCESS',
        summary: isClientlessTemporary
          ? `ایجاد پرونده موقت داخلی «${input.title.trim()}» (${input.internalRef.trim().toUpperCase()})`
          : `ایجاد پرونده «${input.title.trim()}» (${input.internalRef.trim().toUpperCase()})`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/matters/${matterId}`,
  );
  return matterId;
}

export async function transitionMatterStatus(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  matter: MatterDoc,
  nextStatus: MatterStatus,
  reason: string,
  clientVisible: boolean,
  repo: FirmRepository = defaultFirmRepository,
  locale: LocaleMode = 'fa',
): Promise<void> {
  const firmCtx = buildMatterScope(firm, actorUid);
  assertValidResourceId(matter.matterId, 'شناسه پرونده');

  const eventId = generateId('evt');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const cleanReason = reason.trim();
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveMatter = await tx.getScoped<MatterDoc>(['matters', matter.matterId]);
      const check = validateMatterTransition({
        currentStatus: liveMatter.status,
        nextStatus,
        reason,
        actorRoles,
        locale,
      });
      if (!check.valid) {
        throw new Error(
          check.error ??
            (locale === 'en' ? 'Status transition is not permitted.' : 'انتقال وضعیت مجاز نیست.'),
        );
      }

      const matterUpdate: Record<string, unknown> = {
        status: nextStatus,
        staffAccessUids,
      };
      if (cleanReason) {
        matterUpdate.lastTransitionReason = cleanReason;
      }

      const eventPayload: Record<string, unknown> = {
        eventId,
        matterId: liveMatter.matterId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        eventType: 'STATUS_CHANGE',
        title:
          locale === 'en'
            ? `Status transitioned to "${getMatterStatusLabel(nextStatus, 'en')}"`
            : `تغییر وضعیت به «${getMatterStatusLabel(nextStatus, 'fa')}»`,
        description:
          locale === 'en'
            ? cleanReason
              ? `Matter status changed from "${getMatterStatusLabel(liveMatter.status, 'en')}" to "${getMatterStatusLabel(nextStatus, 'en')}". Reason: ${cleanReason}`
              : `Matter status changed from "${getMatterStatusLabel(liveMatter.status, 'en')}" to "${getMatterStatusLabel(nextStatus, 'en')}".`
            : cleanReason
              ? `وضعیت پرونده از «${getMatterStatusLabel(liveMatter.status, 'fa')}» به «${getMatterStatusLabel(nextStatus, 'fa')}» تغییر یافت. دلیل: ${cleanReason}`
              : `وضعیت پرونده از «${getMatterStatusLabel(liveMatter.status, 'fa')}» به «${getMatterStatusLabel(nextStatus, 'fa')}» تغییر یافت.`,
        fromStatus: liveMatter.status,
        toStatus: nextStatus,
        occurredDateJalali: getTodayJalaliYmd(),
        clientVisible,
        actorUid,
        actorName: actorName.trim(),
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowTs,
      };
      if (cleanReason) eventPayload.reason = cleanReason;
      if (liveMatter.linkedClientPortalUid) {
        eventPayload.linkedClientPortalUid = liveMatter.linkedClientPortalUid;
      }

      tx.updateScoped(['matters', liveMatter.matterId], matterUpdate, {
        allowedKeys: MATTER_MUTABLE_KEYS,
      });
      tx.setScoped(['matters', liveMatter.matterId, 'events', eventId], eventPayload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'MATTER_STATUS_TRANSITIONED',
        resourceType: 'MATTER',
        resourceId: liveMatter.matterId,
        outcome: 'SUCCESS',
        summary: `تغییر وضعیت پرونده «${liveMatter.internalRef}» از ${liveMatter.status} به ${nextStatus}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/matters/${matter.matterId}`,
  );
}

export async function promoteTemporaryMatter(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  matter: MatterDoc,
  repo: FirmRepository = defaultFirmRepository,
  locale: LocaleMode = 'fa',
): Promise<void> {
  if (!matter.isTemporary) return;
  const firmCtx = buildMatterScope(firm, actorUid);
  assertValidResourceId(matter.matterId, 'شناسه پرونده');

  const eventId = generateId('evt');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveMatter = await tx.getScoped<MatterDoc>(['matters', matter.matterId]);
      if (!liveMatter.isTemporary) {
        return;
      }

      const eventPayload: Record<string, unknown> = {
        eventId,
        matterId: liveMatter.matterId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        eventType: 'MATTER_PROMOTED_FORMAL',
        title:
          locale === 'en'
            ? 'Provisional Matter Promoted to Formal'
            : 'تبدیل پرونده موقت به پرونده رسمی',
        description:
          locale === 'en'
            ? `Matter ${liveMatter.internalRef} has been promoted to a formal court matter and is ready for official court case references.`
            : `پرونده با کد داخلی ${liveMatter.internalRef} به پرونده رسمی موسسه ارتقا یافت و آماده ثبت شماره‌های رسمی دادگستری است.`,
        occurredDateJalali: getTodayJalaliYmd(),
        clientVisible: liveMatter.clientPortalVisible,
        actorUid,
        actorName: actorName.trim(),
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowTs,
      };
      if (liveMatter.linkedClientPortalUid) {
        eventPayload.linkedClientPortalUid = liveMatter.linkedClientPortalUid;
      }

      tx.updateScoped(
        ['matters', liveMatter.matterId],
        {
          isTemporary: false,
          staffAccessUids,
        },
        { allowedKeys: MATTER_MUTABLE_KEYS },
      );
      tx.setScoped(['matters', liveMatter.matterId, 'events', eventId], eventPayload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'MATTER_PROMOTED_FORMAL',
        resourceType: 'MATTER',
        resourceId: liveMatter.matterId,
        outcome: 'SUCCESS',
        summary: `ارتقای پرونده موقت «${liveMatter.internalRef}» به پرونده رسمی`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/matters/${matter.matterId}`,
  );
}

export async function updateMatterTeamAndPortal(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  matter: MatterDoc,
  patch: {
    priority: MatterPriority;
    leadLawyerUid: string;
    leadLawyerName: string;
    assignedLawyerUids: string[];
    assignedLawyerNames: string[];
    clientPortalVisible: boolean;
    linkedClientPortalUid?: string;
    jurisdiction?: string;
    departmentName?: string;
  },
  repo: FirmRepository = defaultFirmRepository,
  locale: LocaleMode = 'fa',
): Promise<void> {
  const firmCtx = buildMatterScope(firm, actorUid);
  assertValidResourceId(matter.matterId, 'شناسه پرونده');
  if (patch.linkedClientPortalUid?.trim()) {
    assertValidResourceId(patch.linkedClientPortalUid.trim(), 'شناسه پورتال موکل');
  }

  const eventId = generateId('evt');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  const updatePayload: Record<string, unknown> = {
    priority: patch.priority,
    leadLawyerUid: patch.leadLawyerUid,
    leadLawyerName: patch.leadLawyerName.trim(),
    assignedLawyerUids: patch.assignedLawyerUids,
    assignedLawyerNames: patch.assignedLawyerNames,
    clientPortalVisible: patch.clientPortalVisible,
    staffAccessUids,
  };

  if (patch.linkedClientPortalUid?.trim()) {
    updatePayload.linkedClientPortalUid = patch.linkedClientPortalUid.trim();
  }
  if (patch.jurisdiction?.trim()) updatePayload.jurisdiction = patch.jurisdiction.trim();
  if (patch.departmentName?.trim()) updatePayload.departmentName = patch.departmentName.trim();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveMatter = await tx.getScoped<MatterDoc>(['matters', matter.matterId]);
      tx.updateScoped(['matters', liveMatter.matterId], updatePayload, {
        allowedKeys: MATTER_MUTABLE_KEYS,
      });
      tx.setScoped(['matters', liveMatter.matterId, 'events', eventId], {
        eventId,
        matterId: liveMatter.matterId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        eventType: 'LAWYER_ASSIGNED',
        title:
          locale === 'en'
            ? 'Counsel Team & Client Portal Settings Updated'
            : 'به‌روزرسانی تیم وکلا و تنظیمات پورتال موکل',
        description:
          locale === 'en'
            ? `Lead counsel: ${patch.leadLawyerName.trim()} (${patch.assignedLawyerUids.length} assigned). Client portal visibility: ${patch.clientPortalVisible ? 'Enabled' : 'Disabled'}.`
            : `وکیل مسئول: ${patch.leadLawyerName.trim()} (${patch.assignedLawyerUids.length} همکار منتسب). نمایش در پورتال موکل: ${patch.clientPortalVisible ? 'فعال' : 'غیرفعال'}.`,
        occurredDateJalali: getTodayJalaliYmd(),
        clientVisible: false,
        actorUid,
        actorName: actorName.trim(),
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowTs,
      });
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'MATTER_ASSIGNMENTS_UPDATED',
        resourceType: 'MATTER',
        resourceId: liveMatter.matterId,
        outcome: 'SUCCESS',
        summary: `به‌روزرسانی وکلا و دسترسی پورتال پرونده «${liveMatter.internalRef}»`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/matters/${matter.matterId}`,
  );
}

export async function addMatterProceeding(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  matter: MatterDoc,
  input: {
    stage: ProceedingStage;
    title: string;
    courtName: string;
    branchName?: string;
    city?: string;
    status: ProceedingStatus;
    clientVisible: boolean;
  },
  repo: FirmRepository = defaultFirmRepository,
  locale: LocaleMode = 'fa',
): Promise<string> {
  const firmCtx = buildMatterScope(firm, actorUid);
  assertValidResourceId(matter.matterId, 'شناسه پرونده');

  const proceedingId = generateId('prc');
  const eventId = generateId('evt');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  const payload: Record<string, unknown> = {
    proceedingId,
    matterId: matter.matterId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    stage: input.stage,
    title: input.title.trim(),
    courtName: input.courtName.trim(),
    status: input.status,
    clientVisible: input.clientVisible,
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: nowTs,
    updatedAt: nowTs,
  };

  if (input.branchName?.trim()) payload.branchName = input.branchName.trim();
  if (input.city?.trim()) payload.city = input.city.trim();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveMatter = await tx.getScoped<MatterDoc>(['matters', matter.matterId]);
      if (liveMatter.linkedClientPortalUid) {
        payload.linkedClientPortalUid = liveMatter.linkedClientPortalUid;
      }

      const eventPayload: Record<string, unknown> = {
        eventId,
        matterId: liveMatter.matterId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        eventType: 'PROCEEDING_ADDED',
        title:
          locale === 'en'
            ? `Proceeding added: ${input.title.trim()}`
            : `ثبت دادرسی جدید: ${input.title.trim()}`,
        description:
          locale === 'en'
            ? `Court: ${input.courtName.trim()}${input.branchName?.trim() ? ` — Branch ${input.branchName.trim()}` : ''}`
            : `مرجع رسیدگی: ${input.courtName.trim()}${input.branchName?.trim() ? ` — شعبه ${input.branchName.trim()}` : ''}`,
        occurredDateJalali: getTodayJalaliYmd(),
        clientVisible: input.clientVisible && liveMatter.clientPortalVisible,
        actorUid,
        actorName: actorName.trim(),
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowTs,
      };
      if (liveMatter.linkedClientPortalUid) {
        eventPayload.linkedClientPortalUid = liveMatter.linkedClientPortalUid;
      }

      tx.setScoped(['matters', liveMatter.matterId, 'proceedings', proceedingId], payload);
      tx.setScoped(['matters', liveMatter.matterId, 'events', eventId], eventPayload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'PROCEEDING_CREATED',
        resourceType: 'PROCEEDING',
        resourceId: proceedingId,
        outcome: 'SUCCESS',
        summary: `ثبت مرحله دادرسی «${input.title.trim()}» در پرونده ${liveMatter.internalRef}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/matters/${matter.matterId}/proceedings/${proceedingId}`,
  );
  return proceedingId;
}

export async function addCaseReference(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  matter: MatterDoc,
  input: {
    proceedingId: string;
    officialCaseNumber: string;
    courtArchiveNumber?: string;
    cmsTrackingCode?: string;
    courtName: string;
    branchName?: string;
    isPrimary: boolean;
    clientVisible: boolean;
  },
  repo: FirmRepository = defaultFirmRepository,
  locale: LocaleMode = 'fa',
): Promise<string> {
  const firmCtx = buildMatterScope(firm, actorUid);
  assertValidResourceId(matter.matterId, 'شناسه پرونده');
  assertValidResourceId(input.proceedingId, 'شناسه مرحله دادرسی');

  const referenceId = generateId('ref');
  const eventId = generateId('evt');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  const payload: Record<string, unknown> = {
    referenceId,
    matterId: matter.matterId,
    proceedingId: input.proceedingId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    officialCaseNumber: input.officialCaseNumber.trim(),
    courtName: input.courtName.trim(),
    isPrimary: input.isPrimary,
    clientVisible: input.clientVisible,
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: nowTs,
  };

  if (input.courtArchiveNumber?.trim()) payload.courtArchiveNumber = input.courtArchiveNumber.trim();
  if (input.cmsTrackingCode?.trim()) payload.cmsTrackingCode = input.cmsTrackingCode.trim();
  if (input.branchName?.trim()) payload.branchName = input.branchName.trim();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveMatter = await tx.getScoped<MatterDoc>(['matters', matter.matterId]);
      if (liveMatter.linkedClientPortalUid) {
        payload.linkedClientPortalUid = liveMatter.linkedClientPortalUid;
      }

      const eventPayload: Record<string, unknown> = {
        eventId,
        matterId: liveMatter.matterId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        eventType: 'CASE_REFERENCE_ADDED',
        title:
          locale === 'en'
            ? `Official case number recorded: ${input.officialCaseNumber.trim()}`
            : `ثبت شماره پرونده رسمی: ${input.officialCaseNumber.trim()}`,
        description:
          locale === 'en'
            ? `Court: ${input.courtName.trim()}${input.courtArchiveNumber?.trim() ? ` · Archive: ${input.courtArchiveNumber.trim()}` : ''}`
            : `مرجع: ${input.courtName.trim()}${input.courtArchiveNumber?.trim() ? ` · بایگانی: ${input.courtArchiveNumber.trim()}` : ''}`,
        occurredDateJalali: getTodayJalaliYmd(),
        clientVisible: input.clientVisible && liveMatter.clientPortalVisible,
        actorUid,
        actorName: actorName.trim(),
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowTs,
      };
      if (liveMatter.linkedClientPortalUid) {
        eventPayload.linkedClientPortalUid = liveMatter.linkedClientPortalUid;
      }

      tx.setScoped(['matters', liveMatter.matterId, 'caseReferences', referenceId], payload);
      tx.setScoped(['matters', liveMatter.matterId, 'events', eventId], eventPayload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'CASE_REFERENCE_ADDED',
        resourceType: 'CASE_REFERENCE',
        resourceId: referenceId,
        outcome: 'SUCCESS',
        summary: `ثبت شماره رسمی ${input.officialCaseNumber.trim()} برای پرونده ${liveMatter.internalRef}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/matters/${matter.matterId}/caseReferences/${referenceId}`,
  );
  return referenceId;
}

export async function addMatterParty(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  matter: MatterDoc,
  input: {
    fullName: string;
    partyRole: MatterPartyRole;
    nationalId?: string;
    clientId?: string;
    notes?: string;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  const firmCtx = buildMatterScope(firm, actorUid);
  assertValidResourceId(matter.matterId, 'شناسه پرونده');
  if (input.clientId?.trim()) {
    assertValidResourceId(input.clientId.trim(), 'شناسه موکل');
  }

  const partyId = generateId('mpy');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  const payload: Record<string, unknown> = {
    partyId,
    matterId: matter.matterId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    fullName: input.fullName.trim(),
    partyRole: input.partyRole,
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: nowTs,
  };
  if (input.nationalId?.trim()) payload.nationalId = input.nationalId.trim();
  if (input.clientId?.trim()) payload.clientId = input.clientId.trim();
  if (input.notes?.trim()) payload.notes = input.notes.trim();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveMatter = await tx.getScoped<MatterDoc>(['matters', matter.matterId]);
      tx.setScoped(['matters', liveMatter.matterId, 'parties', partyId], payload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'MATTER_PARTY_ADDED',
        resourceType: 'MATTER_PARTY',
        resourceId: partyId,
        outcome: 'SUCCESS',
        summary: `افزودن طرف دعوا «${input.fullName.trim()}» به پرونده ${liveMatter.internalRef}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/matters/${matter.matterId}/parties/${partyId}`,
  );
  return partyId;
}

export async function addMatterTimelineEvent(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  matter: MatterDoc,
  input: {
    eventType: MatterEventType;
    title: string;
    description: string;
    occurredDateJalali: string;
    clientVisible: boolean;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  const firmCtx = buildMatterScope(firm, actorUid);
  assertValidResourceId(matter.matterId, 'شناسه پرونده');

  const eventId = generateId('evt');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  const payload: Record<string, unknown> = {
    eventId,
    matterId: matter.matterId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    eventType: input.eventType,
    title: input.title.trim(),
    description: input.description.trim(),
    occurredDateJalali: input.occurredDateJalali.trim(),
    clientVisible: input.clientVisible,
    actorUid,
    actorName: actorName.trim(),
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: nowTs,
  };

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveMatter = await tx.getScoped<MatterDoc>(['matters', matter.matterId]);
      if (liveMatter.linkedClientPortalUid) {
        payload.linkedClientPortalUid = liveMatter.linkedClientPortalUid;
      }
      tx.setScoped(['matters', liveMatter.matterId, 'events', eventId], payload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'MATTER_EVENT_LOGGED',
        resourceType: 'MATTER_EVENT',
        resourceId: eventId,
        outcome: 'SUCCESS',
        summary: `ثبت رویداد «${input.title.trim()}» در خط زمانی پرونده ${liveMatter.internalRef}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/matters/${matter.matterId}/events/${eventId}`,
  );
  return eventId;
}

export async function createMatterInternalNote(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  matter: MatterDoc,
  input: {
    title: string;
    content: string;
    isPinned: boolean;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  const firmCtx = buildMatterScope(firm, actorUid);
  assertValidResourceId(matter.matterId, 'شناسه پرونده');

  const noteId = generateId('mtn');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveMatter = await tx.getScoped<MatterDoc>(['matters', matter.matterId]);
      tx.setScoped(['matters', liveMatter.matterId, 'notes', noteId], {
        noteId,
        matterId: liveMatter.matterId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        visibility: 'INTERNAL_STAFF_ONLY',
        title: input.title.trim(),
        content: input.content.trim(),
        isPinned: input.isPinned,
        authorUid: actorUid,
        authorName: actorName.trim(),
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'MATTER_INTERNAL_NOTE_ADDED',
        resourceType: 'MATTER_NOTE',
        resourceId: noteId,
        outcome: 'SUCCESS',
        summary: `ثبت یادداشت محرمانه داخلی برای پرونده ${liveMatter.internalRef}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/matters/${matter.matterId}/notes/${noteId}`,
  );
  return noteId;
}

export async function toggleMatterInternalNotePin(
  firm: FirmDoc,
  matterId: string,
  note: MatterInternalNoteDoc,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  const firmCtx = buildMatterScope(firm);
  assertValidResourceId(matterId, 'شناسه پرونده');
  assertValidResourceId(note.noteId, 'شناسه یادداشت');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveNote = await tx.getScoped<MatterInternalNoteDoc>([
        'matters',
        matterId,
        'notes',
        note.noteId,
      ]);
      tx.updateScoped(
        ['matters', matterId, 'notes', note.noteId],
        {
          isPinned: !liveNote.isPinned,
        },
        { allowedKeys: MATTER_NOTE_MUTABLE_KEYS },
      );
    },
    `firms/${firm.firmId}/matters/${matterId}/notes/${note.noteId}`,
  );
}
