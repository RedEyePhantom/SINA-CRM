import {
  doc,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { toLatinDigits } from '../../../shared/localization/jalali.ts';
import { validateMatterTransition } from '../../../shared/matters/matterStateMachine.ts';
import {
  MATTER_STATUS_LABELS_FA,
  type MatterCategory,
  type MatterEventType,
  type MatterPartyRole,
  type MatterPriority,
  type MatterStatus,
  type ProceedingStage,
  type ProceedingStatus,
} from '../../../shared/matters/matterTypes.ts';
import { db } from '../../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../../lib/firestoreErrors.ts';
import { buildStaffAccessUids } from '../crm/crmService.ts';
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
    leadLawyerUid: string;
    leadLawyerName: string;
    assignedLawyerUids: string[];
    assignedLawyerNames: string[];
    clientPortalVisible: boolean;
    linkedClientPortalUid?: string;
  },
): Promise<string> {
  const matterId = generateId('mat');
  const eventId = generateId('evt');
  const partyId = generateId('mpy');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const assignedUids = input.assignedLawyerUids.length > 0 ? input.assignedLawyerUids : [input.leadLawyerUid];
  const assignedNames = input.assignedLawyerNames.length === assignedUids.length
    ? input.assignedLawyerNames
    : [input.leadLawyerName];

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
    clientPortalVisible: input.clientPortalVisible,
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.jurisdiction?.trim()) matterPayload.jurisdiction = input.jurisdiction.trim();
  if (input.departmentName?.trim()) matterPayload.departmentName = input.departmentName.trim();
  if (input.description?.trim()) matterPayload.description = input.description.trim();
  if (input.primaryClientId?.trim()) matterPayload.primaryClientId = input.primaryClientId.trim();
  if (input.linkedClientPortalUid?.trim()) matterPayload.linkedClientPortalUid = input.linkedClientPortalUid.trim();

  const eventPayload: Record<string, unknown> = {
    eventId,
    matterId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    eventType: 'MATTER_CREATED',
    title: input.isTemporary ? 'تشکیل پرونده موقت داخلی' : 'تشکیل پرونده حقوقی',
    description: `پرونده با کد داخلی ${input.internalRef.trim().toUpperCase()} در وضعیت «${MATTER_STATUS_LABELS_FA[input.initialStatus]}» ایجاد شد.`,
    toStatus: input.initialStatus,
    occurredDateJalali: getTodayJalaliYmd(),
    clientVisible: input.clientPortalVisible,
    actorUid,
    actorName: actorName.trim(),
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (input.linkedClientPortalUid?.trim()) eventPayload.linkedClientPortalUid = input.linkedClientPortalUid.trim();

  const partyPayload: Record<string, unknown> = {
    partyId,
    matterId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    fullName: input.primaryClientName.trim(),
    partyRole: 'CLIENT_PLAINTIFF',
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (input.primaryClientId?.trim()) partyPayload.clientId = input.primaryClientId.trim();

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'matters', matterId), matterPayload);
  batch.set(doc(db, 'firms', firm.firmId, 'matters', matterId, 'events', eventId), eventPayload);
  batch.set(doc(db, 'firms', firm.firmId, 'matters', matterId, 'parties', partyId), partyPayload);
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'MATTER_CREATED',
    resourceType: 'MATTER',
    resourceId: matterId,
    outcome: 'SUCCESS',
    summary: `ایجاد پرونده «${input.title.trim()}» (${input.internalRef.trim().toUpperCase()})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/matters/${matterId}`);
  }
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
): Promise<void> {
  const check = validateMatterTransition({
    currentStatus: matter.status,
    nextStatus,
    reason,
    actorRoles,
  });

  if (!check.valid) {
    throw new Error(check.error ?? 'انتقال وضعیت مجاز نیست.');
  }

  const eventId = generateId('evt');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const cleanReason = reason.trim();

  const matterUpdate: Record<string, unknown> = {
    status: nextStatus,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  };
  if (cleanReason) {
    matterUpdate.lastTransitionReason = cleanReason;
  }

  const eventPayload: Record<string, unknown> = {
    eventId,
    matterId: matter.matterId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    eventType: 'STATUS_CHANGE',
    title: `تغییر وضعیت به «${MATTER_STATUS_LABELS_FA[nextStatus]}»`,
    description: cleanReason
      ? `وضعیت پرونده از «${MATTER_STATUS_LABELS_FA[matter.status]}» به «${MATTER_STATUS_LABELS_FA[nextStatus]}» تغییر یافت. دلیل: ${cleanReason}`
      : `وضعیت پرونده از «${MATTER_STATUS_LABELS_FA[matter.status]}» به «${MATTER_STATUS_LABELS_FA[nextStatus]}» تغییر یافت.`,
    fromStatus: matter.status,
    toStatus: nextStatus,
    occurredDateJalali: getTodayJalaliYmd(),
    clientVisible,
    actorUid,
    actorName: actorName.trim(),
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (cleanReason) eventPayload.reason = cleanReason;
  if (matter.linkedClientPortalUid) eventPayload.linkedClientPortalUid = matter.linkedClientPortalUid;

  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'matters', matter.matterId), matterUpdate);
  batch.set(
    doc(db, 'firms', firm.firmId, 'matters', matter.matterId, 'events', eventId),
    eventPayload,
  );
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'MATTER_STATUS_TRANSITIONED',
    resourceType: 'MATTER',
    resourceId: matter.matterId,
    outcome: 'SUCCESS',
    summary: `تغییر وضعیت پرونده «${matter.internalRef}» از ${matter.status} به ${nextStatus}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/matters/${matter.matterId}`);
  }
}

export async function promoteTemporaryMatter(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  matter: MatterDoc,
): Promise<void> {
  if (!matter.isTemporary) return;

  const eventId = generateId('evt');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const eventPayload: Record<string, unknown> = {
    eventId,
    matterId: matter.matterId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    eventType: 'MATTER_PROMOTED_FORMAL',
    title: 'تبدیل پرونده موقت به پرونده رسمی',
    description: `پرونده با کد داخلی ${matter.internalRef} به پرونده رسمی موسسه ارتقا یافت و آماده ثبت شماره‌های رسمی دادگستری است.`,
    occurredDateJalali: getTodayJalaliYmd(),
    clientVisible: matter.clientPortalVisible,
    actorUid,
    actorName: actorName.trim(),
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (matter.linkedClientPortalUid) eventPayload.linkedClientPortalUid = matter.linkedClientPortalUid;

  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'matters', matter.matterId), {
    isTemporary: false,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'firms', firm.firmId, 'matters', matter.matterId, 'events', eventId),
    eventPayload,
  );
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'MATTER_PROMOTED_FORMAL',
    resourceType: 'MATTER',
    resourceId: matter.matterId,
    outcome: 'SUCCESS',
    summary: `ارتقای پرونده موقت «${matter.internalRef}» به پرونده رسمی`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/matters/${matter.matterId}`);
  }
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
): Promise<void> {
  const eventId = generateId('evt');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const updatePayload: Record<string, unknown> = {
    priority: patch.priority,
    leadLawyerUid: patch.leadLawyerUid,
    leadLawyerName: patch.leadLawyerName.trim(),
    assignedLawyerUids: patch.assignedLawyerUids,
    assignedLawyerNames: patch.assignedLawyerNames,
    clientPortalVisible: patch.clientPortalVisible,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  };

  if (patch.linkedClientPortalUid?.trim()) {
    updatePayload.linkedClientPortalUid = patch.linkedClientPortalUid.trim();
  }
  if (patch.jurisdiction?.trim()) updatePayload.jurisdiction = patch.jurisdiction.trim();
  if (patch.departmentName?.trim()) updatePayload.departmentName = patch.departmentName.trim();

  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'matters', matter.matterId), updatePayload);
  batch.set(doc(db, 'firms', firm.firmId, 'matters', matter.matterId, 'events', eventId), {
    eventId,
    matterId: matter.matterId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    eventType: 'LAWYER_ASSIGNED',
    title: 'به‌روزرسانی تیم وکلا و تنظیمات پورتال موکل',
    description: `وکیل مسئول: ${patch.leadLawyerName.trim()} (${patch.assignedLawyerUids.length} همکار منتسب). نمایش در پورتال موکل: ${patch.clientPortalVisible ? 'فعال' : 'غیرفعال'}.`,
    occurredDateJalali: getTodayJalaliYmd(),
    clientVisible: false,
    actorUid,
    actorName: actorName.trim(),
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'MATTER_ASSIGNMENTS_UPDATED',
    resourceType: 'MATTER',
    resourceId: matter.matterId,
    outcome: 'SUCCESS',
    summary: `به‌روزرسانی وکلا و دسترسی پورتال پرونده «${matter.internalRef}»`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/matters/${matter.matterId}`);
  }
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
): Promise<string> {
  const proceedingId = generateId('prc');
  const eventId = generateId('evt');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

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
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.branchName?.trim()) payload.branchName = input.branchName.trim();
  if (input.city?.trim()) payload.city = input.city.trim();
  if (matter.linkedClientPortalUid) payload.linkedClientPortalUid = matter.linkedClientPortalUid;

  const eventPayload: Record<string, unknown> = {
    eventId,
    matterId: matter.matterId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    eventType: 'PROCEEDING_ADDED',
    title: `ثبت دادرسی جدید: ${input.title.trim()}`,
    description: `مرجع رسیدگی: ${input.courtName.trim()}${input.branchName?.trim() ? ` — شعبه ${input.branchName.trim()}` : ''}`,
    occurredDateJalali: getTodayJalaliYmd(),
    clientVisible: input.clientVisible && matter.clientPortalVisible,
    actorUid,
    actorName: actorName.trim(),
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (matter.linkedClientPortalUid) eventPayload.linkedClientPortalUid = matter.linkedClientPortalUid;

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'firms', firm.firmId, 'matters', matter.matterId, 'proceedings', proceedingId),
    payload,
  );
  batch.set(
    doc(db, 'firms', firm.firmId, 'matters', matter.matterId, 'events', eventId),
    eventPayload,
  );
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'PROCEEDING_CREATED',
    resourceType: 'PROCEEDING',
    resourceId: proceedingId,
    outcome: 'SUCCESS',
    summary: `ثبت مرحله دادرسی «${input.title.trim()}» در پرونده ${matter.internalRef}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `firms/${firm.firmId}/matters/${matter.matterId}/proceedings/${proceedingId}`,
    );
  }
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
): Promise<string> {
  const referenceId = generateId('ref');
  const eventId = generateId('evt');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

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
    createdAt: serverTimestamp(),
  };

  if (input.courtArchiveNumber?.trim()) payload.courtArchiveNumber = input.courtArchiveNumber.trim();
  if (input.cmsTrackingCode?.trim()) payload.cmsTrackingCode = input.cmsTrackingCode.trim();
  if (input.branchName?.trim()) payload.branchName = input.branchName.trim();
  if (matter.linkedClientPortalUid) payload.linkedClientPortalUid = matter.linkedClientPortalUid;

  const eventPayload: Record<string, unknown> = {
    eventId,
    matterId: matter.matterId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    eventType: 'CASE_REFERENCE_ADDED',
    title: `ثبت شماره پرونده رسمی: ${input.officialCaseNumber.trim()}`,
    description: `مرجع: ${input.courtName.trim()}${input.courtArchiveNumber?.trim() ? ` · بایگانی: ${input.courtArchiveNumber.trim()}` : ''}`,
    occurredDateJalali: getTodayJalaliYmd(),
    clientVisible: input.clientVisible && matter.clientPortalVisible,
    actorUid,
    actorName: actorName.trim(),
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (matter.linkedClientPortalUid) eventPayload.linkedClientPortalUid = matter.linkedClientPortalUid;

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'firms', firm.firmId, 'matters', matter.matterId, 'caseReferences', referenceId),
    payload,
  );
  batch.set(
    doc(db, 'firms', firm.firmId, 'matters', matter.matterId, 'events', eventId),
    eventPayload,
  );
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CASE_REFERENCE_ADDED',
    resourceType: 'CASE_REFERENCE',
    resourceId: referenceId,
    outcome: 'SUCCESS',
    summary: `ثبت شماره رسمی ${input.officialCaseNumber.trim()} برای پرونده ${matter.internalRef}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `firms/${firm.firmId}/matters/${matter.matterId}/caseReferences/${referenceId}`,
    );
  }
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
): Promise<string> {
  const partyId = generateId('mpy');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const payload: Record<string, unknown> = {
    partyId,
    matterId: matter.matterId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    fullName: input.fullName.trim(),
    partyRole: input.partyRole,
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (input.nationalId?.trim()) payload.nationalId = input.nationalId.trim();
  if (input.clientId?.trim()) payload.clientId = input.clientId.trim();
  if (input.notes?.trim()) payload.notes = input.notes.trim();

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'matters', matter.matterId, 'parties', partyId), payload);
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'MATTER_PARTY_ADDED',
    resourceType: 'MATTER_PARTY',
    resourceId: partyId,
    outcome: 'SUCCESS',
    summary: `افزودن طرف دعوا «${input.fullName.trim()}» به پرونده ${matter.internalRef}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `firms/${firm.firmId}/matters/${matter.matterId}/parties/${partyId}`,
    );
  }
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
): Promise<string> {
  const eventId = generateId('evt');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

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
    createdAt: serverTimestamp(),
  };
  if (matter.linkedClientPortalUid) payload.linkedClientPortalUid = matter.linkedClientPortalUid;

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'matters', matter.matterId, 'events', eventId), payload);
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'MATTER_EVENT_LOGGED',
    resourceType: 'MATTER_EVENT',
    resourceId: eventId,
    outcome: 'SUCCESS',
    summary: `ثبت رویداد «${input.title.trim()}» در خط زمانی پرونده ${matter.internalRef}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `firms/${firm.firmId}/matters/${matter.matterId}/events/${eventId}`,
    );
  }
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
): Promise<string> {
  const noteId = generateId('mtn');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'matters', matter.matterId, 'notes', noteId), {
    noteId,
    matterId: matter.matterId,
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
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'MATTER_INTERNAL_NOTE_ADDED',
    resourceType: 'MATTER_NOTE',
    resourceId: noteId,
    outcome: 'SUCCESS',
    summary: `ثبت یادداشت محرمانه داخلی برای پرونده ${matter.internalRef}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `firms/${firm.firmId}/matters/${matter.matterId}/notes/${noteId}`,
    );
  }
  return noteId;
}

export async function toggleMatterInternalNotePin(
  firm: FirmDoc,
  matterId: string,
  note: MatterInternalNoteDoc,
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'matters', matterId, 'notes', note.noteId), {
    isPinned: !note.isPinned,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `firms/${firm.firmId}/matters/${matterId}/notes/${note.noteId}`,
    );
  }
}
