import { Timestamp } from 'firebase/firestore';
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
import {
  assertFirmScopeContext,
  assertValidResourceId,
  defaultFirmRepository,
  type FirmRepository,
  type FirmScopeContext,
} from '../../lib/firestoreRepository.ts';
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

const TASK_MUTABLE_KEYS = new Set<string>([
  'status',
  'completedAtIso',
  'overdueEscalated',
  'priority',
  'staffAccessUids',
]);

const DEADLINE_MUTABLE_KEYS = new Set<string>([
  'isVerified',
  'verifiedByUid',
  'verifiedByName',
  'verifiedAt',
  'status',
  'staffAccessUids',
]);

const CALENDAR_EVENT_MUTABLE_KEYS = new Set<string>(['status', 'staffAccessUids']);

function buildScheduleScope(firm: FirmDoc, actorUid: string): FirmScopeContext {
  const ctx: FirmScopeContext = { firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid };
  assertFirmScopeContext(ctx);
  return ctx;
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
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  const firmCtx = buildScheduleScope(firm, actorUid);
  if (input.matter) {
    assertValidResourceId(input.matter.matterId, 'شناسه پرونده');
  }

  const taskId = generateId('tsk');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const dueDateGregorian = toLatinDigits(input.dueDateGregorian.trim());
  const dueDateJalali = getJalaliPartsFromGregorian(dueDateGregorian).jalaliYmd;
  const nowTs = repo.adapter.serverTimestamp();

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
    createdAt: nowTs,
    updatedAt: nowTs,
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

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      tx.setScoped(['tasks', taskId], payload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'TASK_CREATED',
        resourceType: 'TASK',
        resourceId: taskId,
        outcome: 'SUCCESS',
        summary: `ایجاد وظیفه «${input.title.trim()}» برای ${input.assigneeName.trim()}${input.matter ? ` (${input.matter.internalRef})` : ''}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/tasks/${taskId}`,
  );
  return taskId;
}

export async function updateMatterTaskStatus(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  task: MatterTaskDoc,
  nextStatus: TaskStatus,
  repo: FirmRepository = defaultFirmRepository,
): Promise<{ nextRecurrenceTaskId: string | null }> {
  const firmCtx = buildScheduleScope(firm, actorUid);
  assertValidResourceId(task.taskId, 'شناسه وظیفه');

  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowIso = new Date().toISOString();
  const nowTs = repo.adapter.serverTimestamp();

  const nextRecurrenceTaskId = await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveTask = await tx.getScoped<MatterTaskDoc>(['tasks', task.taskId]);
      const updatePayload: Record<string, unknown> = {
        status: nextStatus,
        staffAccessUids,
      };
      if (nextStatus === 'DONE') {
        updatePayload.completedAtIso = nowIso;
      }

      tx.updateScoped(['tasks', liveTask.taskId], updatePayload, {
        allowedKeys: TASK_MUTABLE_KEYS,
      });
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'TASK_STATUS_UPDATED',
        resourceType: 'TASK',
        resourceId: liveTask.taskId,
        outcome: 'SUCCESS',
        summary: `تغییر وضعیت وظیفه «${liveTask.title}» به ${nextStatus}`,
        createdAt: nowTs,
      });

      let generatedNextId: string | null = null;
      if (nextStatus === 'DONE' && liveTask.status !== 'DONE' && liveTask.recurrence !== 'NONE') {
        const nextGregorian = computeNextTaskDueGregorian(
          liveTask.dueDateGregorian,
          liveTask.recurrence,
        );
        if (nextGregorian) {
          generatedNextId = generateId('tsk');
          const recurAuditId = generateId('aud');
          const nextJalali = getJalaliPartsFromGregorian(nextGregorian).jalaliYmd;

          const nextTaskPayload: Record<string, unknown> = {
            taskId: generatedNextId,
            firmId: firm.firmId,
            firmOwnerUid: firm.ownerUid,
            title: liveTask.title,
            priority: liveTask.priority,
            status: 'TODO',
            recurrence: liveTask.recurrence,
            dueDateGregorian: nextGregorian,
            dueDateJalali: nextJalali,
            assigneeUid: liveTask.assigneeUid,
            assigneeName: liveTask.assigneeName,
            overdueEscalated: false,
            staffAccessUids,
            createdByUid: actorUid,
            createdAt: nowTs,
            updatedAt: nowTs,
          };
          if (liveTask.matterId) nextTaskPayload.matterId = liveTask.matterId;
          if (liveTask.matterInternalRef) nextTaskPayload.matterInternalRef = liveTask.matterInternalRef;
          if (liveTask.matterTitle) nextTaskPayload.matterTitle = liveTask.matterTitle;
          if (liveTask.description) nextTaskPayload.description = liveTask.description;
          if (liveTask.dueTime) nextTaskPayload.dueTime = liveTask.dueTime;

          tx.setScoped(['tasks', generatedNextId], nextTaskPayload);
          tx.setScoped(['auditLogs', recurAuditId], {
            logId: recurAuditId,
            firmId: firm.firmId,
            firmOwnerUid: firm.ownerUid,
            actorUid,
            action: 'RECURRING_TASK_GENERATED',
            resourceType: 'TASK',
            resourceId: generatedNextId,
            outcome: 'SUCCESS',
            summary: `تولید خودکار دوره بعدی وظیفه تکراری «${liveTask.title}» برای تاریخ ${nextJalali}`,
            createdAt: nowTs,
          });
        }
      }

      return generatedNextId;
    },
    `firms/${firm.firmId}/tasks/${task.taskId}`,
  );

  return { nextRecurrenceTaskId };
}

export async function escalateOverdueTask(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  task: MatterTaskDoc,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  const firmCtx = buildScheduleScope(firm, actorUid);
  assertValidResourceId(task.taskId, 'شناسه وظیفه');

  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveTask = await tx.getScoped<MatterTaskDoc>(['tasks', task.taskId]);
      tx.updateScoped(
        ['tasks', liveTask.taskId],
        {
          overdueEscalated: true,
          priority: 'URGENT',
          staffAccessUids,
        },
        { allowedKeys: TASK_MUTABLE_KEYS },
      );
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'TASK_OVERDUE_ESCALATED',
        resourceType: 'TASK',
        resourceId: liveTask.taskId,
        outcome: 'SUCCESS',
        summary: `ارجاع و تشدید اولویت وظیفه سررسیدگذشته «${liveTask.title}» به حالت فوری`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/tasks/${task.taskId}`,
  );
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
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  const firmCtx = buildScheduleScope(firm, actorUid);
  assertValidResourceId(input.matter.matterId, 'شناسه پرونده');

  const deadlineId = generateId('dln');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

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
    createdAt: nowTs,
    updatedAt: nowTs,
  };

  if (input.notes?.trim()) payload.notes = input.notes.trim();
  if (input.ruleDescription?.trim()) payload.ruleDescription = input.ruleDescription.trim();
  if (input.adjustedHolidaysNote?.trim()) payload.adjustedHolidaysNote = input.adjustedHolidaysNote.trim();
  if (input.matter.linkedClientPortalUid) payload.linkedClientPortalUid = input.matter.linkedClientPortalUid;

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      tx.setScoped(['deadlines', deadlineId], payload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'LEGAL_DEADLINE_CREATED',
        resourceType: 'LEGAL_DEADLINE',
        resourceId: deadlineId,
        outcome: 'SUCCESS',
        summary: `ثبت مهلت «${input.title.trim()}» (${input.sourceType}) برای پرونده ${input.matter.internalRef} — سررسید ${dueDateJalali}`,
        createdAt: nowTs,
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
          createdAt: nowTs,
        };
        if (input.matter.linkedClientPortalUid) {
          eventPayload.linkedClientPortalUid = input.matter.linkedClientPortalUid;
        }
        tx.setScoped(['matters', input.matter.matterId, 'events', eventId], eventPayload);
      }
    },
    `firms/${firm.firmId}/deadlines/${deadlineId}`,
  );
  return deadlineId;
}

export async function verifyLegalDeadline(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  deadline: LegalDeadlineDoc,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  if (!hasPermission(actorRoles, 'deadlines.verify')) {
    throw new Error('تنها مالک موسسه، وکیل ارشد یا وکیل پایه یک مجاز به تایید نهایی مهلت‌ها هستند.');
  }
  const firmCtx = buildScheduleScope(firm, actorUid);
  assertValidResourceId(deadline.deadlineId, 'شناسه مهلت');

  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveDeadline = await tx.getScoped<LegalDeadlineDoc>([
        'deadlines',
        deadline.deadlineId,
      ]);
      if (liveDeadline.isVerified) {
        return;
      }

      tx.updateScoped(
        ['deadlines', liveDeadline.deadlineId],
        {
          isVerified: true,
          verifiedByUid: actorUid,
          verifiedByName: actorName.trim(),
          verifiedAt: nowTs,
          staffAccessUids,
        },
        { allowedKeys: DEADLINE_MUTABLE_KEYS },
      );
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'LEGAL_DEADLINE_VERIFIED',
        resourceType: 'LEGAL_DEADLINE',
        resourceId: liveDeadline.deadlineId,
        outcome: 'SUCCESS',
        summary: `تایید نهایی مهلت «${liveDeadline.title}» (${liveDeadline.matterInternalRef}) توسط ${actorName.trim()}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/deadlines/${deadline.deadlineId}`,
  );
}

export async function updateLegalDeadlineStatus(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  deadline: LegalDeadlineDoc,
  status: DeadlineStatus,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  const firmCtx = buildScheduleScope(firm, actorUid);
  assertValidResourceId(deadline.deadlineId, 'شناسه مهلت');

  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveDeadline = await tx.getScoped<LegalDeadlineDoc>([
        'deadlines',
        deadline.deadlineId,
      ]);
      tx.updateScoped(
        ['deadlines', liveDeadline.deadlineId],
        {
          status,
          staffAccessUids,
        },
        { allowedKeys: DEADLINE_MUTABLE_KEYS },
      );
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'LEGAL_DEADLINE_STATUS_UPDATED',
        resourceType: 'LEGAL_DEADLINE',
        resourceId: liveDeadline.deadlineId,
        outcome: 'SUCCESS',
        summary: `به‌روزرسانی وضعیت مهلت «${liveDeadline.title}» به ${status}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/deadlines/${deadline.deadlineId}`,
  );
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
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  const firmCtx = buildScheduleScope(firm, actorUid);
  if (input.matter) {
    assertValidResourceId(input.matter.matterId, 'شناسه پرونده');
  }

  const eventId = generateId('cal');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const dateGregorian = toLatinDigits(input.dateGregorian.trim());
  const dateJalali = getJalaliPartsFromGregorian(dateGregorian).jalaliYmd;
  const startTime = toLatinDigits(input.startTime.trim());
  const endTime = toLatinDigits(input.endTime.trim());
  const nowTs = repo.adapter.serverTimestamp();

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
    createdAt: nowTs,
    updatedAt: nowTs,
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

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      tx.setScoped(['calendarEvents', eventId], payload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'CALENDAR_EVENT_CREATED',
        resourceType: 'CALENDAR_EVENT',
        resourceId: eventId,
        outcome: 'SUCCESS',
        summary: `ثبت رویداد تقویم «${input.title.trim()}» در تاریخ ${dateJalali} (${startTime}-${endTime})`,
        createdAt: nowTs,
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
          createdAt: nowTs,
        };
        if (input.matter.linkedClientPortalUid) {
          matterEventPayload.linkedClientPortalUid = input.matter.linkedClientPortalUid;
        }
        tx.setScoped(['matters', input.matter.matterId, 'events', matterEvtId], matterEventPayload);
      }
    },
    `firms/${firm.firmId}/calendarEvents/${eventId}`,
  );
  return eventId;
}

export async function updateCalendarEventStatus(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  eventItem: CalendarEventDoc,
  status: CalendarEventStatus,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  const firmCtx = buildScheduleScope(firm, actorUid);
  assertValidResourceId(eventItem.eventId, 'شناسه رویداد تقویم');

  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveEvent = await tx.getScoped<CalendarEventDoc>([
        'calendarEvents',
        eventItem.eventId,
      ]);
      tx.updateScoped(
        ['calendarEvents', liveEvent.eventId],
        {
          status,
          staffAccessUids,
        },
        { allowedKeys: CALENDAR_EVENT_MUTABLE_KEYS },
      );
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'CALENDAR_EVENT_STATUS_UPDATED',
        resourceType: 'CALENDAR_EVENT',
        resourceId: liveEvent.eventId,
        outcome: 'SUCCESS',
        summary: `به‌روزرسانی وضعیت رویداد «${liveEvent.title}» به ${status}`,
        createdAt: nowTs,
      });
    },
    `firms/${firm.firmId}/calendarEvents/${eventItem.eventId}`,
  );
}
