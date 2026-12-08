import {
  doc,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { hasPermission } from '../../../shared/auth/roles.ts';
import { toLatinDigits } from '../../../shared/localization/jalali.ts';
import {
  computeNextTaskDueGregorian,
  getJalaliPartsFromGregorian,
} from '../../../shared/schedule/deadlineCalculator.ts';
import type {
  CalendarEventKind,
  CalendarEventStatus,
  DeadlineSourceType,
  DeadlineStatus,
  TaskPriority,
  TaskRecurrence,
  TaskStatus,
} from '../../../shared/schedule/scheduleTypes.ts';
import { db } from '../../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../../lib/firestoreErrors.ts';
import { buildStaffAccessUids } from '../crm/crmService.ts';
import type { FirmDoc, FirmMembershipDoc } from '../identity/identityService.ts';
import { getTodayJalaliYmd, type MatterDoc } from '../matters/matterService.ts';

export interface MatterTaskDoc {
  taskId: string;
  firmId: string;
  firmOwnerUid: string;
  matterId?: string;
  matterInternalRef?: string;
  matterTitle?: string;
  title: string;
  description?: string;
  priority: TaskPriority;
  status: TaskStatus;
  recurrence: TaskRecurrence;
  dueDateGregorian: string;
  dueDateJalali: string;
  dueTime?: string;
  assigneeUid: string;
  assigneeName: string;
  overdueEscalated: boolean;
  completedAtIso?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface LegalDeadlineDoc {
  deadlineId: string;
  firmId: string;
  firmOwnerUid: string;
  matterId: string;
  matterInternalRef: string;
  matterTitle: string;
  sourceType: DeadlineSourceType;
  title: string;
  notes?: string;
  baseDateGregorian: string;
  baseDateJalali: string;
  statutoryDays: number;
  ruleDescription?: string;
  holidayAdjusted: boolean;
  adjustedHolidaysNote?: string;
  dueDateGregorian: string;
  dueDateJalali: string;
  isVerified: boolean;
  verifiedByUid?: string;
  verifiedByName?: string;
  verifiedAt?: Timestamp;
  status: DeadlineStatus;
  clientVisible: boolean;
  linkedClientPortalUid?: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CalendarEventDoc {
  eventId: string;
  firmId: string;
  firmOwnerUid: string;
  matterId?: string;
  matterInternalRef?: string;
  matterTitle?: string;
  eventKind: CalendarEventKind;
  title: string;
  location?: string;
  notes?: string;
  dateGregorian: string;
  dateJalali: string;
  startTime: string;
  endTime: string;
  assignedLawyerUid: string;
  assignedLawyerName: string;
  status: CalendarEventStatus;
  clientVisible: boolean;
  linkedClientPortalUid?: string;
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

export async function createMatterTask(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  input: {
    matter?: MatterDoc | null;
    title: string;
    description?: string;
    priority: TaskPriority;
    recurrence: TaskRecurrence;
    dueDateGregorian: string;
    dueTime?: string;
    assigneeUid: string;
    assigneeName: string;
  },
): Promise<string> {
  const taskId = generateId('tsk');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const dueDateGregorian = toLatinDigits(input.dueDateGregorian.trim());
  const dueDateJalali = getJalaliPartsFromGregorian(dueDateGregorian).jalaliYmd;

  const payload: Record<string, unknown> = {
    taskId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    title: input.title.trim(),
    priority: input.priority,
    status: 'TODO',
    recurrence: input.recurrence,
    dueDateGregorian,
    dueDateJalali,
    assigneeUid: input.assigneeUid.trim(),
    assigneeName: input.assigneeName.trim(),
    overdueEscalated: false,
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.matter) {
    payload.matterId = input.matter.matterId;
    payload.matterInternalRef = input.matter.internalRef;
    payload.matterTitle = input.matter.title;
  }
  if (input.description?.trim()) {
    payload.description = input.description.trim();
  }
  const cleanTime = input.dueTime ? toLatinDigits(input.dueTime.trim()) : '';
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(cleanTime)) {
    payload.dueTime = cleanTime;
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'tasks', taskId), payload);
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'TASK_CREATED',
    resourceType: 'TASK',
    resourceId: taskId,
    outcome: 'SUCCESS',
    summary: `ایجاد وظیفه «${input.title.trim()}» برای ${input.assigneeName.trim()}${input.matter ? ` (${input.matter.internalRef})` : ''}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/tasks/${taskId}`);
  }
  return taskId;
}

export async function updateMatterTaskStatus(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  task: MatterTaskDoc,
  nextStatus: TaskStatus,
): Promise<{ nextRecurrenceTaskId: string | null }> {
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowIso = new Date().toISOString();

  const updatePayload: Record<string, unknown> = {
    status: nextStatus,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  };
  if (nextStatus === 'DONE') {
    updatePayload.completedAtIso = nowIso;
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'tasks', task.taskId), updatePayload);
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'TASK_STATUS_UPDATED',
    resourceType: 'TASK',
    resourceId: task.taskId,
    outcome: 'SUCCESS',
    summary: `تغییر وضعیت وظیفه «${task.title}» به ${nextStatus}`,
    createdAt: serverTimestamp(),
  });

  let nextRecurrenceTaskId: string | null = null;
  if (nextStatus === 'DONE' && task.recurrence !== 'NONE') {
    const nextGregorian = computeNextTaskDueGregorian(task.dueDateGregorian, task.recurrence);
    if (nextGregorian) {
      nextRecurrenceTaskId = generateId('tsk');
      const recurAuditId = generateId('aud');
      const nextJalali = getJalaliPartsFromGregorian(nextGregorian).jalaliYmd;

      const nextTaskPayload: Record<string, unknown> = {
        taskId: nextRecurrenceTaskId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        title: task.title,
        priority: task.priority,
        status: 'TODO',
        recurrence: task.recurrence,
        dueDateGregorian: nextGregorian,
        dueDateJalali: nextJalali,
        assigneeUid: task.assigneeUid,
        assigneeName: task.assigneeName,
        overdueEscalated: false,
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (task.matterId) nextTaskPayload.matterId = task.matterId;
      if (task.matterInternalRef) nextTaskPayload.matterInternalRef = task.matterInternalRef;
      if (task.matterTitle) nextTaskPayload.matterTitle = task.matterTitle;
      if (task.description) nextTaskPayload.description = task.description;
      if (task.dueTime) nextTaskPayload.dueTime = task.dueTime;

      batch.set(doc(db, 'firms', firm.firmId, 'tasks', nextRecurrenceTaskId), nextTaskPayload);
      batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', recurAuditId), {
        logId: recurAuditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'RECURRING_TASK_GENERATED',
        resourceType: 'TASK',
        resourceId: nextRecurrenceTaskId,
        outcome: 'SUCCESS',
        summary: `تولید خودکار دوره بعدی وظیفه تکراری «${task.title}» برای تاریخ ${nextJalali}`,
        createdAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/tasks/${task.taskId}`);
  }

  return { nextRecurrenceTaskId };
}

export async function escalateOverdueTask(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  task: MatterTaskDoc,
): Promise<void> {
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'tasks', task.taskId), {
    overdueEscalated: true,
    priority: 'URGENT',
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'TASK_OVERDUE_ESCALATED',
    resourceType: 'TASK',
    resourceId: task.taskId,
    outcome: 'SUCCESS',
    summary: `ارجاع و تشدید اولویت وظیفه سررسیدگذشته «${task.title}» به حالت فوری`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/tasks/${task.taskId}`);
  }
}

export async function createLegalDeadline(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  input: {
    matter: MatterDoc;
    sourceType: DeadlineSourceType;
    title: string;
    notes?: string;
    baseDateGregorian: string;
    statutoryDays: number;
    ruleDescription?: string;
    holidayAdjusted: boolean;
    adjustedHolidaysNote?: string;
    dueDateGregorian: string;
    clientVisible: boolean;
  },
): Promise<string> {
  const deadlineId = generateId('dln');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const baseGregorian = toLatinDigits(input.baseDateGregorian.trim());
  const dueGregorian = toLatinDigits(input.dueDateGregorian.trim());
  const baseDateJalali = getJalaliPartsFromGregorian(baseGregorian).jalaliYmd;
  const dueDateJalali = getJalaliPartsFromGregorian(dueGregorian).jalaliYmd;

  // Enforce invariant: CALCULATED deadlines must start unverified until explicit lawyer confirmation
  const isVerified = input.sourceType === 'CALCULATED' ? false : false;

  const payload: Record<string, unknown> = {
    deadlineId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    matterId: input.matter.matterId,
    matterInternalRef: input.matter.internalRef,
    matterTitle: input.matter.title,
    sourceType: input.sourceType,
    title: input.title.trim(),
    baseDateGregorian: baseGregorian,
    baseDateJalali,
    statutoryDays: input.statutoryDays,
    holidayAdjusted: input.holidayAdjusted,
    dueDateGregorian: dueGregorian,
    dueDateJalali,
    isVerified,
    status: 'OPEN',
    clientVisible: input.clientVisible && input.matter.clientPortalVisible,
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.notes?.trim()) payload.notes = input.notes.trim();
  if (input.ruleDescription?.trim()) payload.ruleDescription = input.ruleDescription.trim();
  if (input.adjustedHolidaysNote?.trim()) payload.adjustedHolidaysNote = input.adjustedHolidaysNote.trim();
  if (input.matter.linkedClientPortalUid) payload.linkedClientPortalUid = input.matter.linkedClientPortalUid;

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'deadlines', deadlineId), payload);
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'LEGAL_DEADLINE_CREATED',
    resourceType: 'LEGAL_DEADLINE',
    resourceId: deadlineId,
    outcome: 'SUCCESS',
    summary: `ثبت مهلت «${input.title.trim()}» (${input.sourceType}) برای پرونده ${input.matter.internalRef} — سررسید ${dueDateJalali}`,
    createdAt: serverTimestamp(),
  });

  if (hasPermission(actorRoles, 'matter.write')) {
    const eventId = generateId('evt');
    const eventPayload: Record<string, unknown> = {
      eventId,
      matterId: input.matter.matterId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      eventType: 'CLIENT_UPDATE',
      title: `ثبت مهلت قانونی: ${input.title.trim()}`,
      description: `سررسید ${dueDateJalali} · نوع منبع: ${input.sourceType}${input.holidayAdjusted ? ' (منتقل‌شده از روز تعطیل)' : ''}`,
      occurredDateJalali: getTodayJalaliYmd(),
      clientVisible: input.clientVisible && input.matter.clientPortalVisible,
      actorUid,
      actorName: actorName.trim(),
      staffAccessUids,
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    };
    if (input.matter.linkedClientPortalUid) {
      eventPayload.linkedClientPortalUid = input.matter.linkedClientPortalUid;
    }
    batch.set(
      doc(db, 'firms', firm.firmId, 'matters', input.matter.matterId, 'events', eventId),
      eventPayload,
    );
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/deadlines/${deadlineId}`);
  }
  return deadlineId;
}

export async function verifyLegalDeadline(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  deadline: LegalDeadlineDoc,
): Promise<void> {
  if (!hasPermission(actorRoles, 'deadlines.verify')) {
    throw new Error('تنها مالک موسسه، وکیل ارشد یا وکیل پایه یک مجاز به تایید نهایی مهلت‌ها هستند.');
  }

  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'deadlines', deadline.deadlineId), {
    isVerified: true,
    verifiedByUid: actorUid,
    verifiedByName: actorName.trim(),
    verifiedAt: serverTimestamp(),
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'LEGAL_DEADLINE_VERIFIED',
    resourceType: 'LEGAL_DEADLINE',
    resourceId: deadline.deadlineId,
    outcome: 'SUCCESS',
    summary: `تایید نهایی مهلت «${deadline.title}» (${deadline.matterInternalRef}) توسط ${actorName.trim()}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/deadlines/${deadline.deadlineId}`);
  }
}

export async function updateLegalDeadlineStatus(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  deadline: LegalDeadlineDoc,
  status: DeadlineStatus,
): Promise<void> {
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'deadlines', deadline.deadlineId), {
    status,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'LEGAL_DEADLINE_STATUS_UPDATED',
    resourceType: 'LEGAL_DEADLINE',
    resourceId: deadline.deadlineId,
    outcome: 'SUCCESS',
    summary: `به‌روزرسانی وضعیت مهلت «${deadline.title}» به ${status}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/deadlines/${deadline.deadlineId}`);
  }
}

export async function createCalendarEvent(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  input: {
    matter?: MatterDoc | null;
    eventKind: CalendarEventKind;
    title: string;
    location?: string;
    notes?: string;
    dateGregorian: string;
    startTime: string;
    endTime: string;
    assignedLawyerUid: string;
    assignedLawyerName: string;
    clientVisible: boolean;
  },
): Promise<string> {
  const eventId = generateId('cal');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const dateGregorian = toLatinDigits(input.dateGregorian.trim());
  const dateJalali = getJalaliPartsFromGregorian(dateGregorian).jalaliYmd;
  const startTime = toLatinDigits(input.startTime.trim());
  const endTime = toLatinDigits(input.endTime.trim());

  const clientVisible = Boolean(
    input.clientVisible && input.matter && input.matter.clientPortalVisible,
  );

  const payload: Record<string, unknown> = {
    eventId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    eventKind: input.eventKind,
    title: input.title.trim(),
    dateGregorian,
    dateJalali,
    startTime,
    endTime,
    assignedLawyerUid: input.assignedLawyerUid.trim(),
    assignedLawyerName: input.assignedLawyerName.trim(),
    status: 'SCHEDULED',
    clientVisible,
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.matter) {
    payload.matterId = input.matter.matterId;
    payload.matterInternalRef = input.matter.internalRef;
    payload.matterTitle = input.matter.title;
    if (input.matter.linkedClientPortalUid) {
      payload.linkedClientPortalUid = input.matter.linkedClientPortalUid;
    }
  }
  if (input.location?.trim()) payload.location = input.location.trim();
  if (input.notes?.trim()) payload.notes = input.notes.trim();

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'calendarEvents', eventId), payload);
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CALENDAR_EVENT_CREATED',
    resourceType: 'CALENDAR_EVENT',
    resourceId: eventId,
    outcome: 'SUCCESS',
    summary: `ثبت رویداد تقویم «${input.title.trim()}» در تاریخ ${dateJalali} (${startTime}-${endTime})`,
    createdAt: serverTimestamp(),
  });

  if (
    input.matter &&
    hasPermission(actorRoles, 'matter.write') &&
    (input.eventKind === 'COURT_HEARING' || input.eventKind === 'FILING_APPOINTMENT')
  ) {
    const matterEvtId = generateId('evt');
    const matterEventPayload: Record<string, unknown> = {
      eventId: matterEvtId,
      matterId: input.matter.matterId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      eventType: input.eventKind === 'COURT_HEARING' ? 'HEARING_RESULT' : 'FILING_SUBMITTED',
      title: `زمان‌بندی ${input.eventKind === 'COURT_HEARING' ? 'جلسه دادگاه' : 'نوبت تقدیم لایحه'}: ${input.title.trim()}`,
      description: `تاریخ: ${dateJalali} · ساعت ${startTime} تا ${endTime}${input.location?.trim() ? ` · محل: ${input.location.trim()}` : ''}`,
      occurredDateJalali: getTodayJalaliYmd(),
      clientVisible,
      actorUid,
      actorName: actorName.trim(),
      staffAccessUids,
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    };
    if (input.matter.linkedClientPortalUid) {
      matterEventPayload.linkedClientPortalUid = input.matter.linkedClientPortalUid;
    }
    batch.set(
      doc(db, 'firms', firm.firmId, 'matters', input.matter.matterId, 'events', matterEvtId),
      matterEventPayload,
    );
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/calendarEvents/${eventId}`);
  }
  return eventId;
}

export async function updateCalendarEventStatus(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  eventItem: CalendarEventDoc,
  status: CalendarEventStatus,
): Promise<void> {
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'calendarEvents', eventItem.eventId), {
    status,
    staffAccessUids,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'CALENDAR_EVENT_STATUS_UPDATED',
    resourceType: 'CALENDAR_EVENT',
    resourceId: eventItem.eventId,
    outcome: 'SUCCESS',
    summary: `به‌روزرسانی وضعیت رویداد «${eventItem.title}» به ${status}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `firms/${firm.firmId}/calendarEvents/${eventItem.eventId}`,
    );
  }
}
