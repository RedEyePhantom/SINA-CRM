import crypto from 'node:crypto';
import type { z } from 'zod';
import { hasPermission } from '../../shared/auth/roles.ts';
import {
  evaluateConflictCandidates,
  normalizeIdentifier,
  normalizePhoneNumber,
  type ConflictCandidateRecord,
} from '../../shared/crm/conflictMatcher.ts';
import type { WeekdayCode } from '../../shared/crm/crmTypes.ts';
import { computeDashboardMetrics, type DashboardWorkQueuesSummary } from '../../shared/dashboard/dashboardMetrics.ts';
import { toLatinDigits } from '../../shared/localization/jalali.ts';
import { validateMatterTransition } from '../../shared/matters/matterStateMachine.ts';
import {
  calculateStatutoryDeadlinePreview,
  addGregorianDays,
  computeNextTaskDueGregorian,
  getJalaliPartsFromGregorian,
  getTodayTehranGregorianYmd,
  type HolidayRuleInput,
} from '../../shared/schedule/deadlineCalculator.ts';
import {
  buildDeterministicNotificationId,
  buildRecurringTaskDocId,
  buildWorkflowIdempotencyDocId,
  computeConsultationSlotIds,
  EARLY_CONFLICT_ADVANCE_STAGES,
  formatMatterInternalRef,
  isConflictReviewRecordComplete,
  matchesConflictSubjectIdentity,
  parseIsoToTehranDateTime,
  PRE_ENGAGEMENT_CLIENT_STAGES,
  resolveDeadlineVerificationStatus,
  validateClientLifecycleTransition,
  validateConsultationAvailability,
  verifyConflictEntityBinding,
  type ConflictBindingExpectation,
  type workflowClientTransitionSchema,
  type workflowConflictReviewSchema,
  type workflowConflictRunSchema,
  type workflowConsultationConvertSchema,
  type workflowConsultationCreateSchema,
  type workflowConsultationRescheduleSchema,
  type workflowConsultationStatusSchema,
  type workflowDeadlineCreateSchema,
  type workflowDeadlineVerifySchema,
  type workflowInquiryCreateSchema,
  type workflowMatterCreateSchema,
  type workflowMatterTransitionSchema,
  type workflowNotificationEmitSchema,
  type workflowTaskActionSchema,
  type workflowTaskCreateSchema,
} from '../../shared/workflow/workflowTypes.ts';
import { AppHttpError } from '../middleware/errorHandler.ts';
import {
  createFirestoreRestClient,
  decodeFirestoreFields,
  encodeFirestoreFields,
  isValidResourceId,
  type FirestoreRestClient,
  type FirestoreRestValue,
  type FirestoreTransactionContext,
  type FirestoreWriteOperation,
} from './firestoreRestClient.ts';
import type { AuthorizedFirmContext } from './serverAuthorization.ts';

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(9).toString('hex')}`;
}

export interface WorkflowStoreOptions {
  projectId?: string;
  databaseId?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxTxRetries?: number;
}

export interface WorkflowEngine {
  readonly restClient: FirestoreRestClient;
  listFirmCollection(
    rawToken: string,
    firmId: string,
    collectionName: string,
    pageSize?: number,
  ): Promise<
    | { status: 'OK'; docs: Array<{ id: string; data: Record<string, unknown> }> }
    | { status: 'PERMISSION_DENIED' | 'UNAVAILABLE' }
  >;
  createInquiry(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    input: z.infer<typeof workflowInquiryCreateSchema>,
  ): Promise<Record<string, unknown>>;
  transitionClientLifecycle(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    clientId: string,
    input: z.infer<typeof workflowClientTransitionSchema>,
  ): Promise<Record<string, unknown>>;
  runConflictCheck(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    input: z.infer<typeof workflowConflictRunSchema>,
  ): Promise<Record<string, unknown>>;
  reviewConflictCheck(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    checkId: string,
    input: z.infer<typeof workflowConflictReviewSchema>,
  ): Promise<Record<string, unknown>>;
  scheduleConsultation(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    input: z.infer<typeof workflowConsultationCreateSchema>,
  ): Promise<Record<string, unknown>>;
  rescheduleConsultation(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    consultationId: string,
    input: z.infer<typeof workflowConsultationRescheduleSchema>,
  ): Promise<Record<string, unknown>>;
  updateConsultationStatus(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    consultationId: string,
    input: z.infer<typeof workflowConsultationStatusSchema>,
  ): Promise<Record<string, unknown>>;
  convertConsultation(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    consultationId: string,
    input: z.infer<typeof workflowConsultationConvertSchema>,
  ): Promise<Record<string, unknown>>;
  createMatter(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    input: z.infer<typeof workflowMatterCreateSchema>,
  ): Promise<Record<string, unknown>>;
  transitionMatter(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    matterId: string,
    input: z.infer<typeof workflowMatterTransitionSchema>,
  ): Promise<Record<string, unknown>>;
  createDeadline(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    input: z.infer<typeof workflowDeadlineCreateSchema>,
  ): Promise<Record<string, unknown>>;
  verifyDeadline(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    deadlineId: string,
    input: z.infer<typeof workflowDeadlineVerifySchema>,
  ): Promise<Record<string, unknown>>;
  createTask(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    input: z.infer<typeof workflowTaskCreateSchema>,
  ): Promise<Record<string, unknown>>;
  completeTask(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    taskId: string,
    input: z.infer<typeof workflowTaskActionSchema>,
  ): Promise<Record<string, unknown>>;
  escalateTask(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    taskId: string,
    input: z.infer<typeof workflowTaskActionSchema>,
  ): Promise<Record<string, unknown>>;
  emitNotification(
    authCtx: AuthorizedFirmContext,
    input: z.infer<typeof workflowNotificationEmitSchema>,
  ): Promise<Record<string, unknown>>;
  getWorkQueues(authCtx: AuthorizedFirmContext): Promise<{
    todayGregorian: string;
    workQueues: DashboardWorkQueuesSummary;
    pendingConflictChecks: Array<Record<string, unknown>>;
    newInquiries: Array<Record<string, unknown>>;
    upcomingConsultations: Array<Record<string, unknown>>;
    overdueTasks: Array<Record<string, unknown>>;
    upcomingDeadlines: Array<Record<string, unknown>>;
  }>;
  getPortalSummary(
    authCtx: AuthorizedFirmContext,
    targetClientUid: string,
  ): Promise<{
    clientUid: string;
    matters: Array<Record<string, unknown>>;
    deadlines: Array<Record<string, unknown>>;
    calendarEvents: Array<Record<string, unknown>>;
    documents: Array<Record<string, unknown>>;
    invoices: Array<Record<string, unknown>>;
  }>;
}

function assertTxResult<T>(
  txRes:
    | { status: 'OK'; value: T }
    | { status: 'CONFLICT' | 'PERMISSION_DENIED' | 'UNAVAILABLE' },
  conflictMessage = 'تداخل هم‌زمان رخ داد. لطفاً دوباره تلاش کنید.',
): T {
  if (txRes.status === 'OK') return txRes.value;
  if (txRes.status === 'CONFLICT') {
    throw new AppHttpError(409, 'WORKFLOW_CONFLICT', conflictMessage);
  }
  if (txRes.status === 'PERMISSION_DENIED') {
    throw new AppHttpError(403, 'PERMISSION_DENIED', 'مجوز انجام این عملیات در پایگاه داده وجود ندارد.');
  }
  throw new AppHttpError(
    503,
    'FIRESTORE_UNAVAILABLE',
    'سرویس پایگاه داده موقتاً در دسترس نیست. عملیات به صورت امن متوقف شد.',
  );
}

function getTodayJalali(now: Date = new Date()): string {
  return getJalaliPartsFromGregorian(getTodayTehranGregorianYmd(now)).jalaliYmd;
}

function strField(doc: Record<string, unknown>, key: string): string | undefined {
  const v = doc[key];
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

function assertFirmOwnership(doc: Record<string, unknown>, authCtx: AuthorizedFirmContext): void {
  const docFirmId = strField(doc, 'firmId');
  const docOwnerUid = strField(doc, 'firmOwnerUid');
  if (docFirmId !== authCtx.firm.firmId || docOwnerUid !== authCtx.firm.ownerUid) {
    throw new AppHttpError(
      403,
      'TENANT_ISOLATION_VIOLATION',
      'ناسازگاری مالکیت موسسه در سند درخواستی شناسایی شد.',
    );
  }
}

export function createWorkflowEngine(options: WorkflowStoreOptions = {}): WorkflowEngine {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const restClient = createFirestoreRestClient({
    projectId: options.projectId,
    databaseId: options.databaseId,
    fetchImpl,
    timeoutMs: options.timeoutMs ?? 6_000,
    maxTxRetries: options.maxTxRetries ?? 4,
    maxReadRetries: 1,
  });

  function makeCreateWrite(
    segments: readonly string[],
    data: Record<string, unknown>,
    optionsWrite: { includeUpdatedAt?: boolean } = {},
  ): FirestoreWriteOperation {
    const transforms: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }> = [
      { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
    ];
    if (optionsWrite.includeUpdatedAt !== false) {
      transforms.push({ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' });
    }
    return {
      update: {
        name: restClient.buildDocName(segments),
        fields: encodeFirestoreFields(data),
      },
      updateTransforms: transforms,
      currentDocument: { exists: false },
    };
  }

  function makePatchWrite(
    segments: readonly string[],
    patch: Record<string, unknown>,
    updateTime?: string,
    extraServerTimeFields: readonly string[] = [],
  ): FirestoreWriteOperation {
    const cleanPatch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) cleanPatch[k] = v;
    }
    const fields = encodeFirestoreFields(cleanPatch);
    const fieldPaths = [...Object.keys(fields), 'updatedAt', ...extraServerTimeFields];
    const transforms = [
      { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' as const },
      ...extraServerTimeFields.map((fieldPath) => ({
        fieldPath,
        setToServerValue: 'REQUEST_TIME' as const,
      })),
    ];
    return {
      update: {
        name: restClient.buildDocName(segments),
        fields,
      },
      updateMask: { fieldPaths },
      updateTransforms: transforms,
      currentDocument: updateTime ? { updateTime } : { exists: true },
    };
  }

  function makeAuditWrite(
    authCtx: AuthorizedFirmContext,
    action: string,
    resourceType: string,
    resourceId: string,
    summary: string,
  ): FirestoreWriteOperation {
    const logId = genId('aud');
    return makeCreateWrite(
      ['firms', authCtx.firm.firmId, 'auditLogs', logId],
      {
        logId,
        firmId: authCtx.firm.firmId,
        firmOwnerUid: authCtx.firm.ownerUid,
        actorUid: authCtx.uid,
        action,
        resourceType,
        resourceId,
        outcome: 'SUCCESS',
        summary: summary.slice(0, 500),
      },
      { includeUpdatedAt: false },
    );
  }

  function makeHistoryWrite(
    authCtx: AuthorizedFirmContext,
    actorName: string,
    entityType:
      | 'CLIENT'
      | 'INQUIRY'
      | 'CONFLICT_CHECK'
      | 'CONSULTATION'
      | 'MATTER'
      | 'DEADLINE'
      | 'TASK',
    entityId: string,
    action: string,
    summary: string,
    extra: { fromState?: string; toState?: string; reason?: string; staffAccessUids?: string[] } = {},
  ): FirestoreWriteOperation {
    const historyId = genId('his');
    const payload: Record<string, unknown> = {
      historyId,
      firmId: authCtx.firm.firmId,
      firmOwnerUid: authCtx.firm.ownerUid,
      entityType,
      entityId,
      action: action.slice(0, 80),
      actorUid: authCtx.uid,
      actorName: actorName.trim().slice(0, 120) || 'کاربر موسسه',
      summary: summary.slice(0, 500),
    };
    if (extra.fromState) payload.fromState = extra.fromState.slice(0, 60);
    if (extra.toState) payload.toState = extra.toState.slice(0, 60);
    if (extra.reason) payload.reason = extra.reason.slice(0, 800);
    if (extra.staffAccessUids && extra.staffAccessUids.length > 0) {
      payload.staffAccessUids = extra.staffAccessUids;
    }
    return makeCreateWrite(
      ['firms', authCtx.firm.firmId, 'lifecycleHistory', historyId],
      payload,
      { includeUpdatedAt: true },
    );
  }

  function makeIdempotencyWrite(
    authCtx: AuthorizedFirmContext,
    keyId: string,
    action: string,
    resourceId: string,
    resultObj: Record<string, unknown>,
  ): FirestoreWriteOperation {
    return makeCreateWrite(['firms', authCtx.firm.firmId, 'workflowIdempotency', keyId], {
      keyId,
      firmId: authCtx.firm.firmId,
      firmOwnerUid: authCtx.firm.ownerUid,
      action: action.slice(0, 64),
      resourceId,
      resultJson: JSON.stringify(resultObj).slice(0, 2000),
      actorUid: authCtx.uid,
    });
  }

  function makeNotificationWrite(
    authCtx: AuthorizedFirmContext,
    params: {
      eventKey: string;
      recipientUid: string;
      category:
        | 'NEW_MESSAGE'
        | 'PORTAL_DOC_REQUEST'
        | 'DEADLINE_ALERT'
        | 'MEETING_SCHEDULED'
        | 'MATTER_UPDATE'
        | 'SYSTEM_ALERT';
      title: string;
      body: string;
      targetSection: string;
      matterId?: string;
      threadId?: string;
    },
  ): { notificationId: string; write: FirestoreWriteOperation } {
    const notificationId = buildDeterministicNotificationId(params.eventKey, params.recipientUid);
    const data: Record<string, unknown> = {
      notificationId,
      firmId: authCtx.firm.firmId,
      firmOwnerUid: authCtx.firm.ownerUid,
      recipientUid: params.recipientUid,
      category: params.category,
      title: params.title.slice(0, 180),
      body: params.body.slice(0, 600),
      targetSection: params.targetSection.slice(0, 60),
      isRead: false,
      createdByUid: authCtx.uid,
    };
    if (params.matterId) data.matterId = params.matterId;
    if (params.threadId) data.threadId = params.threadId;
    return {
      notificationId,
      write: makeCreateWrite(
        ['firms', authCtx.firm.firmId, 'notifications', notificationId],
        data,
        { includeUpdatedAt: false },
      ),
    };
  }

  async function readIdempotencyReplay(
    tx: FirestoreTransactionContext,
    authCtx: AuthorizedFirmContext,
    action: string,
    idempotencyKey?: string,
  ): Promise<{ keyId: string | null; replay: Record<string, unknown> | null }> {
    if (!idempotencyKey) return { keyId: null, replay: null };
    const keyId = buildWorkflowIdempotencyDocId(action, idempotencyKey);
    const existing = await tx.readRawDocument([
      'firms',
      authCtx.firm.firmId,
      'workflowIdempotency',
      keyId,
    ]);
    if (existing.status === 'UNAVAILABLE') {
      throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
    }
    if (existing.status === 'PERMISSION_DENIED') {
      throw new AppHttpError(403, 'PERMISSION_DENIED', 'دسترسی به بررسی تکرار عملیات مجاز نیست.');
    }
    if (existing.status === 'FOUND') {
      assertFirmOwnership(existing.data, authCtx);
      const rawJson = strField(existing.data, 'resultJson');
      if (rawJson) {
        try {
          const parsed = JSON.parse(rawJson) as Record<string, unknown>;
          return { keyId, replay: { ...parsed, idempotentReplay: true } };
        } catch {
          return {
            keyId,
            replay: {
              resourceId: strField(existing.data, 'resourceId'),
              idempotentReplay: true,
            },
          };
        }
      }
      return {
        keyId,
        replay: { resourceId: strField(existing.data, 'resourceId'), idempotentReplay: true },
      };
    }
    return { keyId, replay: null };
  }

  async function listFirmCollection(
    rawToken: string,
    firmId: string,
    collectionName: string,
    pageSize = 200,
  ): Promise<
    | { status: 'OK'; docs: Array<{ id: string; data: Record<string, unknown> }> }
    | { status: 'PERMISSION_DENIED' | 'UNAVAILABLE' }
  > {
    if (!isValidResourceId(firmId) || !isValidResourceId(collectionName)) {
      return { status: 'PERMISSION_DENIED' };
    }
    const cleanToken = rawToken.trim();
    if (!cleanToken) return { status: 'PERMISSION_DENIED' };

    const safePageSize = Math.max(1, Math.min(500, Math.trunc(pageSize)));
    const url = `${restClient.docsBaseUrl}/firms/${encodeURIComponent(firmId)}/${encodeURIComponent(
      collectionName,
    )}?pageSize=${safePageSize}`;

    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          Accept: 'application/json',
        },
      });
      if (response.status === 401 || response.status === 403) {
        return { status: 'PERMISSION_DENIED' };
      }
      if (!response.ok) {
        return { status: 'UNAVAILABLE' };
      }
      const json = (await response.json().catch(() => null)) as {
        documents?: Array<{
          name?: string;
          fields?: Record<string, FirestoreRestValue>;
        }>;
      } | null;
      const docs: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const entry of json?.documents ?? []) {
        if (!entry?.name || !entry?.fields) continue;
        const id = entry.name.split('/').pop() ?? '';
        if (!id) continue;
        docs.push({ id, data: decodeFirestoreFields(entry.fields) });
      }
      return { status: 'OK', docs };
    } catch {
      return { status: 'UNAVAILABLE' };
    }
  }

  async function requireCollectionDocs(
    rawToken: string,
    firmId: string,
    collectionName: string,
  ): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
    const res = await listFirmCollection(rawToken, firmId, collectionName);
    if (res.status === 'PERMISSION_DENIED') {
      throw new AppHttpError(
        403,
        'PERMISSION_DENIED',
        `دسترسی به کالکشن ${collectionName} مجاز نیست.`,
      );
    }
    if (res.status !== 'OK') {
      throw new AppHttpError(
        503,
        'FIRESTORE_UNAVAILABLE',
        'پایگاه داده هنگام خواندن اطلاعات موقتاً در دسترس نیست.',
      );
    }
    return res.docs;
  }

  async function loadPracticeConfigAndHolidays(authCtx: AuthorizedFirmContext): Promise<{
    startHour: string;
    endHour: string;
    workingDays: WeekdayCode[];
    conflictMatchThreshold: number;
    holidays: HolidayRuleInput[];
  }> {
    const [practiceLookup, holidayRes] = await Promise.all([
      restClient.readRawDocument(authCtx.rawToken, [
        'firms',
        authCtx.firm.firmId,
        'settings',
        'practice',
      ]),
      listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'holidays'),
    ]);

    const practiceData = practiceLookup.status === 'FOUND' ? practiceLookup.data : {};
    const startHour = strField(practiceData, 'startHour') ?? '08:00';
    const endHour = strField(practiceData, 'endHour') ?? '19:00';
    const rawDays = Array.isArray(practiceData.workingDays)
      ? (practiceData.workingDays.filter((d) => typeof d === 'string') as WeekdayCode[])
      : (['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'] as WeekdayCode[]);
    const threshold =
      typeof practiceData.conflictMatchThreshold === 'number'
        ? Math.min(95, Math.max(50, Math.trunc(practiceData.conflictMatchThreshold)))
        : 65;

    const holidays: HolidayRuleInput[] =
      holidayRes.status === 'OK'
        ? holidayRes.docs
            .filter((d) => strField(d.data, 'firmId') === authCtx.firm.firmId)
            .map((d) => ({
              title: strField(d.data, 'title') ?? 'تعطیل رسمی',
              jalaliDate: strField(d.data, 'jalaliDate') ?? '',
              gregorianDate: strField(d.data, 'gregorianDate') ?? '',
              isRecurringAnnual: Boolean(d.data.isRecurringAnnual),
            }))
            .filter((h) => Boolean(h.gregorianDate))
        : [];

    return {
      startHour,
      endHour,
      workingDays: rawDays.length > 0 ? rawDays : ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'],
      conflictMatchThreshold: threshold,
      holidays,
    };
  }

  async function buildStaffAccessList(authCtx: AuthorizedFirmContext): Promise<string[]> {
    const res = await listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'memberships');
    const set = new Set<string>([authCtx.firm.ownerUid, authCtx.uid]);
    if (res.status === 'OK') {
      for (const m of res.docs) {
        const roles = Array.isArray(m.data.roles) ? m.data.roles : [];
        if (m.data.status === 'ACTIVE' && roles.some((r) => r !== 'CLIENT')) {
          set.add(m.id);
        }
      }
    }
    return [...set].slice(0, 100);
  }

  async function collectConflictCandidates(
    authCtx: AuthorizedFirmContext,
    excludeIds: { clientId?: string; inquiryId?: string } = {},
  ): Promise<{
    candidates: ConflictCandidateRecord[];
    clients: Array<{ id: string; data: Record<string, unknown> }>;
    inquiries: Array<{ id: string; data: Record<string, unknown> }>;
    opposingParties: Array<{ id: string; data: Record<string, unknown> }>;
    matters: Array<{ id: string; data: Record<string, unknown> }>;
  }> {
    const [clients, inquiries, opposingParties, matters] = await Promise.all([
      requireCollectionDocs(authCtx.rawToken, authCtx.firm.firmId, 'clients'),
      requireCollectionDocs(authCtx.rawToken, authCtx.firm.firmId, 'inquiries'),
      requireCollectionDocs(authCtx.rawToken, authCtx.firm.firmId, 'opposingParties'),
      requireCollectionDocs(authCtx.rawToken, authCtx.firm.firmId, 'matters'),
    ]);

    const candidates: ConflictCandidateRecord[] = [];
    for (const c of clients) {
      if (excludeIds.clientId && c.id === excludeIds.clientId) continue;
      if (strField(c.data, 'firmId') !== authCtx.firm.firmId) continue;
      candidates.push({
        targetType: 'CLIENT',
        targetId: c.id,
        targetName: strField(c.data, 'fullName') ?? c.id,
        nationalId: strField(c.data, 'nationalId'),
        mobile: strField(c.data, 'mobile'),
        email: strField(c.data, 'email'),
        organizationName: strField(c.data, 'organizationName'),
      });
    }
    for (const i of inquiries) {
      if (excludeIds.inquiryId && i.id === excludeIds.inquiryId) continue;
      if (strField(i.data, 'firmId') !== authCtx.firm.firmId) continue;
      candidates.push({
        targetType: 'INQUIRY',
        targetId: i.id,
        targetName: strField(i.data, 'applicantName') ?? i.id,
        nationalId: strField(i.data, 'applicantNationalId'),
        mobile: strField(i.data, 'applicantMobile'),
        email: strField(i.data, 'applicantEmail'),
        organizationName: strField(i.data, 'relatedOrgName'),
      });
    }
    for (const p of opposingParties) {
      if (strField(p.data, 'firmId') !== authCtx.firm.firmId) continue;
      candidates.push({
        targetType: 'OPPOSING_PARTY',
        targetId: p.id,
        targetName: strField(p.data, 'fullName') ?? p.id,
        nationalId: strField(p.data, 'nationalId'),
        mobile: strField(p.data, 'mobile'),
      });
    }
    for (const m of matters) {
      if (strField(m.data, 'firmId') !== authCtx.firm.firmId) continue;
      candidates.push({
        targetType: 'MATTER',
        targetId: m.id,
        targetName: strField(m.data, 'primaryClientName') ?? strField(m.data, 'title') ?? m.id,
        contextLabel: strField(m.data, 'internalRef'),
      });
    }
    return { candidates, clients, inquiries, opposingParties, matters };
  }

  function extractClientIdentity(data: Record<string, unknown>) {
    return {
      fullName: strField(data, 'fullName'),
      nationalId: strField(data, 'nationalId'),
      mobile: strField(data, 'mobile'),
      email: strField(data, 'email'),
    };
  }

  async function verifyConflictCheckDoc(
    tx: FirestoreTransactionContext,
    authCtx: AuthorizedFirmContext,
    conflictCheckId: string | undefined,
    binding: ConflictBindingExpectation,
  ): Promise<{
    checkId: string;
    reviewStatus: 'CLEARED';
    reviewedByUid: string;
    data: Record<string, unknown>;
  }> {
    const cleanCheckId = conflictCheckId?.trim();
    if (!cleanCheckId) {
      throw new AppHttpError(
        409,
        'CONFLICT_CHECK_REQUIRED',
        'پیش از انجام این عملیات، ارائه و تایید گزارش معتبر عدم تعارض منافع الزامی است.',
      );
    }

    const lookup = await tx.readRawDocument([
      'firms',
      authCtx.firm.firmId,
      'conflictChecks',
      cleanCheckId,
    ]);
    if (lookup.status === 'UNAVAILABLE') {
      throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
    }
    if (lookup.status === 'PERMISSION_DENIED') {
      throw new AppHttpError(403, 'PERMISSION_DENIED', 'دسترسی به سابقه بررسی تعارض مجاز نیست.');
    }
    if (lookup.status !== 'FOUND') {
      throw new AppHttpError(
        409,
        'CONFLICT_CHECK_REQUIRED',
        'گزارش بررسی تعارض منافع معتبر یافت نشد.',
      );
    }
    assertFirmOwnership(lookup.data, authCtx);

    const status = strField(lookup.data, 'reviewStatus');
    if (status === 'CONFIRMED_CONFLICT') {
      throw new AppHttpError(
        409,
        'CONFLICT_CONFIRMED',
        'به دلیل تایید قطعی تعارض منافع، انجام این عملیات مجاز نیست.',
      );
    }
    if (status !== 'CLEARED') {
      throw new AppHttpError(
        409,
        'CONFLICT_CHECK_REQUIRED',
        'گزارش بررسی تعارض منافع هنوز توسط وکیل مجاز تایید (CLEARED) نشده است.',
      );
    }

    const bindingCheck = verifyConflictEntityBinding(lookup.data, binding);
    if (!bindingCheck.valid) {
      throw new AppHttpError(
        409,
        bindingCheck.code ?? 'CONFLICT_CHECK_ENTITY_MISMATCH',
        bindingCheck.reason ?? 'گزارش تعارض منافع با موجودیت هدف مرتبط نیست.',
      );
    }

    const identityCheck = matchesConflictSubjectIdentity(lookup.data, binding.expectedIdentity);
    if (!identityCheck.valid) {
      throw new AppHttpError(
        409,
        identityCheck.code ?? 'CONFLICT_CHECK_IDENTITY_MISMATCH',
        identityCheck.reason ?? 'هویت موضوع گزارش تعارض منافع با رکورد هدف مطابقت ندارد.',
      );
    }

    if (!isConflictReviewRecordComplete(lookup.data)) {
      throw new AppHttpError(
        409,
        'CONFLICT_CHECK_INCOMPLETE_REVIEW',
        'سابقه بررسی انسانی تعارض منافع ناقص است (شناسه بررسی‌کننده، زمان ثبت یا یادداشت تصمیم ناقص است).',
      );
    }

    const reviewedByUid = strField(lookup.data, 'reviewedByUid');
    if (!reviewedByUid) {
      throw new AppHttpError(
        409,
        'CONFLICT_CHECK_INCOMPLETE_REVIEW',
        'شناسه وکیل بررسی‌کننده در گزارش تعارض منافع ثبت نشده است.',
      );
    }

    const reviewerLookup = await tx.readRawDocument([
      'firms',
      authCtx.firm.firmId,
      'memberships',
      reviewedByUid,
    ]);
    if (reviewerLookup.status === 'UNAVAILABLE') {
      throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
    }
    if (reviewerLookup.status === 'PERMISSION_DENIED') {
      throw new AppHttpError(403, 'PERMISSION_DENIED', 'امکان احراز صلاحیت وکیل بررسی‌کننده وجود ندارد.');
    }
    if (reviewerLookup.status !== 'FOUND') {
      throw new AppHttpError(
        409,
        'CONFLICT_CHECK_UNAUTHORIZED_REVIEWER',
        'عضویت وکیل تاییدکننده گزارش تعارض منافع در این موسسه یافت نشد.',
      );
    }
    assertFirmOwnership(reviewerLookup.data, authCtx);
    const reviewerStatus = strField(reviewerLookup.data, 'status');
    const reviewerRoles = Array.isArray(reviewerLookup.data.roles)
      ? reviewerLookup.data.roles.filter((r): r is string => typeof r === 'string')
      : [];
    if (reviewerStatus !== 'ACTIVE' || !hasPermission(reviewerRoles, 'crm.conflicts.review')) {
      throw new AppHttpError(
        409,
        'CONFLICT_CHECK_UNAUTHORIZED_REVIEWER',
        'تاییدکننده ثبت‌شده روی گزارش تعارض منافع دارای مجوز معتبر و فعال بررسی تعارض نیست.',
      );
    }

    return {
      checkId: cleanCheckId,
      reviewStatus: 'CLEARED',
      reviewedByUid,
      data: lookup.data,
    };
  }

  return {
    restClient,
    listFirmCollection,

    async createInquiry(authCtx, actorName, input) {
      const [practice, staffAccessUids, conflictData] = await Promise.all([
        loadPracticeConfigAndHolidays(authCtx),
        buildStaffAccessList(authCtx),
        collectConflictCandidates(authCtx),
      ]);

      const normNid = normalizeIdentifier(input.applicantNationalId);
      const normMobile = normalizePhoneNumber(input.applicantMobile);
      const duplicateMatches: Array<{ entityType: string; entityId: string; label: string; field: string }> = [];

      for (const c of conflictData.clients) {
        const cNid = normalizeIdentifier(strField(c.data, 'nationalId'));
        const cMob = normalizePhoneNumber(strField(c.data, 'mobile'));
        if (normNid && cNid && normNid === cNid) {
          duplicateMatches.push({
            entityType: 'CLIENT',
            entityId: c.id,
            label: strField(c.data, 'fullName') ?? c.id,
            field: 'nationalId',
          });
        } else if (normMobile && cMob && normMobile === cMob) {
          duplicateMatches.push({
            entityType: 'CLIENT',
            entityId: c.id,
            label: strField(c.data, 'fullName') ?? c.id,
            field: 'mobile',
          });
        }
      }
      for (const i of conflictData.inquiries) {
        const iNid = normalizeIdentifier(strField(i.data, 'applicantNationalId'));
        const iMob = normalizePhoneNumber(strField(i.data, 'applicantMobile'));
        if ((normNid && iNid && normNid === iNid) || (normMobile && iMob && normMobile === iMob)) {
          duplicateMatches.push({
            entityType: 'INQUIRY',
            entityId: i.id,
            label: strField(i.data, 'applicantName') ?? i.id,
            field: normNid && iNid && normNid === iNid ? 'nationalId' : 'mobile',
          });
        }
      }

      const evaluation = input.autoQueueConflictCheck
        ? evaluateConflictCandidates(
            {
              subjectName: input.applicantName,
              subjectNationalId: input.applicantNationalId,
              subjectMobile: input.applicantMobile,
              subjectEmail: input.applicantEmail,
              opposingPartyName: input.opposingPartyName,
              relatedOrgName: input.relatedOrgName,
              thresholdPercent: practice.conflictMatchThreshold,
            },
            conflictData.candidates,
          )
        : null;

      const inquiryId = genId('inq');
      const checkId = evaluation ? genId('cnf') : undefined;

      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const { keyId, replay } = await readIdempotencyReplay(
          tx,
          authCtx,
          'INQUIRY_CREATE',
          input.idempotencyKey,
        );
        if (replay) return { action: 'ABORT' as const, value: replay };

        const inquiryDoc: Record<string, unknown> = {
          inquiryId,
          firmId: authCtx.firm.firmId,
          firmOwnerUid: authCtx.firm.ownerUid,
          applicantName: input.applicantName.trim(),
          applicantMobile: toLatinDigits(input.applicantMobile.trim()),
          subject: input.subject.trim(),
          summary: input.summary.trim(),
          status: checkId ? 'CONFLICT_REVIEW' : 'NEW',
          staffAccessUids,
          createdByUid: authCtx.uid,
        };
        if (input.applicantEmail?.trim()) inquiryDoc.applicantEmail = input.applicantEmail.trim().toLowerCase();
        if (input.applicantNationalId?.trim()) inquiryDoc.applicantNationalId = toLatinDigits(input.applicantNationalId.trim());
        if (input.opposingPartyName?.trim()) inquiryDoc.opposingPartyName = input.opposingPartyName.trim();
        if (input.relatedOrgName?.trim()) inquiryDoc.relatedOrgName = input.relatedOrgName.trim();
        if (checkId) inquiryDoc.conflictCheckId = checkId;

        const writes: FirestoreWriteOperation[] = [
          makeCreateWrite(['firms', authCtx.firm.firmId, 'inquiries', inquiryId], inquiryDoc),
          makeHistoryWrite(
            authCtx,
            actorName,
            'INQUIRY',
            inquiryId,
            'INQUIRY_RECEIVED',
            `ثبت تقاضای جدید برای «${input.applicantName.trim()}» (${duplicateMatches.length} هشدار تشابه/تکرار)`,
            { toState: String(inquiryDoc.status), staffAccessUids },
          ),
          makeAuditWrite(
            authCtx,
            'INQUIRY_CREATED',
            'INQUIRY',
            inquiryId,
            `ثبت تقاضای جدید «${input.applicantName.trim()}»`,
          ),
        ];

        if (checkId && evaluation) {
          const checkDoc: Record<string, unknown> = {
            checkId,
            firmId: authCtx.firm.firmId,
            firmOwnerUid: authCtx.firm.ownerUid,
            subjectName: input.applicantName.trim(),
            linkedInquiryId: inquiryId,
            thresholdPercent: practice.conflictMatchThreshold,
            highestScore: evaluation.highestScore,
            matches: evaluation.matches,
            reviewStatus: 'PENDING_HUMAN_REVIEW',
            staffAccessUids,
            createdByUid: authCtx.uid,
          };
          if (input.applicantNationalId?.trim()) checkDoc.subjectNationalId = toLatinDigits(input.applicantNationalId.trim());
          if (input.applicantMobile?.trim()) checkDoc.subjectMobile = toLatinDigits(input.applicantMobile.trim());
          if (input.applicantEmail?.trim()) checkDoc.subjectEmail = input.applicantEmail.trim().toLowerCase();
          if (input.opposingPartyName?.trim()) checkDoc.opposingPartyName = input.opposingPartyName.trim();
          if (input.relatedOrgName?.trim()) checkDoc.relatedOrgName = input.relatedOrgName.trim();

          writes.push(
            makeCreateWrite(['firms', authCtx.firm.firmId, 'conflictChecks', checkId], checkDoc),
          );
          if (authCtx.firm.ownerUid !== authCtx.uid) {
            writes.push(
              makeNotificationWrite(authCtx, {
                eventKey: `conflict_pending_${checkId}`,
                recipientUid: authCtx.firm.ownerUid,
                category: 'SYSTEM_ALERT',
                title: 'بررسی تعارض منافع در انتظار تصمیم انسانی',
                body: `متقاضی: ${input.applicantName.trim()} — ${evaluation.matches.length} مورد تشابه یافت شد.`,
                targetSection: 'intake',
              }).write,
            );
          }
        }

        if (authCtx.firm.ownerUid !== authCtx.uid) {
          writes.push(
            makeNotificationWrite(authCtx, {
              eventKey: duplicateMatches.length > 0 ? `inq_dup_${inquiryId}` : `inq_new_${inquiryId}`,
              recipientUid: authCtx.firm.ownerUid,
              category: 'SYSTEM_ALERT',
              title: duplicateMatches.length > 0 ? 'هشدار تکرار در تقاضای جدید' : 'تقاضای جدید ثبت شد',
              body: `${input.applicantName.trim()} — ${input.subject.trim()}`,
              targetSection: 'intake',
            }).write,
          );
        }

        const result = {
          inquiryId,
          status: inquiryDoc.status,
          conflictCheckId: checkId ?? null,
          conflictReviewStatus: checkId ? 'PENDING_HUMAN_REVIEW' : null,
          autoDeclaredConflict: false,
          duplicateCount: duplicateMatches.length,
          duplicates: duplicateMatches.slice(0, 10),
        };
        if (keyId) {
          writes.push(makeIdempotencyWrite(authCtx, keyId, 'INQUIRY_CREATE', inquiryId, result));
        }

        return { action: 'COMMIT' as const, writes, result };
      });

      return assertTxResult(txRes);
    },

    async transitionClientLifecycle(authCtx, actorName, clientId, input) {
      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const { keyId, replay } = await readIdempotencyReplay(
          tx,
          authCtx,
          `CLIENT_TRANSITION_${clientId}`,
          input.idempotencyKey,
        );
        if (replay) return { action: 'ABORT' as const, value: replay };

        const clientLookup = await tx.readRawDocument([
          'firms',
          authCtx.firm.firmId,
          'clients',
          clientId,
        ]);
        if (clientLookup.status === 'NOT_FOUND') {
          throw new AppHttpError(404, 'CLIENT_NOT_FOUND', 'پرونده موکل یافت نشد.');
        }
        if (clientLookup.status === 'PERMISSION_DENIED') {
          throw new AppHttpError(403, 'PERMISSION_DENIED', 'دسترسی به این موکل مجاز نیست.');
        }
        if (clientLookup.status !== 'FOUND') {
          throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
        }
        assertFirmOwnership(clientLookup.data, authCtx);

        const currentStage = (strField(clientLookup.data, 'lifecycleStage') ?? 'LEAD') as Parameters<
          typeof validateClientLifecycleTransition
        >[0]['currentStage'];

        const requiresClearedConflict =
          input.nextStage === 'ENGAGEMENT_PENDING' || input.nextStage === 'ACTIVE_CLIENT';
        const storedCheckId = strField(clientLookup.data, 'conflictCheckId');
        const requestedCheckId = input.conflictCheckId?.trim();

        // Fail closed: Never trust client.conflictCheckStatus alone for protected transitions.
        let effectiveConflictStatus: Parameters<typeof validateClientLifecycleTransition>[0]['conflictCheckStatus'] =
          (strField(clientLookup.data, 'conflictCheckStatus') ?? 'NOT_RUN') as Parameters<
            typeof validateClientLifecycleTransition
          >[0]['conflictCheckStatus'];
        let verifiedCheckId: string | undefined;

        if (requiresClearedConflict) {
          if (storedCheckId && requestedCheckId && storedCheckId !== requestedCheckId) {
            throw new AppHttpError(
              409,
              'CONFLICT_CHECK_ENTITY_MISMATCH',
              'شناسه گزارش تعارض منافع ارسالی با آخرین گزارش متصل به این موکل مغایرت دارد.',
            );
          }
          const checkIdToVerify = requestedCheckId ?? storedCheckId;
          const verified = await verifyConflictCheckDoc(tx, authCtx, checkIdToVerify, {
            expectedClientId: clientId,
            expectedIdentity: extractClientIdentity(clientLookup.data),
          });
          effectiveConflictStatus = verified.reviewStatus;
          verifiedCheckId = verified.checkId;
        } else if (requestedCheckId) {
          const verified = await verifyConflictCheckDoc(tx, authCtx, requestedCheckId, {
            expectedClientId: clientId,
            expectedIdentity: extractClientIdentity(clientLookup.data),
          });
          effectiveConflictStatus = verified.reviewStatus;
          verifiedCheckId = verified.checkId;
        }

        const transition = validateClientLifecycleTransition({
          currentStage,
          nextStage: input.nextStage,
          conflictCheckStatus: effectiveConflictStatus,
        });
        if (!transition.valid) {
          throw new AppHttpError(
            transition.code === 'CONFLICT_CHECK_REQUIRED' || transition.code === 'CONFLICT_CONFIRMED'
              ? 409
              : 400,
            transition.code ?? 'INVALID_LIFECYCLE_TRANSITION',
            transition.error ?? 'تغییر مرحله موکل مجاز نیست.',
          );
        }

        const patch: Record<string, unknown> = {
          lifecycleStage: input.nextStage,
        };
        if (verifiedCheckId) {
          patch.conflictCheckId = verifiedCheckId;
          patch.conflictCheckStatus = 'CLEARED';
          patch.onboardingConflictCleared = true;
        } else if (effectiveConflictStatus !== 'CLEARED') {
          patch.onboardingConflictCleared = false;
        }
        if (input.followUpDateJalali) patch.followUpDateJalali = input.followUpDateJalali;
        if (input.notes?.trim()) patch.internalNotes = input.notes.trim();

        const result = {
          clientId,
          fromStage: currentStage,
          toStage: input.nextStage,
          conflictCheckId: verifiedCheckId ?? storedCheckId ?? null,
          conflictCheckStatus: verifiedCheckId ? 'CLEARED' : effectiveConflictStatus,
        };

        const writes: FirestoreWriteOperation[] = [
          makePatchWrite(
            ['firms', authCtx.firm.firmId, 'clients', clientId],
            patch,
            clientLookup.updateTime,
          ),
          makeHistoryWrite(
            authCtx,
            actorName,
            'CLIENT',
            clientId,
            'CLIENT_LIFECYCLE_TRANSITION',
            `تغییر مرحله موکل از ${currentStage} به ${input.nextStage}`,
            { fromState: currentStage, toState: input.nextStage, reason: input.notes },
          ),
          makeAuditWrite(
            authCtx,
            'CLIENT_LIFECYCLE_UPDATED',
            'CLIENT',
            clientId,
            `تغییر مرحله موکل از ${currentStage} به ${input.nextStage}`,
          ),
        ];
        if (keyId) {
          writes.push(
            makeIdempotencyWrite(authCtx, keyId, `CLIENT_TRANSITION_${clientId}`, clientId, result),
          );
        }
        return { action: 'COMMIT' as const, writes, result };
      });
      return assertTxResult(txRes);
    },

    async runConflictCheck(authCtx, actorName, input) {
      const [practice, staffAccessUids, data] = await Promise.all([
        loadPracticeConfigAndHolidays(authCtx),
        buildStaffAccessList(authCtx),
        collectConflictCandidates(authCtx, {
          clientId: input.linkedClientId,
          inquiryId: input.linkedInquiryId,
        }),
      ]);

      const threshold = input.thresholdPercent ?? practice.conflictMatchThreshold;
      const evaluation = evaluateConflictCandidates(
        {
          subjectName: input.subjectName,
          subjectNationalId: input.subjectNationalId,
          subjectMobile: input.subjectMobile,
          subjectEmail: input.subjectEmail,
          opposingPartyName: input.opposingPartyName,
          relatedOrgName: input.relatedOrgName,
          thresholdPercent: threshold,
        },
        data.candidates,
      );

      const checkId = genId('cnf');
      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const { keyId, replay } = await readIdempotencyReplay(
          tx,
          authCtx,
          'CONFLICT_RUN',
          input.idempotencyKey,
        );
        if (replay) return { action: 'ABORT' as const, value: replay };

        const checkDoc: Record<string, unknown> = {
          checkId,
          firmId: authCtx.firm.firmId,
          firmOwnerUid: authCtx.firm.ownerUid,
          subjectName: input.subjectName.trim(),
          thresholdPercent: threshold,
          highestScore: evaluation.highestScore,
          matches: evaluation.matches,
          // INVARIANT: Never auto-clear or auto-declare a conflict.
          reviewStatus: 'PENDING_HUMAN_REVIEW',
          staffAccessUids,
          createdByUid: authCtx.uid,
        };
        if (input.subjectNationalId?.trim()) checkDoc.subjectNationalId = toLatinDigits(input.subjectNationalId.trim());
        if (input.subjectMobile?.trim()) checkDoc.subjectMobile = toLatinDigits(input.subjectMobile.trim());
        if (input.subjectEmail?.trim()) checkDoc.subjectEmail = input.subjectEmail.trim().toLowerCase();
        if (input.opposingPartyName?.trim()) checkDoc.opposingPartyName = input.opposingPartyName.trim();
        if (input.relatedOrgName?.trim()) checkDoc.relatedOrgName = input.relatedOrgName.trim();
        if (input.linkedInquiryId) checkDoc.linkedInquiryId = input.linkedInquiryId;
        if (input.linkedClientId) checkDoc.linkedClientId = input.linkedClientId;
        if (input.linkedConsultationId) checkDoc.linkedConsultationId = input.linkedConsultationId;

        const writes: FirestoreWriteOperation[] = [
          makeCreateWrite(['firms', authCtx.firm.firmId, 'conflictChecks', checkId], checkDoc),
          makeHistoryWrite(
            authCtx,
            actorName,
            'CONFLICT_CHECK',
            checkId,
            'CONFLICT_CHECK_EXECUTED',
            `اجرای پایش تعارض منافع برای «${input.subjectName.trim()}» — ${evaluation.matches.length} تشابه (در انتظار بررسی انسانی)`,
            { toState: 'PENDING_HUMAN_REVIEW', staffAccessUids },
          ),
          makeAuditWrite(
            authCtx,
            'CONFLICT_CHECK_RUN',
            'CONFLICT_CHECK',
            checkId,
            `اجرای پایش تعارض منافع برای «${input.subjectName.trim()}»`,
          ),
        ];

        if (input.linkedClientId) {
          const clientLookup = await tx.readRawDocument([
            'firms',
            authCtx.firm.firmId,
            'clients',
            input.linkedClientId,
          ]);
          if (clientLookup.status === 'NOT_FOUND') {
            throw new AppHttpError(404, 'CLIENT_NOT_FOUND', 'موکل مرتبط با پایش تعارض یافت نشد.');
          }
          if (clientLookup.status === 'PERMISSION_DENIED') {
            throw new AppHttpError(403, 'PERMISSION_DENIED', 'دسترسی به رکورد موکل مجاز نیست.');
          }
          if (clientLookup.status !== 'FOUND') {
            throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
          }
          assertFirmOwnership(clientLookup.data, authCtx);
          writes.push(
            makePatchWrite(
              ['firms', authCtx.firm.firmId, 'clients', input.linkedClientId],
              {
                conflictCheckId: checkId,
                conflictCheckStatus: 'PENDING_HUMAN_REVIEW',
                onboardingConflictCleared: false,
              },
              clientLookup.updateTime,
            ),
          );
        }
        if (input.linkedInquiryId) {
          const inqLookup = await tx.readRawDocument([
            'firms',
            authCtx.firm.firmId,
            'inquiries',
            input.linkedInquiryId,
          ]);
          if (inqLookup.status === 'NOT_FOUND') {
            throw new AppHttpError(404, 'INQUIRY_NOT_FOUND', 'تقاضای مرتبط با پایش تعارض یافت نشد.');
          }
          if (inqLookup.status === 'PERMISSION_DENIED') {
            throw new AppHttpError(403, 'PERMISSION_DENIED', 'دسترسی به رکورد تقاضا مجاز نیست.');
          }
          if (inqLookup.status !== 'FOUND') {
            throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
          }
          assertFirmOwnership(inqLookup.data, authCtx);
          writes.push(
            makePatchWrite(
              ['firms', authCtx.firm.firmId, 'inquiries', input.linkedInquiryId],
              {
                conflictCheckId: checkId,
                status: 'CONFLICT_REVIEW',
              },
              inqLookup.updateTime,
            ),
          );
        }
        if (input.linkedConsultationId) {
          const consultLookup = await tx.readRawDocument([
            'firms',
            authCtx.firm.firmId,
            'consultations',
            input.linkedConsultationId,
          ]);
          if (consultLookup.status === 'NOT_FOUND') {
            throw new AppHttpError(404, 'CONSULTATION_NOT_FOUND', 'جلسه مشاوره مرتبط یافت نشد.');
          }
          if (consultLookup.status === 'PERMISSION_DENIED') {
            throw new AppHttpError(403, 'PERMISSION_DENIED', 'دسترسی به جلسه مشاوره مجاز نیست.');
          }
          if (consultLookup.status !== 'FOUND') {
            throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
          }
          assertFirmOwnership(consultLookup.data, authCtx);
        }

        const result = {
          checkId,
          reviewStatus: 'PENDING_HUMAN_REVIEW',
          autoDeclaredConflict: false,
          highestScore: evaluation.highestScore,
          matchCount: evaluation.matches.length,
          matches: evaluation.matches,
        };
        if (keyId) {
          writes.push(makeIdempotencyWrite(authCtx, keyId, 'CONFLICT_RUN', checkId, result));
        }
        return { action: 'COMMIT' as const, writes, result };
      });
      return assertTxResult(txRes);
    },

    async reviewConflictCheck(authCtx, actorName, checkId, input) {
      if (!hasPermission(authCtx.membership.roles, 'crm.conflicts.review')) {
        throw new AppHttpError(
          403,
          'FORBIDDEN_CONFLICT_REVIEW',
          'شما مجوز بررسی و تصمیم‌گیری درباره تعارض منافع را ندارید.',
        );
      }
      const cleanReviewNotes = input.reviewNotes.trim();
      if (cleanReviewNotes.length < 3) {
        throw new AppHttpError(
          400,
          'VALIDATION_FAILED',
          'ثبت دلیل/یادداشت تصمیم انسانی (حداقل ۳ کاراکتر) الزامی است.',
        );
      }

      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const { keyId, replay } = await readIdempotencyReplay(
          tx,
          authCtx,
          `CONFLICT_REVIEW_${checkId}`,
          input.idempotencyKey,
        );
        if (replay) return { action: 'ABORT' as const, value: replay };

        const checkLookup = await tx.readRawDocument([
          'firms',
          authCtx.firm.firmId,
          'conflictChecks',
          checkId,
        ]);
        if (checkLookup.status === 'NOT_FOUND') {
          throw new AppHttpError(404, 'CONFLICT_CHECK_NOT_FOUND', 'گزارش بررسی تعارض منافع یافت نشد.');
        }
        if (checkLookup.status === 'PERMISSION_DENIED') {
          throw new AppHttpError(403, 'PERMISSION_DENIED', 'دسترسی به بررسی تعارض منافع مجاز نیست.');
        }
        if (checkLookup.status !== 'FOUND') {
          throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
        }
        assertFirmOwnership(checkLookup.data, authCtx);

        const prevStatus = strField(checkLookup.data, 'reviewStatus') ?? 'PENDING_HUMAN_REVIEW';
        const isOverride = prevStatus !== 'PENDING_HUMAN_REVIEW';
        const isFirmAdmin =
          authCtx.membership.roles.includes('FIRM_OWNER') ||
          authCtx.membership.roles.includes('FIRM_ADMIN');
        if (isOverride && !(input.overrideExisting === true && isFirmAdmin)) {
          throw new AppHttpError(
            409,
            'CONFLICT_ALREADY_DECIDED',
            'این بررسی تعارض قبلاً تصمیم‌گیری شده است. تغییر مجدد تنها با مجوز صریح مدیر/مالک موسسه مجاز است.',
          );
        }

        const linkedClientId = strField(checkLookup.data, 'linkedClientId');
        const linkedInquiryId = strField(checkLookup.data, 'linkedInquiryId');
        const subjectName = strField(checkLookup.data, 'subjectName') ?? checkId;

        const writes: FirestoreWriteOperation[] = [
          makePatchWrite(
            ['firms', authCtx.firm.firmId, 'conflictChecks', checkId],
            {
              reviewStatus: input.decision,
              reviewNotes: cleanReviewNotes,
              reviewedByUid: authCtx.uid,
              reviewedByName: actorName.trim() || 'وکیل بررسی‌کننده',
            },
            checkLookup.updateTime,
            ['reviewedAt'],
          ),
          makeHistoryWrite(
            authCtx,
            actorName,
            'CONFLICT_CHECK',
            checkId,
            isOverride
              ? 'CONFLICT_CHECK_OVERRIDDEN'
              : input.decision === 'CLEARED'
                ? 'CONFLICT_CLEARED'
                : 'CONFLICT_CONFIRMED',
            isOverride
              ? `بازنگری و تغییر تصمیم تعارض منافع برای «${subjectName}» از ${prevStatus} به ${input.decision}`
              : `تصمیم انسانی تعارض منافع برای «${subjectName}»: ${input.decision}`,
            { fromState: prevStatus, toState: input.decision, reason: cleanReviewNotes },
          ),
          makeAuditWrite(
            authCtx,
            isOverride
              ? 'CONFLICT_CHECK_OVERRIDDEN'
              : input.decision === 'CLEARED'
                ? 'CONFLICT_CHECK_CLEARED'
                : 'CONFLICT_CHECK_CONFIRMED',
            'CONFLICT_CHECK',
            checkId,
            isOverride
              ? `تغییر تصمیم تعارض منافع برای «${subjectName}» از ${prevStatus} به ${input.decision} (دلیل: ${cleanReviewNotes})`
              : `تصمیم انسانی تعارض منافع برای «${subjectName}»: ${input.decision}`,
          ),
        ];

        if (linkedClientId) {
          const clientLookup = await tx.readRawDocument([
            'firms',
            authCtx.firm.firmId,
            'clients',
            linkedClientId,
          ]);
          if (clientLookup.status === 'FOUND') {
            assertFirmOwnership(clientLookup.data, authCtx);
            const currentStage = (strField(clientLookup.data, 'lifecycleStage') ??
              'LEAD') as Parameters<typeof validateClientLifecycleTransition>[0]['currentStage'];
            // Preserve already engaged/active/inactive client stages on both CLEARED and CONFIRMED_CONFLICT reviews.
            const nextStage =
              input.decision === 'CLEARED'
                ? EARLY_CONFLICT_ADVANCE_STAGES.has(currentStage)
                  ? 'CONSULTATION_PENDING'
                  : currentStage
                : PRE_ENGAGEMENT_CLIENT_STAGES.has(currentStage)
                  ? 'DECLINED'
                  : currentStage;
            writes.push(
              makePatchWrite(
                ['firms', authCtx.firm.firmId, 'clients', linkedClientId],
                {
                  conflictCheckId: checkId,
                  conflictCheckStatus: input.decision,
                  onboardingConflictCleared: input.decision === 'CLEARED',
                  lifecycleStage: nextStage,
                },
                clientLookup.updateTime,
              ),
            );
          }
        }
        if (linkedInquiryId && input.decision === 'CONFIRMED_CONFLICT') {
          const inqLookup = await tx.readRawDocument([
            'firms',
            authCtx.firm.firmId,
            'inquiries',
            linkedInquiryId,
          ]);
          if (inqLookup.status === 'FOUND') {
            assertFirmOwnership(inqLookup.data, authCtx);
            writes.push(
              makePatchWrite(
                ['firms', authCtx.firm.firmId, 'inquiries', linkedInquiryId],
                { status: 'DECLINED' },
                inqLookup.updateTime,
              ),
            );
          }
        }

        const result = {
          checkId,
          previousStatus: prevStatus,
          reviewStatus: input.decision,
          overridden: isOverride,
          reviewedByUid: authCtx.uid,
          linkedClientId: linkedClientId ?? null,
          linkedInquiryId: linkedInquiryId ?? null,
        };
        if (keyId) {
          writes.push(
            makeIdempotencyWrite(authCtx, keyId, `CONFLICT_REVIEW_${checkId}`, checkId, result),
          );
        }
        return { action: 'COMMIT' as const, writes, result };
      });
      return assertTxResult(txRes);
    },

    async scheduleConsultation(authCtx, actorName, input) {
      const [practice, staffAccessUids, existingDocs] = await Promise.all([
        loadPracticeConfigAndHolidays(authCtx),
        buildStaffAccessList(authCtx),
        requireCollectionDocs(authCtx.rawToken, authCtx.firm.firmId, 'consultations'),
      ]);

      const availability = validateConsultationAvailability({
        assignedLawyerUid: input.assignedLawyerUid,
        scheduledAtIso: input.scheduledAtIso,
        durationMinutes: input.durationMinutes,
        workingDays: practice.workingDays,
        startHour: practice.startHour,
        endHour: practice.endHour,
        holidays: practice.holidays,
        existingConsultations: existingDocs
          .filter((d) => strField(d.data, 'firmId') === authCtx.firm.firmId)
          .map((d) => ({
            consultationId: d.id,
            assignedLawyerUid: strField(d.data, 'assignedLawyerUid') ?? '',
            scheduledAtIso: strField(d.data, 'scheduledAtIso') ?? '',
            durationMinutes:
              typeof d.data.durationMinutes === 'number' ? d.data.durationMinutes : 45,
            status: strField(d.data, 'status') ?? 'SCHEDULED',
          })),
      });
      if (!availability.available) {
        throw new AppHttpError(
          availability.code === 'SLOT_ALREADY_BOOKED' ? 409 : 400,
          availability.code ?? 'SLOT_UNAVAILABLE',
          availability.message ?? 'زمان انتخاب‌شده برای مشاوره در دسترس نیست.',
        );
      }

      const slotIds = computeConsultationSlotIds({
        assignedLawyerUid: input.assignedLawyerUid,
        scheduledAtIso: input.scheduledAtIso,
        durationMinutes: input.durationMinutes,
      });
      const tehran = parseIsoToTehranDateTime(input.scheduledAtIso);
      const consultationId = genId('con');

      const txRes = await restClient.runReadWriteTransaction(
        authCtx.rawToken,
        async (tx) => {
          const { keyId, replay } = await readIdempotencyReplay(
            tx,
            authCtx,
            'CONSULTATION_CREATE',
            input.idempotencyKey,
          );
          if (replay) return { action: 'ABORT' as const, value: replay };

          if (input.inquiryId) {
            const inq = await tx.readRawDocument([
              'firms',
              authCtx.firm.firmId,
              'inquiries',
              input.inquiryId,
            ]);
            if (inq.status !== 'FOUND') {
              throw new AppHttpError(404, 'INQUIRY_NOT_FOUND', 'تقاضای مرتبط یافت نشد.');
            }
            assertFirmOwnership(inq.data, authCtx);
          }
          if (input.clientId) {
            const cli = await tx.readRawDocument([
              'firms',
              authCtx.firm.firmId,
              'clients',
              input.clientId,
            ]);
            if (cli.status !== 'FOUND') {
              throw new AppHttpError(404, 'CLIENT_NOT_FOUND', 'موکل مرتبط یافت نشد.');
            }
            assertFirmOwnership(cli.data, authCtx);
          }
          if (input.linkedInvoiceId) {
            const inv = await tx.readRawDocument([
              'firms',
              authCtx.firm.firmId,
              'invoices',
              input.linkedInvoiceId,
            ]);
            if (inv.status !== 'FOUND') {
              throw new AppHttpError(404, 'INVOICE_NOT_FOUND', 'صورتحساب مرتبط یافت نشد.');
            }
            assertFirmOwnership(inv.data, authCtx);
          }

          // Check all 15-minute atomic lock docs inside the transaction.
          for (const slotId of slotIds) {
            const slotLookup = await tx.readRawDocument([
              'firms',
              authCtx.firm.firmId,
              'consultationSlots',
              slotId,
            ]);
            if (slotLookup.status === 'FOUND') {
              throw new AppHttpError(
                409,
                'SLOT_ALREADY_BOOKED',
                'این بازه زمانی هم‌اکنون توسط درخواست دیگری رزرو شده است.',
              );
            }
            if (slotLookup.status === 'UNAVAILABLE') {
              throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
            }
          }

          const consultationDoc: Record<string, unknown> = {
            consultationId,
            firmId: authCtx.firm.firmId,
            firmOwnerUid: authCtx.firm.ownerUid,
            clientName: input.clientName.trim(),
            consultationType: input.consultationType,
            consultationStage: input.consultationStage,
            scheduledAtIso: input.scheduledAtIso,
            durationMinutes: input.durationMinutes,
            assignedLawyerUid: input.assignedLawyerUid,
            assignedLawyerName: input.assignedLawyerName.trim(),
            status: 'SCHEDULED',
            feeAmount: input.feeAmount,
            currencyUnit: authCtx.firm.currencyUnit,
            paymentStatus: input.paymentStatus ?? 'UNPAID',
            postConsultationAction: 'NONE',
            staffAccessUids,
            createdByUid: authCtx.uid,
          };
          if (input.inquiryId) consultationDoc.inquiryId = input.inquiryId;
          if (input.clientId) consultationDoc.clientId = input.clientId;
          if (input.notes?.trim()) consultationDoc.notes = input.notes.trim();

          const writes: FirestoreWriteOperation[] = [
            makeCreateWrite(
              ['firms', authCtx.firm.firmId, 'consultations', consultationId],
              consultationDoc,
            ),
            ...slotIds.map((slotId) =>
              makeCreateWrite(['firms', authCtx.firm.firmId, 'consultationSlots', slotId], {
                slotId,
                firmId: authCtx.firm.firmId,
                firmOwnerUid: authCtx.firm.ownerUid,
                assignedLawyerUid: input.assignedLawyerUid,
                consultationId,
                dateGregorian: tehran?.dateGregorian ?? input.scheduledAtIso.slice(0, 10),
                status: 'BOOKED',
                createdByUid: authCtx.uid,
              }),
            ),
            makeHistoryWrite(
              authCtx,
              actorName,
              'CONSULTATION',
              consultationId,
              'CONSULTATION_SCHEDULED',
              `رزرو مشاوره برای «${input.clientName.trim()}» با ${input.assignedLawyerName.trim()}`,
              { toState: 'SCHEDULED', staffAccessUids },
            ),
            makeAuditWrite(
              authCtx,
              'CONSULTATION_SCHEDULED',
              'CONSULTATION',
              consultationId,
              `رزرو وقت مشاوره برای «${input.clientName.trim()}»`,
            ),
          ];

          if (input.inquiryId) {
            const inqLookup = await tx.readRawDocument([
              'firms',
              authCtx.firm.firmId,
              'inquiries',
              input.inquiryId,
            ]);
            if (inqLookup.status === 'FOUND') {
              writes.push(
                makePatchWrite(
                  ['firms', authCtx.firm.firmId, 'inquiries', input.inquiryId],
                  {
                    status: 'CONSULTATION_SCHEDULED',
                    assignedLawyerUid: input.assignedLawyerUid,
                    assignedLawyerName: input.assignedLawyerName.trim(),
                  },
                  inqLookup.updateTime,
                ),
              );
            }
          }

          if (input.assignedLawyerUid !== authCtx.uid) {
            writes.push(
              makeNotificationWrite(authCtx, {
                eventKey: `consultation_scheduled_${consultationId}`,
                recipientUid: input.assignedLawyerUid,
                category: 'MEETING_SCHEDULED',
                title: 'ثبت جلسه مشاوره جدید',
                body: `${input.clientName.trim()} — ${tehran?.jalaliYmd ?? input.scheduledAtIso}`,
                targetSection: 'intake',
              }).write,
            );
          }

          const result = {
            consultationId,
            status: 'SCHEDULED',
            slotCount: slotIds.length,
            slotIds,
            linkedInvoiceId: input.linkedInvoiceId ?? null,
          };
          if (keyId) {
            writes.push(
              makeIdempotencyWrite(authCtx, keyId, 'CONSULTATION_CREATE', consultationId, result),
            );
          }
          return { action: 'COMMIT' as const, writes, result };
        },
        { maxRetries: 1 },
      );

      return assertTxResult(
        txRes,
        'برای وکیل انتخاب‌شده در این بازه زمانی مشاوره هم‌زمان دیگری ثبت شد.',
      );
    },

    async rescheduleConsultation(authCtx, actorName, consultationId, input) {
      const [practice, existingDocs] = await Promise.all([
        loadPracticeConfigAndHolidays(authCtx),
        requireCollectionDocs(authCtx.rawToken, authCtx.firm.firmId, 'consultations'),
      ]);

      const txRes = await restClient.runReadWriteTransaction(
        authCtx.rawToken,
        async (tx) => {
          const { keyId, replay } = await readIdempotencyReplay(
            tx,
            authCtx,
            `CONSULTATION_RESCHEDULE_${consultationId}`,
            input.idempotencyKey,
          );
          if (replay) return { action: 'ABORT' as const, value: replay };

          const lookup = await tx.readRawDocument([
            'firms',
            authCtx.firm.firmId,
            'consultations',
            consultationId,
          ]);
          if (lookup.status === 'NOT_FOUND') {
            throw new AppHttpError(404, 'CONSULTATION_NOT_FOUND', 'جلسه مشاوره یافت نشد.');
          }
          if (lookup.status !== 'FOUND') {
            throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
          }
          assertFirmOwnership(lookup.data, authCtx);

          const oldLawyerUid = strField(lookup.data, 'assignedLawyerUid') ?? '';
          const oldIso = strField(lookup.data, 'scheduledAtIso') ?? '';
          const oldDuration =
            typeof lookup.data.durationMinutes === 'number' ? lookup.data.durationMinutes : 45;
          const nextLawyerUid = input.assignedLawyerUid ?? oldLawyerUid;
          const nextLawyerName =
            input.assignedLawyerName ?? strField(lookup.data, 'assignedLawyerName') ?? '';

          const availability = validateConsultationAvailability({
            assignedLawyerUid: nextLawyerUid,
            scheduledAtIso: input.scheduledAtIso,
            durationMinutes: input.durationMinutes,
            workingDays: practice.workingDays,
            startHour: practice.startHour,
            endHour: practice.endHour,
            holidays: practice.holidays,
            excludeConsultationId: consultationId,
            existingConsultations: existingDocs
              .filter((d) => strField(d.data, 'firmId') === authCtx.firm.firmId)
              .map((d) => ({
                consultationId: d.id,
                assignedLawyerUid: strField(d.data, 'assignedLawyerUid') ?? '',
                scheduledAtIso: strField(d.data, 'scheduledAtIso') ?? '',
                durationMinutes:
                  typeof d.data.durationMinutes === 'number' ? d.data.durationMinutes : 45,
                status: strField(d.data, 'status') ?? 'SCHEDULED',
              })),
          });
          if (!availability.available) {
            throw new AppHttpError(
              availability.code === 'SLOT_ALREADY_BOOKED' ? 409 : 400,
              availability.code ?? 'SLOT_UNAVAILABLE',
              availability.message ?? 'زمان جدید برای مشاوره در دسترس نیست.',
            );
          }

          const oldSlots = computeConsultationSlotIds({
            assignedLawyerUid: oldLawyerUid,
            scheduledAtIso: oldIso,
            durationMinutes: oldDuration,
          });
          const newSlots = computeConsultationSlotIds({
            assignedLawyerUid: nextLawyerUid,
            scheduledAtIso: input.scheduledAtIso,
            durationMinutes: input.durationMinutes,
          });
          const oldSlotSet = new Set(oldSlots);
          const newSlotSet = new Set(newSlots);
          const slotsToDelete = oldSlots.filter((s) => !newSlotSet.has(s));
          const slotsToCreate = newSlots.filter((s) => !oldSlotSet.has(s));

          for (const slotId of slotsToCreate) {
            const slotLookup = await tx.readRawDocument([
              'firms',
              authCtx.firm.firmId,
              'consultationSlots',
              slotId,
            ]);
            if (slotLookup.status === 'FOUND') {
              throw new AppHttpError(
                409,
                'SLOT_ALREADY_BOOKED',
                'بازه زمانی جدید قبلاً توسط جلسه دیگری رزرو شده است.',
              );
            }
          }

          const tehran = parseIsoToTehranDateTime(input.scheduledAtIso);
          const writes: FirestoreWriteOperation[] = [
            makePatchWrite(
              ['firms', authCtx.firm.firmId, 'consultations', consultationId],
              {
                scheduledAtIso: input.scheduledAtIso,
                durationMinutes: input.durationMinutes,
                assignedLawyerUid: nextLawyerUid,
                assignedLawyerName: nextLawyerName,
                status: 'SCHEDULED',
              },
              lookup.updateTime,
            ),
            ...slotsToDelete.map((slotId) => ({
              delete: restClient.buildDocName([
                'firms',
                authCtx.firm.firmId,
                'consultationSlots',
                slotId,
              ]),
            })),
            ...slotsToCreate.map((slotId) =>
              makeCreateWrite(['firms', authCtx.firm.firmId, 'consultationSlots', slotId], {
                slotId,
                firmId: authCtx.firm.firmId,
                firmOwnerUid: authCtx.firm.ownerUid,
                assignedLawyerUid: nextLawyerUid,
                consultationId,
                dateGregorian: tehran?.dateGregorian ?? input.scheduledAtIso.slice(0, 10),
                status: 'BOOKED',
                createdByUid: authCtx.uid,
              }),
            ),
            makeHistoryWrite(
              authCtx,
              actorName,
              'CONSULTATION',
              consultationId,
              'CONSULTATION_RESCHEDULED',
              `تغییر زمان مشاوره به ${input.scheduledAtIso}`,
              { fromState: oldIso, toState: input.scheduledAtIso, reason: input.reason },
            ),
            makeAuditWrite(
              authCtx,
              'CONSULTATION_RESCHEDULED',
              'CONSULTATION',
              consultationId,
              `تغییر زمان جلسه مشاوره ${consultationId}`,
            ),
          ];

          const result = {
            consultationId,
            scheduledAtIso: input.scheduledAtIso,
            durationMinutes: input.durationMinutes,
            releasedSlots: slotsToDelete.length,
            lockedSlots: slotsToCreate.length,
          };
          if (keyId) {
            writes.push(
              makeIdempotencyWrite(
                authCtx,
                keyId,
                `CONSULTATION_RESCHEDULE_${consultationId}`,
                consultationId,
                result,
              ),
            );
          }
          return { action: 'COMMIT' as const, writes, result };
        },
        { maxRetries: 1 },
      );

      return assertTxResult(txRes);
    },

    async updateConsultationStatus(authCtx, actorName, consultationId, input) {
      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const { keyId, replay } = await readIdempotencyReplay(
          tx,
          authCtx,
          `CONSULTATION_STATUS_${consultationId}`,
          input.idempotencyKey,
        );
        if (replay) return { action: 'ABORT' as const, value: replay };

        const lookup = await tx.readRawDocument([
          'firms',
          authCtx.firm.firmId,
          'consultations',
          consultationId,
        ]);
        if (lookup.status === 'NOT_FOUND') {
          throw new AppHttpError(404, 'CONSULTATION_NOT_FOUND', 'جلسه مشاوره یافت نشد.');
        }
        if (lookup.status !== 'FOUND') {
          throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
        }
        assertFirmOwnership(lookup.data, authCtx);

        const prevStatus = strField(lookup.data, 'status') ?? 'SCHEDULED';
        const patch: Record<string, unknown> = { status: input.status };
        if (input.paymentStatus) patch.paymentStatus = input.paymentStatus;
        if (input.notes?.trim()) patch.notes = input.notes.trim();

        const writes: FirestoreWriteOperation[] = [
          makePatchWrite(
            ['firms', authCtx.firm.firmId, 'consultations', consultationId],
            patch,
            lookup.updateTime,
          ),
          makeHistoryWrite(
            authCtx,
            actorName,
            'CONSULTATION',
            consultationId,
            'CONSULTATION_STATUS_UPDATED',
            `تغییر وضعیت مشاوره از ${prevStatus} به ${input.status}`,
            { fromState: prevStatus, toState: input.status },
          ),
          makeAuditWrite(
            authCtx,
            'CONSULTATION_UPDATED',
            'CONSULTATION',
            consultationId,
            `به‌روزرسانی وضعیت مشاوره ${consultationId} به ${input.status}`,
          ),
        ];

        // Release slot locks when cancelled or no-show
        if (input.status === 'CANCELLED' || input.status === 'NO_SHOW') {
          const oldSlots = computeConsultationSlotIds({
            assignedLawyerUid: strField(lookup.data, 'assignedLawyerUid') ?? '',
            scheduledAtIso: strField(lookup.data, 'scheduledAtIso') ?? '',
            durationMinutes:
              typeof lookup.data.durationMinutes === 'number' ? lookup.data.durationMinutes : 45,
          });
          for (const slotId of oldSlots) {
            writes.push({
              delete: restClient.buildDocName([
                'firms',
                authCtx.firm.firmId,
                'consultationSlots',
                slotId,
              ]),
            });
          }
        }

        const result = { consultationId, previousStatus: prevStatus, status: input.status };
        if (keyId) {
          writes.push(
            makeIdempotencyWrite(
              authCtx,
              keyId,
              `CONSULTATION_STATUS_${consultationId}`,
              consultationId,
              result,
            ),
          );
        }
        return { action: 'COMMIT' as const, writes, result };
      });
      return assertTxResult(txRes);
    },

    async convertConsultation(authCtx, actorName, consultationId, input) {
      const staffAccessUids = await buildStaffAccessList(authCtx);
      const fallbackClientId = genId('cli');

      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const { keyId, replay } = await readIdempotencyReplay(
          tx,
          authCtx,
          `CONSULTATION_CONVERT_${consultationId}`,
          input.idempotencyKey,
        );
        if (replay) return { action: 'ABORT' as const, value: replay };

        const consultLookup = await tx.readRawDocument([
          'firms',
          authCtx.firm.firmId,
          'consultations',
          consultationId,
        ]);
        if (consultLookup.status === 'NOT_FOUND') {
          throw new AppHttpError(404, 'CONSULTATION_NOT_FOUND', 'جلسه مشاوره یافت نشد.');
        }
        if (consultLookup.status !== 'FOUND') {
          throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
        }
        assertFirmOwnership(consultLookup.data, authCtx);

        if (
          strField(consultLookup.data, 'convertedClientId') &&
          strField(consultLookup.data, 'postConsultationAction') !== 'NONE'
        ) {
          throw new AppHttpError(
            409,
            'CONSULTATION_ALREADY_CONVERTED',
            'این جلسه مشاوره قبلاً به موکل تبدیل شده است.',
          );
        }

        const inquiryId = strField(consultLookup.data, 'inquiryId');
        const inqLookup = inquiryId
          ? await tx.readRawDocument(['firms', authCtx.firm.firmId, 'inquiries', inquiryId])
          : null;
        if (inqLookup && inqLookup.status === 'UNAVAILABLE') {
          throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
        }
        if (inqLookup && inqLookup.status === 'PERMISSION_DENIED') {
          throw new AppHttpError(403, 'PERMISSION_DENIED', 'دسترسی به تقاضای مرتبط مجاز نیست.');
        }
        if (inquiryId && (!inqLookup || inqLookup.status !== 'FOUND')) {
          throw new AppHttpError(404, 'INQUIRY_NOT_FOUND', 'تقاضای مرتبط با این مشاوره یافت نشد.');
        }
        const inqData = inqLookup && inqLookup.status === 'FOUND' ? inqLookup.data : undefined;
        if (inqData) assertFirmOwnership(inqData, authCtx);

        const existingClientId = strField(consultLookup.data, 'clientId');
        const cliLookup = existingClientId
          ? await tx.readRawDocument(['firms', authCtx.firm.firmId, 'clients', existingClientId])
          : null;
        if (cliLookup && cliLookup.status === 'UNAVAILABLE') {
          throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
        }
        if (cliLookup && cliLookup.status === 'PERMISSION_DENIED') {
          throw new AppHttpError(403, 'PERMISSION_DENIED', 'دسترسی به رکورد موکل مرتبط مجاز نیست.');
        }
        if (existingClientId && (!cliLookup || cliLookup.status !== 'FOUND')) {
          throw new AppHttpError(404, 'CLIENT_NOT_FOUND', 'رکورد موکل مرتبط یافت نشد.');
        }
        const cliData = cliLookup && cliLookup.status === 'FOUND' ? cliLookup.data : undefined;
        if (cliData) assertFirmOwnership(cliData, authCtx);

        const linkedInqCheckId = inqData ? strField(inqData, 'conflictCheckId') : undefined;
        const linkedClientCheckId = cliData ? strField(cliData, 'conflictCheckId') : undefined;
        const requestedCheckId = input.conflictCheckId?.trim();

        if (linkedInqCheckId && requestedCheckId && linkedInqCheckId !== requestedCheckId) {
          throw new AppHttpError(
            409,
            'CONFLICT_CHECK_ENTITY_MISMATCH',
            'شناسه گزارش تعارض منافع ارسالی با گزارش متصل به تقاضای این مشاوره مطابقت ندارد.',
          );
        }
        if (linkedClientCheckId && requestedCheckId && linkedClientCheckId !== requestedCheckId) {
          throw new AppHttpError(
            409,
            'CONFLICT_CHECK_ENTITY_MISMATCH',
            'شناسه گزارش تعارض منافع ارسالی با گزارش متصل به موکل این مشاوره مطابقت ندارد.',
          );
        }
        if (linkedInqCheckId && linkedClientCheckId && linkedInqCheckId !== linkedClientCheckId) {
          throw new AppHttpError(
            409,
            'CONFLICT_CHECK_ENTITY_MISMATCH',
            'گزارش‌های تعارض منافع متصل به تقاضا و موکل این مشاوره با هم ناسازگارند.',
          );
        }

        const effectiveCheckId = requestedCheckId ?? linkedInqCheckId ?? linkedClientCheckId;
        const clientName = strField(consultLookup.data, 'clientName') ?? '';
        const expectedIdentity = {
          fullName: clientName,
          nationalId:
            (inqData ? strField(inqData, 'applicantNationalId') : undefined) ??
            (cliData ? strField(cliData, 'nationalId') : undefined),
          mobile:
            (inqData ? strField(inqData, 'applicantMobile') : undefined) ??
            (cliData ? strField(cliData, 'mobile') : undefined),
          email:
            (inqData ? strField(inqData, 'applicantEmail') : undefined) ??
            (cliData ? strField(cliData, 'email') : undefined),
        };

        // Fail closed: require actual CLEARED conflictCheck doc bound to this consultation/inquiry/client.
        const verifiedCheck = await verifyConflictCheckDoc(tx, authCtx, effectiveCheckId, {
          expectedClientId: existingClientId,
          expectedInquiryId: inquiryId,
          expectedConsultationId: consultationId,
          expectedIdentity,
        });

        const targetClientId = existingClientId ?? fallbackClientId;
        const targetStage =
          input.action === 'MATTER_PREP_READY' ? 'ACTIVE_CLIENT' : 'ENGAGEMENT_PENDING';

        const writes: FirestoreWriteOperation[] = [];
        if (!existingClientId) {
          const newClient: Record<string, unknown> = {
            clientId: targetClientId,
            firmId: authCtx.firm.firmId,
            firmOwnerUid: authCtx.firm.ownerUid,
            fullName: clientName || 'موکل',
            clientType: 'NATURAL_PERSON',
            category: 'موکل تبدیل‌شده از مشاوره',
            lifecycleStage: targetStage,
            assignedLawyerUid: strField(consultLookup.data, 'assignedLawyerUid'),
            assignedLawyerName: strField(consultLookup.data, 'assignedLawyerName'),
            conflictCheckId: verifiedCheck.checkId,
            conflictCheckStatus: 'CLEARED',
            onboardingIdentityVerified: Boolean(inqData && strField(inqData, 'applicantNationalId')),
            onboardingConflictCleared: true,
            onboardingContactConfirmed: Boolean(inqData && strField(inqData, 'applicantMobile')),
            onboardingEngagementSigned: input.action === 'MATTER_PREP_READY',
            staffAccessUids,
            createdByUid: authCtx.uid,
          };
          if (inqData) {
            if (strField(inqData, 'applicantMobile')) newClient.mobile = strField(inqData, 'applicantMobile');
            if (strField(inqData, 'applicantEmail')) newClient.email = strField(inqData, 'applicantEmail');
            if (strField(inqData, 'applicantNationalId')) newClient.nationalId = strField(inqData, 'applicantNationalId');
            if (strField(inqData, 'relatedOrgName')) newClient.organizationName = strField(inqData, 'relatedOrgName');
          }
          writes.push(
            makeCreateWrite(['firms', authCtx.firm.firmId, 'clients', targetClientId], newClient),
          );
        } else if (cliLookup && cliLookup.status === 'FOUND') {
          writes.push(
            makePatchWrite(
              ['firms', authCtx.firm.firmId, 'clients', existingClientId],
              {
                lifecycleStage: targetStage,
                conflictCheckId: verifiedCheck.checkId,
                conflictCheckStatus: 'CLEARED',
                onboardingConflictCleared: true,
                onboardingEngagementSigned: input.action === 'MATTER_PREP_READY',
              },
              cliLookup.updateTime,
            ),
          );
        }

        writes.push(
          makePatchWrite(
            ['firms', authCtx.firm.firmId, 'consultations', consultationId],
            {
              status: 'COMPLETED',
              postConsultationAction: input.action,
              convertedClientId: targetClientId,
            },
            consultLookup.updateTime,
          ),
        );
        if (inquiryId && inqLookup?.status === 'FOUND') {
          writes.push(
            makePatchWrite(
              ['firms', authCtx.firm.firmId, 'inquiries', inquiryId],
              { status: 'CONVERTED', convertedClientId: targetClientId },
              inqLookup.updateTime,
            ),
          );
        }
        writes.push(
          makeHistoryWrite(
            authCtx,
            actorName,
            'CONSULTATION',
            consultationId,
            'CONSULTATION_CONVERTED',
            `تبدیل مشاوره «${clientName || 'موکل'}» به موکل ${targetClientId} (${targetStage})`,
            { toState: targetStage, staffAccessUids },
          ),
          makeAuditWrite(
            authCtx,
            'CONSULTATION_CONVERTED',
            'CONSULTATION',
            consultationId,
            `تبدیل مشاوره «${clientName || 'موکل'}» به موکل رسمی`,
          ),
        );

        const result = {
          consultationId,
          clientId: targetClientId,
          lifecycleStage: targetStage,
          conflictCheckId: verifiedCheck.checkId,
          conflictCheckStatus: 'CLEARED',
        };
        if (keyId) {
          writes.push(
            makeIdempotencyWrite(
              authCtx,
              keyId,
              `CONSULTATION_CONVERT_${consultationId}`,
              targetClientId,
              result,
            ),
          );
        }
        return { action: 'COMMIT' as const, writes, result };
      });
      return assertTxResult(txRes);
    },

    async createMatter(authCtx, actorName, input) {
      const staffAccessUids = await buildStaffAccessList(authCtx);
      const jalaliYear = getTodayJalali().slice(0, 4);
      const counterId = `matters_${jalaliYear}`;
      const matterId = genId('mat');
      const eventId = genId('evt');
      const partyId = genId('mpy');

      const txRes = await restClient.runReadWriteTransaction(
        authCtx.rawToken,
        async (tx) => {
          const { keyId, replay } = await readIdempotencyReplay(
            tx,
            authCtx,
            'MATTER_CREATE',
            input.idempotencyKey,
          );
          if (replay) return { action: 'ABORT' as const, value: replay };

          const isClientlessTemporary = Boolean(input.isTemporary && !input.primaryClientId);
          let verifiedMatterCheckId: string | undefined;
          let internalMatterReason: string | undefined;

          if (isClientlessTemporary) {
            if (!hasPermission(authCtx.membership.roles, 'matter.temporary.create')) {
              throw new AppHttpError(
                403,
                'FORBIDDEN_TEMPORARY_MATTER',
                'شما مجوز ایجاد پرونده موقت داخلی بدون موکل را ندارید.',
              );
            }
            const cleanReason = input.internalMatterReason?.trim() ?? '';
            if (cleanReason.length < 5) {
              throw new AppHttpError(
                400,
                'VALIDATION_FAILED',
                'برای ثبت پرونده موقت/داخلی بدون موکل، ذکر دلیل صریح داخلی (حداقل ۵ کاراکتر) الزامی است.',
              );
            }
            internalMatterReason = cleanReason;
          } else {
            if (!input.primaryClientId) {
              throw new AppHttpError(
                400,
                'CLIENT_REQUIRED_FOR_MATTER',
                'برای ایجاد پرونده اصلی، مشخص کردن موکل (primaryClientId) و بررسی عدم تعارض تاییدشده الزامی است.',
              );
            }
            const clientLookup = await tx.readRawDocument([
              'firms',
              authCtx.firm.firmId,
              'clients',
              input.primaryClientId,
            ]);
            if (clientLookup.status === 'NOT_FOUND') {
              throw new AppHttpError(404, 'CLIENT_NOT_FOUND', 'موکل اصلی پرونده یافت نشد.');
            }
            if (clientLookup.status === 'PERMISSION_DENIED') {
              throw new AppHttpError(403, 'PERMISSION_DENIED', 'دسترسی به رکورد موکل اصلی مجاز نیست.');
            }
            if (clientLookup.status !== 'FOUND') {
              throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
            }
            assertFirmOwnership(clientLookup.data, authCtx);

            const storedCheckId = strField(clientLookup.data, 'conflictCheckId');
            const requestedCheckId = input.conflictCheckId?.trim();
            if (storedCheckId && requestedCheckId && storedCheckId !== requestedCheckId) {
              throw new AppHttpError(
                409,
                'CONFLICT_CHECK_ENTITY_MISMATCH',
                'شناسه گزارش تعارض منافع ارسالی با آخرین گزارش متصل به این موکل مغایرت دارد.',
              );
            }
            const checkIdToVerify = requestedCheckId ?? storedCheckId;
            // Fail closed: both normal matters AND temporary matters with a primaryClientId
            // MUST pass full conflict-check document verification.
            const verified = await verifyConflictCheckDoc(tx, authCtx, checkIdToVerify, {
              expectedClientId: input.primaryClientId,
              expectedIdentity: extractClientIdentity(clientLookup.data),
            });
            verifiedMatterCheckId = verified.checkId;
          }

          // Atomic firm-scoped sequential reference counter
          const counterLookup = await tx.readRawDocument([
            'firms',
            authCtx.firm.firmId,
            'counters',
            counterId,
          ]);
          const prevSeq =
            counterLookup.status === 'FOUND' && typeof counterLookup.data.seq === 'number'
              ? Math.trunc(counterLookup.data.seq)
              : 0;
          const nextSeq = prevSeq + 1;
          const internalRef = formatMatterInternalRef(jalaliYear, nextSeq, input.isTemporary);

          const counterWrite: FirestoreWriteOperation =
            counterLookup.status === 'FOUND'
              ? makePatchWrite(
                  ['firms', authCtx.firm.firmId, 'counters', counterId],
                  { seq: nextSeq },
                  counterLookup.updateTime,
                )
              : makeCreateWrite(
                  ['firms', authCtx.firm.firmId, 'counters', counterId],
                  {
                    counterId,
                    firmId: authCtx.firm.firmId,
                    firmOwnerUid: authCtx.firm.ownerUid,
                    seq: nextSeq,
                    prefix: input.isTemporary ? 'TMP' : 'MAT',
                  },
                  { includeUpdatedAt: true },
                );

          const assignedUids =
            input.assignedLawyerUids && input.assignedLawyerUids.length > 0
              ? input.assignedLawyerUids
              : [input.leadLawyerUid];
          const assignedNames =
            input.assignedLawyerNames && input.assignedLawyerNames.length === assignedUids.length
              ? input.assignedLawyerNames
              : [input.leadLawyerName];

          const effectivePortalVisible = isClientlessTemporary
            ? false
            : Boolean(input.clientPortalVisible && input.linkedClientPortalUid);

          const matterDoc: Record<string, unknown> = {
            matterId,
            firmId: authCtx.firm.firmId,
            firmOwnerUid: authCtx.firm.ownerUid,
            internalRef,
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
            createdByUid: authCtx.uid,
          };
          if (input.jurisdiction?.trim()) matterDoc.jurisdiction = input.jurisdiction.trim();
          if (input.departmentName?.trim()) matterDoc.departmentName = input.departmentName.trim();
          if (input.description?.trim()) matterDoc.description = input.description.trim();
          if (input.primaryClientId) matterDoc.primaryClientId = input.primaryClientId;
          if (verifiedMatterCheckId) matterDoc.conflictCheckId = verifiedMatterCheckId;
          if (internalMatterReason) matterDoc.internalMatterReason = internalMatterReason;
          if (!isClientlessTemporary && input.linkedClientPortalUid) {
            matterDoc.linkedClientPortalUid = input.linkedClientPortalUid;
          }

          const eventDoc: Record<string, unknown> = {
            eventId,
            matterId,
            firmId: authCtx.firm.firmId,
            firmOwnerUid: authCtx.firm.ownerUid,
            eventType: 'MATTER_CREATED',
            title: input.isTemporary ? 'تشکیل پرونده موقت داخلی' : 'تشکیل پرونده حقوقی',
            description: isClientlessTemporary
              ? `پرونده موقت داخلی با کد ${internalRef} ایجاد شد. دلیل: ${internalMatterReason}`
              : `پرونده با کد یکتای ${internalRef} در وضعیت ${input.initialStatus} ایجاد شد.`,
            toStatus: input.initialStatus,
            occurredDateJalali: getTodayJalali(),
            clientVisible: effectivePortalVisible,
            actorUid: authCtx.uid,
            actorName: actorName.trim() || 'کاربر موسسه',
            staffAccessUids,
            createdByUid: authCtx.uid,
          };
          if (!isClientlessTemporary && input.linkedClientPortalUid) {
            eventDoc.linkedClientPortalUid = input.linkedClientPortalUid;
          }

          const writes: FirestoreWriteOperation[] = [
            counterWrite,
            makeCreateWrite(['firms', authCtx.firm.firmId, 'matters', matterId], matterDoc),
            makeCreateWrite(
              ['firms', authCtx.firm.firmId, 'matters', matterId, 'events', eventId],
              eventDoc,
              { includeUpdatedAt: false },
            ),
            makeCreateWrite(
              ['firms', authCtx.firm.firmId, 'matters', matterId, 'parties', partyId],
              {
                partyId,
                matterId,
                firmId: authCtx.firm.firmId,
                firmOwnerUid: authCtx.firm.ownerUid,
                fullName: input.primaryClientName.trim(),
                partyRole: 'CLIENT_PLAINTIFF',
                ...(input.primaryClientId ? { clientId: input.primaryClientId } : {}),
                staffAccessUids,
                createdByUid: authCtx.uid,
              },
              { includeUpdatedAt: false },
            ),
            makeHistoryWrite(
              authCtx,
              actorName,
              'MATTER',
              matterId,
              isClientlessTemporary ? 'TEMPORARY_INTERNAL_MATTER_CREATED' : 'MATTER_CREATED',
              isClientlessTemporary
                ? `ایجاد پرونده موقت داخلی «${input.title.trim()}» (${internalRef}) — دلیل: ${internalMatterReason}`
                : `ایجاد پرونده «${input.title.trim()}» با شماره ${internalRef}`,
              { toState: input.initialStatus, reason: internalMatterReason, staffAccessUids },
            ),
            makeAuditWrite(
              authCtx,
              isClientlessTemporary ? 'TEMPORARY_INTERNAL_MATTER_CREATED' : 'MATTER_CREATED',
              'MATTER',
              matterId,
              isClientlessTemporary
                ? `ایجاد پرونده موقت داخلی «${input.title.trim()}» (${internalRef}) — دلیل: ${internalMatterReason}`
                : `ایجاد پرونده «${input.title.trim()}» (${internalRef})`,
            ),
          ];

          if (input.leadLawyerUid !== authCtx.uid) {
            writes.push(
              makeNotificationWrite(authCtx, {
                eventKey: `matter_assigned_${matterId}_${input.leadLawyerUid}`,
                recipientUid: input.leadLawyerUid,
                category: 'MATTER_UPDATE',
                title: `انتساب پرونده جدید (${internalRef})`,
                body: `${input.title.trim()} — موکل: ${input.primaryClientName.trim()}`,
                targetSection: 'matters',
                matterId,
              }).write,
            );
          }

          const result = {
            matterId,
            internalRef,
            sequence: nextSeq,
            status: input.initialStatus,
            isTemporary: input.isTemporary,
            conflictCheckId: verifiedMatterCheckId ?? null,
            clientPortalVisible: effectivePortalVisible,
          };
          if (keyId) {
            writes.push(makeIdempotencyWrite(authCtx, keyId, 'MATTER_CREATE', matterId, result));
          }
          return { action: 'COMMIT' as const, writes, result };
        },
        { maxRetries: 6 },
      );

      return assertTxResult(txRes);
    },

    async transitionMatter(authCtx, actorName, matterId, input) {
      const eventId = genId('evt');
      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const { keyId, replay } = await readIdempotencyReplay(
          tx,
          authCtx,
          `MATTER_TRANSITION_${matterId}`,
          input.idempotencyKey,
        );
        if (replay) return { action: 'ABORT' as const, value: replay };

        const lookup = await tx.readRawDocument([
          'firms',
          authCtx.firm.firmId,
          'matters',
          matterId,
        ]);
        if (lookup.status === 'NOT_FOUND') {
          throw new AppHttpError(404, 'MATTER_NOT_FOUND', 'پرونده یافت نشد.');
        }
        if (lookup.status !== 'FOUND') {
          throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
        }
        assertFirmOwnership(lookup.data, authCtx);

        const currentStatus = (strField(lookup.data, 'status') ?? 'DRAFT') as Parameters<
          typeof validateMatterTransition
        >[0]['currentStatus'];
        const check = validateMatterTransition({
          currentStatus,
          nextStatus: input.nextStatus,
          reason: input.reason,
          actorRoles: authCtx.membership.roles,
        });
        if (!check.valid) {
          throw new AppHttpError(
            400,
            'INVALID_MATTER_TRANSITION',
            check.error ?? 'انتقال وضعیت پرونده مجاز نیست.',
          );
        }

        const internalRef = strField(lookup.data, 'internalRef') ?? matterId;
        const linkedPortalUid = strField(lookup.data, 'linkedClientPortalUid');
        const portalVisible = Boolean(lookup.data.clientPortalVisible && input.clientVisible && linkedPortalUid);
        const staffAccessUids = Array.isArray(lookup.data.staffAccessUids)
          ? (lookup.data.staffAccessUids.filter((u) => typeof u === 'string') as string[])
          : [authCtx.firm.ownerUid, authCtx.uid];

        const eventDoc: Record<string, unknown> = {
          eventId,
          matterId,
          firmId: authCtx.firm.firmId,
          firmOwnerUid: authCtx.firm.ownerUid,
          eventType: 'STATUS_CHANGE',
          title: `تغییر وضعیت به ${input.nextStatus}`,
          description: input.reason.trim()
            ? `تغییر از ${currentStatus} به ${input.nextStatus}. دلیل: ${input.reason.trim()}`
            : `تغییر وضعیت پرونده از ${currentStatus} به ${input.nextStatus}`,
          fromStatus: currentStatus,
          toStatus: input.nextStatus,
          occurredDateJalali: getTodayJalali(),
          clientVisible: portalVisible,
          actorUid: authCtx.uid,
          actorName: actorName.trim() || 'کاربر موسسه',
          staffAccessUids,
          createdByUid: authCtx.uid,
        };
        if (input.reason.trim()) eventDoc.reason = input.reason.trim();
        if (linkedPortalUid) eventDoc.linkedClientPortalUid = linkedPortalUid;

        const writes: FirestoreWriteOperation[] = [
          makePatchWrite(
            ['firms', authCtx.firm.firmId, 'matters', matterId],
            {
              status: input.nextStatus,
              ...(input.reason.trim() ? { lastTransitionReason: input.reason.trim() } : {}),
            },
            lookup.updateTime,
          ),
          makeCreateWrite(
            ['firms', authCtx.firm.firmId, 'matters', matterId, 'events', eventId],
            eventDoc,
            { includeUpdatedAt: false },
          ),
          makeHistoryWrite(
            authCtx,
            actorName,
            'MATTER',
            matterId,
            'MATTER_STATUS_TRANSITIONED',
            `تغییر وضعیت پرونده ${internalRef} از ${currentStatus} به ${input.nextStatus}`,
            { fromState: currentStatus, toState: input.nextStatus, reason: input.reason },
          ),
          makeAuditWrite(
            authCtx,
            'MATTER_STATUS_TRANSITIONED',
            'MATTER',
            matterId,
            `تغییر وضعیت پرونده ${internalRef} از ${currentStatus} به ${input.nextStatus}`,
          ),
        ];

        const leadUid = strField(lookup.data, 'leadLawyerUid');
        if (leadUid && leadUid !== authCtx.uid) {
          writes.push(
            makeNotificationWrite(authCtx, {
              eventKey: `matter_status_${matterId}_${currentStatus}_${input.nextStatus}`,
              recipientUid: leadUid,
              category: 'MATTER_UPDATE',
              title: `تغییر وضعیت پرونده ${internalRef}`,
              body: `وضعیت جدید: ${input.nextStatus}`,
              targetSection: 'matters',
              matterId,
            }).write,
          );
        }

        const result = {
          matterId,
          fromStatus: currentStatus,
          toStatus: input.nextStatus,
          eventId,
          clientVisible: portalVisible,
        };
        if (keyId) {
          writes.push(
            makeIdempotencyWrite(
              authCtx,
              keyId,
              `MATTER_TRANSITION_${matterId}`,
              matterId,
              result,
            ),
          );
        }
        return { action: 'COMMIT' as const, writes, result };
      });
      return assertTxResult(txRes);
    },

    async createDeadline(authCtx, actorName, input) {
      const [practice, staffAccessUids] = await Promise.all([
        loadPracticeConfigAndHolidays(authCtx),
        buildStaffAccessList(authCtx),
      ]);

      const calc = calculateStatutoryDeadlinePreview({
        baseDateGregorian: input.baseDateGregorian,
        statutoryDays: input.statutoryDays,
        holidays: practice.holidays,
        workingDays: practice.workingDays,
      });
      const deadlineId = genId('dln');

      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const { keyId, replay } = await readIdempotencyReplay(
          tx,
          authCtx,
          'DEADLINE_CREATE',
          input.idempotencyKey,
        );
        if (replay) return { action: 'ABORT' as const, value: replay };

        const matterLookup = await tx.readRawDocument([
          'firms',
          authCtx.firm.firmId,
          'matters',
          input.matterId,
        ]);
        if (matterLookup.status === 'NOT_FOUND') {
          throw new AppHttpError(404, 'MATTER_NOT_FOUND', 'پرونده مرتبط یافت نشد.');
        }
        if (matterLookup.status !== 'FOUND') {
          throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
        }
        assertFirmOwnership(matterLookup.data, authCtx);

        const internalRef = strField(matterLookup.data, 'internalRef') ?? input.matterId;
        const matterTitle = strField(matterLookup.data, 'title') ?? input.title;
        const linkedPortalUid = strField(matterLookup.data, 'linkedClientPortalUid');
        const portalVisible = Boolean(
          input.clientVisible && matterLookup.data.clientPortalVisible && linkedPortalUid,
        );

        // INVARIANT: Deadlines always start unverified until authorized human verification.
        const deadlineDoc: Record<string, unknown> = {
          deadlineId,
          firmId: authCtx.firm.firmId,
          firmOwnerUid: authCtx.firm.ownerUid,
          matterId: input.matterId,
          matterInternalRef: internalRef,
          matterTitle,
          sourceType: input.sourceType,
          title: input.title.trim(),
          baseDateGregorian: calc.baseDateGregorian,
          baseDateJalali: calc.baseDateJalali,
          statutoryDays: input.statutoryDays,
          ruleDescription: input.ruleDescription.trim(),
          holidayAdjusted: calc.holidayAdjusted,
          adjustedHolidaysNote: calc.adjustedHolidaysNote.slice(0, 300),
          dueDateGregorian: calc.dueDateGregorian,
          dueDateJalali: calc.dueDateJalali,
          isVerified: false,
          status: 'OPEN',
          clientVisible: portalVisible,
          staffAccessUids,
          createdByUid: authCtx.uid,
        };
        if (input.notes?.trim()) deadlineDoc.notes = input.notes.trim();
        if (linkedPortalUid) deadlineDoc.linkedClientPortalUid = linkedPortalUid;

        const writes: FirestoreWriteOperation[] = [
          makeCreateWrite(['firms', authCtx.firm.firmId, 'deadlines', deadlineId], deadlineDoc),
          makeHistoryWrite(
            authCtx,
            actorName,
            'DEADLINE',
            deadlineId,
            'DEADLINE_CREATED_UNVERIFIED',
            `ثبت مهلت «${input.title.trim()}» (سررسید ${calc.dueDateJalali}) — در انتظار تایید نهایی وکیل`,
            { toState: resolveDeadlineVerificationStatus({ sourceType: input.sourceType, isVerified: false }) },
          ),
          makeAuditWrite(
            authCtx,
            'LEGAL_DEADLINE_CREATED',
            'LEGAL_DEADLINE',
            deadlineId,
            `ثبت مهلت قانونی «${input.title.trim()}» (${internalRef}) — نیازمند تایید انسانی`,
          ),
        ];

        let reminderTaskId: string | null = null;
        if (input.reminderDaysBefore && input.reminderDaysBefore > 0) {
          reminderTaskId = `tsk_rmd_${deadlineId}`;
          const reminderGregorian = addGregorianDays(
            calc.dueDateGregorian,
            -input.reminderDaysBefore,
          );
          const reminderJalali = getJalaliPartsFromGregorian(reminderGregorian).jalaliYmd;
          const leadUid = strField(matterLookup.data, 'leadLawyerUid') ?? authCtx.uid;
          const leadName = strField(matterLookup.data, 'leadLawyerName') ?? actorName;
          writes.push(
            makeCreateWrite(['firms', authCtx.firm.firmId, 'tasks', reminderTaskId], {
              taskId: reminderTaskId,
              firmId: authCtx.firm.firmId,
              firmOwnerUid: authCtx.firm.ownerUid,
              matterId: input.matterId,
              matterInternalRef: internalRef,
              matterTitle,
              title: `یادآور مهلت: ${input.title.trim()}`.slice(0, 180),
              description: `یادآور ${input.reminderDaysBefore} روز پیش از سررسید ${calc.dueDateJalali} (مهلت تا تایید وکیل قطعی نیست).`,
              priority: 'HIGH',
              status: 'TODO',
              recurrence: 'NONE',
              dueDateGregorian: reminderGregorian,
              dueDateJalali: reminderJalali,
              assigneeUid: leadUid,
              assigneeName: leadName,
              overdueEscalated: false,
              staffAccessUids,
              createdByUid: authCtx.uid,
            }),
          );
        }

        const result = {
          deadlineId,
          dueDateGregorian: calc.dueDateGregorian,
          dueDateJalali: calc.dueDateJalali,
          holidayAdjusted: calc.holidayAdjusted,
          adjustedHolidaysNote: calc.adjustedHolidaysNote,
          holidaysEvaluatedCount: practice.holidays.length,
          workingDays: practice.workingDays,
          isVerified: false,
          verificationStatus: resolveDeadlineVerificationStatus({
            sourceType: input.sourceType,
            isVerified: false,
          }),
          reminderTaskId,
          verificationNotice: calc.verificationNoticeFa,
        };
        if (keyId) {
          writes.push(makeIdempotencyWrite(authCtx, keyId, 'DEADLINE_CREATE', deadlineId, result));
        }
        return { action: 'COMMIT' as const, writes, result };
      });
      return assertTxResult(txRes);
    },

    async verifyDeadline(authCtx, actorName, deadlineId, input) {
      if (!hasPermission(authCtx.membership.roles, 'deadlines.verify')) {
        throw new AppHttpError(
          403,
          'FORBIDDEN_DEADLINE_VERIFY',
          'تنها مالک موسسه، وکیل ارشد یا وکیل پایه یک مجاز به تایید نهایی مهلت‌های قانونی هستند.',
        );
      }

      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const { keyId, replay } = await readIdempotencyReplay(
          tx,
          authCtx,
          `DEADLINE_VERIFY_${deadlineId}`,
          input.idempotencyKey,
        );
        if (replay) return { action: 'ABORT' as const, value: replay };

        const lookup = await tx.readRawDocument([
          'firms',
          authCtx.firm.firmId,
          'deadlines',
          deadlineId,
        ]);
        if (lookup.status === 'NOT_FOUND') {
          throw new AppHttpError(404, 'DEADLINE_NOT_FOUND', 'مهلت قانونی یافت نشد.');
        }
        if (lookup.status !== 'FOUND') {
          throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
        }
        assertFirmOwnership(lookup.data, authCtx);

        if (lookup.data.isVerified === true) {
          return {
            action: 'ABORT' as const,
            value: {
              deadlineId,
              isVerified: true,
              verificationStatus: 'HUMAN_VERIFIED',
              alreadyVerified: true,
            },
          };
        }

        const result = {
          deadlineId,
          isVerified: true,
          verificationStatus: 'HUMAN_VERIFIED',
          verifiedByUid: authCtx.uid,
          verifiedByName: actorName.trim() || 'وکیل مسئول',
        };
        const writes: FirestoreWriteOperation[] = [
          makePatchWrite(
            ['firms', authCtx.firm.firmId, 'deadlines', deadlineId],
            {
              isVerified: true,
              verifiedByUid: authCtx.uid,
              verifiedByName: actorName.trim() || 'وکیل مسئول',
            },
            lookup.updateTime,
            ['verifiedAt'],
          ),
          makeHistoryWrite(
            authCtx,
            actorName,
            'DEADLINE',
            deadlineId,
            'DEADLINE_HUMAN_VERIFIED',
            `تایید نهایی مهلت «${strField(lookup.data, 'title') ?? deadlineId}» توسط ${actorName.trim()}`,
            { fromState: 'UNVERIFIED', toState: 'HUMAN_VERIFIED', reason: input.verificationNote },
          ),
          makeAuditWrite(
            authCtx,
            'LEGAL_DEADLINE_VERIFIED',
            'LEGAL_DEADLINE',
            deadlineId,
            `تایید انسانی مهلت «${strField(lookup.data, 'title') ?? deadlineId}»`,
          ),
        ];
        if (keyId) {
          writes.push(
            makeIdempotencyWrite(authCtx, keyId, `DEADLINE_VERIFY_${deadlineId}`, deadlineId, result),
          );
        }
        return { action: 'COMMIT' as const, writes, result };
      });
      return assertTxResult(txRes);
    },

    async createTask(authCtx, actorName, input) {
      const staffAccessUids = await buildStaffAccessList(authCtx);
      const taskId = genId('tsk');
      const dueJalali = getJalaliPartsFromGregorian(input.dueDateGregorian).jalaliYmd;

      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const { keyId, replay } = await readIdempotencyReplay(
          tx,
          authCtx,
          'TASK_CREATE',
          input.idempotencyKey,
        );
        if (replay) return { action: 'ABORT' as const, value: replay };

        let matterRef: string | undefined;
        let matterTitle: string | undefined;
        if (input.matterId) {
          const m = await tx.readRawDocument([
            'firms',
            authCtx.firm.firmId,
            'matters',
            input.matterId,
          ]);
          if (m.status !== 'FOUND') {
            throw new AppHttpError(404, 'MATTER_NOT_FOUND', 'پرونده مرتبط یافت نشد.');
          }
          assertFirmOwnership(m.data, authCtx);
          matterRef = strField(m.data, 'internalRef');
          matterTitle = strField(m.data, 'title');
        }

        const taskDoc: Record<string, unknown> = {
          taskId,
          firmId: authCtx.firm.firmId,
          firmOwnerUid: authCtx.firm.ownerUid,
          title: input.title.trim(),
          priority: input.priority,
          status: 'TODO',
          recurrence: input.recurrence,
          dueDateGregorian: input.dueDateGregorian,
          dueDateJalali: dueJalali,
          assigneeUid: input.assigneeUid,
          assigneeName: input.assigneeName.trim(),
          overdueEscalated: false,
          staffAccessUids,
          createdByUid: authCtx.uid,
        };
        if (input.matterId) taskDoc.matterId = input.matterId;
        if (matterRef) taskDoc.matterInternalRef = matterRef;
        if (matterTitle) taskDoc.matterTitle = matterTitle;
        if (input.description?.trim()) taskDoc.description = input.description.trim();
        if (input.dueTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(input.dueTime)) {
          taskDoc.dueTime = input.dueTime;
        }

        const writes: FirestoreWriteOperation[] = [
          makeCreateWrite(['firms', authCtx.firm.firmId, 'tasks', taskId], taskDoc),
          makeHistoryWrite(
            authCtx,
            actorName,
            'TASK',
            taskId,
            'TASK_CREATED',
            `ایجاد وظیفه «${input.title.trim()}» برای ${input.assigneeName.trim()}`,
            { toState: 'TODO', staffAccessUids },
          ),
          makeAuditWrite(
            authCtx,
            'TASK_CREATED',
            'TASK',
            taskId,
            `ایجاد وظیفه «${input.title.trim()}»`,
          ),
        ];

        if (input.assigneeUid !== authCtx.uid) {
          writes.push(
            makeNotificationWrite(authCtx, {
              eventKey: `task_assigned_${taskId}`,
              recipientUid: input.assigneeUid,
              category: 'DEADLINE_ALERT',
              title: 'وظیفه جدید برای شما ثبت شد',
              body: `${input.title.trim()} — سررسید: ${dueJalali}`,
              targetSection: 'tasks',
              matterId: input.matterId,
            }).write,
          );
        }

        const result = { taskId, status: 'TODO', dueDateJalali: dueJalali };
        if (keyId) {
          writes.push(makeIdempotencyWrite(authCtx, keyId, 'TASK_CREATE', taskId, result));
        }
        return { action: 'COMMIT' as const, writes, result };
      });
      return assertTxResult(txRes);
    },

    async completeTask(authCtx, actorName, taskId, input) {
      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const { keyId, replay } = await readIdempotencyReplay(
          tx,
          authCtx,
          `TASK_COMPLETE_${taskId}`,
          input.idempotencyKey,
        );
        if (replay) return { action: 'ABORT' as const, value: replay };

        const lookup = await tx.readRawDocument(['firms', authCtx.firm.firmId, 'tasks', taskId]);
        if (lookup.status === 'NOT_FOUND') {
          throw new AppHttpError(404, 'TASK_NOT_FOUND', 'وظیفه یافت نشد.');
        }
        if (lookup.status !== 'FOUND') {
          throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
        }
        assertFirmOwnership(lookup.data, authCtx);

        const prevStatus = strField(lookup.data, 'status') ?? 'TODO';
        const recurrence = (strField(lookup.data, 'recurrence') ?? 'NONE') as
          | 'NONE'
          | 'WEEKLY'
          | 'BIWEEKLY'
          | 'MONTHLY';
        const dueGregorian = strField(lookup.data, 'dueDateGregorian') ?? getTodayTehranGregorianYmd();

        let nextRecurrenceTaskId: string | null = null;
        const writes: FirestoreWriteOperation[] = [
          makePatchWrite(
            ['firms', authCtx.firm.firmId, 'tasks', taskId],
            { status: 'DONE', completedAtIso: new Date().toISOString() },
            lookup.updateTime,
          ),
          makeAuditWrite(
            authCtx,
            'TASK_STATUS_UPDATED',
            'TASK',
            taskId,
            `تکمیل وظیفه «${strField(lookup.data, 'title') ?? taskId}»`,
          ),
        ];

        if (prevStatus !== 'DONE' && recurrence !== 'NONE') {
          const nextGregorian = computeNextTaskDueGregorian(dueGregorian, recurrence);
          if (nextGregorian) {
            const candidateId = buildRecurringTaskDocId(taskId, nextGregorian);
            const existingRec = await tx.readRawDocument([
              'firms',
              authCtx.firm.firmId,
              'tasks',
              candidateId,
            ]);
            if (existingRec.status === 'NOT_FOUND') {
              nextRecurrenceTaskId = candidateId;
              const nextJalali = getJalaliPartsFromGregorian(nextGregorian).jalaliYmd;
              const staffAccessUids = Array.isArray(lookup.data.staffAccessUids)
                ? (lookup.data.staffAccessUids.filter((u) => typeof u === 'string') as string[])
                : [authCtx.firm.ownerUid, authCtx.uid];
              const nextDoc: Record<string, unknown> = {
                taskId: candidateId,
                firmId: authCtx.firm.firmId,
                firmOwnerUid: authCtx.firm.ownerUid,
                title: strField(lookup.data, 'title') ?? 'وظیفه تکراری',
                priority: strField(lookup.data, 'priority') ?? 'NORMAL',
                status: 'TODO',
                recurrence,
                dueDateGregorian: nextGregorian,
                dueDateJalali: nextJalali,
                assigneeUid: strField(lookup.data, 'assigneeUid') ?? authCtx.uid,
                assigneeName: strField(lookup.data, 'assigneeName') ?? actorName,
                overdueEscalated: false,
                staffAccessUids,
                createdByUid: authCtx.uid,
              };
              if (strField(lookup.data, 'matterId')) nextDoc.matterId = strField(lookup.data, 'matterId');
              if (strField(lookup.data, 'matterInternalRef')) nextDoc.matterInternalRef = strField(lookup.data, 'matterInternalRef');
              if (strField(lookup.data, 'matterTitle')) nextDoc.matterTitle = strField(lookup.data, 'matterTitle');
              writes.push(
                makeCreateWrite(['firms', authCtx.firm.firmId, 'tasks', candidateId], nextDoc),
              );
            } else {
              nextRecurrenceTaskId = candidateId;
            }
          }
        }

        const result = { taskId, status: 'DONE', nextRecurrenceTaskId };
        if (keyId) {
          writes.push(
            makeIdempotencyWrite(authCtx, keyId, `TASK_COMPLETE_${taskId}`, taskId, result),
          );
        }
        return { action: 'COMMIT' as const, writes, result };
      });
      return assertTxResult(txRes);
    },

    async escalateTask(authCtx, actorName, taskId, input) {
      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const { keyId, replay } = await readIdempotencyReplay(
          tx,
          authCtx,
          `TASK_ESCALATE_${taskId}`,
          input.idempotencyKey,
        );
        if (replay) return { action: 'ABORT' as const, value: replay };

        const lookup = await tx.readRawDocument(['firms', authCtx.firm.firmId, 'tasks', taskId]);
        if (lookup.status === 'NOT_FOUND') {
          throw new AppHttpError(404, 'TASK_NOT_FOUND', 'وظیفه یافت نشد.');
        }
        if (lookup.status !== 'FOUND') {
          throw new AppHttpError(503, 'FIRESTORE_UNAVAILABLE', 'پایگاه داده موقتاً در دسترس نیست.');
        }
        assertFirmOwnership(lookup.data, authCtx);

        const title = strField(lookup.data, 'title') ?? taskId;
        const assigneeUid = strField(lookup.data, 'assigneeUid');
        const writes: FirestoreWriteOperation[] = [
          makePatchWrite(
            ['firms', authCtx.firm.firmId, 'tasks', taskId],
            { overdueEscalated: true, priority: 'URGENT' },
            lookup.updateTime,
          ),
          makeHistoryWrite(
            authCtx,
            actorName,
            'TASK',
            taskId,
            'TASK_OVERDUE_ESCALATED',
            `ارجاع و تشدید اولویت وظیفه سررسیدگذشته «${title}» به فوری`,
            { toState: 'URGENT', reason: input.note },
          ),
          makeAuditWrite(
            authCtx,
            'TASK_OVERDUE_ESCALATED',
            'TASK',
            taskId,
            `تشدید اولویت وظیفه سررسیدگذشته «${title}»`,
          ),
        ];

        const recipients = new Set<string>([authCtx.firm.ownerUid]);
        if (assigneeUid) recipients.add(assigneeUid);
        for (const rUid of recipients) {
          if (rUid === authCtx.uid && recipients.size > 1) continue;
          const n = makeNotificationWrite(authCtx, {
            eventKey: `task_escalated_${taskId}`,
            recipientUid: rUid,
            category: 'DEADLINE_ALERT',
            title: 'هشدار وظیفه سررسیدگذشته',
            body: `وظیفه «${title}» به حالت فوری تشدید شد.`,
            targetSection: 'tasks',
            matterId: strField(lookup.data, 'matterId'),
          });
          const existingNotif = await tx.readRawDocument([
            'firms',
            authCtx.firm.firmId,
            'notifications',
            n.notificationId,
          ]);
          if (existingNotif.status === 'NOT_FOUND') {
            writes.push(n.write);
          }
        }

        const result = { taskId, overdueEscalated: true, priority: 'URGENT' };
        if (keyId) {
          writes.push(
            makeIdempotencyWrite(authCtx, keyId, `TASK_ESCALATE_${taskId}`, taskId, result),
          );
        }
        return { action: 'COMMIT' as const, writes, result };
      });
      return assertTxResult(txRes);
    },

    async emitNotification(authCtx, input) {
      // Ensure recipient belongs to this exact firm
      const memberLookup = await restClient.readRawDocument(authCtx.rawToken, [
        'firms',
        authCtx.firm.firmId,
        'memberships',
        input.recipientUid,
      ]);
      if (memberLookup.status !== 'FOUND' || memberLookup.data.status !== 'ACTIVE') {
        throw new AppHttpError(
          403,
          'RECIPIENT_NOT_IN_FIRM',
          'گیرنده اعلان عضو فعال این موسسه نیست.',
        );
      }

      const notif = makeNotificationWrite(authCtx, {
        eventKey: input.eventKey,
        recipientUid: input.recipientUid,
        category: input.category,
        title: input.title,
        body: input.body,
        targetSection: input.targetSection,
        matterId: input.matterId,
        threadId: input.threadId,
      });

      const txRes = await restClient.runReadWriteTransaction(authCtx.rawToken, async (tx) => {
        const existing = await tx.readRawDocument([
          'firms',
          authCtx.firm.firmId,
          'notifications',
          notif.notificationId,
        ]);
        if (existing.status === 'FOUND') {
          return {
            action: 'ABORT' as const,
            value: {
              notificationId: notif.notificationId,
              deduplicated: true,
              deliveryChannel: 'IN_APP',
              deliveryStatus: 'DELIVERED_IN_APP',
              externalEmailSent: false,
              externalSmsSent: false,
            },
          };
        }
        return {
          action: 'COMMIT' as const,
          writes: [notif.write],
          result: {
            notificationId: notif.notificationId,
            deduplicated: false,
            deliveryChannel: 'IN_APP',
            deliveryStatus: 'DELIVERED_IN_APP',
            externalEmailSent: false,
            externalSmsSent: false,
          },
        };
      });
      return assertTxResult(txRes);
    },

    async getWorkQueues(authCtx) {
      const todayGregorian = getTodayTehranGregorianYmd();
      const [
        matters,
        clients,
        tasks,
        deadlines,
        calendarEvents,
        invoices,
        expenses,
        memberships,
        conflictChecks,
        aiDrafts,
        inquiries,
        consultations,
      ] = await Promise.all([
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'matters'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'clients'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'tasks'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'deadlines'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'calendarEvents'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'invoices'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'expenses'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'memberships'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'conflictChecks'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'aiDrafts'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'inquiries'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'consultations'),
      ]);

      const safe = (r: typeof matters) =>
        r.status === 'OK'
          ? r.docs.filter((d) => strField(d.data, 'firmId') === authCtx.firm.firmId)
          : [];

      const inquiryDocs = safe(inquiries);
      const conflictDocs = safe(conflictChecks);
      const consultationDocs = safe(consultations);
      const taskDocs = safe(tasks);
      const deadlineDocs = safe(deadlines);

      const metrics = computeDashboardMetrics({
        todayGregorian,
        matters: safe(matters).map((d) => ({
          matterId: d.id,
          status: strField(d.data, 'status') ?? 'DRAFT',
          priority: strField(d.data, 'priority') ?? 'NORMAL',
          leadLawyerUid: strField(d.data, 'leadLawyerUid') ?? '',
          leadLawyerName: strField(d.data, 'leadLawyerName') ?? '',
        })),
        clients: safe(clients).map((d) => ({
          clientId: d.id,
          fullName: strField(d.data, 'fullName') ?? '',
          category: strField(d.data, 'category') ?? '',
          lifecycleStage: strField(d.data, 'lifecycleStage') ?? 'LEAD',
          followUpDateJalali: strField(d.data, 'followUpDateJalali'),
        })),
        tasks: taskDocs.map((d) => ({
          taskId: d.id,
          title: strField(d.data, 'title') ?? '',
          status: strField(d.data, 'status') ?? 'TODO',
          priority: strField(d.data, 'priority') ?? 'NORMAL',
          dueDateGregorian: strField(d.data, 'dueDateGregorian') ?? '',
          dueDateJalali: strField(d.data, 'dueDateJalali') ?? '',
          assigneeUid: strField(d.data, 'assigneeUid') ?? '',
          assigneeName: strField(d.data, 'assigneeName') ?? '',
        })),
        deadlines: deadlineDocs.map((d) => ({
          deadlineId: d.id,
          title: strField(d.data, 'title') ?? '',
          status: strField(d.data, 'status') ?? 'OPEN',
          isVerified: d.data.isVerified === true,
          dueDateGregorian: strField(d.data, 'dueDateGregorian') ?? '',
          dueDateJalali: strField(d.data, 'dueDateJalali') ?? '',
          matterInternalRef: strField(d.data, 'matterInternalRef') ?? '',
          sourceType: strField(d.data, 'sourceType') ?? 'MANUAL',
        })),
        calendarEvents: safe(calendarEvents).map((d) => ({
          eventId: d.id,
          title: strField(d.data, 'title') ?? '',
          eventKind: strField(d.data, 'eventKind') ?? 'CLIENT_MEETING',
          status: strField(d.data, 'status') ?? 'SCHEDULED',
          dateGregorian: strField(d.data, 'dateGregorian') ?? '',
          dateJalali: strField(d.data, 'dateJalali') ?? '',
          startTime: strField(d.data, 'startTime') ?? '09:00',
          assignedLawyerName: strField(d.data, 'assignedLawyerName') ?? '',
        })),
        invoices: safe(invoices).map((d) => ({
          invoiceId: d.id,
          invoiceNumber: strField(d.data, 'invoiceNumber') ?? '',
          status: strField(d.data, 'status') ?? 'DRAFT',
          totalAmount: typeof d.data.totalAmount === 'number' ? d.data.totalAmount : 0,
          paidAmount: typeof d.data.paidAmount === 'number' ? d.data.paidAmount : 0,
          refundedAmount: typeof d.data.refundedAmount === 'number' ? d.data.refundedAmount : 0,
          clientName: strField(d.data, 'clientName') ?? '',
          dueDateGregorian: strField(d.data, 'dueDateGregorian') ?? '',
          dueDateJalali: strField(d.data, 'dueDateJalali') ?? '',
        })),
        expenses: safe(expenses).map((d) => ({
          expenseId: d.id,
          amount: typeof d.data.amount === 'number' ? d.data.amount : 0,
        })),
        memberships: safe(memberships).map((d) => ({
          uid: d.id,
          memberDisplayName: strField(d.data, 'memberDisplayName') ?? d.id,
          roles: (Array.isArray(d.data.roles) ? d.data.roles : []) as never[],
          status: (strField(d.data, 'status') === 'ACTIVE' ? 'ACTIVE' : 'SUSPENDED') as
            | 'ACTIVE'
            | 'SUSPENDED',
        })),
        conflictChecks: conflictDocs.map((d) => ({
          checkId: d.id,
          reviewStatus: strField(d.data, 'reviewStatus') ?? 'PENDING_HUMAN_REVIEW',
        })),
        aiDrafts: safe(aiDrafts).map((d) => ({
          draftId: d.id,
          status: strField(d.data, 'status') ?? 'DRAFT',
        })),
        inquiries: inquiryDocs.map((d) => ({
          inquiryId: d.id,
          status: strField(d.data, 'status') ?? 'NEW',
        })),
        consultations: consultationDocs.map((d) => ({
          consultationId: d.id,
          status: strField(d.data, 'status') ?? 'SCHEDULED',
          scheduledAtIso: strField(d.data, 'scheduledAtIso') ?? '',
        })),
      });

      return {
        todayGregorian,
        workQueues: metrics.workQueues,
        pendingConflictChecks: conflictDocs
          .filter((d) => d.data.reviewStatus === 'PENDING_HUMAN_REVIEW')
          .slice(0, 20)
          .map((d) => ({
            checkId: d.id,
            subjectName: d.data.subjectName,
            highestScore: d.data.highestScore,
            reviewStatus: d.data.reviewStatus,
          })),
        newInquiries: inquiryDocs
          .filter((d) => d.data.status === 'NEW')
          .slice(0, 20)
          .map((d) => ({
            inquiryId: d.id,
            applicantName: d.data.applicantName,
            subject: d.data.subject,
            status: d.data.status,
          })),
        upcomingConsultations: consultationDocs
          .filter(
            (d) =>
              d.data.status === 'SCHEDULED' &&
              (strField(d.data, 'scheduledAtIso') ?? '').slice(0, 10) >= todayGregorian,
          )
          .slice(0, 20)
          .map((d) => ({
            consultationId: d.id,
            clientName: d.data.clientName,
            scheduledAtIso: d.data.scheduledAtIso,
            assignedLawyerName: d.data.assignedLawyerName,
          })),
        overdueTasks: taskDocs
          .filter(
            (d) =>
              d.data.status !== 'DONE' &&
              d.data.status !== 'CANCELLED' &&
              (strField(d.data, 'dueDateGregorian') ?? '9999') < todayGregorian,
          )
          .slice(0, 20)
          .map((d) => ({
            taskId: d.id,
            title: d.data.title,
            dueDateJalali: d.data.dueDateJalali,
            assigneeName: d.data.assigneeName,
          })),
        upcomingDeadlines: deadlineDocs
          .filter((d) => d.data.status === 'OPEN')
          .slice(0, 20)
          .map((d) => ({
            deadlineId: d.id,
            title: d.data.title,
            dueDateJalali: d.data.dueDateJalali,
            isVerified: d.data.isVerified === true,
            matterInternalRef: d.data.matterInternalRef,
          })),
      };
    },

    async getPortalSummary(authCtx, targetClientUid) {
      // Strictly project ONLY explicitly shared, client-linked records.
      // NEVER return internal notes, conflict checks, inquiries, opposing parties, staff assignments, or audit logs.
      const [mattersRes, deadlinesRes, calRes, docsRes, invRes] = await Promise.all([
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'matters'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'deadlines'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'calendarEvents'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'documents'),
        listFirmCollection(authCtx.rawToken, authCtx.firm.firmId, 'invoices'),
      ]);

      const matchPortal = (
        res: typeof mattersRes,
        visibilityKey: 'clientPortalVisible' | 'clientVisible',
      ) =>
        res.status === 'OK'
          ? res.docs.filter(
              (d) =>
                strField(d.data, 'firmId') === authCtx.firm.firmId &&
                d.data[visibilityKey] === true &&
                strField(d.data, 'linkedClientPortalUid') === targetClientUid,
            )
          : [];

      return {
        clientUid: targetClientUid,
        matters: matchPortal(mattersRes, 'clientPortalVisible').map((d) => ({
          matterId: d.id,
          internalRef: d.data.internalRef,
          title: d.data.title,
          category: d.data.category,
          status: d.data.status,
          priority: d.data.priority,
        })),
        deadlines: matchPortal(deadlinesRes, 'clientVisible').map((d) => ({
          deadlineId: d.id,
          matterId: d.data.matterId,
          matterInternalRef: d.data.matterInternalRef,
          title: d.data.title,
          dueDateJalali: d.data.dueDateJalali,
          isVerified: d.data.isVerified === true,
          status: d.data.status,
        })),
        calendarEvents: matchPortal(calRes, 'clientVisible').map((d) => ({
          eventId: d.id,
          matterId: d.data.matterId,
          eventKind: d.data.eventKind,
          title: d.data.title,
          dateJalali: d.data.dateJalali,
          startTime: d.data.startTime,
          endTime: d.data.endTime,
          status: d.data.status,
        })),
        documents: matchPortal(docsRes, 'clientVisible').map((d) => ({
          docId: d.id,
          matterId: d.data.matterId,
          title: d.data.title,
          category: d.data.category,
          status: d.data.status,
        })),
        invoices: matchPortal(invRes, 'clientVisible').map((d) => ({
          invoiceId: d.id,
          invoiceNumber: d.data.invoiceNumber,
          title: d.data.title,
          status: d.data.status,
          totalAmount: d.data.totalAmount,
          paidAmount: d.data.paidAmount,
          dueDateJalali: d.data.dueDateJalali,
        })),
      };
    },
  };
}

export const defaultWorkflowEngine = createWorkflowEngine();
