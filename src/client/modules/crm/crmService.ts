import {
  deleteDoc,
  doc,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { isStaffRoleList } from '../../../shared/auth/roles.ts';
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
import { db } from '../../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../../lib/firestoreErrors.ts';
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

export async function saveFirmPracticeConfig(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  existsAlready: boolean,
  input: {
    specialties: string[];
    startHour: string;
    endHour: string;
    workingDays: WeekdayCode[];
    defaultConsultationFee: number;
    conflictMatchThreshold: number;
    onboardingCompleted: boolean;
  },
): Promise<void> {
  const ref = doc(db, 'firms', firm.firmId, 'settings', 'practice');
  const auditId = generateId('aud');
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const batch = writeBatch(db);
  const payload = {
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
    updatedAt: serverTimestamp(),
  };

  if (existsAlready) {
    batch.update(ref, {
      specialties: payload.specialties,
      startHour: payload.startHour,
      endHour: payload.endHour,
      workingDays: payload.workingDays,
      defaultConsultationFee: payload.defaultConsultationFee,
      conflictMatchThreshold: payload.conflictMatchThreshold,
      onboardingCompleted: payload.onboardingCompleted,
      staffAccessUids: payload.staffAccessUids,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(ref, payload);
  }

  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'FIRM_PRACTICE_CONFIG_SAVED',
    resourceType: 'FIRM_SETTINGS',
    resourceId: 'practice',
    outcome: 'SUCCESS',
    summary: `ذخیره پیکربندی تخصصی و ساعات کاری موسسه (حساسیت تعارض ${input.conflictMatchThreshold}٪)`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `firms/${firm.firmId}/settings/practice`);
  }
}

export async function createFirmDepartment(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  input: { name: string; code: string },
): Promise<string> {
  const departmentId = generateId('dept');
  const auditId = generateId('aud');
  const deptRef = doc(db, 'firms', firm.firmId, 'departments', departmentId);
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const batch = writeBatch(db);
  batch.set(deptRef, {
    departmentId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    name: input.name.trim(),
    code: input.code.trim().toUpperCase(),
    status: 'ACTIVE',
    staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'DEPARTMENT_CREATED',
    resourceType: 'DEPARTMENT',
    resourceId: departmentId,
    outcome: 'SUCCESS',
    summary: `ایجاد دپارتمان تخصصی «${input.name.trim()}»`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/departments/${departmentId}`);
  }
  return departmentId;
}

export async function toggleFirmDepartmentStatus(
  firm: FirmDoc,
  actorUid: string,
  department: FirmDepartmentDoc,
): Promise<void> {
  const nextStatus = department.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
  const deptRef = doc(db, 'firms', firm.firmId, 'departments', department.departmentId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const batch = writeBatch(db);
  batch.update(deptRef, { status: nextStatus, updatedAt: serverTimestamp() });
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'DEPARTMENT_STATUS_UPDATED',
    resourceType: 'DEPARTMENT',
    resourceId: department.departmentId,
    outcome: 'SUCCESS',
    summary: `تغییر وضعیت دپارتمان «${department.name}» به ${nextStatus}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `firms/${firm.firmId}/departments/${department.departmentId}`,
    );
  }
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
): Promise<string> {
  const holidayId = generateId('hol');
  const ref = doc(db, 'firms', firm.firmId, 'holidays', holidayId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const batch = writeBatch(db);
  batch.set(ref, {
    holidayId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    title: input.title.trim(),
    jalaliDate: input.jalaliDate.trim(),
    gregorianDate: input.gregorianDate.trim(),
    isRecurringAnnual: input.isRecurringAnnual,
    staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  });
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'HOLIDAY_ADDED',
    resourceType: 'FIRM_HOLIDAY',
    resourceId: holidayId,
    outcome: 'SUCCESS',
    summary: `ثبت تعطیل رسمی «${input.title.trim()}» (${input.jalaliDate})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/holidays/${holidayId}`);
  }
  return holidayId;
}

export async function removeFirmHoliday(firm: FirmDoc, holidayId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'firms', firm.firmId, 'holidays', holidayId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `firms/${firm.firmId}/holidays/${holidayId}`);
  }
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
): Promise<string> {
  const clientId = generateId('cli');
  const auditId = generateId('aud');
  const clientRef = doc(db, 'firms', firm.firmId, 'clients', clientId);
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const payload: Record<string, unknown> = {
    clientId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    fullName: input.fullName.trim(),
    clientType: input.clientType,
    category: input.category.trim(),
    lifecycleStage: input.lifecycleStage,
    conflictCheckStatus: 'NOT_RUN',
    onboardingIdentityVerified: Boolean(input.nationalId?.trim()),
    onboardingConflictCleared: false,
    onboardingContactConfirmed: Boolean(input.mobile?.trim() || input.email?.trim()),
    onboardingEngagementSigned: input.lifecycleStage === 'ACTIVE_CLIENT',
    staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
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

  const batch = writeBatch(db);
  batch.set(clientRef, payload);
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CLIENT_CREATED',
    resourceType: 'CLIENT',
    resourceId: clientId,
    outcome: 'SUCCESS',
    summary: `ثبت موکل/سرنخ «${input.fullName.trim()}» در مرحله ${input.lifecycleStage}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/clients/${clientId}`);
  }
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
  },
): Promise<void> {
  const clientRef = doc(db, 'firms', firm.firmId, 'clients', client.clientId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const updatePayload: Record<string, unknown> = {
    fullName: patch.fullName.trim(),
    clientType: patch.clientType,
    category: patch.category.trim(),
    lifecycleStage: patch.lifecycleStage,
    onboardingIdentityVerified: patch.onboardingIdentityVerified,
    onboardingConflictCleared: patch.onboardingConflictCleared,
    onboardingContactConfirmed: patch.onboardingContactConfirmed,
    onboardingEngagementSigned: patch.onboardingEngagementSigned,
    staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
    updatedAt: serverTimestamp(),
  };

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

  const batch = writeBatch(db);
  batch.update(clientRef, updatePayload);
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CLIENT_PROFILE_UPDATED',
    resourceType: 'CLIENT',
    resourceId: client.clientId,
    outcome: 'SUCCESS',
    summary: `ویرایش مشخصات و وضعیت موکل «${patch.fullName.trim()}» (${patch.lifecycleStage})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/clients/${client.clientId}`);
  }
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
  },
): Promise<void> {
  const clientRef = doc(db, 'firms', firm.firmId, 'clients', client.clientId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const updatePayload: Record<string, unknown> = {
    lifecycleStage: patch.lifecycleStage,
    onboardingIdentityVerified: patch.onboardingIdentityVerified,
    onboardingConflictCleared: patch.onboardingConflictCleared,
    onboardingContactConfirmed: patch.onboardingContactConfirmed,
    onboardingEngagementSigned: patch.onboardingEngagementSigned,
    updatedAt: serverTimestamp(),
  };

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

  const batch = writeBatch(db);
  batch.update(clientRef, updatePayload);
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CLIENT_LIFECYCLE_UPDATED',
    resourceType: 'CLIENT',
    resourceId: client.clientId,
    outcome: 'SUCCESS',
    summary: `تغییر مرحله موکل «${client.fullName}» به ${patch.lifecycleStage}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/clients/${client.clientId}`);
  }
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
): Promise<string> {
  const inquiryId = generateId('inq');
  const auditId = generateId('aud');
  const inqRef = doc(db, 'firms', firm.firmId, 'inquiries', inquiryId);
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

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
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.applicantEmail?.trim()) payload.applicantEmail = input.applicantEmail.trim().toLowerCase();
  if (input.applicantNationalId?.trim()) payload.applicantNationalId = input.applicantNationalId.trim();
  if (input.opposingPartyName?.trim()) payload.opposingPartyName = input.opposingPartyName.trim();
  if (input.relatedOrgName?.trim()) payload.relatedOrgName = input.relatedOrgName.trim();

  const batch = writeBatch(db);
  batch.set(inqRef, payload);
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'INQUIRY_CREATED',
    resourceType: 'INQUIRY',
    resourceId: inquiryId,
    outcome: 'SUCCESS',
    summary: `ثبت تقاضای مشاوره جدید از «${input.applicantName.trim()}»`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/inquiries/${inquiryId}`);
  }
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
): Promise<string> {
  const partyId = generateId('pty');
  const partyRef = doc(db, 'firms', firm.firmId, 'opposingParties', partyId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const payload: Record<string, unknown> = {
    partyId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    fullName: input.fullName.trim(),
    partyRole: input.partyRole,
    staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };

  if (input.nationalId?.trim()) payload.nationalId = input.nationalId.trim();
  if (input.mobile?.trim()) payload.mobile = input.mobile.trim();
  if (input.relatedCaseTitle?.trim()) payload.relatedCaseTitle = input.relatedCaseTitle.trim();
  if (input.notes?.trim()) payload.notes = input.notes.trim();

  const batch = writeBatch(db);
  batch.set(partyRef, payload);
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'OPPOSING_PARTY_INDEXED',
    resourceType: 'OPPOSING_PARTY',
    resourceId: partyId,
    outcome: 'SUCCESS',
    summary: `ثبت طرف مقابل/شخص مرتبط «${input.fullName.trim()}» برای پایش تعارض منافع`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/opposingParties/${partyId}`);
  }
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
): Promise<{ checkId: string; matchCount: number; highestScore: number }> {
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
  const checkRef = doc(db, 'firms', firm.firmId, 'conflictChecks', checkId);
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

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
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.subjectNationalId?.trim()) checkPayload.subjectNationalId = input.subjectNationalId.trim();
  if (input.subjectMobile?.trim()) checkPayload.subjectMobile = input.subjectMobile.trim();
  if (input.subjectEmail?.trim()) checkPayload.subjectEmail = input.subjectEmail.trim().toLowerCase();
  if (input.opposingPartyName?.trim()) checkPayload.opposingPartyName = input.opposingPartyName.trim();
  if (input.relatedOrgName?.trim()) checkPayload.relatedOrgName = input.relatedOrgName.trim();
  if (input.linkedInquiryId) checkPayload.linkedInquiryId = input.linkedInquiryId;
  if (input.linkedClientId) checkPayload.linkedClientId = input.linkedClientId;

  const batch = writeBatch(db);
  batch.set(checkRef, checkPayload);

  if (input.linkedInquiryId) {
    batch.update(doc(db, 'firms', firm.firmId, 'inquiries', input.linkedInquiryId), {
      status: 'CONFLICT_REVIEW',
      conflictCheckId: checkId,
      updatedAt: serverTimestamp(),
    });
  }

  if (input.linkedClientId) {
    batch.update(doc(db, 'firms', firm.firmId, 'clients', input.linkedClientId), {
      conflictCheckStatus: 'PENDING_HUMAN_REVIEW',
      lifecycleStage: 'CONFLICT_CHECK',
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CONFLICT_CHECK_EXECUTED',
    resourceType: 'CONFLICT_CHECK',
    resourceId: checkId,
    outcome: 'SUCCESS',
    summary: `اجرای پایش تعارض منافع برای «${input.subjectName.trim()}» (${evaluation.matches.length} مورد تشابه، در انتظار بررسی انسانی)`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/conflictChecks/${checkId}`);
  }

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
): Promise<void> {
  const checkRef = doc(db, 'firms', firm.firmId, 'conflictChecks', check.checkId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const batch = writeBatch(db);
  batch.update(checkRef, {
    reviewStatus: decision,
    reviewNotes: reviewNotes.trim() || (decision === 'CLEARED' ? 'بررسی و تایید عدم تعارض توسط وکیل' : 'تعارض منافع تایید شد'),
    reviewedByUid: reviewerUid,
    reviewedByName: reviewerName.trim(),
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (check.linkedClientId) {
    batch.update(doc(db, 'firms', firm.firmId, 'clients', check.linkedClientId), {
      conflictCheckStatus: decision,
      onboardingConflictCleared: decision === 'CLEARED',
      lifecycleStage: decision === 'CLEARED' ? 'CONSULTATION_PENDING' : 'DECLINED',
      updatedAt: serverTimestamp(),
    });
  }

  if (check.linkedInquiryId && decision === 'CONFIRMED_CONFLICT') {
    batch.update(doc(db, 'firms', firm.firmId, 'inquiries', check.linkedInquiryId), {
      status: 'DECLINED',
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid: reviewerUid,
    action: decision === 'CLEARED' ? 'CONFLICT_CHECK_CLEARED' : 'CONFLICT_CHECK_CONFIRMED',
    resourceType: 'CONFLICT_CHECK',
    resourceId: check.checkId,
    outcome: 'SUCCESS',
    summary: `تصمیم انسانی تعارض منافع برای «${check.subjectName}»: ${decision}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/conflictChecks/${check.checkId}`);
  }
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
): Promise<string> {
  const consultationId = generateId('con');
  const auditId = generateId('aud');
  const conRef = doc(db, 'firms', firm.firmId, 'consultations', consultationId);
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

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
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.inquiryId) payload.inquiryId = input.inquiryId;
  if (input.clientId) payload.clientId = input.clientId;
  if (input.notes?.trim()) payload.notes = input.notes.trim();

  const batch = writeBatch(db);
  batch.set(conRef, payload);

  if (input.inquiryId) {
    batch.update(doc(db, 'firms', firm.firmId, 'inquiries', input.inquiryId), {
      status: 'CONSULTATION_SCHEDULED',
      assignedLawyerUid: input.assignedLawyerUid,
      assignedLawyerName: input.assignedLawyerName.trim(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CONSULTATION_SCHEDULED',
    resourceType: 'CONSULTATION',
    resourceId: consultationId,
    outcome: 'SUCCESS',
    summary: `ثبت وقت مشاوره برای «${input.clientName.trim()}» با وکیل ${input.assignedLawyerName.trim()}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/consultations/${consultationId}`);
  }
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
): Promise<void> {
  const conRef = doc(db, 'firms', firm.firmId, 'consultations', consultation.consultationId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const payload: Record<string, unknown> = {
    status: patch.status,
    paymentStatus: patch.paymentStatus,
    updatedAt: serverTimestamp(),
  };
  if (patch.notes !== undefined && patch.notes.trim()) {
    payload.notes = patch.notes.trim();
  }

  const batch = writeBatch(db);
  batch.update(conRef, payload);
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CONSULTATION_UPDATED',
    resourceType: 'CONSULTATION',
    resourceId: consultation.consultationId,
    outcome: 'SUCCESS',
    summary: `به‌روزرسانی وضعیت مشاوره «${consultation.clientName}» به ${patch.status}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `firms/${firm.firmId}/consultations/${consultation.consultationId}`,
    );
  }
}

export async function convertConsultationToClient(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  consultation: ConsultationDoc,
  linkedInquiry: ClientInquiryDoc | undefined,
  action: 'CONVERTED_TO_CLIENT' | 'MATTER_PREP_READY',
): Promise<string> {
  const clientId = consultation.clientId ?? generateId('cli');
  const auditId = generateId('aud');
  const conRef = doc(db, 'firms', firm.firmId, 'consultations', consultation.consultationId);
  const clientRef = doc(db, 'firms', firm.firmId, 'clients', clientId);
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const batch = writeBatch(db);

  if (!consultation.clientId) {
    const newClient: Record<string, unknown> = {
      clientId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      fullName: consultation.clientName,
      clientType: 'NATURAL_PERSON',
      category: 'موکل تبدیل‌شده از مشاوره',
      lifecycleStage: action === 'MATTER_PREP_READY' ? 'ACTIVE_CLIENT' : 'ENGAGEMENT_PENDING',
      assignedLawyerUid: consultation.assignedLawyerUid,
      assignedLawyerName: consultation.assignedLawyerName,
      conflictCheckStatus: linkedInquiry?.conflictCheckId ? 'CLEARED' : 'NOT_RUN',
      onboardingIdentityVerified: Boolean(linkedInquiry?.applicantNationalId),
      onboardingConflictCleared: Boolean(linkedInquiry?.conflictCheckId),
      onboardingContactConfirmed: Boolean(linkedInquiry?.applicantMobile),
      onboardingEngagementSigned: action === 'MATTER_PREP_READY',
      staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (linkedInquiry?.applicantMobile) newClient.mobile = linkedInquiry.applicantMobile;
    if (linkedInquiry?.applicantEmail) newClient.email = linkedInquiry.applicantEmail;
    if (linkedInquiry?.applicantNationalId) newClient.nationalId = linkedInquiry.applicantNationalId;
    if (linkedInquiry?.relatedOrgName) newClient.organizationName = linkedInquiry.relatedOrgName;
    if (consultation.notes) newClient.internalNotes = consultation.notes;

    batch.set(clientRef, newClient);
  } else {
    batch.update(clientRef, {
      lifecycleStage: action === 'MATTER_PREP_READY' ? 'ACTIVE_CLIENT' : 'ENGAGEMENT_PENDING',
      onboardingEngagementSigned: action === 'MATTER_PREP_READY',
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(conRef, {
    status: 'COMPLETED',
    postConsultationAction: action,
    convertedClientId: clientId,
    updatedAt: serverTimestamp(),
  });

  if (consultation.inquiryId) {
    batch.update(doc(db, 'firms', firm.firmId, 'inquiries', consultation.inquiryId), {
      status: 'CONVERTED',
      convertedClientId: clientId,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CONSULTATION_CONVERTED',
    resourceType: 'CONSULTATION',
    resourceId: consultation.consultationId,
    outcome: 'SUCCESS',
    summary: `تبدیل مشاوره «${consultation.clientName}» به موکل رسمی (${action})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `firms/${firm.firmId}/consultations/${consultation.consultationId}`,
    );
  }

  return clientId;
}
